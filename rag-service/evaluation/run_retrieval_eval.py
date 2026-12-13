"""Évaluation de la RECHERCHE seule (sans LLM) sur le split dev : expériences 1 et 2.

Pour chaque configuration de la grille (evaluation/experiments.yaml) :
  1. indexe chaque document avec le pipeline du service (index mis en cache) ;
  2. mesure la troncature des chunks par le modèle d'embedding ;
  3. pose chaque question dev et note le rang de la bonne page / du bon passage ;
  4. calcule Recall@K, MRR, et compare les configurations deux à deux.

Aucune logique RAG n'est réécrite ici : on appelle app/rag/ avec une RAGConfig
différente par configuration (c'est la raison d'être de RAGConfig).

Usage (depuis la racine du projet, Ollama peut être arrêté) :
    python evaluation/run_retrieval_eval.py --experiment 1
    python evaluation/run_retrieval_eval.py --experiment 1 --limit 3   # essai rapide
    python evaluation/run_retrieval_eval.py --experiment 1 --rebuild   # ignore le cache

Sorties (evaluation/results/, horodatées) :
    retrieval_exp<N>_<date>_summary.csv    une ligne par configuration
    retrieval_exp<N>_<date>_questions.csv  une ligne par question x configuration
    retrieval_exp<N>_<date>_pairs.csv      comparaison des configurations deux à deux
"""
import argparse
import hashlib
import itertools
import json
import re
import subprocess
import sys
import time
from dataclasses import dataclass
from datetime import datetime
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

import pandas as pd  # noqa: E402
import yaml  # noqa: E402

from app.config import RAGConfig  # noqa: E402
from app.rag import pipeline  # noqa: E402
from app.rag.embeddings import get_embeddings, is_e5_model  # noqa: E402
from app.rag.loader import load_pdf  # noqa: E402
from app.rag.retriever import retrieve  # noqa: E402
from app.rag.splitter import split_pages  # noqa: E402
from app.rag.vectorstore import delete_index, index_exists, index_path, load_index  # noqa: E402
from evaluation.metrics import (  # noqa: E402
    compare_ranks,
    first_page_rank,
    first_passage_rank,
    mrr,
    normalize_text,
    recall_at_k,
    truncated_char_offset,
)

EVAL_DIR = ROOT / "evaluation"
GRID_FILE = EVAL_DIR / "experiments.yaml"
QUESTIONS_FILE = EVAL_DIR / "dataset" / "questions.json"
PDF_DIR = EVAL_DIR / "dataset" / "pdfs"
RESULTS_DIR = EVAL_DIR / "results"
EVAL_INDEX_DIR = EVAL_DIR / "eval_indexes"
STATS_FILE = "eval_stats.json"   # stocké dans le dossier de chaque index en cache
PLACEHOLDER_MODEL = "A_CHOISIR"


# ---------------------------------------------------------------- grille

@dataclass(frozen=True)
class EvalConfig:
    """Une configuration testée : modèle + découpage."""

    experiment: int
    model_name: str      # nom court (minilm, e5-base, bge-m3)
    model_id: str        # identifiant Hugging Face
    chunk_size: int
    overlap_pct: int

    @property
    def chunk_overlap(self) -> int:
        """Chevauchement en caractères (la grille le donne en % de la taille)."""
        return round(self.chunk_size * self.overlap_pct / 100)

    @property
    def label(self) -> str:
        """Nom lisible et utilisable comme nom de dossier, ex. minilm__800__80."""
        return f"{self.model_name}__{self.chunk_size}__{self.chunk_overlap}"

    def rag_config(self, top_k: int) -> RAGConfig:
        """La RAGConfig du pipeline correspondant à cette configuration."""
        return RAGConfig(
            embedding_model=self.model_id,
            chunk_size=self.chunk_size,
            chunk_overlap=self.chunk_overlap,
            top_k=top_k,
            index_dir=str(EVAL_INDEX_DIR),
        )


