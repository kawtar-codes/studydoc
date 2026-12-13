"""Recherche des chunks pertinents (top-k + scores) et décision de refus (seuil)."""
from dataclasses import dataclass

from langchain_community.vectorstores import FAISS

from app.config import RAGConfig


@dataclass
class RetrievedChunk:
    """Un chunk récupéré par la recherche, avec son score de similarité cosinus."""

    text: str
    page: int
    chunk_id: int
    score: float  # cosinus entre -1 et 1 : plus grand = plus pertinent


@dataclass
class RetrievalResult:
    """Résultat d'une recherche : les chunks triés + la décision de refus."""

    chunks: list[RetrievedChunk]
    refused: bool


def retrieve(store: FAISS, question: str, cfg: RAGConfig) -> RetrievalResult:
    """Récupère les cfg.top_k chunks les plus proches et décide s'il faut refuser.

    Refus si le meilleur score < cfg.score_threshold (ou si aucun chunk).
    Les chunks sont renvoyés MÊME en cas de refus : c'est le pipeline qui décide
    de ne pas les afficher. L'évaluation, elle, en a besoin pour calculer le
    Recall@K indépendamment du seuil et pour calibrer ce seuil.
    """
    # Avec notre index en MAX_INNER_PRODUCT + embeddings normalisés
    # (voir vectorstore.py), le score renvoyé est directement le cosinus,
    # et FAISS trie déjà les résultats du plus grand au plus petit.
    results = store.similarity_search_with_score(question, k=cfg.top_k)

    chunks = [
        RetrievedChunk(
            text=doc.page_content,
            page=doc.metadata["page"],
            chunk_id=doc.metadata["chunk_id"],
            # FAISS renvoie un numpy.float32, que FastAPI ne sait pas mettre
            # en JSON : on le convertit en float Python.
            score=float(score),
        )
        for doc, score in results
    ]

    # Seuil de refus (avant le LLM) : si même le meilleur passage est trop loin
    # de la question, l'information n'est probablement pas dans le document.
    # Refuser ici évite d'appeler le LLM (rapide) et limite les hallucinations.
    refused = not chunks or chunks[0].score < cfg.score_threshold
    return RetrievalResult(chunks=chunks, refused=refused)
