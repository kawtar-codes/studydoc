"""Essai manuel de l'indexation et de la recherche : indexe un PDF puis affiche les chunks les plus proches d'une question.

Usage : python scripts/try_phase2.py chemin/vers/document.pdf "question"
L'index est construit en mémoire uniquement (rien n'est écrit sur le disque).
"""
import sys
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from app.config import RAGConfig
from app.rag.loader import load_pdf
from app.rag.splitter import split_pages
from app.rag.vectorstore import build_index


def main(pdf_path: str, question: str) -> None:
    """Indexe le PDF puis affiche les top_k chunks avec leur page et leur score cosinus."""
    cfg = RAGConfig()

    t0 = time.perf_counter()
    chunks = split_pages(load_pdf(pdf_path), cfg)
    store = build_index(chunks, cfg)
    print(f"{len(chunks)} chunks indexés en {time.perf_counter() - t0:.1f} s "
          f"(modèle : {cfg.embedding_model})")

    print(f"\nQuestion : {question}")
    for rank, (doc, score) in enumerate(store.similarity_search_with_score(question, k=cfg.top_k), 1):
        extrait = doc.page_content[:200].replace("\n", " ")
        print(f"\n#{rank} | page {doc.metadata['page']} | score {score:.3f}\n   {extrait}")


if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2])
