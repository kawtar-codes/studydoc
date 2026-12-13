"""Tests de prompt.py, llm.py et pipeline.py SANS appeler le vrai Ollama.

Le LLM est remplacé par une fausse fonction (FakeLLM) qui renvoie une réponse
choisie à l'avance et compte ses appels.
"""
import asyncio
import time
from dataclasses import replace
from types import SimpleNamespace

import pymupdf
import pytest

from app.config import RAGConfig
from app.exceptions import (
    AlreadyIndexedError,
    EmptyQuestionError,
    IndexNotFoundError,
    LLMUnavailableError,
)
from app.rag import llm, pipeline
from app.rag.llm import generate, is_ollama_available
from app.rag.prompt import REFUSAL_MESSAGE, build_prompt
from app.rag.retriever import RetrievedChunk

PAGES = [
    "Article 8. Toute absence doit être justifiée auprès de la scolarité dans un délai de 48 heures.",
    "Article 22. Chaque étudiant peut emprunter au maximum 5 ouvrages pour une durée de 15 jours.",
    "Article 20. La soutenance du PFE dure 45 minutes : 20 minutes de présentation et 25 minutes de questions.",
]
QUESTION = "Combien de livres puis-je emprunter ?"


class FakeLLM:
    """Faux LLM : renvoie toujours `answer` et compte le nombre d'appels."""

    def __init__(self, answer: str):
        self.answer = answer
        self.calls = 0

    def __call__(self, messages, cfg):
        self.calls += 1
        return self.answer


@pytest.fixture(scope="module")
def pdf(tmp_path_factory):
    """Crée un petit PDF de 3 pages (une fois pour tout le fichier)."""
    path = tmp_path_factory.mktemp("pipeline") / "doc.pdf"
    doc = pymupdf.open()
    for text in PAGES:
        doc.new_page().insert_textbox(pymupdf.Rect(50, 50, 550, 780), text)
    doc.save(str(path))
    doc.close()
    return str(path)


@pytest.fixture(scope="module")
def cfg(pdf, tmp_path_factory):
    """Indexe le PDF sous l'id "doc1" et renvoie la config utilisée (prompt v1 "page")."""
    # Seuil 0 : on veut atteindre le LLM dans la plupart des tests.
    # citation_mode="page" : les tests historiques utilisent des [Page X] ;
    # le mode "source" a ses propres tests plus bas (cfg_source).
    config = RAGConfig(index_dir=str(tmp_path_factory.mktemp("indexes")),
                       score_threshold=0.0, top_k=2, citation_mode="page")
    result = pipeline.index_document(pdf, "doc1", config)
    assert (result.nb_pages, result.nb_chunks) == (3, 3)
    return config


@pytest.fixture
def cfg_source(cfg):
    """Même index, mais avec le prompt v2 (citations [Source N])."""
    return replace(cfg, citation_mode="source")


def use_fake_llm(monkeypatch, answer: str) -> FakeLLM:
    """Remplace generate() dans le pipeline par un FakeLLM."""
    fake = FakeLLM(answer)
    monkeypatch.setattr(pipeline, "generate", fake)
    return fake


# ---------------------------------------------------------------- indexation

def test_deja_indexe(cfg, pdf):
    with pytest.raises(AlreadyIndexedError):
        pipeline.index_document(pdf, "doc1", cfg)


def test_index_inconnu(cfg, monkeypatch):
    use_fake_llm(monkeypatch, "peu importe")
    with pytest.raises(IndexNotFoundError):
        pipeline.answer_question(QUESTION, "inconnu", cfg)


# ---------------------------------------------------------------- validation

@pytest.mark.parametrize("question", ["", "   ", "x" * 1001])
def test_question_invalide(cfg, question):
    with pytest.raises(EmptyQuestionError):
        pipeline.answer_question(question, "doc1", cfg)


# ---------------------------------------------------------------- refus

