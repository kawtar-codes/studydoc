"""Évaluation finale, UNE SEULE FOIS, sur le split test (étape 8b).

La configuration est celle du journal (experiments_log.md, « Configuration retenue »).
Le script n'affiche ni réponse ni métrique : la notation se fait d'abord.

Usage : python evaluation/run_final_test.py --dry-run   # essai, questions dev
        python evaluation/run_final_test.py             # le vrai test, une seule fois
"""
import argparse
import csv
import sys
from dataclasses import replace
from datetime import datetime
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

import pandas as pd  # noqa: E402
import yaml  # noqa: E402

from app.rag.llm import is_ollama_available  # noqa: E402
from evaluation.make_grading_xlsx import csv_to_xlsx  # noqa: E402
from evaluation.run_generation_eval import ask_one, warm_up, write_grading_files  # noqa: E402
from evaluation.run_retrieval_eval import (  # noqa: E402
    GRID_FILE, RESULTS_DIR, EvalConfig, evaluate_config, git_version, load_dev_questions, summarize,
)

TOP_K_RETRIEVAL = 5   # comme sur dev : Recall@5 calculable


def final_config(grid: dict):
    """La configuration retenue, avec le seuil ACTIF (le système tel qu'utilisé)."""
    gen = grid["generation"]
    ec = EvalConfig(3, "e5-base", grid["models"]["e5-base"], 400, 0)
    cfg = replace(ec.rag_config(4), score_threshold=0.80, llm_model="qwen2.5:3b",
                  llm_temperature=0.0, llm_seed=42, citation_mode="source")
    return ec, cfg, {**gen, "score_threshold": cfg.score_threshold}


def main() -> None:
    """Recherche puis génération, et fichiers de notation."""
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--dry-run", action="store_true", help="essai sur dev (1 question par document)")
    args = parser.parse_args()

    if not args.dry_run and list(RESULTS_DIR.glob("final_test_*")):
        raise SystemExit("Le test final a déjà été lancé : il ne doit l'être qu'une fois.")
    grid = yaml.safe_load(GRID_FILE.read_text(encoding="utf-8"))
    ec, cfg, gen = final_config(grid)
    if not is_ollama_available(cfg):
        raise SystemExit("Ollama ne répond pas, ou le modèle n'est pas installé.")
    questions = load_dev_questions("dev", 1) if args.dry_run else load_dev_questions("test", None)
    out_dir = RESULTS_DIR / "trials" if args.dry_run else RESULTS_DIR
    prefix = out_dir / f"{'dryrun' if args.dry_run else 'final_test'}_{datetime.now():%Y%m%d-%H%M%S}"
    version = git_version()
    # Préchauffage avant tout fichier de résultat : si Ollama est en panne, rien n'est consommé.
    # Seuil désactivé ici, sinon la question peut être refusée sans charger le LLM.
    warm_up([(questions[0], ec, replace(cfg, score_threshold=-1.0))])

    # 1. Recherche (sans LLM).
    rows, info = evaluate_config(ec, questions, TOP_K_RETRIEVAL, rebuild=False)
    pd.DataFrame(rows).assign(git_commit=version).to_csv(
        f"{prefix}_retrieval_questions.csv", index=False, encoding="utf-8")
    summary = summarize(ec, rows, info, grid["k_values"], grid["main_k"], grid["max_index_time_s"])
    pd.DataFrame([summary]).assign(git_commit=version).to_csv(
        f"{prefix}_retrieval_summary.csv", index=False, encoding="utf-8")

    # 2. Génération. Pas de faits-clés pour test : le verdict automatique reste vide.
    facts = {q["id"]: [] for q in questions}
    answers = []
    with open(f"{prefix}_answers.csv", "w", newline="", encoding="utf-8") as f:
        writer = None
        for i, q in enumerate(questions, start=1):
            row = {**ask_one(q, ec, cfg, gen, facts), "verdict_auto": "", "git_commit": version}
            if writer is None:
                writer = csv.DictWriter(f, fieldnames=list(row))
                writer.writeheader()
            writer.writerow(row)
            f.flush()
            answers.append(row)
            print(f"  {i}/{len(questions)}", flush=True)

    # 3. Fichiers de notation (CSV puis Excel).
    write_grading_files(answers, prefix)
    for name in ("a_noter", "hors_sujet"):
        print(csv_to_xlsx(Path(f"{prefix}_{name}.csv")).name)
    print(f"Pannes ou dépassements : {sum(bool(r['error']) for r in answers)}/{len(answers)}")


if __name__ == "__main__":
    main()
