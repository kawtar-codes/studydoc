"""Erreurs métier du service.

Chaque erreur porte un code stable (`code`) qui sera renvoyé à Express dans le
JSON {"error": CODE, "message": ...}. La correspondance code -> statut HTTP
est dans app/main.py (HTTP_STATUS) : c'est une question d'API, pas de pipeline.
"""


class RAGError(Exception):
    """Classe de base : une erreur métier avec un code et un message lisible."""

    code = "INTERNAL_ERROR"

    def __init__(self, message: str):
        super().__init__(message)
        self.message = message


class InvalidFileError(RAGError):
    """Le fichier n'est pas un PDF lisible."""

    code = "INVALID_FILE"


class EmptyPDFError(RAGError):
    """Le PDF ne contient aucun texte extractible (PDF scanné = images)."""

    code = "EMPTY_PDF"


class AlreadyIndexedError(RAGError):
    """Un index existe déjà pour ce documentId."""

    code = "ALREADY_INDEXED"


class IndexNotFoundError(RAGError):
    """Aucun index pour ce documentId (jamais indexé ou supprimé)."""

    code = "INDEX_NOT_FOUND"


class EmptyQuestionError(RAGError):
    """Question vide ou trop longue (> cfg.max_question_length caractères)."""

    code = "EMPTY_QUESTION"


class LLMUnavailableError(RAGError):
    """Ollama ne répond pas (arrêté, trop lent, ou modèle non installé)."""

    code = "LLM_UNAVAILABLE"


class InvalidDocumentIdError(RAGError):
    """documentId dangereux pour un nom de dossier (ex. "../").

    Pas de code dédié dans le contrat d'API : un tel id rend le fichier/la
    requête inutilisable, on le classe donc en INVALID_FILE (erreur 400).
    """

    code = "INVALID_FILE"


class IndexingFailedError(RAGError):
    """Erreur inattendue pendant l'indexation (bug, disque plein...)."""

    code = "INDEXING_FAILED"


class AnswerFailedError(RAGError):
    """Erreur inattendue pendant la réponse à une question."""

    code = "ANSWER_FAILED"


class EmbeddingModelMismatchError(RAGError):
    """L'index a été construit avec un autre modèle d'embedding que la config.

    Erreur de configuration interne (pas une faute de l'utilisateur).
    """

    code = "INTERNAL_ERROR"


# ---------------------------------------------------------------- génération (note, quiz)
# Ajoutées pour POST /notes/generate et POST /quiz/generate.

class EmptyConversationError(RAGError):
    """La conversation ne contient aucun échange exploitable (vide ou que des refus)."""

    code = "EMPTY_CONVERSATION"


class ConversationTooLongError(RAGError):
    """Trop d'échanges ou trop de caractères pour une génération dans les temps."""

    code = "CONVERSATION_TOO_LONG"


class GenerationFailedError(RAGError):
    """Rien d'utilisable n'a pu être généré (refus du modèle, JSON inexploitable, bug)."""

    code = "GENERATION_FAILED"
