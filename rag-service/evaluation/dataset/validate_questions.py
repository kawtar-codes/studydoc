"""Vérifie le jeu d'évaluation questions.json AVANT de s'en servir.

Pourquoi : une erreur dans le jeu de données (mauvaise page attendue, passage
mal recopié) fausserait toutes les métriques de l'évaluation sans qu'on s'en
rende compte. On vérifie donc tout ce qui peut l'être automatiquement, en
relisant les PDF avec le MÊME loader que le pipeline (même numérotation des
pages, à partir de 1).

Usage (depuis la racine du projet) :
    python evaluation/dataset/validate_questions.py           # contrôles + statistiques
    python evaluation/dataset/validate_questions.py --table   # + tableau récapitulatif (Markdown)

Code de sortie : 0 si tout est valide, 1 s'il y a au moins une erreur.
"""
import json
import sys
from collections import Counter
from pathlib import Path

# Permet de lancer le script directement (python evaluation/dataset/...) :
# on ajoute la racine du projet au chemin de recherche des modules.
ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT))

from app.rag.loader import load_pdf  # noqa: E402
from app.rag.prompt import REFUSAL_MESSAGE  # noqa: E402
# Même normalisation que les métriques : un passage est comparé de la même façon partout.
from evaluation.metrics import normalize_text as normalize  # noqa: E402

DATASET_DIR = Path(__file__).resolve().parent
QUESTIONS_FILE = DATASET_DIR / "questions.json"
PDF_DIR = DATASET_DIR / "pdfs"

REQUIRED_FIELDS = ["id", "documentId", "question", "reference_answer", "expected_pages",
                   "expected_passage", "type", "category", "split", "source", "seen_during_dev"]
ANSWERABLE_CATEGORIES = {"fait_simple", "reformulee", "multi_pages", "numerique", "tableau"}
OUT_OF_SCOPE_CATEGORIES = {"hors_sujet_proche", "hors_sujet_lointain"}
SPLITS = {"dev", "test"}
MAX_TABLEAU = 4

# Pages qui ne doivent JAMAIS être attendues : le sommaire ne contient que des
# titres, pas la réponse. Une question qui "trouve" le sommaire n'a rien trouvé.
EXCLUDED_PAGES = {"cours_bdd": {2, 3}}


def load_documents(doc_ids: set[str]) -> dict[str, dict[int, str]]:
    """Charge le texte normalisé de chaque page : {documentId: {page: texte}}."""
    docs = {}
    for doc_id in sorted(doc_ids):
        path = PDF_DIR / f"{doc_id}.pdf"
        if path.exists():
            docs[doc_id] = {p.metadata["page"]: normalize(p.page_content) for p in load_pdf(str(path))}
    return docs


def check_question(q: dict, docs: dict, errors: list[str]) -> None:
    """Ajoute dans `errors` tous les problèmes trouvés pour une question."""
    qid = q.get("id", "?")

    def err(msg):
        errors.append(f"{qid} : {msg}")

    missing = [f for f in REQUIRED_FIELDS if f not in q]
    if missing:
        err(f"champs manquants {missing}")
        return
    if not q["question"].strip() or not q["reference_answer"].strip():
        err("question ou reference_answer vide")
    if q["split"] not in SPLITS:
        err(f"split inconnu '{q['split']}'")

    # Fuite de données : une question déjà utilisée pendant le développement
    # (scripts try_phase*, choix du LLM, du prompt, observations sur le seuil)
    # a influencé nos choix. Si elle était dans `test`, la mesure finale serait
    # trop optimiste : `test` ne doit contenir que des questions jamais vues.
    if not isinstance(q["seen_during_dev"], bool):
        err("seen_during_dev doit valoir true ou false")
    elif q["seen_during_dev"] and q["split"] == "test":
        err("question déjà vue pendant le développement : elle doit être dans dev, pas dans test")

    pages = docs.get(q["documentId"])
    if pages is None:
        err(f"aucun PDF evaluation/dataset/pdfs/{q['documentId']}.pdf")
        return

    if q["type"] == "answerable":
        check_answerable(q, pages, err)
    elif q["type"] == "out_of_scope":
        check_out_of_scope(q, pages, err)
    else:
        err(f"type inconnu '{q['type']}'")


