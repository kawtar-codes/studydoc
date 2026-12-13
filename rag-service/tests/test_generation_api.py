"""Tests HTTP de POST /notes/generate et POST /quiz/generate.

Comme test_api.py : la génération est remplacée par de fausses fonctions,
seule la couche HTTP (format camelCase, codes d'erreur) est vérifiée.
"""
import pytest
from fastapi.testclient import TestClient

from app import main
from app.exceptions import (
    ConversationTooLongError,
    EmptyConversationError,
    GenerationFailedError,
    IndexNotFoundError,
    LLMUnavailableError,
    RAGError,
)
from app.rag.generation import NoteResult, QuizItem, QuizResult

client = TestClient(main.app)
DOC_ID = "6650f1c2a9e4b2d3c1f0a123"
CONVERSATION = [{"question": "Combien de livres ?", "answer": "5 ouvrages [Page 2].", "pages": [2]}]


def raise_(exc):
    def fake(*args, **kwargs):
        raise exc
    return fake


# ---------------------------------------------------------------- /notes/generate

def test_note_ok(monkeypatch):
    received = {}

    def fake(document_id, turns, cfg, language):
        received.update(document_id=document_id, turns=turns, language=language)
        return NoteResult(title="Emprunts", body="- 5 ouvrages [Page 2].", cited_pages=[2],
                          duration_ms=4321, raw_answer="interne")

    monkeypatch.setattr(main.generation, "generate_note", fake)
    resp = client.post("/notes/generate", json={"documentId": DOC_ID, "conversation": CONVERSATION})
    assert resp.status_code == 200
    assert resp.json() == {"title": "Emprunts", "body": "- 5 ouvrages [Page 2].",
                           "citedPages": [2], "durationMs": 4321}
    assert received["document_id"] == DOC_ID and received["language"] == "fr"
    assert received["turns"][0].question == "Combien de livres ?" and received["turns"][0].pages == [2]


@pytest.mark.parametrize("exc, status, code", [
    (EmptyConversationError("x"), 400, "EMPTY_CONVERSATION"),
    (ConversationTooLongError("x"), 400, "CONVERSATION_TOO_LONG"),
    (IndexNotFoundError("x"), 404, "INDEX_NOT_FOUND"),
    (LLMUnavailableError("x"), 503, "LLM_UNAVAILABLE"),
    (GenerationFailedError("x"), 500, "GENERATION_FAILED"),
    (RAGError("code hors contrat"), 500, "GENERATION_FAILED"),
    (ValueError("bug"), 500, "GENERATION_FAILED"),
])
def test_note_errors(monkeypatch, exc, status, code):
    monkeypatch.setattr(main.generation, "generate_note", raise_(exc))
    resp = client.post("/notes/generate", json={"documentId": DOC_ID, "conversation": CONVERSATION})
    assert resp.status_code == status
    assert resp.json()["error"] == code and resp.json()["message"]


def test_note_empty_conversation_real_code():
    # Vrai code de génération : la conversation vide est refusée avant l'index.
    resp = client.post("/notes/generate", json={"documentId": DOC_ID, "conversation": []})
    assert resp.status_code == 400 and resp.json()["error"] == "EMPTY_CONVERSATION"


def test_note_bad_request():
    assert client.post("/notes/generate", json={"documentId": DOC_ID}).status_code == 422
    resp = client.post("/notes/generate",
                       json={"documentId": DOC_ID, "conversation": CONVERSATION, "language": "de"})
    assert resp.status_code == 422


# ---------------------------------------------------------------- /quiz/generate

def test_quiz_ok(monkeypatch):
    received = {}

    def fake(document_id, turns, count, cfg, language):
        received.update(count=count, turns=turns, language=language)
        return QuizResult(items=[QuizItem("Combien ?", "5 ouvrages.", [2], "conversation"),
                                 QuizItem("Durée ?", "45 minutes.", [3], "document")],
                          duration_ms=9000, rejected=["doublon"])

    monkeypatch.setattr(main.generation, "generate_quiz", fake)
    resp = client.post("/quiz/generate", json={"documentId": DOC_ID, "conversation": CONVERSATION,
                                               "count": 4, "language": "en"})
    assert resp.status_code == 200
    assert resp.json() == {"items": [
        {"question": "Combien ?", "answer": "5 ouvrages.", "pages": [2], "basis": "conversation"},
        {"question": "Durée ?", "answer": "45 minutes.", "pages": [3], "basis": "document"},
    ], "durationMs": 9000}
    assert received == {"count": 4, "turns": received["turns"], "language": "en"}


def test_quiz_defaults(monkeypatch):
    received = {}

    def fake(document_id, turns, count, cfg, language):
        received.update(count=count, turns=turns)
        return QuizResult(items=[], duration_ms=1)

    monkeypatch.setattr(main.generation, "generate_quiz", fake)
    resp = client.post("/quiz/generate", json={"documentId": DOC_ID})
    assert resp.status_code == 200 and received == {"count": 5, "turns": []}


@pytest.mark.parametrize("count", [2, 16, "beaucoup"])
def test_quiz_bad_count(count):
    resp = client.post("/quiz/generate", json={"documentId": DOC_ID, "count": count})
    assert resp.status_code == 422


@pytest.mark.parametrize("exc, status, code", [
    (ConversationTooLongError("x"), 400, "CONVERSATION_TOO_LONG"),
    (IndexNotFoundError("x"), 404, "INDEX_NOT_FOUND"),
    (LLMUnavailableError("x"), 503, "LLM_UNAVAILABLE"),
    (GenerationFailedError("x"), 500, "GENERATION_FAILED"),
    (KeyError("bug"), 500, "GENERATION_FAILED"),
])
def test_quiz_errors(monkeypatch, exc, status, code):
    monkeypatch.setattr(main.generation, "generate_quiz", raise_(exc))
    resp = client.post("/quiz/generate", json={"documentId": DOC_ID})
    assert resp.status_code == status and resp.json()["error"] == code


def test_existing_routes_unchanged():
    paths = {route.path for route in main.app.routes}
    assert {"/health", "/index", "/ask", "/index/{document_id}"} <= paths
    assert main.cfg.llm_max_tokens == 512 and main.cfg.llm_timeout_s == 100.0
