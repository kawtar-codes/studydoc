"""Essai manuel du seuil de refus : pour chaque question, RÉPOND ou REFUS + pages trouvées vs attendue.

Usage : python scripts/try_phase3.py [chemin/vers/reglement.pdf]
"""
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from app.config import RAGConfig
from app.rag.loader import load_pdf
from app.rag.retriever import retrieve
from app.rag.splitter import split_pages
from app.rag.vectorstore import build_index

# (question, page attendue) ; None = hors sujet -> on attend un REFUS
QUESTIONS = [
    ("J'ai combien de temps pour justifier une absence ?", 2),
    ("Un retard de 20 minutes compte comme quoi ?", 2),
    ("Quelle est la note maximale après un rattrapage ?", 3),
    ("Combien de fois peut-on redoubler en cycle ingénieur ?", 3),
    ("Combien de livres puis-je emprunter ?", 4),
    ("Combien de temps dure la soutenance du PFE ?", 4),
    ("Que risque-t-on si on utilise ChatGPT sans le citer dans un rapport ?", 5),
    ("Quel est le prix du ticket du restaurant universitaire ?", None),
]


def main(pdf_path: str) -> None:
    """Indexe le PDF en mémoire puis affiche la décision et les pages pour chaque question."""
    cfg = RAGConfig()
    store = build_index(split_pages(load_pdf(pdf_path), cfg), cfg)
    print(f"Seuil = {cfg.score_threshold} | top_k = {cfg.top_k}\n")

    for question, expected in QUESTIONS:
        res = retrieve(store, question, cfg)
        decision = "REFUS " if res.refused else "RÉPOND"
        pages = [c.page for c in res.chunks]

        if expected is None:
            attendu = "hors sujet"
            ok = res.refused                      # il fallait refuser
        else:
            attendu = f"page {expected}"
            # OK si on répond ET que la page attendue est dans le top-k
            ok = not res.refused and expected in pages

        print(f"[{'OK ' if ok else 'KO '}] {decision} | meilleur score {res.chunks[0].score:.3f} "
              f"| pages trouvées {pages} | attendu : {attendu}")
        print(f"       {question}")


if __name__ == "__main__":
    main(sys.argv[1] if len(sys.argv) > 1 else "evaluation/dataset/pdfs/reglement.pdf")