def check_answerable(q: dict, pages: dict[int, str], err) -> None:
    """Contrôles d'une question répondable : pages, passage, unicité de la réponse."""
    if q["category"] not in ANSWERABLE_CATEGORIES:
        err(f"catégorie '{q['category']}' invalide pour une question répondable")
    if not q["source"].strip() or q["source"] == "—":
        err("source (section ou article) manquante")

    expected = q["expected_pages"]
    if not expected or not all(isinstance(p, int) for p in expected):
        err("expected_pages doit être une liste non vide d'entiers")
        return
    if expected != sorted(set(expected)):
        err("expected_pages doit être triée et sans doublon")
    for p in expected:
        if p not in pages:
            err(f"la page {p} n'existe pas (ou n'a pas de texte)")
    excluded = set(expected) & EXCLUDED_PAGES.get(q["documentId"], set())
    if excluded:
        err(f"pages de sommaire interdites dans expected_pages : {sorted(excluded)}")

    passage = normalize(q["expected_passage"])
    if not passage:
        err("expected_passage vide")
        return
    found_on = sorted(p for p, text in pages.items() if passage in text)
    if not set(found_on) & set(expected):
        err(f"passage introuvable sur les pages attendues {expected} (trouvé sur : {found_on or 'aucune'})")
    # Le passage ne doit pas apparaître ailleurs : sinon une page "non attendue"
    # contiendrait aussi la réponse, et la métrique la compterait comme un échec.
    elsewhere = sorted(set(found_on) - set(expected))
    if elsewhere:
        err(f"passage présent aussi sur des pages non attendues : {elsewhere}")


def check_out_of_scope(q: dict, pages: dict[int, str], err) -> None:
    """Contrôles d'une question hors sujet : rien d'attendu, mot-clé vraiment absent."""
    if q["category"] not in OUT_OF_SCOPE_CATEGORIES:
        err(f"catégorie '{q['category']}' invalide pour une question hors sujet")
    if q["expected_pages"] or q["expected_passage"]:
        err("une question hors sujet ne doit avoir ni page ni passage attendu")
    if q["reference_answer"] != REFUSAL_MESSAGE:
        err("la réponse de référence d'une question hors sujet doit être la phrase de refus exacte")

    keyword = q.get("absent_keyword", "")
    if q["category"] == "hors_sujet_proche" and not keyword:
        err("absent_keyword obligatoire pour une question hors sujet proche")
    if keyword:
        hits = sorted(p for p, text in pages.items() if normalize(keyword) in text)
        if hits:
            err(f"le mot-clé '{keyword}' est présent dans le document (pages {hits}) : "
                "la question n'est peut-être pas hors sujet")


def check_global(questions: list[dict], errors: list[str]) -> None:
    """Contrôles sur l'ensemble du jeu : identifiants uniques, quota de questions 'tableau'."""
    ids = Counter(q.get("id") for q in questions)
    for qid, n in ids.items():
        if n > 1:
            errors.append(f"{qid} : identifiant présent {n} fois")
    n_tableau = sum(q.get("category") == "tableau" for q in questions)
    if n_tableau > MAX_TABLEAU:
        errors.append(f"{n_tableau} questions 'tableau' (maximum {MAX_TABLEAU})")


def print_stats(questions: list[dict]) -> None:
    """Affiche la répartition par document, type, catégorie et split."""
    n = len(questions)
    print(f"\n{n} questions")
    for field in ("documentId", "type", "category"):
        print(f"\nPar {field} (dev / test) :")
        for value in sorted({q[field] for q in questions}):
            group = [q for q in questions if q[field] == value]
            dev = sum(q["split"] == "dev" for q in group)
            print(f"  {value:22s} {len(group):3d}   ({dev} / {len(group) - dev})")
    dev = sum(q["split"] == "dev" for q in questions)
    print(f"\nSplit : dev {dev} ({dev / n:.0%}) / test {n - dev} ({(n - dev) / n:.0%})")
    reform = sum(q["category"] == "reformulee" for q in questions)
    print(f"Questions 'reformulee' : {reform} / {n} ({reform / n:.0%})")
    seen = [q["id"] for q in questions if q["seen_during_dev"]]
    print(f"Déjà vues pendant le développement (toutes en dev) : {len(seen)} ({', '.join(seen)})")


def print_table(questions: list[dict]) -> None:
    """Affiche un tableau Markdown de toutes les questions, pour la relecture."""
    print("\n| id | question | réponse de référence | pages | catégorie | split | source | mot-clé absent |")
    print("|---|---|---|---|---|---|---|---|")
    for q in questions:
        cells = [q["id"], q["question"], q["reference_answer"],
                 ", ".join(map(str, q["expected_pages"])) or "—", q["category"], q["split"],
                 q["source"], q.get("absent_keyword", "") if q["type"] == "out_of_scope" else ""]
        print("| " + " | ".join(str(c).replace("|", "\\|") for c in cells) + " |")


def main() -> int:
    """Lance tous les contrôles ; renvoie le code de sortie (0 = valide)."""
    questions = json.loads(QUESTIONS_FILE.read_text(encoding="utf-8"))
    docs = load_documents({q.get("documentId", "") for q in questions})

    errors: list[str] = []
    check_global(questions, errors)
    for q in questions:
        check_question(q, docs, errors)

    if "--table" in sys.argv:
        print_table(questions)
    if not errors:
        print_stats(questions)
        print("\nOK : questions.json est valide.")
        return 0
    print(f"\n{len(errors)} erreur(s) :")
    for e in errors:
        print(f"  - {e}")
    return 1


if __name__ == "__main__":
    sys.exit(main())
