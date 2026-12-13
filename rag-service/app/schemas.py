"""Modèles Pydantic = le contrat d'API (voir RAG_SERVICE_GUIDE.md, section 6).

Convention : en Python les champs sont en snake_case (nb_pages), mais le JSON
échangé avec Express est en camelCase (nbPages). Pydantic fait la conversion
automatiquement grâce à `alias_generator=to_camel`.

NE PAS modifier ces modèles sans mettre à jour le guide : la binôme MERN
développe contre ce format.
"""
from pydantic import BaseModel, ConfigDict
from pydantic.alias_generators import to_camel


class CamelModel(BaseModel):
    """Base commune : champs snake_case en Python, camelCase dans le JSON.

    populate_by_name=True : on peut aussi créer l'objet avec les noms Python
    (IndexResponse(nb_pages=3)), ce qui est plus naturel dans main.py.
    FastAPI renvoie toujours les alias (camelCase) dans les réponses.
    """

    model_config = ConfigDict(alias_generator=to_camel, populate_by_name=True)


# ---------------------------------------------------------------- GET /health

class HealthResponse(CamelModel):
    """État du service : le LLM (Ollama) est-il joignable ?"""

    status: str                 # toujours "ok" si le service répond
    ollama: bool                # False -> /ask renverra LLM_UNAVAILABLE (503)
    llm_model: str
    embedding_model: str


# ---------------------------------------------------------------- POST /index
# La requête est en multipart/form-data (fichier) : pas de modèle Pydantic,
# les champs sont déclarés directement dans main.py avec Form() et File().

class IndexResponse(CamelModel):
    """Résultat de l'indexation d'un PDF."""

    status: str                 # "indexed"
    document_id: str
    nb_pages: int
    nb_chunks: int
    duration_ms: int


# ---------------------------------------------------------------- POST /ask

class AskRequest(CamelModel):
    """Question posée sur un document déjà indexé."""

    document_id: str
    # Pas de contrainte de longueur ici : une question vide ou trop longue doit
    # renvoyer NOTRE erreur EMPTY_QUESTION (400), pas le 422 générique de FastAPI.
    # La vérification est faite dans pipeline.answer_question.
    question: str


class SourceOut(CamelModel):
    """Un passage récupéré par FAISS (vient du code, jamais du LLM)."""

    page: int                   # commence à 1
    text: str                   # extrait ≤ 300 caractères
    score: float                # similarité cosinus, plus grand = plus pertinent


class AskResponse(CamelModel):
    """Réponse à une question. Un refus est une réponse normale (refused=True)."""

    answer: str
    refused: bool
    sources: list[SourceOut]    # vide si refus
    duration_ms: int


# ---------------------------------------------------------------- DELETE /index/{documentId}

class DeleteResponse(CamelModel):
    """Confirmation de suppression de l'index."""

    status: str                 # "deleted"
    document_id: str


# ---------------------------------------------------------------- erreurs

class ErrorResponse(BaseModel):
    """Format commun de toutes les erreurs métier : {"error": CODE, "message": ...}.

    Champs déjà d'un seul mot : pas besoin de conversion camelCase.
    """

    error: str                  # code stable, ex. "INDEX_NOT_FOUND"
    message: str                # texte lisible


# ---------------------------------------------------------------- POST /notes/generate et /quiz/generate
# Ajoutés pour la génération à partir d'une conversation (voir RAG_SERVICE_GUIDE.md,
# section 13). Les modèles ci-dessus ne changent pas.

from typing import Literal  # noqa: E402

from pydantic import Field  # noqa: E402


class ConversationTurnIn(CamelModel):
    """Un échange de la conversation, tel qu'Express l'a enregistré."""

    question: str
    answer: str
    pages: list[int] = []       # pages citées par la réponse (information, non envoyées au LLM)


class NoteGenerateRequest(CamelModel):
    document_id: str
    conversation: list[ConversationTurnIn]
    language: Literal["fr", "en"] = "fr"


class NoteGenerateResponse(CamelModel):
    title: str
    body: str                   # Markdown, citations [Page X]
    cited_pages: list[int]      # pages citées, toutes parmi les extraits donnés au LLM
    duration_ms: int


class QuizGenerateRequest(CamelModel):
    document_id: str
    conversation: list[ConversationTurnIn] = []   # vide : quiz sur le document seul
    count: int = Field(default=5, ge=3, le=15)
    language: Literal["fr", "en"] = "fr"


class QuizItemOut(CamelModel):
    question: str
    answer: str
    pages: list[int]            # pages des extraits qui contiennent la réponse
    basis: Literal["conversation", "document"]


class QuizGenerateResponse(CamelModel):
    items: list[QuizItemOut]    # peut contenir moins de `count` questions
    duration_ms: int
