"""Tests de l'API FastAPI (app/main.py) : format du contrat et codes d'erreur.

Le pipeline est remplacé par de fausses fonctions (monkeypatch) : ces tests
vérifient uniquement la couche HTTP, sans Ollama ni modèle d'embedding.
Remarque : TestClient(app) utilisé SANS `with` ne déclenche pas le `lifespan`,
donc le modèle d'embedding n'est pas chargé.
"""
import os

import pytest
from fastapi.testclient import TestClient

from app import main
from app.exceptions import (
    AlreadyIndexedError,
    EmbeddingModelMismatchError,
    EmptyPDFError,
    EmptyQuestionError,
    IndexNotFoundError,
    LLMUnavailableError,
)
from app.rag.pipeline import AnswerResult, IndexResult, Source

client = TestClient(main.app)

PDF_BYTES = b"%PDF-1.7\n... contenu factice ..."
DOC_ID = "6650f1c2a9e4b2d3c1f0a123"


def post_pdf(content=PDF_BYTES, filename="cours.pdf", document_id=DOC_ID):
    """Envoie un fichier à POST /index comme le ferait Express (multipart)."""
    return client.post(
        "/index",
        data={"documentId": document_id},
        files={"file": (filename, content, "application/pdf")},
    )


def raise_(exc):
    """Fabrique une fausse fonction du pipeline qui lève `exc`."""
    def fake(*args, **kwargs):
        raise exc
    return fake


# ---------------------------------------------------------------- /health

def test_health_camel_case(monkeypatch):
    monkeypatch.setattr(main.llm, "is_ollama_available", lambda cfg: False)
    resp = client.get("/health")
    assert resp.status_code == 200
    assert resp.json() == {
        "status": "ok",
        "ollama": False,
        "llmModel": main.cfg.llm_model,
        "embeddingModel": main.cfg.embedding_model,
    }


# ---------------------------------------------------------------- /index

def test_index_ok(monkeypatch):
    received = {}

    def fake_index(pdf_path, document_id, cfg):
        # Le fichier temporaire doit exister pendant l'indexation, avec le bon contenu.
        with open(pdf_path, "rb") as f:
            received["content"] = f.read()
        received["path"] = pdf_path
        return IndexResult(nb_pages=5, nb_chunks=17, duration_ms=1234)

    monkeypatch.setattr(main.pipeline, "index_document", fake_index)
    resp = post_pdf()

    assert resp.status_code == 200
    assert resp.json() == {
        "status": "indexed", "documentId": DOC_ID,
        "nbPages": 5, "nbChunks": 17, "durationMs": 1234,
    }
    assert received["content"] == PDF_BYTES
    # Le fichier temporaire est supprimé après l'indexation.
    assert not os.path.exists(received["path"])


@pytest.mark.parametrize("filename, content", [
    ("notes.txt", PDF_BYTES),                 # mauvaise extension
    ("faux.pdf", b"ceci n'est pas un pdf"),   # bonne extension, mauvais contenu
    ("vide.pdf", b""),                        # fichier vide
])
def test_index_invalid_file(filename, content):
    resp = post_pdf(content=content, filename=filename)
    assert resp.status_code == 400
    assert resp.json()["error"] == "INVALID_FILE"


def test_index_too_big(monkeypatch):
    monkeypatch.setattr(main, "MAX_FILE_BYTES", 10)  # limite réduite pour le test
    resp = post_pdf()
    assert resp.status_code == 400
    assert resp.json()["error"] == "INVALID_FILE"


def test_index_invalid_document_id():
    # Un documentId comme "../x" pourrait sortir du dossier des index.
    resp = post_pdf(document_id="../x")
    assert resp.status_code == 400
    assert resp.json()["error"] == "INVALID_FILE"


@pytest.mark.parametrize("exc, status, code", [
    (EmptyPDFError("pas de texte"), 400, "EMPTY_PDF"),
    (AlreadyIndexedError("déjà indexé"), 409, "ALREADY_INDEXED"),
    (EmbeddingModelMismatchError("mauvais modèle"), 500, "INDEXING_FAILED"),  # code interne
    (RuntimeError("bug"), 500, "INDEXING_FAILED"),                            # erreur imprévue
])
def test_index_errors(monkeypatch, exc, status, code):
    monkeypatch.setattr(main.pipeline, "index_document", raise_(exc))
    resp = post_pdf()
    assert resp.status_code == status
    body = resp.json()
    assert body["error"] == code
    assert body["message"]


