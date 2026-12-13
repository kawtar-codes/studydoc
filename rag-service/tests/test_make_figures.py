"""Vérifie que toutes les figures se créent à partir des CSV (sans LLM)."""
import matplotlib

matplotlib.use("Agg")

from evaluation.make_figures import FIGURE_FUNCTIONS, save_all  # noqa: E402


def test_toutes_les_figures_sont_creees(tmp_path):
    save_all(tmp_path)
    assert {p.stem for p in tmp_path.glob("*.png")} == set(FIGURE_FUNCTIONS)
    assert all(p.stat().st_size > 5000 for p in tmp_path.glob("*.png"))
