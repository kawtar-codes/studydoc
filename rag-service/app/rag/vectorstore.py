"""Base vectorielle FAISS : créer, sauvegarder, charger et supprimer un index.

Un index = un dossier sur le disque : <cfg.index_dir>/<documentId>/
  - index.faiss : les vecteurs (format FAISS)
  - index.pkl   : le texte des chunks + leurs métadonnées (page, chunk_id)
  - meta.json   : le modèle d'embedding utilisé pour construire l'index
"""
import json
import re
import shutil
from pathlib import Path

from langchain_community.vectorstores import FAISS
from langchain_community.vectorstores.utils import DistanceStrategy
from langchain_core.documents import Document

from app.config import RAGConfig
from app.exceptions import (
    AlreadyIndexedError,
    EmbeddingModelMismatchError,
    IndexNotFoundError,
    InvalidDocumentIdError,
)
from app.rag.embeddings import get_embeddings

# CHOIX IMPORTANT : produit scalaire (inner product) au lieu de la distance L2.
# Par défaut, FAISS utilise la distance L2 : plus petit = plus proche, ce qui est
# contre-intuitif pour un seuil. Comme nos embeddings sont normalisés
# (voir embeddings.py), le produit scalaire = similarité cosinus :
# score entre -1 et 1, PLUS GRAND = PLUS PERTINENT. Toute la logique de seuil
# (retriever.py) repose sur ce choix : ne jamais le mélanger avec L2.
DISTANCE = DistanceStrategy.MAX_INNER_PRODUCT

# documentId autorisés : lettres, chiffres, "-" et "_" (un _id MongoDB passe).
# Pourquoi : le documentId devient un nom de dossier. Sans contrôle, un id comme
# "../../app" permettrait d'écrire ou de SUPPRIMER des dossiers hors des index.
_VALID_ID = re.compile(r"^[A-Za-z0-9_-]{1,100}$")

_META_FILE = "meta.json"


def index_path(document_id: str, cfg: RAGConfig) -> Path:
    """Renvoie le dossier de l'index d'un document, après validation de l'id."""
    if not _VALID_ID.match(document_id):
        raise InvalidDocumentIdError(f"documentId invalide : {document_id!r}")
    return Path(cfg.index_dir) / document_id


def index_exists(document_id: str, cfg: RAGConfig) -> bool:
    """Indique si un index existe déjà pour ce document."""
    return (index_path(document_id, cfg) / "index.faiss").exists()


def build_index(chunks: list[Document], cfg: RAGConfig) -> FAISS:
    """Calcule les embeddings des chunks et construit l'index FAISS (en mémoire)."""
    embeddings = get_embeddings(cfg.embedding_model)
    return FAISS.from_documents(chunks, embeddings, distance_strategy=DISTANCE)


def save_index(store: FAISS, document_id: str, cfg: RAGConfig) -> None:
    """Sauvegarde l'index sur le disque. Refuse d'écraser un index existant."""
    if index_exists(document_id, cfg):
        raise AlreadyIndexedError(f"Un index existe déjà pour le document {document_id}.")
    path = index_path(document_id, cfg)
    store.save_local(str(path))
    # On note le modèle utilisé : un index ne peut être interrogé qu'avec
    # le MÊME modèle (les vecteurs de deux modèles ne sont pas comparables).
    (path / _META_FILE).write_text(
        json.dumps({"embedding_model": cfg.embedding_model}), encoding="utf-8"
    )


def load_index(document_id: str, cfg: RAGConfig) -> FAISS:
    """Charge l'index d'un document depuis le disque."""
    if not index_exists(document_id, cfg):
        raise IndexNotFoundError(f"Aucun index trouvé pour le document {document_id}.")
    path = index_path(document_id, cfg)

    # Vérification du modèle : sinon on comparerait une question encodée par un
    # modèle A à des chunks encodés par un modèle B -> aucun plantage, mais des
    # résultats absurdes, très difficiles à repérer.
    meta = json.loads((path / _META_FILE).read_text(encoding="utf-8"))
    if meta["embedding_model"] != cfg.embedding_model:
        raise EmbeddingModelMismatchError(
            f"L'index {document_id} a été construit avec {meta['embedding_model']}, "
            f"mais la configuration utilise {cfg.embedding_model}."
        )

    return FAISS.load_local(
        str(path),
        get_embeddings(cfg.embedding_model),
        # save_local ne sauvegarde PAS la stratégie de distance : il faut la
        # redonner, sinon l'index rechargé repasse en mode L2 par défaut.
        distance_strategy=DISTANCE,
        # index.pkl est un fichier pickle : le charger peut exécuter du code s'il
        # a été fabriqué par quelqu'un de malveillant. Ici, on ne charge que des
        # fichiers créés par notre propre service, dans notre propre dossier.
        allow_dangerous_deserialization=True,
    )


def delete_index(document_id: str, cfg: RAGConfig) -> None:
    """Supprime le dossier de l'index d'un document."""
    if not index_exists(document_id, cfg):
        raise IndexNotFoundError(f"Aucun index trouvé pour le document {document_id}.")
    shutil.rmtree(index_path(document_id, cfg))
