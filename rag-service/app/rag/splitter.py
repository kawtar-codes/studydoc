"""Découpage des pages en chunks (petits morceaux de texte)."""
from langchain_core.documents import Document
from langchain_text_splitters import RecursiveCharacterTextSplitter

from app.config import RAGConfig


def split_pages(pages: list[Document], cfg: RAGConfig) -> list[Document]:
    """Découpe les pages en chunks de taille cfg.chunk_size avec cfg.chunk_overlap.

    Chaque chunk garde le numéro de page de la page d'où il vient (metadata["page"])
    et reçoit un identifiant `chunk_id` (utile pour l'évaluation).
    """
    # Pourquoi "Recursive" : il essaie de couper d'abord sur les paragraphes,
    # puis les lignes, puis les phrases, puis les mots -> les chunks restent
    # cohérents au lieu d'être coupés au milieu d'une phrase.
    # Pourquoi un chevauchement : une info à cheval sur deux chunks reste
    # entière dans au moins l'un des deux.
    splitter = RecursiveCharacterTextSplitter(
        chunk_size=cfg.chunk_size,
        chunk_overlap=cfg.chunk_overlap,
    )

    # split_documents découpe page par page : un chunk ne mélange jamais deux
    # pages, donc le numéro de page (nécessaire aux citations) est toujours exact.
    chunks = splitter.split_documents(pages)

    for i, chunk in enumerate(chunks):
        chunk.metadata["chunk_id"] = i
    return chunks
