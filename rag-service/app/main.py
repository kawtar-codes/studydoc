"""API FastAPI du service RAG : endpoints UNIQUEMENT, aucune logique IA ici.

Chaque endpoint :
  1. lit et vérifie la requête HTTP ;
  2. appelle le pipeline (app/rag/pipeline.py) ;
  3. traduit le résultat dans le format du contrat (app/schemas.py).

Lancer : uvicorn app.main:app --port 8000
Documentation interactive : http://localhost:8000/docs

Pourquoi les endpoints sont des `def` et pas des `async def` : le pipeline est
bloquant (calcul des embeddings, appel au LLM qui peut durer 30 s). Avec `def`,
FastAPI exécute chaque requête dans un thread séparé : pendant qu'une question
attend le LLM, /health continue de répondre. Avec `async def`, un appel
bloquant gèlerait tout le serveur.
"""
import logging
import tempfile
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Annotated

from fastapi import FastAPI, File, Form, Request, UploadFile
from fastapi.responses import JSONResponse

from app.config import RAGConfig
from app.exceptions import AnswerFailedError, IndexingFailedError, InvalidFileError, RAGError
from app.exceptions import GenerationFailedError
from app.rag import llm, pipeline, vectorstore
from app.rag import generation
from app.rag.embeddings import get_embeddings
from app.schemas import (
    AskRequest,
    AskResponse,
    DeleteResponse,
    ErrorResponse,
    HealthResponse,
    IndexResponse,
    SourceOut,
)
from app.schemas import (
    NoteGenerateRequest,
    NoteGenerateResponse,
    QuizGenerateRequest,
    QuizGenerateResponse,
    QuizItemOut,
)

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s : %(message)s")
logger = logging.getLogger(__name__)

# Configuration du service : celle retenue par l'évaluation (app/config.py).
cfg = RAGConfig()

# Taille max d'un PDF accepté (contrat d'API : 20 Mo -> INVALID_FILE au-delà).
MAX_FILE_BYTES = 20 * 1024 * 1024

# Code d'erreur métier -> statut HTTP (contrat d'API, RAG_SERVICE_GUIDE.md).
# Un code absent de ce dictionnaire (ex. INTERNAL_ERROR) n'est pas prévu par le
# contrat : les endpoints le transforment en INDEXING_FAILED / ANSWER_FAILED.
HTTP_STATUS = {
    "INVALID_FILE": 400,
    "EMPTY_PDF": 400,
    "EMPTY_QUESTION": 400,
    "ALREADY_INDEXED": 409,
    "INDEX_NOT_FOUND": 404,
    "LLM_UNAVAILABLE": 503,
    "INDEXING_FAILED": 500,
    "ANSWER_FAILED": 500,
    # Génération (POST /notes/generate et /quiz/generate)
    "EMPTY_CONVERSATION": 400,
    "CONVERSATION_TOO_LONG": 400,
    "GENERATION_FAILED": 500,
}


# ---------------------------------------------------------------- démarrage

@asynccontextmanager
async def lifespan(app: FastAPI):
    """Exécuté une fois au lancement du serveur, avant la première requête.

    On charge le modèle d'embedding tout de suite (quelques secondes, et un
    téléchargement au tout premier lancement). Sans ça, c'est la première
    requête /index ou /ask qui paierait ce temps. Grâce au cache de
    get_embeddings, le pipeline réutilisera ensuite ce même objet.
    """
    logger.info("Chargement du modèle d'embedding %s ...", cfg.embedding_model)
    get_embeddings(cfg.embedding_model)
    if not llm.is_ollama_available(cfg):
        # Pas bloquant : l'indexation fonctionne sans LLM, seul /ask échouera.
        logger.warning("Ollama ou le modèle '%s' est indisponible : /ask renverra LLM_UNAVAILABLE.",
                       cfg.llm_model)
    logger.info("Service RAG prêt.")
    yield


app = FastAPI(
    title="StudyDoc — Service RAG",
    description="Questions-réponses sur des documents PDF (contrat : RAG_SERVICE_GUIDE.md).",
    lifespan=lifespan,
)

