"""Crée les graphiques des résultats, à partir des CSV existants (aucun appel au LLM).

Usage : python evaluation/make_figures.py     (écrit dans evaluation/results/figures/)
Le notebook analysis.ipynb appelle les mêmes fonctions.

Lisible en noir et blanc : chaque série a un motif et chaque valeur est écrite.
"""
from pathlib import Path

import matplotlib.pyplot as plt
import pandas as pd

RESULTS = Path(__file__).resolve().parent / "results"
FIGURES = RESULTS / "figures"
EXP1 = "retrieval_exp1_20261203-142356"
EXP2 = "retrieval_exp2_20261203-183054"
EXP3 = "generation_exp3_20261203-195844"
TEST = "final_test_20261203-204339"
THRESHOLD = 0.80
MAX_INDEX_S = 120          # limite d'Express, par document
COURSE_PAGES = 21          # cours_bdd.pdf, le document le plus long

COLORS = ["#257de0", "#f47230", "#00b894"]
HATCHES = ["", "///", "xxx"]
MODEL_NAMES = {"minilm": "MiniLM-L12", "e5-base": "e5-base", "bge-m3": "bge-m3"}
CONFIG_NAMES = {"e5-base__400__0": "400/0", "e5-base__800__80": "800/80"}
plt.rcParams.update({"axes.spines.top": False, "axes.spines.right": False, "hatch.linewidth": 0.6,
                     "axes.axisbelow": True, "axes.titlesize": 11, "font.size": 9.5})


def read(name: str) -> pd.DataFrame:
    """Lit un CSV du dossier des résultats."""
    return pd.read_csv(RESULTS / f"{name}.csv")


def fr(value: float, digits: int = 2) -> str:
    """Nombre avec une virgule décimale."""
    # + 1e-9 : 31,25 devient 31,3 comme dans le journal (Python donnerait 31,2).
    return f"{value + 1e-9:.{digits}f}".replace(".", ",")


def grouped_bars(ax, groups: list[str], series: dict, labels: dict) -> None:
    """Barres groupées : `series` = valeurs par nom, `labels` = texte au-dessus des barres."""
    width = 0.8 / len(series)
    for i, (name, values) in enumerate(series.items()):
        x = [g + (i - (len(series) - 1) / 2) * width for g in range(len(groups))]
        ax.bar(x, values, width * 0.94, label=name, color=COLORS[i], hatch=HATCHES[i],
               edgecolor="#191919", linewidth=0.6)
        for xi, v, text in zip(x, values, labels[name]):
            ax.annotate(text, (xi, v), xytext=(0, 2), textcoords="offset points",
                        ha="center", va="bottom", fontsize=8.5)
    ax.set_xticks(range(len(groups)), groups)
    ax.grid(axis="y", color="#e7e7e7")


def fig_exp1_metrics():
    """Expérience 1 : Recall et MRR des trois modèles."""
    d = read(f"{EXP1}_summary").set_index("model").loc[list(MODEL_NAMES)]
    n = int(d["n_answerable"].iloc[0])
    cols = {"recall_page@1": "Recall@1\n(page)", "recall_page@4": "Recall@4\n(page)",
            "recall_passage@1": "Recall@1\n(passage)", "recall_passage@4": "Recall@4\n(passage)",
            "mrr_page": "MRR\n(page)"}
    series = {MODEL_NAMES[m]: d.loc[m, list(cols)].tolist() for m in MODEL_NAMES}
    # Un Recall est un nombre de questions ; le MRR est une moyenne, sans effectif.
    labels = {name: [f"{round(v * n)}/{n}" if c != "mrr_page" else fr(v) for c, v in zip(cols, values)]
              for name, values in series.items()}
    fig, ax = plt.subplots(figsize=(10, 4.6))
    grouped_bars(ax, list(cols.values()), series, labels)
    ax.set(ylim=(0, 1.15), ylabel="Valeur (0 à 1)",
           title=f"Expérience 1 : qualité de la recherche selon le modèle (dev, {n} questions répondables)")
    ax.legend(ncols=3, loc="upper center", bbox_to_anchor=(0.5, -0.16), frameon=False)
    return fig


