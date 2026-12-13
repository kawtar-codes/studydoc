"""Tests de la règle de décision et de la cause des échecs (étape 8b)."""
import pandas as pd
import pytest

from evaluation.analyze_generation import decide, failure_cause

A = {"config": "e5-base__400__0", "echecs_90s": 0, "correctes": 10, "err": 3, "latence_moyenne": 20.0}
B = {**A, "config": "e5-base__800__80"}


@pytest.mark.parametrize("change_a, change_b, winner, rule", [
    ({"echecs_90s": 1, "correctes": 18}, {}, B, "1"),
    ({"correctes": 12}, {}, A, "2"),
    ({"correctes": 11}, {"err": 1}, B, "3"),             # 1 question d'écart = égalité
    ({"correctes": 11, "err": 4}, {"latence_moyenne": 30.0}, A, "4"),
    ({"latence_moyenne": 18.5}, {}, B, "5"),              # moins de 10 %
])
def test_decide(change_a, change_b, winner, rule):
    config, reason = decide({**A, **change_a}, {**B, **change_b}, "err")
    assert config == winner["config"] and reason.startswith(rule)


@pytest.mark.parametrize("change, cause", [
    ({}, ""),
    ({"note": "fausse"}, "generation"),
    ({"note": "fausse", "passage_rank": 5}, "retrieval"),
    ({"note": "fausse", "passage_rank": float("nan")}, "retrieval"),
    ({"note": "fausse", "refused_threshold": "True"}, "threshold"),
    ({"type": "out_of_scope", "note": "fausse"}, "generation"),
    ({"type": "out_of_scope", "note": "fausse", "refused_threshold": "True"}, ""),
    ({"type": "out_of_scope", "note": "correcte"}, ""),
])
def test_failure_cause(change, cause):
    row = {"type": "answerable", "note": "correcte", "refused_threshold": "False",
           "refused_llm": "False", "passage_rank": 1, "top_k": 4, **change}
    assert failure_cause(pd.Series(row)) == cause