# Documente le format d'erreur dans /docs (aide la binôme MERN).
ERRORS_DOC = {code: {"model": ErrorResponse} for code in (400, 404, 409, 500, 503)}


# ---------------------------------------------------------------- erreurs

@app.exception_handler(RAGError)
def handle_rag_error(request: Request, exc: RAGError) -> JSONResponse:
    """Transforme toute erreur métier en {"error": CODE, "message": ...}."""
    status = HTTP_STATUS.get(exc.code, 500)
    return JSONResponse(status_code=status, content={"error": exc.code, "message": exc.message})


@app.exception_handler(Exception)
def handle_unexpected_error(request: Request, exc: Exception) -> JSONResponse:
    """Filet de sécurité : une erreur non prévue renvoie quand même du JSON.

    Sans ça, FastAPI renverrait du texte brut "Internal Server Error", et le
    `res.json()` côté Express planterait. Ne concerne que /health et DELETE :
    /index et /ask ont leurs propres codes (INDEXING_FAILED / ANSWER_FAILED).
    """
    logger.exception("Erreur inattendue sur %s", request.url.path)
    return JSONResponse(status_code=500,
                        content={"error": "INTERNAL_ERROR", "message": "Erreur interne du service RAG."})


# ---------------------------------------------------------------- endpoints

@app.get("/health", response_model=HealthResponse)
def health() -> HealthResponse:
    """Indique si le service tourne et si le LLM (Ollama) est joignable."""
    return HealthResponse(
        status="ok",
        ollama=llm.is_ollama_available(cfg),
        llm_model=cfg.llm_model,
        embedding_model=cfg.embedding_model,
    )


@app.post("/index", response_model=IndexResponse, responses=ERRORS_DOC)
def index(
    document_id: Annotated[str, Form(alias="documentId")],
    file: Annotated[UploadFile, File()],
) -> IndexResponse:
    """Indexe un PDF (multipart : documentId + file)."""
    content = _read_pdf_upload(file)

    # PyMuPDF lit un chemin de fichier : on écrit le PDF dans un fichier
    # temporaire, supprimé dans tous les cas (succès ou erreur) par `finally`.
    # delete=False : sous Windows, un fichier encore ouvert ne peut pas être
    # relu par une autre bibliothèque ; on le ferme donc avant de l'indexer.
    with tempfile.NamedTemporaryFile(suffix=".pdf", delete=False) as tmp:
        tmp.write(content)
        tmp_path = Path(tmp.name)

    try:
        result = pipeline.index_document(str(tmp_path), document_id, cfg)
    except RAGError as e:
        if e.code in HTTP_STATUS:
            raise                       # erreur prévue par le contrat : renvoyée telle quelle
        logger.exception("Erreur interne pendant l'indexation de %s", document_id)
        raise IndexingFailedError(f"Échec de l'indexation : {e.message}") from e
    except Exception as e:
        logger.exception("Erreur inattendue pendant l'indexation de %s", document_id)
        raise IndexingFailedError("Erreur inattendue pendant l'indexation.") from e
    finally:
        tmp_path.unlink(missing_ok=True)

    return IndexResponse(
        status="indexed",
        document_id=document_id,
        nb_pages=result.nb_pages,
        nb_chunks=result.nb_chunks,
        duration_ms=result.duration_ms,
    )


@app.post("/ask", response_model=AskResponse, responses=ERRORS_DOC)
def ask(request: AskRequest) -> AskResponse:
    """Répond à une question sur un document indexé."""
    try:
        result = pipeline.answer_question(request.question, request.document_id, cfg)
    except RAGError as e:
        if e.code in HTTP_STATUS:
            raise
        logger.exception("Erreur interne pendant la réponse (document %s)", request.document_id)
        raise AnswerFailedError(f"Échec de la réponse : {e.message}") from e
    except Exception as e:
        logger.exception("Erreur inattendue pendant la réponse (document %s)", request.document_id)
        raise AnswerFailedError("Erreur inattendue pendant la génération de la réponse.") from e

    # On ne renvoie QUE les champs du contrat. Les champs d'évaluation de
    # AnswerResult (raw_answer, retrieved, cited_pages...) restent internes.
    return AskResponse(
        answer=result.answer,
        refused=result.refused,
        sources=[SourceOut(page=s.page, text=s.text, score=round(s.score, 4)) for s in result.sources],
        duration_ms=result.duration_ms,
    )