def fig_exp1_cost():
    """Expérience 1 : troncature et temps d'indexation par page."""
    d = read(f"{EXP1}_summary").set_index("model").loc[list(MODEL_NAMES)]
    names = list(MODEL_NAMES.values())
    fig, (a, b) = plt.subplots(1, 2, figsize=(10, 4.2))
    per_page = d["cours_bdd_index_time_s"] / COURSE_PAGES
    truncated = [f"{fr(p, 1)} %\n({round(p * c / 100)}/{c} chunks)"
                 for p, c in zip(d["pct_chunks_truncated"], d["nb_chunks"])]
    times = [f"{fr(p, 1)} s/page\n({fr(t, 0)} s au total)" for p, t in zip(per_page, d["cours_bdd_index_time_s"])]
    for ax, values, texts in ((a, d["pct_chunks_truncated"], truncated), (b, per_page, times)):
        for i, (v, text) in enumerate(zip(values, texts)):
            ax.bar(i, v, 0.55, color=COLORS[i], hatch=HATCHES[i], edgecolor="#191919", linewidth=0.6)
            ax.annotate(text, (i, v), xytext=(0, 3), textcoords="offset points", ha="center", va="bottom")
        ax.set_xticks(range(3), names)
        ax.grid(axis="y", color="#e7e7e7")
    a.set(ylim=(0, 115), ylabel="Chunks tronqués (%)", title="Expérience 1 : chunks lus en partie seulement")
    limit = MAX_INDEX_S / COURSE_PAGES
    b.axhline(limit, color="#191919", linestyle="--", linewidth=1.2)
    b.text(-0.32, limit + 0.15, f"limite : {MAX_INDEX_S} s pour {COURSE_PAGES} pages = {fr(limit, 1)} s/page", fontsize=8.5)
    b.set(ylim=(0, 11), ylabel="Secondes par page", title=f"Expérience 1 : indexation du cours ({COURSE_PAGES} pages)")
    fig.tight_layout()
    return fig


def fig_exp2_heatmaps():
    """Expérience 2 : MRR et Recall@4 par passage selon taille et overlap."""
    d = read(f"{EXP2}_summary")
    d["pct"] = (100 * d["chunk_overlap"] / d["chunk_size"]).round().astype(int)
    n = int(d["n_answerable"].iloc[0])
    fig, axes = plt.subplots(1, 2, figsize=(10, 4))
    for ax, col, title in ((axes[0], "mrr_page", f"MRR par page ({n} questions)"),
                           (axes[1], "recall_passage@4", "Recall@4 par passage")):
        t = d.pivot(index="chunk_size", columns="pct", values=col)
        image = ax.imshow(t.values, cmap="Blues", vmin=t.values.min() - 0.05, vmax=t.values.max() + 0.05, aspect="auto")
        cut = image.norm.vmin + 0.65 * (image.norm.vmax - image.norm.vmin)   # texte blanc sur fond foncé
        for i in range(t.shape[0]):
            for j in range(t.shape[1]):
                v = t.values[i, j]
                text = fr(v, 3) if col == "mrr_page" else f"{round(v * n)}/{n}\n({fr(v, 2)})"
                ax.text(j, i, text, ha="center", va="center", color="white" if v > cut else "#191919")
        ax.set_xticks(range(3), [f"{p} %" for p in t.columns])
        ax.set_yticks(range(3), t.index)
        ax.spines[:].set_visible(False)
        ax.set(xlabel="Overlap (% de la taille)", ylabel="Taille des chunks (caractères)", title=title)
    fig.suptitle("Expérience 2 : effet du découpage avec e5-base (dev)", fontsize=12)
    fig.tight_layout()
    return fig


