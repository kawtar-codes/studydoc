"""Essai manuel du chargement et du découpage : charge un vrai PDF et affiche pages + chunks.

Usage : python scripts/try_phase1.py chemin/vers/document.pdf
"""
import sys
from pathlib import Path

# Permet de lancer le script depuis la racine du repo sans installer le paquet.
sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from app.config import RAGConfig
from app.rag.loader import load_pdf
from app.rag.splitter import split_pages


def main(pdf_path: str) -> None:
    """Affiche le nombre de pages/chunks et les premiers chunks pour vérification."""
    cfg = RAGConfig()
    pages = load_pdf(pdf_path)
    chunks = split_pages(pages, cfg)

    print(f"Pages avec texte : {len(pages)}")
    print(f"Chunks (size={cfg.chunk_size}, overlap={cfg.chunk_overlap}) : {len(chunks)}")
    for c in chunks[:3]:
        print(f"\n--- chunk {c.metadata['chunk_id']} | page {c.metadata['page']} "
              f"| {len(c.page_content)} caractères ---")
        print(c.page_content[:300])


if __name__ == "__main__":
    main(sys.argv[1])