@app.delete("/index/{document_id}", response_model=DeleteResponse, responses=ERRORS_DOC)
def delete(document_id: str) -> DeleteResponse:
    """Supprime l'index FAISS d'un document (INDEX_NOT_FOUND s'il n'existe pas)."""
    vectorstore.delete_index(document_id, cfg)
    return DeleteResponse(status="deleted", document_id=document_id)


# ---------------------------------------------------------------- génération (ajout)

def _turns(conversation) -> list[generation.ConversationTurn]:
    return [generation.ConversationTurn(question=t.question, answer=t.answer, pages=t.pages)
            for t in conversation]


def _run_generation(kind: str, document_id: str, call):
    """Même traitement des erreurs que /ask, avec GENERATION_FAILED."""
    try:
        return call()
    except RAGError as e:
        if e.code in HTTP_STATUS:
            raise
        logger.exception("Erreur interne pendant la génération (%s, document %s)", kind, document_id)
        raise GenerationFailedError(f"Échec de la génération : {e.message}") from e
    except Exception as e:
        logger.exception("Erreur inattendue pendant la génération (%s, document %s)", kind, document_id)
        raise GenerationFailedError("Erreur inattendue pendant la génération.") from e


@app.post("/notes/generate", response_model=NoteGenerateResponse, responses=ERRORS_DOC)
def generate_note(request: NoteGenerateRequest) -> NoteGenerateResponse:
    """Rédige une note de révision à partir de toute la conversation (extraits + conversation)."""
    result = _run_generation("note", request.document_id, lambda: generation.generate_note(
        request.document_id, _turns(request.conversation), cfg, language=request.language))
    return NoteGenerateResponse(title=result.title, body=result.body,
                                cited_pages=result.cited_pages, duration_ms=result.duration_ms)


@app.post("/quiz/generate", response_model=QuizGenerateResponse, responses=ERRORS_DOC)
def generate_quiz(request: QuizGenerateRequest) -> QuizGenerateResponse:
    """Écrit des questions-réponses vérifiées à partir du document et de la conversation."""
    result = _run_generation("quiz", request.document_id, lambda: generation.generate_quiz(
        request.document_id, _turns(request.conversation), request.count, cfg,
        language=request.language))
    return QuizGenerateResponse(
        items=[QuizItemOut(question=i.question, answer=i.answer, pages=i.pages, basis=i.basis)
               for i in result.items],
        duration_ms=result.duration_ms,
    )


# ---------------------------------------------------------------- outils

def _read_pdf_upload(file: UploadFile) -> bytes:
    """Lit le fichier envoyé et vérifie que c'est bien un PDF de taille acceptable.

    On vérifie le CONTENU (un vrai PDF commence par "%PDF") et pas seulement
    l'extension : un fichier renommé en .pdf serait sinon accepté, puis
    planterait plus loin avec une erreur moins claire.
    """
    filename = file.filename or ""
    if not filename.lower().endswith(".pdf"):
        raise InvalidFileError(f"Le fichier '{filename}' n'est pas un PDF (extension .pdf attendue).")

    # On lit au plus MAX + 1 octets : suffisant pour savoir si c'est trop gros,
    # sans charger en mémoire un fichier énorme.
    content = file.file.read(MAX_FILE_BYTES + 1)
    if len(content) > MAX_FILE_BYTES:
        raise InvalidFileError("Le fichier dépasse la taille maximale de 20 Mo.")
    if not content.startswith(b"%PDF"):
        raise InvalidFileError(f"Le fichier '{filename}' n'est pas un PDF valide.")
    return content