def fig_scores():
    """Meilleurs scores e5 (400/0) : répondables contre hors sujet, avec le seuil."""
    d = read(f"{EXP2}_questions")
    d = d[d["config"] == "e5-base__400__0"]
    groups = [("Répondables", d[d["type"] == "answerable"], "o"),
              ("Hors sujet proches", d[d["category"] == "hors_sujet_proche"], "s"),
              ("Hors sujet lointains", d[d["category"] == "hors_sujet_lointain"], "^")]
    fig, ax = plt.subplots(figsize=(10, 3.8))
    names = []
    for i, (name, g, marker) in enumerate(groups):
        scores = g["best_score"].sort_values().tolist()
        # Petit décalage vertical régulier, pour que les points ne se cachent pas.
        y = [i + 0.14 * ((k % 3) - 1) for k in range(len(scores))]
        ax.scatter(scores, y, marker=marker, s=60, color=COLORS[i], edgecolor="#191919", linewidth=0.8, zorder=3)
        names.append(f"{name}\n(n = {len(scores)}, refusés par\nle seuil : {sum(s < THRESHOLD for s in scores)}/{len(scores)})")
    ax.axvline(THRESHOLD, color="#191919", linestyle="--", linewidth=1.2)
    ax.text(THRESHOLD - 0.002, 2.62, "seuil = 0,80", ha="right", fontsize=9)
    ax.set_yticks(range(3), names)
    ax.set_xticks([x / 100 for x in range(72, 91, 2)], [fr(x / 100) for x in range(72, 91, 2)])
    ax.set(ylim=(-0.5, 2.9), xlabel="Meilleur score de la question (cosinus)",
           title="Meilleurs scores avec e5-base, découpage 400/0 (dev)")
    ax.grid(axis="x", color="#e7e7e7")
    fig.tight_layout()
    return fig


def fig_exp3_quality():
    """Expérience 3 : qualité des réponses de 400/0 et 800/80."""
    d = read(f"{EXP3}_summary").set_index("config")
    cols = {"correctes": ("Correctes", 18), "partielles": ("Partielles", 18), "fausses": ("Fausses", 18),
            "refus_abusifs": ("Refus à tort\n(inclus dans fausses)", 18),
            "hs_refuses_systeme": ("Hors sujet\nrefusés", 7)}
    series, labels = {}, {}
    for config, name in CONFIG_NAMES.items():
        counts = [int(d.loc[config, c]) for c in cols]
        series[name] = [100 * c / n for c, (_, n) in zip(counts, cols.values())]
        labels[name] = [f"{c}/{n}" for c, (_, n) in zip(counts, cols.values())]
    fig, ax = plt.subplots(figsize=(10, 4.4))
    grouped_bars(ax, [label for label, _ in cols.values()], series, labels)
    ax.set(ylim=(0, 105), ylabel="Part des questions (%)",
           title="Expérience 3 : réponses selon le découpage (dev, notées par un LLM)")
    ax.legend(ncols=2, loc="upper left", frameon=False)
    return fig


def fig_exp3_latency():
    """Expérience 3 : durée moyenne et maximale."""
    d = read(f"{EXP3}_summary").set_index("config")
    n = len(read(f"{EXP3}_answers")) // 2
    series = {name: d.loc[c, ["latence_moyenne", "latence_max"]].tolist() for c, name in CONFIG_NAMES.items()}
    labels = {name: [f"{fr(v, 1)} s" for v in values] for name, values in series.items()}
    fig, ax = plt.subplots(figsize=(7, 4))
    grouped_bars(ax, ["Durée moyenne", "Durée maximale"], series, labels)
    ax.set(ylim=(0, 52), ylabel="Secondes", title=f"Expérience 3 : durée des réponses (dev, {n} réponses par découpage)")
    ax.legend(ncols=2, loc="upper left", frameon=False)
    return fig