def test_refus_par_seuil_sans_appeler_le_llm(cfg, monkeypatch):
    fake = use_fake_llm(monkeypatch, "ne doit pas être appelé")
    strict = RAGConfig(index_dir=cfg.index_dir, score_threshold=1.5)
    res = pipeline.answer_question(QUESTION, "doc1", strict)
    assert fake.calls == 0                          # LLM jamais appelé
    assert res.refused and res.answer == REFUSAL_MESSAGE and res.sources == []
    assert res.refusal_reason == "threshold"
    assert res.retrieved                            # chunks gardés pour l'évaluation


@pytest.mark.parametrize("llm_answer", [
    REFUSAL_MESSAGE,
    "Je ne trouve pas cette information dans le document",      # sans point
    "je ne trouve pas cette information dans le document !",
    "Je ne trouve pas cette information dans le document.\n",
    "« Je ne trouve pas cette information dans le document. »",  # guillemets
])
def test_refus_complet_du_llm(cfg, monkeypatch, llm_answer):
    use_fake_llm(monkeypatch, llm_answer)
    res = pipeline.answer_question(QUESTION, "doc1", cfg)
    assert res.refused and res.answer == REFUSAL_MESSAGE and res.sources == []
    assert res.refusal_reason == "llm"


def test_refus_avec_apostrophe_typographique():
    # Pas d'apostrophe dans la phrase actuelle, mais on vérifie la robustesse
    # de la normalisation si le LLM en ajoute (ex. "l’information").
    assert pipeline._normalize("l’information") == pipeline._normalize("l'information")


def test_refus_partiel_garde_la_reponse(cfg, monkeypatch):
    answer = ("Chaque étudiant peut emprunter 5 ouvrages [Page 2]. "
              "Je ne trouve pas cette information dans le document pour les revues.")
    use_fake_llm(monkeypatch, answer)
    res = pipeline.answer_question(QUESTION, "doc1", cfg)
    assert res.refused is False
    assert res.answer == answer                     # réponse gardée telle quelle
    assert res.partial_refusal is True
    assert res.sources                              # sources présentes


# ---------------------------------------------------------------- réponse normale

def test_reponse_normale_sources_du_code(cfg, monkeypatch):
    fake = use_fake_llm(monkeypatch, "Vous pouvez emprunter 5 ouvrages [Page 2].")
    res = pipeline.answer_question(QUESTION, "doc1", cfg)
    assert fake.calls == 1
    assert res.refused is False and res.refusal_reason is None and not res.partial_refusal
    assert len(res.sources) == cfg.top_k
    assert res.sources[0].page == 2                 # le chunk le plus pertinent
    scores = [s.score for s in res.sources]
    assert scores == sorted(scores, reverse=True)
    assert all(type(s.score) is float for s in res.sources)
    assert all(len(s.text) <= cfg.source_max_chars for s in res.sources)
    assert res.has_citation and res.cited_pages == [2] and res.invalid_cited_pages == []
    assert res.duration_ms >= 0


def test_sources_filtrees_par_seuil(cfg, monkeypatch):
    """Seules les sources >= seuil sont affichées ; le LLM reçoit quand même les top_k chunks."""
    # Scores réels de la recherche (seuil 0 : tout passe), pour placer un seuil
    # ENTRE le 1er et le 2e chunk -> le 2e doit disparaître des sources.
    use_fake_llm(monkeypatch, "Vous pouvez emprunter 5 ouvrages [Page 2].")
    scores = [c.score for c in pipeline.answer_question(QUESTION, "doc1", cfg).retrieved]
    assert len(scores) == 2 and scores[0] > scores[1]
    middle = replace(cfg, score_threshold=(scores[0] + scores[1]) / 2)

    prompts = []

    def spy_llm(messages, config):
        """Faux LLM qui garde le prompt reçu, pour vérifier le contexte."""
        prompts.append(" ".join(m.content for m in messages))
        return "Vous pouvez emprunter 5 ouvrages [Page 2]."

    monkeypatch.setattr(pipeline, "generate", spy_llm)
    res = pipeline.answer_question(QUESTION, "doc1", middle)

    assert res.refused is False
    assert [s.score for s in res.sources] == [scores[0]]   # source sous le seuil retirée
    assert len(res.retrieved) == cfg.top_k                 # évaluation : tous les chunks gardés
    # Le contexte du LLM n'a pas changé : les deux extraits y sont.
    for chunk in res.retrieved:
        assert chunk.text[:40] in prompts[0]


