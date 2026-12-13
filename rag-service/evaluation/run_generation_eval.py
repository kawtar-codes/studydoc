"""Évaluation de la GÉNÉRATION (avec le LLM) sur le split dev : expérience 3, étape 8a.

Le plan, fixé avant toute réponse, est dans evaluation/PLAN_EXP3.md.
Le script produit les réponses et le fichier de notation. Il n'affiche AUCUNE
réponse : la notation doit se faire sans savoir quelle configuration a répondu.

Usage (depuis la racine, Ollama lancé, applications lourdes fermées) :
    python evaluation/run_generation_eval.py --limit 1   # essai : 2 questions
    python evaluation/run_generation_eval.py             # 25 questions x 2 = 50 réponses

Sorties (evaluation/results/, ou results/trials/ avec --limit) :
    generation_exp3_<date>_answers.csv         tout (NE PAS OUVRIR avant d'avoir noté)
    generation_exp3_<date>_a_noter.csv         à remplir : correcte / partielle / fausse
    generation_exp3_<date>_hors_sujet.csv      hors sujet non refusés par le LLM, à relire
    generation_exp3_<date>_correspondance.csv  numéro -> configuration (NE PAS OUVRIR non plus)
"""
import argparse
import csv
import json
import random
import sys
import time
from dataclasses import replace
from datetime import datetime
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

import pandas as pd  # noqa: E402
import yaml  # noqa: E402

from app.config import RAGConfig  # noqa: E402
from app.exceptions import LLMUnavailableError  # noqa: E402
from app.rag.llm import is_ollama_available  # noqa: E402
from app.rag.pipeline import answer_question  # noqa: E402
from app.rag.prompt import REFUSAL_MESSAGE  # noqa: E402
from app.rag.retriever import retrieve  # noqa: E402
from app.rag.vectorstore import load_index  # noqa: E402
from evaluation.metrics import citations_correct, citations_in_context, propose_verdict  # noqa: E402
from evaluation.run_retrieval_eval import (  # noqa: E402
    GRID_FILE, RESULTS_DIR, EvalConfig, cache_key, get_index, git_version, load_dev_questions,
)

KEY_FACTS_FILE = ROOT / "evaluation" / "dataset" / "key_facts.json"
# Un cosinus ne descend jamais sous -1 : avec ce seuil, le LLM est toujours appelé.
NO_THRESHOLD = -1.0
SHUFFLE_SEED = 42
GRADING_COLUMNS = ["numero", "question", "reference", "reponse", "note"]


def finalist_configs(grid: dict) -> list[tuple[EvalConfig, RAGConfig]]:
    """Les finalistes, avec leur RAGConfig (seuil désactivé)."""
    gen = grid["generation"]
    configs = []
    for f in gen["finalists"]:
        ec = EvalConfig(3, gen["model"], grid["models"][gen["model"]], f["chunk_size"], f["overlap_pct"])
        configs.append((ec, replace(ec.rag_config(gen["top_k"]), score_threshold=NO_THRESHOLD)))
    return configs


def run_order(questions: list[dict], configs: list) -> list[tuple]:
    """Ordre des appels : la configuration qui commence change à chaque question.

    Pourquoi : la charge du PC varie et le 2e appel profite peut-être de caches.
    Ainsi, aucune configuration n'est toujours la première.
    """
    order = []
    for i, q in enumerate(questions):
        ordered = configs if i % 2 == 0 else list(reversed(configs))
        order += [(q, ec, cfg) for ec, cfg in ordered]
    return order


def ask_one(q: dict, ec: EvalConfig, cfg: RAGConfig, gen: dict, facts: dict) -> dict:
    """Pose une question à une configuration et renvoie la ligne du CSV."""
    key = cache_key(q["documentId"], ec)
    result, error = None, ""
    start = time.perf_counter()
    try:
        result = answer_question(q["question"], key, cfg)
    except LLMUnavailableError as e:
        error = str(e)
    duration_s = time.perf_counter() - start

    # En cas de panne, le pipeline ne renvoie rien : on refait la recherche seule
    # pour garder le score et les pages.
    chunks = result.retrieved if result else retrieve(load_index(key, cfg), q["question"], cfg).chunks
    # Le timeout du client compte le silence entre deux morceaux de réponse, pas
    # la durée totale : on vérifie donc la durée totale nous-mêmes.
    if not error and duration_s > gen["max_answer_s"]:
        error = f"réponse en {duration_s:.0f} s (limite {gen['max_answer_s']} s)"

    best_score = chunks[0].score if chunks else None
    answer = result.answer if result else ""
    in_context = (citations_in_context(result.has_citation, result.invalid_cited_pages,
                                       result.invalid_cited_sources) if result else None)
    return {
        "config": ec.label, "id": q["id"], "documentId": q["documentId"], "type": q["type"],
        "category": q["category"], "seen_during_dev": q["seen_during_dev"], "question": q["question"],
        "reference_answer": q["reference_answer"], "answer": answer,
        "raw_answer": result.raw_answer if result else "",
        "duration_s": round(duration_s, 2), "best_score": best_score,
        "threshold": gen["score_threshold"],
        "refused_threshold": best_score is None or best_score < gen["score_threshold"],
        "refused_llm": bool(result and result.refused and result.refusal_reason != "threshold"),
        "partial_refusal": bool(result and result.partial_refusal),
        "expected_pages": ";".join(map(str, q["expected_pages"])),
        "retrieved_pages": ";".join(str(c.page) for c in chunks),
        "cited_pages": ";".join(map(str, result.cited_pages)) if result else "",
        "has_citation": bool(result and result.has_citation),
        "citations_in_context": in_context,
        "citations_correct": (citations_correct(in_context, result.cited_pages, q["expected_pages"])
                              if result and q["type"] == "answerable" else None),
        "verdict_auto": (propose_verdict(answer, facts[q["id"]]) if q["type"] == "answerable" else ""),
        "error": error,
        "llm_model": cfg.llm_model, "temperature": cfg.llm_temperature, "seed": cfg.llm_seed,
        "top_k": cfg.top_k, "citation_mode": cfg.citation_mode,
    }