def fig_causes():
    """Causes des échecs (répondables et hors sujet)."""
    dev, test = read(f"{EXP3}_graded"), read(f"{TEST}_graded")
    sets = {"dev 400/0": dev[dev["config"] == "e5-base__400__0"],
            "dev 800/80": dev[dev["config"] == "e5-base__800__80"], "test 400/0": test}
    causes = ["retrieval", "generation", "threshold"]
    series, labels, groups = {}, {}, []
    counts = {name: g["failure_cause"].value_counts() for name, g in sets.items()}
    groups = [f"{name}\n({int(c.sum())} échecs / {len(sets[name])} questions)" for name, c in counts.items()]
    for cause, title in zip(causes, ["Recherche", "Génération", "Seuil"]):
        series[title] = [int(c.get(cause, 0)) for c in counts.values()]
        labels[title] = [f"{v}/{int(c.sum())}" for v, c in zip(series[title], counts.values())]
    fig, ax = plt.subplots(figsize=(9, 4.4))
    grouped_bars(ax, groups, series, labels)
    ax.set(ylim=(0, 8), ylabel="Nombre d'échecs",
           title="Causes des échecs (critère automatique : passage attendu dans les 4 extraits)")
    ax.legend(ncols=3, loc="upper right", frameon=False)
    return fig


def fig_test_summary():
    """Résumé du test final."""
    s, r = read(f"{TEST}_summary").iloc[0], read(f"{TEST}_retrieval_summary").iloc[0]
    n, n_oos = int(r["n_answerable"]), int(r["n_out_of_scope"])
    rows = [("Bonne page dans les 4 extraits", round(r["recall_page@4"] * n), n),
            ("Passage exact dans les 4 extraits", round(r["recall_passage@4"] * n), n),
            ("Réponses correctes", int(s["correctes"]), n),
            ("Réponses partielles", int(s["partielles"]), n),
            ("Réponses fausses", int(s["fausses"]), n),
            ("Refus à tort", int(s["refus_abusifs"]), n),
            ("Hors sujet refusés", int(s["hs_refuses_systeme"]), n_oos),
            ("Citations correctes", int(s["citations_correctes"]), int(s["reponses_avec_citation"]))]
    fig, ax = plt.subplots(figsize=(9, 4.4))
    for i, (_, count, total) in enumerate(rows):
        ax.barh(i, 100 * count / total, 0.6, color=COLORS[0], edgecolor="#191919", linewidth=0.6)
        ax.annotate(f"{count}/{total}", (100 * count / total, i), xytext=(4, 0),
                    textcoords="offset points", va="center")
    ax.set_yticks(range(len(rows)), [label for label, _, _ in rows])
    ax.invert_yaxis()
    ax.grid(axis="x", color="#e7e7e7")
    ax.set(xlim=(0, 112), xlabel="Part (%)",
           title=f"Test final : e5-base 400/0 ({n} répondables, {n_oos} hors sujet, une seule exécution)")
    fig.tight_layout()
    return fig


FIGURE_FUNCTIONS = {
    "exp1_recherche": fig_exp1_metrics, "exp1_cout": fig_exp1_cost, "exp2_decoupage": fig_exp2_heatmaps,
    "scores_e5_seuil": fig_scores, "exp3_qualite": fig_exp3_quality, "exp3_latence": fig_exp3_latency,
    "causes_echecs": fig_causes, "test_final": fig_test_summary,
}


def save_all(out_dir: Path = FIGURES) -> None:
    """Crée toutes les figures en PNG."""
    out_dir.mkdir(parents=True, exist_ok=True)
    for name, function in FIGURE_FUNCTIONS.items():
        fig = function()
        fig.savefig(out_dir / f"{name}.png", dpi=150, bbox_inches="tight", facecolor="white")
        plt.close(fig)
        print(f"{name}.png")


if __name__ == "__main__":
    import matplotlib
    matplotlib.use("Agg")   # pas de fenêtre : on écrit seulement des fichiers
    save_all()