def build_grid(grid: dict, experiment: int) -> list[EvalConfig]:
    """Transforme la section `experiments.<n>` du YAML en liste de configurations.

    Refuse l'expérience si un modèle vaut encore A_CHOISIR : le modèle de
    l'expérience 2 doit être choisi par un humain, à partir des chiffres.
    """
    exp = grid["experiments"].get(experiment)
    if exp is None:
        raise ValueError(f"Expérience {experiment} absente de {GRID_FILE.name}.")
    configs = []
    for name in exp["models"]:
        if name == PLACEHOLDER_MODEL:
            raise ValueError(f"Expérience {experiment} : choisir le modèle dans {GRID_FILE.name} "
                             "(il vaut encore A_CHOISIR) avant de la lancer.")
        if name not in grid["models"]:
            raise ValueError(f"Modèle inconnu '{name}' (voir la section models).")
        for size, pct in itertools.product(exp["chunk_sizes"], exp["overlap_pct"]):
            configs.append(EvalConfig(experiment, name, grid["models"][name], size, pct))
    return configs


def cache_key(doc_id: str, ec: EvalConfig) -> str:
    """Nom du dossier de l'index en cache : <doc>__<modele>__<size>__<overlap>."""
    return f"{doc_id}__{ec.label}"


# ---------------------------------------------------------------- index (cache)

def file_sha256(path: Path) -> str:
    """Empreinte du PDF : si le fichier change, l'index en cache est périmé."""
    return hashlib.sha256(path.read_bytes()).hexdigest()


def get_index(doc_id: str, ec: EvalConfig, cfg: RAGConfig, rebuild: bool):
    """Renvoie (index FAISS, statistiques d'indexation), en réutilisant le cache si valide."""
    pdf = PDF_DIR / f"{doc_id}.pdf"
    key = cache_key(doc_id, ec)
    stats_path = index_path(key, cfg) / STATS_FILE
    sha = file_sha256(pdf)

    if not rebuild and index_exists(key, cfg) and stats_path.exists():
        stats = json.loads(stats_path.read_text(encoding="utf-8"))
        if stats["pdf_sha256"] == sha:
            return load_index(key, cfg), stats
        print(f"    {key} : le PDF a changé, reconstruction de l'index")

    if index_exists(key, cfg):
        delete_index(key, cfg)
    # On charge le modèle AVANT de chronométrer : le temps mesuré est celui du
    # calcul des embeddings (ce que paie chaque nouvel upload), pas celui du
    # chargement du modèle (payé une seule fois au démarrage du service).
    get_embeddings(ec.model_id)
    result = pipeline.index_document(str(pdf), key, cfg)
    stats = {"nb_pages": result.nb_pages, "nb_chunks": result.nb_chunks,
             "index_time_s": round(result.duration_ms / 1000, 2), "pdf_sha256": sha}
    stats_path.write_text(json.dumps(stats, indent=2), encoding="utf-8")
    return load_index(key, cfg), stats


# ---------------------------------------------------------------- troncature

def chunk_token_info(chunks, ec: EvalConfig) -> tuple[list[dict], int]:
    """Pour chaque chunk : nombre de tokens et position où le modèle cesse de lire.

    Renvoie (infos par chunk, max_seq_length du modèle).

    Un modèle d'embedding ne lit que `max_seq_length` tokens : la suite du chunk
    est ignorée SANS erreur. On le mesure avec le tokenizer du modèle, en
    ajoutant le préfixe e5 ("passage: ") qui consomme lui aussi des tokens.
    """
    # _client = l'objet SentenceTransformer interne de HuggingFaceEmbeddings
    # (attribut privé de LangChain, utilisé ici uniquement pour la mesure).
    model = get_embeddings(ec.model_id)._client
    tokenizer, max_len = model.tokenizer, model.max_seq_length
    prefix = "passage: " if is_e5_model(ec.model_id) else ""
    n_special = tokenizer.num_special_tokens_to_add()   # ex. <s> et </s>

    infos = []
    for chunk in chunks:
        enc = tokenizer(prefix + chunk.page_content, add_special_tokens=False,
                        return_offsets_mapping=True, verbose=False)
        n_tokens = len(enc["input_ids"]) + n_special
        cut = truncated_char_offset(enc["offset_mapping"], max_len - n_special)
        infos.append({
            "n_tokens": n_tokens,
            "truncated": cut is not None,
            # Position dans le texte du chunk (sans le préfixe) à partir de
            # laquelle le modèle ne lit plus rien ; None = chunk lu en entier.
            "cut_char": None if cut is None else max(cut - len(prefix), 0),
        })
    return infos, max_len