def warm_up(order: list[tuple]) -> None:
    """Charge l'embedding et le LLM avant de mesurer (question sans rapport avec le jeu).

    Le premier essai peut dépasser 90 s (chargement du modèle) : on en tente deux.
    """
    q, ec, cfg = order[0]
    for attempt in (1, 2):
        try:
            answer_question("De quoi parle ce document ?", cache_key(q["documentId"], ec), cfg)
            return
        except LLMUnavailableError as e:
            print(f"  préchauffage {attempt}/2 : {e}")
    raise SystemExit("Le LLM ne répond pas : évaluation annulée.")


def write_grading_files(rows: list[dict], prefix: Path) -> None:
    """Écrit les fichiers à noter, mélangés et sans nom de configuration."""
    rng = random.Random(SHUFFLE_SEED)
    groups = {
        "a_noter": [r for r in rows if r["type"] == "answerable"],
        "hors_sujet": [r for r in rows if r["type"] == "out_of_scope"
                       and not r["refused_llm"] and not r["error"]
                       and r["answer"] != REFUSAL_MESSAGE],   # refus par le seuil (test final)
    }
    mapping = []
    for name, group in groups.items():
        rng.shuffle(group)
        lines = []
        for n, r in enumerate(group, start=1):
            mapping.append({"fichier": name, "numero": n, "id": r["id"], "config": r["config"]})
            # Pas de verdict automatique ici : le voir influencerait la note
            # (biais d'ancrage). Il reste dans _answers.csv.
            lines.append({"numero": n, "question": r["question"], "reference": r["reference_answer"],
                          "reponse": r["answer"], "note": ""})
        # ";" et utf-8-sig : le fichier s'ouvre correctement dans Excel en français.
        pd.DataFrame(lines, columns=GRADING_COLUMNS).to_csv(
            f"{prefix}_{name}.csv", index=False, sep=";", encoding="utf-8-sig")
    pd.DataFrame(mapping).to_csv(f"{prefix}_correspondance.csv", index=False, encoding="utf-8")


def main() -> None:
    """Lance les réponses, en sauvegardant chaque ligne dès qu'elle est prête."""
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--limit", type=int, help="N premières questions dev de chaque document")
    args = parser.parse_args()

    grid = yaml.safe_load(GRID_FILE.read_text(encoding="utf-8"))
    if grid["split"] != "dev":
        raise SystemExit("Cette étape n'évalue que le split dev.")
    gen, configs = grid["generation"], finalist_configs(grid)
    questions = load_dev_questions("dev", args.limit)
    facts = json.loads(KEY_FACTS_FILE.read_text(encoding="utf-8"))
    missing = [q["id"] for q in questions if q["type"] == "answerable" and q["id"] not in facts]
    if missing:
        raise SystemExit(f"Faits-clés manquants : {missing}")
    if not is_ollama_available(configs[0][1]):
        raise SystemExit("Ollama ne répond pas, ou le modèle n'est pas installé.")

    # Vérifie que chaque index est en cache et correspond au PDF (sinon reconstruit).
    for ec, cfg in configs:
        for doc_id in sorted({q["documentId"] for q in questions}):
            get_index(doc_id, ec, cfg, rebuild=False)

    order = run_order(questions, configs)
    version = git_version()
    out_dir = RESULTS_DIR / "trials" if args.limit else RESULTS_DIR
    out_dir.mkdir(parents=True, exist_ok=True)
    stamp = datetime.now().strftime("%Y%m%d-%H%M%S")
    prefix = out_dir / (f"generation_exp3_{stamp}" + (f"_limit{args.limit}" if args.limit else ""))

    print(f"{len(order)} réponses à produire. Préchauffage...")
    warm_up(order)
    rows = []
    with open(f"{prefix}_answers.csv", "w", newline="", encoding="utf-8") as f:
        writer = None
        for i, (q, ec, cfg) in enumerate(order, start=1):
            row = {**ask_one(q, ec, cfg, gen, facts), "git_commit": version}
            if writer is None:
                writer = csv.DictWriter(f, fieldnames=list(row))
                writer.writeheader()
            writer.writerow(row)
            f.flush()   # une coupure ne fait pas perdre les réponses déjà calculées
            rows.append(row)
            print(f"  {i}/{len(order)} {q['id']} {row['duration_s']:.1f} s"
                  + (f"  ERREUR : {row['error']}" if row["error"] else ""))

    write_grading_files(rows, prefix)
    print(f"\nFichiers écrits : {prefix.relative_to(ROOT)}_*.csv")
    print(f"Échecs (panne ou trop lent) : {sum(bool(r['error']) for r in rows)}/{len(rows)}")


if __name__ == "__main__":
    main()
