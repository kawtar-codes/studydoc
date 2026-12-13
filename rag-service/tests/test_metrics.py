"""Tests des métriques de recherche (evaluation/metrics.py) et des fonctions pures
du script d'évaluation (grille, cache, statut du passage). Aucun modèle n'est chargé.
"""
from types import SimpleNamespace

import pytest

from evaluation.metrics import (
    compare_ranks,
    first_page_rank,
    first_passage_rank,
    mrr,
    normalize_text,
    recall_at_k,
    truncated_char_offset,
)
from evaluation.run_retrieval_eval import (
    EvalConfig,
    build_grid,
    cache_key,
    passage_status,
)

# ---------------------------------------------------------------- normalisation


def test_normalize_text():
    assert normalize_text("  Délai de\n48   HEURES ") == "délai de 48 heures"
    assert normalize_text("l’information") == "l'information"


# ---------------------------------------------------------------- rangs


@pytest.mark.parametrize("retrieved, expected, rank", [
    ([2, 3, 4], [2], 1),
    ([4, 3, 2], [2], 3),
    ([4, 3, 2], [3, 4], 1),      # plusieurs pages attendues : la première trouvée compte
    ([5, 5, 1], [2], None),      # jamais trouvée
    ([], [2], None),
])
def test_first_page_rank(retrieved, expected, rank):
    assert first_page_rank(retrieved, expected) == rank


def test_first_passage_rank():
    chunks = ["Article 7. Les retards...", "Toute absence doit être justifiée dans un délai\nde 48 heures."]
    assert first_passage_rank(chunks, "dans un délai de 48 heures") == 2   # malgré le retour à la ligne
    assert first_passage_rank(chunks, "DÉLAI DE 48 HEURES") == 2           # insensible à la casse


def test_first_passage_rank_passage_coupe():
    # Le passage est coupé entre deux chunks : aucun ne le contient en entier.
    chunks = ["... dans un délai", "de 48 heures ..."]
    assert first_passage_rank(chunks, "dans un délai de 48 heures") is None
    assert first_passage_rank(chunks, "") is None


# ---------------------------------------------------------------- Recall@K et MRR


def test_recall_at_k():
    ranks = [1, 2, None, 4]
    assert recall_at_k(ranks, 1) == 0.25
    assert recall_at_k(ranks, 3) == 0.5
    assert recall_at_k(ranks, 4) == 0.75
    assert recall_at_k([], 4) == 0.0


def test_mrr():
    assert mrr([1, 2, None, 4]) == pytest.approx((1 + 0.5 + 0 + 0.25) / 4)
    assert mrr([]) == 0.0


# ---------------------------------------------------------------- comparaison par paires


def test_compare_ranks():
    a = [1, 3, None, 2, None]
    b = [2, 3, 1, None, None]
    # q1 : A meilleur ; q2 : égalité ; q3 : B meilleur ; q4 : A meilleur ; q5 : égalité (2 non trouvés)
    assert compare_ranks(a, b) == (2, 1, 2)


def test_compare_ranks_longueurs_differentes():
    with pytest.raises(ValueError):
        compare_ranks([1], [1, 2])


# ---------------------------------------------------------------- troncature


def test_truncated_char_offset():
    offsets = [(0, 3), (4, 8), (9, 12), (13, 20)]   # 4 tokens de texte
    assert truncated_char_offset(offsets, 4) is None   # tout tient
    assert truncated_char_offset(offsets, 2) == 8      # le modèle lit jusqu'au caractère 8


def chunk(text):
    """Faux chunk : seul page_content est utilisé par passage_status."""
    return SimpleNamespace(page_content=text)


def test_passage_status():
    text = "Introduction du chapitre. Toute absence doit être justifiée dans un délai\nde 48 heures."
    passage = "dans un délai de 48 heures"
    end = text.index("heures") + len("heures")
    assert passage_status(passage, [chunk(text)], [{"cut_char": None}]) == "visible"
    assert passage_status(passage, [chunk(text)], [{"cut_char": end}]) == "visible"
    assert passage_status(passage, [chunk(text)], [{"cut_char": 30}]) == "tronque"
    # Visible si AU MOINS un chunk le contient avant la limite (chevauchement).
    assert passage_status(passage, [chunk(text), chunk(passage)],
                          [{"cut_char": 30}, {"cut_char": None}]) == "visible"
    assert passage_status(passage, [chunk("... dans un délai"), chunk("de 48 heures")],
                          [{"cut_char": None}, {"cut_char": None}]) == "coupe"


# ---------------------------------------------------------------- grille et cache

GRID = {
    "models": {"minilm": "sentence-transformers/paraphrase-multilingual-MiniLM-L12-v2",
               "e5-base": "intfloat/multilingual-e5-base"},
    "experiments": {
        1: {"models": ["minilm", "e5-base"], "chunk_sizes": [800], "overlap_pct": [10]},
        2: {"models": ["A_CHOISIR"], "chunk_sizes": [400, 800], "overlap_pct": [0, 20]},
        3: {"models": ["inconnu"], "chunk_sizes": [800], "overlap_pct": [10]},
    },
}


def test_build_grid():
    configs = build_grid(GRID, 1)
    assert [c.label for c in configs] == ["minilm__800__80", "e5-base__800__80"]
    cfg = configs[1].rag_config(top_k=5)
    assert (cfg.embedding_model, cfg.chunk_size, cfg.chunk_overlap, cfg.top_k) == (
        "intfloat/multilingual-e5-base", 800, 80, 5)


def test_build_grid_refuse_modele_a_choisir():
    with pytest.raises(ValueError, match="A_CHOISIR"):
        build_grid(GRID, 2)


@pytest.mark.parametrize("experiment", [3, 9])
def test_build_grid_erreurs(experiment):
    with pytest.raises(ValueError):
        build_grid(GRID, experiment)


def test_overlap_en_caracteres_et_cache_key():
    ec = EvalConfig(2, "bge-m3", "BAAI/bge-m3", 400, 20)
    assert ec.chunk_overlap == 80
    assert EvalConfig(2, "bge-m3", "BAAI/bge-m3", 1200, 10).chunk_overlap == 120
    # Pas de "/" ni de "." : le nom passe la validation des documentId de vectorstore.py.
    assert cache_key("cours_bdd", ec) == "cours_bdd__bge-m3__400__80"
