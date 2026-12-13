"""Tests de l'évaluation de la génération. Le LLM n'est jamais appelé."""
import json

import pandas as pd
import pytest
import yaml

from app.exceptions import LLMUnavailableError
from app.rag.pipeline import AnswerResult
from app.rag.retriever import RetrievalResult, RetrievedChunk
from evaluation import run_generation_eval as gen_eval
from evaluation.metrics import citations_correct, citations_in_context, contains_fact, propose_verdict
from evaluation.run_retrieval_eval import GRID_FILE, load_dev_questions

GRID = yaml.safe_load(GRID_FILE.read_text(encoding="utf-8"))
GEN = GRID["generation"]
CHUNKS = [RetrievedChunk(text="t", page=2, chunk_id=0, score=0.79)]
QUESTION = {"id": "q1", "documentId": "doc", "question": "?", "reference_answer": "48 heures",
            "type": "answerable", "category": "c", "seen_during_dev": False, "expected_pages": [2]}
FACTS = {"q1": [["48 heures"]]}


@pytest.mark.parametrize("answer, variants, expected", [
    ("Le délai est de 48\nheures.", ["48 heures"], True),
    ("Le total est 15.", ["5"], False),
    ("Le total est 2,5.", ["5"], False),
    ("Le total est 5,2.", ["5"], False),
    ("Le total est 5.", ["5"], True),
    ("Voir [Page 5] et [Source 5].", ["5"], False),
    ("Il y a **1 200** clients", ["1 200"], True),
    ("Comme `cree_le`.", ["_le"], True),
    ("Une _lettre", ["_le"], False),
])
def test_contains_fact(answer, variants, expected):
    assert contains_fact(answer, variants) is expected


@pytest.mark.parametrize("answer", ["45 minutes", "15 jours", "en 2025", "2,5 points"])
def test_un_nombre_dans_un_autre_ne_valide_pas_5(answer):
    assert contains_fact(answer, ["5"]) is False


@pytest.mark.parametrize("question_id, answer, expected", [
    ("reg_02", "Oui, vous pouvez entrer.", "fausse"),
    ("reg_02", "Oui, cela compte comme une absence.", "correcte"),
    ("reg_04", "Voir l'article 12.", "fausse"),
    ("reg_04", "Le maximum est 112/200.", "fausse"),
    ("reg_04", "La note est plafonnée à 12/20.", "correcte"),
    ("reg_06", "Pour 15 jours, voir l'article 5.", "fausse"),
    ("reg_06", "Au plus 45 ouvrages.", "fausse"),
    ("reg_06", "Au plus 5 ouvrages.", "correcte"),
    ("bdd_01", "Une absence non justifiée est notée 0.", "fausse"),
    ("bdd_01", "La note vient des trois autres quiz.", "correcte"),
    ("bdd_03", "Une absence non justifiée est notée 0.", "fausse"),
    ("bdd_03", "La fiche est autorisée uniquement au CC.", "correcte"),
    ("bdd_07", "Il y a 45 véhicules.", "fausse"),
    ("bdd_07", "En 2025, il y a 5 véhicules.", "correcte"),
    ("bdd_10", "Voir la page 12.", "fausse"),
    ("bdd_10", "Au plus 112 livraisons.", "fausse"),
    ("bdd_10", "Au plus 12 livraisons.", "correcte"),
])
def test_key_facts_cas_ambigus(question_id, answer, expected):
    facts = json.loads(gen_eval.KEY_FACTS_FILE.read_text(encoding="utf-8"))
    assert propose_verdict(answer, facts[question_id]) == expected


def test_propose_verdict():
    facts = [["380 ms"], ["4 ms"]]
    assert propose_verdict("de 380 ms à 4 ms", facts) == "correcte"
    assert propose_verdict("380 ms", facts) == "partielle"
    assert propose_verdict("", facts) == "fausse"


def test_citations():
    assert citations_in_context(False, [], []) is None
    assert citations_in_context(True, [], [8]) is False
    assert citations_in_context(True, [], []) is True
    assert citations_correct(None, [], [2]) is None
    assert citations_correct(True, [2], [2, 3]) is True
    assert citations_correct(True, [2, 4], [2, 3]) is False
    assert citations_correct(False, [2], [2]) is False