def test_index_missing_field():
    # Champ manquant -> 422 automatique de FastAPI (prévu par le guide, 6.5).
    resp = client.post("/index", files={"file": ("cours.pdf", PDF_BYTES, "application/pdf")})
    assert resp.status_code == 422


# ---------------------------------------------------------------- /ask

def test_ask_answer(monkeypatch):
    result = AnswerResult(
        answer="On peut emprunter 5 ouvrages [Page 4].", refused=False,
        sources=[Source(page=4, text="Article 22. Chaque étudiant...", score=0.6754321)],
        duration_ms=9350,
        raw_answer="... [Source 1]", cited_pages=[4],   # champs internes
    )
    monkeypatch.setattr(main.pipeline, "answer_question", lambda q, d, cfg: result)

    resp = client.post("/ask", json={"documentId": DOC_ID, "question": "Combien de livres ?"})
    assert resp.status_code == 200
    # Exactement les champs du contrat : les champs d'évaluation ne sortent pas.
    assert resp.json() == {
        "answer": "On peut emprunter 5 ouvrages [Page 4].",
        "refused": False,
        "sources": [{"page": 4, "text": "Article 22. Chaque étudiant...", "score": 0.6754}],
        "durationMs": 9350,
    }


def test_ask_refusal_is_200(monkeypatch):
    result = AnswerResult(answer="Je ne trouve pas cette information dans le document.",
                          refused=True, sources=[], duration_ms=140)
    monkeypatch.setattr(main.pipeline, "answer_question", lambda q, d, cfg: result)

    resp = client.post("/ask", json={"documentId": DOC_ID, "question": "Prix du ticket ?"})
    assert resp.status_code == 200
    assert resp.json()["refused"] is True
    assert resp.json()["sources"] == []


@pytest.mark.parametrize("exc, status, code", [
    (EmptyQuestionError("vide"), 400, "EMPTY_QUESTION"),
    (IndexNotFoundError("absent"), 404, "INDEX_NOT_FOUND"),
    (LLMUnavailableError("Ollama arrêté"), 503, "LLM_UNAVAILABLE"),
    (EmbeddingModelMismatchError("mauvais modèle"), 500, "ANSWER_FAILED"),
    (RuntimeError("bug"), 500, "ANSWER_FAILED"),
])
def test_ask_errors(monkeypatch, exc, status, code):
    monkeypatch.setattr(main.pipeline, "answer_question", raise_(exc))
    resp = client.post("/ask", json={"documentId": DOC_ID, "question": "?"})
    assert resp.status_code == status
    assert resp.json()["error"] == code


def test_ask_empty_question_real_pipeline():
    # Sans monkeypatch : c'est le vrai pipeline qui refuse la question vide,
    # avant même de chercher l'index.
    resp = client.post("/ask", json={"documentId": DOC_ID, "question": "   "})
    assert resp.status_code == 400
    assert resp.json()["error"] == "EMPTY_QUESTION"


def test_ask_missing_field():
    resp = client.post("/ask", json={"question": "Combien de livres ?"})
    assert resp.status_code == 422


# ---------------------------------------------------------------- DELETE /index

def test_delete_ok(monkeypatch):
    deleted = []
    monkeypatch.setattr(main.vectorstore, "delete_index", lambda d, cfg: deleted.append(d))
    resp = client.delete(f"/index/{DOC_ID}")
    assert resp.status_code == 200
    assert resp.json() == {"status": "deleted", "documentId": DOC_ID}
    assert deleted == [DOC_ID]


def test_delete_not_found(monkeypatch, tmp_path):
    # Vrai vectorstore, dans un dossier vide : l'index n'existe pas.
    monkeypatch.setattr(main.cfg, "index_dir", str(tmp_path))
    resp = client.delete(f"/index/{DOC_ID}")
    assert resp.status_code == 404
    assert resp.json()["error"] == "INDEX_NOT_FOUND"


def test_unexpected_error_returns_json(monkeypatch):
    # Même une erreur imprévue doit renvoyer du JSON (sinon res.json() plante côté Express).
    monkeypatch.setattr(main.vectorstore, "delete_index", raise_(PermissionError("fichier verrouillé")))
    safe_client = TestClient(main.app, raise_server_exceptions=False)
    resp = safe_client.delete(f"/index/{DOC_ID}")
    assert resp.status_code == 500
    assert resp.json()["error"] == "INTERNAL_ERROR"