def test_citation_invalide_detectee(cfg, monkeypatch):
    # Page 9 n'existe pas dans les chunks récupérés -> citation invalide,
    # mais la réponse est gardée (choix 1a).
    use_fake_llm(monkeypatch, "5 ouvrages [Page 2], renouvelable [Page 9].")
    res = pipeline.answer_question(QUESTION, "doc1", cfg)
    assert res.refused is False
    assert res.cited_pages == [2, 9] and res.invalid_cited_pages == [9]


def test_reponse_sans_citation(cfg, monkeypatch):
    use_fake_llm(monkeypatch, "Vous pouvez emprunter 5 ouvrages.")
    res = pipeline.answer_question(QUESTION, "doc1", cfg)
    assert res.has_citation is False and res.cited_pages == []


# ---------------------------------------------------------------- outils

@pytest.mark.parametrize("text, expected", [
    ("Voir [Page 3].", [3]),
    ("Voir [page 3] et [PAGE 12].", [3, 12]),
    ("Voir [Pages 3 et 4].", [3, 4]),
    ("Voir [Page 3, 4].", [3, 4]),
    ("Voir [Pages 3-4].", [3, 4]),
    ("Voir [Page 2] puis encore [Page 2].", [2]),    # pas de doublon
    ("Voir la page 3 (sans crochets).", []),          # format non respecté
])
def test_extraction_des_citations(text, expected):
    assert pipeline.extract_cited_pages(text) == expected


def test_extrait_limite_sans_couper_les_mots():
    text = "mot " * 200
    excerpt = pipeline.make_excerpt(text, 300)
    assert len(excerpt) <= 300 and excerpt.endswith("…")
    assert excerpt[:-1].split()[-1] == "mot"          # dernier mot entier
    assert pipeline.make_excerpt("court\ntexte", 300) == "court texte"


CHUNKS = [RetrievedChunk(text="Texte A", page=4, chunk_id=0, score=0.8),
          RetrievedChunk(text="Texte B", page=7, chunk_id=1, score=0.6),
          RetrievedChunk(text="Texte C", page=4, chunk_id=2, score=0.5)]


def test_prompt_v1_contient_pages_question_et_refus():
    chunks = CHUNKS[:2]
    system, user = build_prompt("Ma question ?", chunks, "page")
    assert REFUSAL_MESSAGE in system.content and "[Page X]" in system.content
    assert "[Page 4]\nTexte A" in user.content and "[Page 7]\nTexte B" in user.content
    assert user.content.index("Texte A") < user.content.index("Texte B")  # ordre des scores
    assert "Ma question ?" in user.content


def test_prompt_v2_numerote_les_sources_sans_numero_de_page():
    system, user = build_prompt("Ma question ?", CHUNKS, "source")
    assert "[Source N]" in system.content and REFUSAL_MESSAGE in system.content
    assert "[Source 1]\nTexte A" in user.content and "[Source 3]\nTexte C" in user.content
    assert "Page" not in user.content           # le LLM ne voit aucun numéro de page


def test_mode_de_citation_inconnu():
    with pytest.raises(ValueError):
        build_prompt("Q ?", CHUNKS, "article")


# ---------------------------------------------------------------- conversion [Source N] -> [Page X]