def passage_status(passage: str, chunks, token_infos) -> str:
    """Le passage attendu est-il vu par le modèle dans au moins un chunk de l'index ?

    "visible" : un chunk contient le passage entier, avant la limite de tokens ;
    "tronque" : les chunks qui le contiennent le coupent par la limite de tokens ;
    "coupe"   : aucun chunk ne contient le passage entier (limite de chunk).
    """
    # Retrouve le passage dans le texte brut malgré les retours à la ligne :
    # chaque espace du passage peut correspondre à n'importe quels blancs.
    words = normalize_text(passage).split()
    pattern = re.compile(r"\s+".join(map(re.escape, words)), re.IGNORECASE)
    found = False
    for chunk, info in zip(chunks, token_infos):
        match = pattern.search(chunk.page_content.replace("’", "'"))
        if match:
            found = True
            if info["cut_char"] is None or match.end() <= info["cut_char"]:
                return "visible"
    return "tronque" if found else "coupe"


# ---------------------------------------------------------------- évaluation

def load_dev_questions(split: str, limit: int | None) -> list[dict]:
    """Questions du split demandé ; avec --limit, les N premières de chaque document."""
    questions = json.loads(QUESTIONS_FILE.read_text(encoding="utf-8"))
    selected = [q for q in questions if q["split"] == split]
    if limit:
        per_doc: dict[str, int] = {}
        kept = []
        for q in selected:
            per_doc[q["documentId"]] = per_doc.get(q["documentId"], 0) + 1
            if per_doc[q["documentId"]] <= limit:
                kept.append(q)
        selected = kept
    return selected


def evaluate_config(ec: EvalConfig, questions: list[dict], top_k: int, rebuild: bool):
    """Évalue une configuration : renvoie (lignes par question, infos d'indexation)."""
    cfg = ec.rag_config(top_k)
    rows, index_info = [], {}
    for doc_id in sorted({q["documentId"] for q in questions}):
        store, stats = get_index(doc_id, ec, cfg, rebuild)
        # Les chunks sont redécoupés (rapide et déterministe : mêmes chunks que
        # dans l'index) pour mesurer la troncature sur TOUS les chunks.
        chunks = split_pages(load_pdf(str(PDF_DIR / f"{doc_id}.pdf")), cfg)
        token_infos, max_len = chunk_token_info(chunks, ec)
        index_info[doc_id] = {**stats, "max_seq_length": max_len,
                              "mean_tokens": sum(i["n_tokens"] for i in token_infos) / len(token_infos),
                              "pct_truncated": sum(i["truncated"] for i in token_infos) / len(token_infos)}

        for q in (q for q in questions if q["documentId"] == doc_id):
            start = time.perf_counter()
            result = retrieve(store, q["question"], cfg)
            query_ms = (time.perf_counter() - start) * 1000
            pages = [c.page for c in result.chunks]
            answerable = q["type"] == "answerable"
            rows.append({
                "config": ec.label, "experiment": ec.experiment, "model": ec.model_name,
                "chunk_size": ec.chunk_size, "chunk_overlap": ec.chunk_overlap,
                "id": q["id"], "documentId": doc_id, "type": q["type"],
                "category": q["category"], "seen_during_dev": q["seen_during_dev"],
                "expected_pages": ";".join(map(str, q["expected_pages"])),
                "retrieved_pages": ";".join(map(str, pages)),
                "retrieved_chunk_ids": ";".join(str(c.chunk_id) for c in result.chunks),
                "scores": ";".join(f"{c.score:.4f}" for c in result.chunks),
                "best_score": round(result.chunks[0].score, 4) if result.chunks else None,
                "page_rank": first_page_rank(pages, q["expected_pages"]) if answerable else None,
                "passage_rank": (first_passage_rank([c.text for c in result.chunks], q["expected_passage"])
                                 if answerable else None),
                "passage_status": passage_status(q["expected_passage"], chunks, token_infos)
                                  if answerable else None,
                "query_ms": round(query_ms, 1),
            })
    return rows, index_info