def test_key_facts_couvrent_exactement_les_repondables_dev():
    facts = json.loads(gen_eval.KEY_FACTS_FILE.read_text(encoding="utf-8"))
    ids = {q["id"] for q in load_dev_questions("dev", None) if q["type"] == "answerable"}
    assert set(facts) == ids


def test_key_facts_acceptent_la_reponse_de_reference():
    facts = json.loads(gen_eval.KEY_FACTS_FILE.read_text(encoding="utf-8"))
    for q in load_dev_questions("dev", None):
        if q["id"] in facts:
            assert propose_verdict(q["reference_answer"], facts[q["id"]]) == "correcte", q["id"]


def test_finalistes_et_ordre_alterne():
    configs = gen_eval.finalist_configs(GRID)
    assert [ec.label for ec, _ in configs] == ["e5-base__400__0", "e5-base__800__80"]
    assert all(cfg.score_threshold == -1.0 and cfg.top_k == 4 for _, cfg in configs)
    order = gen_eval.run_order([{"id": "a"}, {"id": "b"}], configs)
    assert [(q["id"], ec.chunk_size) for q, ec, _ in order] == [
        ("a", 400), ("a", 800), ("b", 800), ("b", 400)]


def test_ask_one_applique_le_seuil_apres(monkeypatch):
    result = AnswerResult("48 heures [Page 2]", False, [], 10, has_citation=True,
                          cited_pages=[2], retrieved=CHUNKS)
    monkeypatch.setattr(gen_eval, "answer_question", lambda *a: result)
    ec, cfg = gen_eval.finalist_configs(GRID)[0]
    row = gen_eval.ask_one(QUESTION, ec, cfg, GEN, FACTS)
    assert row["refused_threshold"] and not row["refused_llm"]
    assert row["citations_correct"] and row["verdict_auto"] == "correcte" and row["error"] == ""


def test_ask_one_compte_les_pannes_et_les_lenteurs(monkeypatch):
    def fail(*args):
        raise LLMUnavailableError("panne")
    ec, cfg = gen_eval.finalist_configs(GRID)[0]
    monkeypatch.setattr(gen_eval, "answer_question", fail)
    monkeypatch.setattr(gen_eval, "load_index", lambda *a: None)
    monkeypatch.setattr(gen_eval, "retrieve", lambda *a: RetrievalResult(CHUNKS, False))
    row = gen_eval.ask_one(QUESTION, ec, cfg, GEN, FACTS)
    assert row["error"] == "panne" and row["retrieved_pages"] == "2" and row["verdict_auto"] == "fausse"

    monkeypatch.setattr(gen_eval, "answer_question", lambda *a: AnswerResult("x", False, [], 1, retrieved=CHUNKS))
    row = gen_eval.ask_one(QUESTION, ec, cfg, {**GEN, "max_answer_s": -1}, FACTS)
    assert "limite" in row["error"]


def test_fichiers_de_notation_a_l_aveugle(tmp_path):
    base = {"id": "q", "question": "?", "reference_answer": "r", "answer": "a",
            "verdict_auto": "correcte", "error": "", "refused_llm": False}
    rows = [{**base, "type": "answerable", "config": c} for c in ("A", "B")]
    rows += [{**base, "type": "out_of_scope", "config": "A"},
             {**base, "type": "out_of_scope", "config": "B", "refused_llm": True}]
    gen_eval.write_grading_files(rows, tmp_path / "x")
    graded = pd.read_csv(tmp_path / "x_a_noter.csv", sep=";")
    assert len(graded) == 2
    # Ni configuration ni verdict automatique : rien qui puisse influencer la note.
    columns = ["numero", "question", "reference", "reponse", "note"]
    assert list(graded.columns) == columns and graded["note"].isna().all()
    assert list(pd.read_csv(tmp_path / "x_hors_sujet.csv", sep=";").columns) == columns
    assert len(pd.read_csv(tmp_path / "x_hors_sujet.csv", sep=";")) == 1
    assert len(pd.read_csv(tmp_path / "x_correspondance.csv")) == 3
