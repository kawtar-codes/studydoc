"""Étape 8b : résultats de l'expérience 3 (dev) ou du test final (aucun appel au LLM).

Les notes viennent UNIQUEMENT des .xlsx ; _answers.csv donne le reste.
Usage : python evaluation/analyze_generation.py generation_exp3_20261203-195844
Sorties : <prefix>_summary.csv (une ligne par finaliste), <prefix>_graded.csv (détail)
"""
import argparse
from pathlib import Path

import pandas as pd

RESULTS_DIR = Path(__file__).resolve().parent / "results"
RETRIEVAL_FILE = RESULTS_DIR / "retrieval_exp2_20261203-183054_questions.csv"
GRADES = {"correcte", "partielle", "fausse"}
DEFAULT_CONFIG = "e5-base__800__80"   # gagne si tout est à égalité (règle 5)


def load_graded(prefix: str) -> pd.DataFrame:
    """Réunit réponses, notes et rangs de recherche. Refuse des notes incomplètes."""
    base = str(RESULTS_DIR / prefix)
    answers = pd.read_csv(f"{base}_answers.csv", keep_default_na=False)
    mapping = pd.read_csv(f"{base}_correspondance.csv")
    notes = []
    for name in ("a_noter", "hors_sujet"):
        sheet = pd.read_excel(f"{base}_{name}.xlsx", sheet_name="notes")
        expected = mapping[mapping["fichier"] == name]
        if set(sheet["numero"]) != set(expected["numero"]) or not set(sheet["note"]) <= GRADES:
            raise SystemExit(f"{name} : lignes ou notes manquantes ou inconnues.")
        notes.append(expected.merge(sheet[["numero", "note"]], on="numero"))
    df = answers.merge(pd.concat(notes)[["id", "config", "note"]], on=["id", "config"], how="left")
    # Le test final a son propre fichier de recherche ; dev utilise celui de l'expérience 2.
    own_file = Path(f"{base}_retrieval_questions.csv")
    ranks = pd.read_csv(own_file if own_file.exists() else RETRIEVAL_FILE)[["id", "config", "page_rank", "passage_rank"]]
    df = df.merge(ranks, on=["id", "config"], how="left")
    df["failure_cause"] = df.apply(failure_cause, axis=1)
    return df


def is_true(values: pd.Series) -> pd.Series:
    """Booléens relus depuis un CSV (« True », « False » ou vide)."""
    return values.astype(str) == "True"


def failure_cause(r: pd.Series) -> str:
    """Cause d'un échec : threshold, retrieval, generation ("" si réussi)."""
    if r["type"] == "answerable":
        if r["note"] == "correcte":
            return ""
        if str(r["refused_threshold"]) == "True":
            return "threshold"
        # Le PASSAGE attendu est-il dans les extraits ? (La bonne page ne suffit pas :
        # l'extrait peut être un autre morceau de cette page.)
        return "generation" if r["passage_rank"] <= r["top_k"] else "retrieval"
    # Hors sujet : échec si rien n'a refusé et que la relecture dit « fausse ».
    refused = "True" in (str(r["refused_threshold"]), str(r["refused_llm"]))
    return "generation" if not refused and r["note"] == "fausse" else ""


def summarize(d: pd.DataFrame) -> dict:
    """Les métriques d'un finaliste."""
    ans, oos = d[d["type"] == "answerable"], d[d["type"] == "out_of_scope"]
    thr_a, thr_o = is_true(ans["refused_threshold"]), is_true(oos["refused_threshold"])
    llm_a, llm_o = is_true(ans["refused_llm"]), is_true(oos["refused_llm"])
    reread_ok = oos["note"] == "correcte"   # phrase ajoutée, mais rien d'inventé
    cited = ans[is_true(ans["has_citation"]) & ~llm_a]
    wrong = ~(thr_o | llm_o)
    return {
        "correctes": (ans["note"] == "correcte").sum(),
        "partielles": (ans["note"] == "partielle").sum(),
        "fausses": (ans["note"] == "fausse").sum(),
        "refus_abusifs": (thr_a | llm_a).sum(),
        "refus_abusifs_seuil": thr_a.sum(),
        "hs_refuses_llm": llm_o.sum(),
        "hs_refuses_systeme": (thr_o | llm_o).sum(),
        "hs_ok_apres_relecture": (thr_o | llm_o | reread_ok).sum(),
        # Deux lectures possibles de « hors sujet non refusé » : les deux sont calculées.
        "erreurs_refus_auto": (thr_a | llm_a).sum() + wrong.sum(),
        "erreurs_refus_relecture": (thr_a | llm_a).sum() + (wrong & ~reread_ok).sum(),
        "reponses_avec_citation": len(cited),
        "citations_dans_contexte": is_true(cited["citations_in_context"]).sum(),
        "citations_correctes": is_true(cited["citations_correct"]).sum(),
        "latence_moyenne": round(d["duration_s"].mean(), 2),
        # Sans les refus immédiats par le seuil, où le LLM n'est pas appelé.
        "latence_moyenne_llm": round(d.loc[d["raw_answer"] != "", "duration_s"].mean(), 2),
        "latence_max": d["duration_s"].max(),
        "echecs_90s": (d["error"] != "").sum(),
        **{f"cause_{c}": (d["failure_cause"] == c).sum() for c in ("retrieval", "generation", "threshold")},
    }


def decide(a: dict, b: dict, refusal_key: str) -> tuple[str, str]:
    """Règle du point 5 de PLAN_EXP3.md : renvoie (configuration, critère décisif)."""
    if bool(a["echecs_90s"]) != bool(b["echecs_90s"]):
        return (b if a["echecs_90s"] else a)["config"], "1. faisabilité"
    if a["echecs_90s"]:
        raise SystemExit("Les deux finalistes dépassent 90 s : relance prévue par la règle.")
    if abs(a["correctes"] - b["correctes"]) > 1:
        return max(a, b, key=lambda s: s["correctes"])["config"], "2. réponses correctes"
    if abs(a[refusal_key] - b[refusal_key]) > 1:
        return min(a, b, key=lambda s: s[refusal_key])["config"], "3. erreurs de refus"
    fast, slow = sorted((a, b), key=lambda s: s["latence_moyenne"])
    # Écart mesuré par rapport à la plus lente (lecture la plus prudente).
    if (slow["latence_moyenne"] - fast["latence_moyenne"]) / slow["latence_moyenne"] > 0.10:
        return fast["config"], "4. latence"
    return DEFAULT_CONFIG, "5. valeur actuelle"


def main() -> None:
    """Calcule, affiche et sauvegarde les résultats."""
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("prefix")
    args = parser.parse_args()
    df = load_graded(args.prefix)
    summaries = [{"config": c, **summarize(d)} for c, d in df.groupby("config")]
    table = pd.DataFrame(summaries)
    table.to_csv(RESULTS_DIR / f"{args.prefix}_summary.csv", index=False, encoding="utf-8")
    df.to_csv(RESULTS_DIR / f"{args.prefix}_graded.csv", index=False, encoding="utf-8")
    print(table.set_index("config").T.to_string())
    if len(summaries) == 2:   # test final : une seule configuration, rien à départager
        for key in ("erreurs_refus_auto", "erreurs_refus_relecture"):
            print(key, "->", decide(*summaries, key))
    failed = df[df["failure_cause"] != ""]
    print(failed[["config", "id", "note", "failure_cause", "page_rank", "passage_rank",
                  "refused_llm"]].to_string(index=False))


if __name__ == "__main__":
    main()