def summarize(ec: EvalConfig, rows: list[dict], index_info: dict, k_values, main_k, max_index_time_s) -> dict:
    """Une ligne du résumé : config, coût, troncature, métriques globales et détaillées."""
    def ranks(subset, field):
        return [None if pd.isna(r[field]) else int(r[field]) for r in subset]

    ans = [r for r in rows if r["type"] == "answerable"]
    oos = [r for r in rows if r["type"] == "out_of_scope"]
    total_chunks = sum(i["nb_chunks"] for i in index_info.values())
    out = {
        "config": ec.label, "experiment": ec.experiment, "model": ec.model_name,
        "model_id": ec.model_id, "chunk_size": ec.chunk_size, "chunk_overlap": ec.chunk_overlap,
        "n_answerable": len(ans), "n_out_of_scope": len(oos),
        "nb_chunks": total_chunks,
        "index_time_s": round(sum(i["index_time_s"] for i in index_info.values()), 2),
        # Faisabilité : on juge chaque document séparément (un upload = un document).
        "max_doc_index_time_s": max(i["index_time_s"] for i in index_info.values()),
        "max_s_per_page": round(max(i["index_time_s"] / i["nb_pages"] for i in index_info.values()), 2),
        "feasible": all(i["index_time_s"] <= max_index_time_s for i in index_info.values()),
        "max_seq_length": next(iter(index_info.values()))["max_seq_length"],
        # moyennes pondérées par le nombre de chunks de chaque document
        "mean_tokens_per_chunk": round(sum(i["mean_tokens"] * i["nb_chunks"]
                                           for i in index_info.values()) / total_chunks, 1),
        "pct_chunks_truncated": round(100 * sum(i["pct_truncated"] * i["nb_chunks"]
                                                for i in index_info.values()) / total_chunks, 1),
        "mean_query_ms": round(sum(r["query_ms"] for r in rows) / len(rows), 1),
    }
    page_r, passage_r = ranks(ans, "page_rank"), ranks(ans, "passage_rank")
    for k in k_values:
        out[f"recall_page@{k}"] = round(recall_at_k(page_r, k), 3)
    for k in k_values:
        out[f"recall_passage@{k}"] = round(recall_at_k(passage_r, k), 3)
    out["mrr_page"] = round(mrr(page_r), 3)
    out["passages_tronques"] = sum(r["passage_status"] == "tronque" for r in ans)
    out["passages_coupes"] = sum(r["passage_status"] == "coupe" for r in ans)

    # Scores du meilleur chunk : premier aperçu de la marge pour le seuil (exp. 3).
    out["best_score_answerable_mean"] = round(sum(r["best_score"] for r in ans) / len(ans), 3) if ans else None
    out["best_score_answerable_min"] = min((r["best_score"] for r in ans), default=None)
    out["best_score_oos_mean"] = round(sum(r["best_score"] for r in oos) / len(oos), 3) if oos else None
    out["best_score_oos_max"] = max((r["best_score"] for r in oos), default=None)

    # Détail par document et par catégorie (au k du service).
    for field in ("documentId", "category"):
        for value in sorted({r[field] for r in ans}):
            sub = [r for r in ans if r[field] == value]
            out[f"{value}_recall_page@{main_k}"] = round(recall_at_k(ranks(sub, "page_rank"), main_k), 3)
            out[f"{value}_recall_passage@{main_k}"] = round(recall_at_k(ranks(sub, "passage_rank"), main_k), 3)
            out[f"{value}_mrr_page"] = round(mrr(ranks(sub, "page_rank")), 3)
            out[f"{value}_n"] = len(sub)
    for doc_id, info in index_info.items():
        out[f"{doc_id}_nb_chunks"] = info["nb_chunks"]
        out[f"{doc_id}_index_time_s"] = info["index_time_s"]
    return out