@pytest.mark.parametrize("text, expected_text, expected_invalid", [
    ("Réponse [Source 1].", "Réponse [Page 4].", []),
    ("Réponse [source 2].", "Réponse [Page 7].", []),
    ("A [Source 1] et B [Source 2].", "A [Page 4] et B [Page 7].", []),
    ("Voir [Sources 1 et 2].", "Voir [Page 4] [Page 7].", []),
    ("Voir [Source 1, 3].", "Voir [Page 4].", []),          # même page : pas de doublon
    ("Voir [Source 7].", "Voir [Source 7].", [7]),          # n'existe pas : laissé tel quel
    ("Voir [Source 0].", "Voir [Source 0].", [0]),
    ("Sans citation.", "Sans citation.", []),
])
def test_conversion_sources_en_pages(text, expected_text, expected_invalid):
    converted, invalid = pipeline.convert_sources_to_pages(text, CHUNKS)
    assert converted == expected_text and invalid == expected_invalid


def test_mode_source_convertit_dans_la_reponse(cfg_source, monkeypatch):
    # Source 1 = le chunk au meilleur score = page 2 (livres) pour cette question.
    fake = use_fake_llm(monkeypatch, "Vous pouvez emprunter 5 ouvrages [Source 1].")
    res = pipeline.answer_question(QUESTION, "doc1", cfg_source)
    assert fake.calls == 1
    assert res.answer == "Vous pouvez emprunter 5 ouvrages [Page 2]."   # format du contrat d'API
    assert res.raw_answer == "Vous pouvez emprunter 5 ouvrages [Source 1]."
    assert res.cited_pages == [2] and res.has_citation
    assert res.invalid_cited_pages == [] and res.invalid_cited_sources == []


def test_mode_source_numero_inexistant_est_invalide(cfg_source, monkeypatch):
    use_fake_llm(monkeypatch, "5 ouvrages [Source 1], renouvelable [Source 5].")  # top_k = 2
    res = pipeline.answer_question(QUESTION, "doc1", cfg_source)
    assert res.refused is False
    assert res.invalid_cited_sources == [5]
    assert "[Source 5]" in res.answer                # laissé visible, pas corrigé en silence
    assert res.cited_pages == [2] and res.has_citation


def test_mode_source_refus_complet(cfg_source, monkeypatch):
    use_fake_llm(monkeypatch, REFUSAL_MESSAGE)
    res = pipeline.answer_question(QUESTION, "doc1", cfg_source)
    assert res.refused and res.refusal_reason == "llm" and res.sources == []


# ---------------------------------------------------------------- Ollama indisponible

def test_ollama_indisponible():
    # Port 1 : rien n'écoute -> connexion refusée immédiatement (le vrai Ollama n'est pas touché).
    dead = RAGConfig(ollama_url="http://127.0.0.1:1")
    with pytest.raises(LLMUnavailableError):
        generate(build_prompt("Q ?", [], "source"), dead)
    assert is_ollama_available(dead) is False


# ---------------------------------------------------------------- durée totale du LLM


class SlowLLM:
    """Faux LLM qui envoie sans cesse de petits morceaux (jamais de long silence)."""

    def __init__(self, n_pieces: int):
        self.n_pieces = n_pieces

    async def ainvoke(self, messages):
        for _ in range(self.n_pieces):
            await asyncio.sleep(0.05)   # un morceau toutes les 0,05 s
        return SimpleNamespace(content=" Fini. ")


def test_duree_totale_depassee_leve_llm_unavailable(monkeypatch):
    # 100 morceaux x 0,05 s = 5 s au total, pour une limite de 0,3 s.
    monkeypatch.setattr(llm, "get_llm", lambda cfg: SlowLLM(100))
    start = time.perf_counter()
    with pytest.raises(LLMUnavailableError) as error:
        generate([], RAGConfig(llm_timeout_s=0.3))
    assert error.value.code == "LLM_UNAVAILABLE"
    assert time.perf_counter() - start < 2   # coupé à temps, sans attendre la fin


def test_reponse_dans_les_temps(monkeypatch):
    monkeypatch.setattr(llm, "get_llm", lambda cfg: SlowLLM(2))
    assert generate([], RAGConfig(llm_timeout_s=5)) == "Fini."


def test_limite_sous_celle_d_express():
    assert RAGConfig().llm_timeout_s < 120