def pairwise(questions_df: pd.DataFrame) -> pd.DataFrame:
    """Compare les configurations deux à deux sur les rangs de page (questions répondables)."""
    ans = questions_df[questions_df["type"] == "answerable"]
    labels = list(dict.fromkeys(ans["config"]))   # ordre de la grille
    by_config = {c: ans[ans["config"] == c].set_index("id")["page_rank"] for c in labels}
    rows = []
    for a, b in itertools.combinations(labels, 2):
        ids = by_config[a].index
        ra = [None if pd.isna(v) else int(v) for v in by_config[a].loc[ids]]
        rb = [None if pd.isna(v) else int(v) for v in by_config[b].loc[ids]]
        a_better, b_better, ties = compare_ranks(ra, rb)
        rows.append({"config_a": a, "config_b": b, "a_meilleur": a_better,
                     "b_meilleur": b_better, "egalite": ties})
    return pd.DataFrame(rows)


def git_version() -> str:
    """Commit courant (+ '-modifie' si des fichiers ne sont pas commités) : traçabilité."""
    try:
        commit = subprocess.run(["git", "rev-parse", "--short", "HEAD"], capture_output=True,
                                text=True, cwd=ROOT, check=True).stdout.strip()
        dirty = subprocess.run(["git", "status", "--porcelain"], capture_output=True,
                               text=True, cwd=ROOT).stdout.strip()
        return commit + ("-modifie" if dirty else "")
    except (OSError, subprocess.CalledProcessError):
        return "inconnu"


def main() -> None:
    """Lance une expérience complète et écrit les trois CSV."""
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--experiment", type=int, required=True, choices=[1, 2])
    parser.add_argument("--limit", type=int, help="N premières questions dev de chaque document")
    parser.add_argument("--rebuild", action="store_true", help="reconstruit les index en cache")
    args = parser.parse_args()

    grid = yaml.safe_load(GRID_FILE.read_text(encoding="utf-8"))
    configs = build_grid(grid, args.experiment)
    if grid["split"] != "dev":
        raise SystemExit("Ce script n'évalue que le split dev.")
    questions = load_dev_questions(grid["split"], args.limit)
    top_k = max(grid["k_values"])
    print(f"Expérience {args.experiment} : {len(configs)} configuration(s), "
          f"{len(questions)} questions {grid['split']}"
          + (f" (essai --limit {args.limit})" if args.limit else ""))

    all_rows, summaries = [], []
    for ec in configs:
        print(f"\n== {ec.label}")
        start = time.perf_counter()
        rows, index_info = evaluate_config(ec, questions, top_k, args.rebuild)
        summary = summarize(ec, rows, index_info, grid["k_values"], grid["main_k"],
                            grid["max_index_time_s"])
        print(f"   {summary['nb_chunks']} chunks, indexation {summary['index_time_s']} s, "
              f"{summary['pct_chunks_truncated']} % de chunks tronqués "
              f"(max {summary['max_seq_length']} tokens) — {time.perf_counter() - start:.0f} s au total")
        all_rows += rows
        summaries.append(summary)

    version = git_version()
    summary_df = pd.DataFrame(summaries).assign(git_commit=version, limit=args.limit)
    questions_df = pd.DataFrame(all_rows).assign(git_commit=version)
    pairs_df = pairwise(questions_df)

    stamp = datetime.now().strftime("%Y%m%d-%H%M%S")
    prefix = f"retrieval_exp{args.experiment}_{stamp}" + (f"_limit{args.limit}" if args.limit else "")
    RESULTS_DIR.mkdir(parents=True, exist_ok=True)
    for name, df in (("summary", summary_df), ("questions", questions_df), ("pairs", pairs_df)):
        df.to_csv(RESULTS_DIR / f"{prefix}_{name}.csv", index=False, encoding="utf-8")

    k = grid["main_k"]
    cols = ["config", "nb_chunks", "max_doc_index_time_s", "max_s_per_page", "feasible",
            "pct_chunks_truncated", "recall_page@1",
            f"recall_page@{k}", "recall_page@5", f"recall_passage@{k}", "mrr_page",
            "best_score_answerable_min", "best_score_oos_max"]
    print("\nRésumé (questions répondables) :")
    print(summary_df[cols].to_string(index=False))
    print("\nComparaison par paires (rang de la page, questions répondables) :")
    print(pairs_df.to_string(index=False) if not pairs_df.empty else "  (une seule configuration)")
    print(f"\nCSV écrits dans {RESULTS_DIR.relative_to(ROOT)} : {prefix}_*.csv")


if __name__ == "__main__":
    main()
