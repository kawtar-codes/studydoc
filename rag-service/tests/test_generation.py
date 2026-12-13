"""Tests de app/rag/generation.py (note et quiz) SANS appeler le vrai Ollama.

Comme dans test_pipeline.py, le LLM est remplacé par un FakeLLM. La première
partie remplace aussi la recherche (faux index) : ces tests tournent sans le
modèle d'embedding. La dernière partie utilise un vrai index FAISS.
"""
import json
from types import SimpleNamespace

import pymupdf
import pytest
from langchain_core.documents import Document

from app.config import RAGConfig
from app.exceptions import (
    ConversationTooLongError,
    EmptyConversationError,
    GenerationFailedError,
    IndexNotFoundError,
)
from app.rag import generation, pipeline
from app.rag.generation import ConversationTurn, GenerationLimits
from app.rag.prompt import REFUSAL_MESSAGE
from app.rag.retriever import RetrievalResult, RetrievedChunk

TEXTS = {
    # chunk_id: (page, texte)
    0: (1, "Article 8. Toute absence doit être justifiée auprès de la scolarité dans un délai de 48 heures."),
    1: (2, "Article 22. Chaque étudiant peut emprunter au maximum 5 ouvrages pour une durée de 15 jours."),
    2: (3, "Article 20. La soutenance du PFE dure 45 minutes : 20 minutes de présentation et 25 minutes de questions."),
    3: (4, "Article 31. Le stage de fin d'études se déroule en entreprise pendant une période de quatre à six mois."),
}
# Pour chaque question, les chunks que la "recherche" renvoie (id, score).
SEARCH = {
    "Combien de livres ?": [(1, 0.88), (0, 0.79)],
    "Délai pour une absence ?": [(0, 0.86), (2, 0.81)],
}
TURNS = [
    ConversationTurn("Combien de livres ?", "Vous pouvez emprunter 5 ouvrages [Page 2].", [2]),
    ConversationTurn("Délai pour une absence ?", "48 heures [Page 1].", [1]),
]
CFG = RAGConfig(index_dir="/inexistant", top_k=2)


class FakeLLM:
    """Faux LLM : renvoie toujours `answer`, compte les appels et garde les messages et la config."""

    def __init__(self, answer: str):
        self.answer = answer
        self.calls = 0
        self.prompts: list[str] = []
        self.configs: list[RAGConfig] = []

    def __call__(self, messages, cfg):
        self.calls += 1
        self.prompts.append("\n".join(m.content for m in messages))
        self.configs.append(cfg)
        return self.answer


def chunk(chunk_id: int, score: float = 0.0) -> RetrievedChunk:
    page, text = TEXTS[chunk_id]
    return RetrievedChunk(text=text, page=page, chunk_id=chunk_id, score=score)


class FakeStore:
    """Faux index : juste ce que spread_passages lit (docstore + index_to_docstore_id)."""

    def __init__(self):
        docs = {f"id{i}": Document(page_content=t, metadata={"page": p, "chunk_id": i})
                for i, (p, t) in TEXTS.items()}
        self.index_to_docstore_id = {i: f"id{i}" for i in TEXTS}
        self.docstore = SimpleNamespace(search=docs.get)


@pytest.fixture
def fake_index(monkeypatch):
    monkeypatch.setattr(generation, "load_index", lambda document_id, cfg: FakeStore())
    monkeypatch.setattr(generation, "retrieve", lambda store, q, cfg: RetrievalResult(
        chunks=[chunk(i, s) for i, s in SEARCH.get(q, [(3, 0.5)])], refused=False))


def use_fake_llm(monkeypatch, answer: str) -> FakeLLM:
    fake = FakeLLM(answer)
    monkeypatch.setattr(generation, "generate", fake)
    return fake


# ---------------------------------------------------------------- conversation

def test_conversation_vide():
    with pytest.raises(EmptyConversationError) as error:
        generation.clean_conversation([])
    assert error.value.code == "EMPTY_CONVERSATION"


def test_refus_et_echanges_vides_retires():
    turns = [ConversationTurn("Q ?", REFUSAL_MESSAGE), ConversationTurn("  ", "x"),
             ConversationTurn("Vraie question ?", "Réponse [Page 3] et [Pages 4 et 5].")]
    kept = generation.clean_conversation(turns)
    assert [t.question for t in kept] == ["Vraie question ?"]
    assert kept[0].answer == "Réponse et."          # [Page X] retirés : seules les [Source N] comptent


def test_que_des_refus_est_une_conversation_vide():
    with pytest.raises(EmptyConversationError):
        generation.clean_conversation([ConversationTurn("Q ?", REFUSAL_MESSAGE)])


def test_trop_d_echanges():
    turns = [ConversationTurn(f"Question {i} ?", "Réponse.") for i in range(11)]
    with pytest.raises(ConversationTooLongError) as error:
        generation.clean_conversation(turns)
    assert error.value.code == "CONVERSATION_TOO_LONG"


def test_trop_de_caracteres():
    turns = [ConversationTurn("Q ?", "x" * 3000), ConversationTurn("Q2 ?", "y" * 3000)]
    with pytest.raises(ConversationTooLongError):
        generation.clean_conversation(turns)
    generation.clean_conversation(turns, GenerationLimits(max_conversation_chars=7000))


def test_question_trop_longue():
    with pytest.raises(ConversationTooLongError):
        generation.clean_conversation([ConversationTurn("q" * 1001, "Réponse.")])


# ---------------------------------------------------------------- extraits

def test_extraits_un_par_question_d_abord(fake_index):
    store = FakeStore()
    passages = generation.passages_for_questions(store, list(SEARCH), CFG, limit=2)
    # Le meilleur chunk de chaque question, avant le 2e de la première.
    assert [c.chunk_id for c in passages] == [1, 0]


def test_extraits_sous_le_seuil_ecartes(fake_index):
    passages = generation.passages_for_questions(FakeStore(), list(SEARCH), CFG, limit=10)
    # chunk 0 (0,79) est sous le seuil pour la 1re question, mais c'est le meilleur de la 2e.
    assert sorted(c.chunk_id for c in passages) == [0, 1, 2]


def test_extraits_repartis_dans_le_document():
    picked = generation.spread_passages(FakeStore(), exclude={1}, count=2)
    assert [c.chunk_id for c in picked] == [0, 2]
    assert generation.spread_passages(FakeStore(), exclude=set(), count=0) == []


# ---------------------------------------------------------------- A. note

NOTE = """# Règlement : emprunts et absences

## Bibliothèque
- 5 ouvrages au maximum [Source 2].

## Absences
- Justifier sous 48 heures [Source 1]."""


def test_note_normale(fake_index, monkeypatch):
    fake = use_fake_llm(monkeypatch, NOTE)
    res = generation.generate_note("doc1", TURNS, CFG)
    assert fake.calls == 1
    assert res.title == "Règlement : emprunts et absences"
    # Extraits dans l'ordre du document : Source 1 = page 1, Source 2 = page 2.
    assert "5 ouvrages au maximum [Page 2]" in res.body
    assert "48 heures [Page 1]" in res.body
    assert "[Source" not in res.body and res.body.startswith("## Bibliothèque")
    assert res.cited_pages == [1, 2]
    assert res.duration_ms >= 0


def test_note_prompt_et_config(fake_index, monkeypatch):
    fake = use_fake_llm(monkeypatch, NOTE)
    generation.generate_note("doc1", TURNS, CFG)
    prompt, used = fake.prompts[0], fake.configs[0]
    assert "[Source 1]" in prompt and "Combien de livres ?" in prompt
    assert REFUSAL_MESSAGE in prompt
    assert "[Page" not in prompt                     # aucun numéro de page montré au LLM
    # Copie de la config : limites de la génération, config du service intacte.
    assert used.llm_max_tokens == generation.LIMITS.note_max_tokens
    assert used.llm_timeout_s == generation.LIMITS.llm_timeout_s
    assert CFG.llm_max_tokens == 512 and CFG.llm_timeout_s == 100.0


def test_note_en_anglais(fake_index, monkeypatch):
    fake = use_fake_llm(monkeypatch, NOTE)
    generation.generate_note("doc1", TURNS, CFG, language="en")
    assert "in English" in fake.prompts[0]


def test_note_citation_invalide_laissee_visible(fake_index, monkeypatch):
    use_fake_llm(monkeypatch, "# Titre\n- Une info [Source 1], une autre [Source 9].")
    res = generation.generate_note("doc1", TURNS, CFG)
    assert "[Source 9]" in res.body and res.invalid_cited_sources == [9]
    assert res.cited_pages == [1]


def test_note_sans_titre(fake_index, monkeypatch):
    use_fake_llm(monkeypatch, "- 5 ouvrages [Source 2].")
    res = generation.generate_note("doc1", TURNS, CFG)
    assert res.title == "Note : Combien de livres ?"
    assert res.body == "- 5 ouvrages [Page 2]."


@pytest.mark.parametrize("answer", [REFUSAL_MESSAGE, "", "# Titre seul"])
def test_note_refus_ou_vide(fake_index, monkeypatch, answer):
    use_fake_llm(monkeypatch, answer)
    with pytest.raises(GenerationFailedError) as error:
        generation.generate_note("doc1", TURNS, CFG)
    assert error.value.code == "GENERATION_FAILED"


def test_note_conversation_vide_n_appelle_pas_le_llm(fake_index, monkeypatch):
    fake = use_fake_llm(monkeypatch, NOTE)
    with pytest.raises(EmptyConversationError):
        generation.generate_note("doc1", [ConversationTurn("Q ?", REFUSAL_MESSAGE)], CFG)
    assert fake.calls == 0


# ---------------------------------------------------------------- B. quiz : lecture du JSON

def test_json_valide():
    items, ok = generation.parse_json_items('[{"question": "Q", "answer": "R", "sources": [1]}]')
    assert ok and items == [{"question": "Q", "answer": "R", "sources": [1]}]


def test_json_entoure_de_texte_et_de_backticks():
    raw = 'Voici :\n```json\n[{"question": "Q", "answer": "R", "sources": [1]}]\n```'
    items, ok = generation.parse_json_items(raw)
    assert ok and len(items) == 1


def test_json_coupe_recupere_les_objets_complets():
    raw = '[{"question": "Q1", "answer": "R {1}", "sources": [1]}, {"question": "Q2", "answer": "R'
    items, ok = generation.parse_json_items(raw)
    assert not ok and items == [{"question": "Q1", "answer": "R {1}", "sources": [1]}]


def test_pas_de_json():
    assert generation.parse_json_items("Je ne sais pas.") == ([], False)


# ---------------------------------------------------------------- B. quiz : contrôle d'une question

PASSAGES = [chunk(0), chunk(1), chunk(2)]


def check(**item):
    return generation.check_quiz_item(item, PASSAGES)


def test_question_valide():
    item, reason = check(question="Combien d'ouvrages peut-on emprunter ?",
                         answer="Au maximum 5 ouvrages pour une durée de 15 jours.", sources=[2])
    assert reason is None and item.pages == [2]


def test_source_unique_en_entier():
    item, _ = check(question="Q ?", answer="5 ouvrages pour 15 jours.", sources=2)
    assert item.pages == [2]


@pytest.mark.parametrize("item, reason", [
    ({"question": "Q ?", "answer": "5 ouvrages.", "sources": [7]}, "hors des extraits"),
    ({"question": "Q ?", "answer": "5 ouvrages.", "sources": []}, "sources absentes"),
    ({"question": "Q ?", "answer": "5 ouvrages.", "sources": ["2"]}, "sources absentes"),
    ({"question": "Q ?", "answer": "5 ouvrages.", "sources": [True]}, "sources absentes"),
    ({"question": "Q ?", "answer": "5 ouvrages."}, "sources absentes"),
    ({"question": "", "answer": "5 ouvrages.", "sources": [2]}, "vide"),
    ({"question": "Q ?", "sources": [2]}, "manquante"),
    ({"question": "Q ?", "answer": "x" * 601, "sources": [2]}, "trop long"),
    ({"question": "Q ?", "answer": REFUSAL_MESSAGE, "sources": [2]}, "refus"),
    ({"question": "Q ?", "answer": "5 ouvrages [Source 8].", "sources": [2]}, "invalide"),
    # 10 ouvrages : ce nombre n'est pas dans l'extrait cité -> réponse inventée.
    ({"question": "Q ?", "answer": "Au maximum 10 ouvrages.", "sources": [2]}, "nombres absents"),
    # Bonne réponse, mauvais extrait cité.
    ({"question": "Q ?", "answer": "Au maximum 5 ouvrages pour 15 jours.", "sources": [1]}, "nombres absents"),
    ({"question": "Q ?", "answer": "Une bibliothèque municipale gratuite ouverte le dimanche.",
      "sources": [2]}, "peu ancrée"),
    ("pas un objet", "pas un objet"),
])
def test_question_rejetee(item, reason):
    result, why = generation.check_quiz_item(item, PASSAGES)
    assert result is None and reason in why


def test_citation_source_dans_le_texte_convertie():
    item, _ = check(question="Q ?", answer="5 ouvrages pour 15 jours [Source 2].", sources=[2])
    assert item.answer == "5 ouvrages pour 15 jours [Page 2]."


# ---------------------------------------------------------------- B. quiz : de bout en bout

def quiz_json(*items):
    return json.dumps([{"question": q, "answer": a, "sources": s} for q, a, s in items], ensure_ascii=False)


def test_quiz_normal(fake_index, monkeypatch):
    # Conversation : chunks 1, 0, 2 (pages 2, 1, 3) ; document : chunk 3 (page 4) = Source 4.
    raw = quiz_json(
        ("Combien d'ouvrages ?", "Au maximum 5 ouvrages pour 15 jours.", [2]),
        ("Durée du stage ?", "Le stage en entreprise dure de quatre à six mois.", [4]),
    )
    fake = use_fake_llm(monkeypatch, raw)
    res = generation.generate_quiz("doc1", TURNS, 3, CFG)
    assert fake.calls == 1
    assert [(i.pages, i.basis) for i in res.items] == [([2], "conversation"), ([4], "document")]
    assert res.rejected == []
    prompt = fake.prompts[0]
    assert "[Source 4]" in prompt and "au plus 3 questions" in prompt
    assert "[Page" not in prompt
    assert fake.configs[0].llm_max_tokens == 3 * generation.LIMITS.quiz_tokens_per_item + 100


def test_quiz_moins_de_questions_plutot_qu_inventer(fake_index, monkeypatch):
    raw = quiz_json(
        ("Combien d'ouvrages ?", "Au maximum 5 ouvrages.", [2]),
        ("Combien d'ouvrages ?", "5 ouvrages.", [2]),                 # doublon
        ("Délai d'absence ?", "72 heures.", [1]),                     # chiffre inventé
        ("Durée du stage ?", "Six mois.", [9]),                       # source inexistante
    )
    use_fake_llm(monkeypatch, raw)
    res = generation.generate_quiz("doc1", TURNS, 5, CFG)
    assert len(res.items) == 1 and res.items[0].question == "Combien d'ouvrages ?"
    assert len(res.rejected) == 3


def test_quiz_coupe_a_count(fake_index, monkeypatch):
    raw = quiz_json(*[(f"Question {i} sur les ouvrages ?", "5 ouvrages.", [2]) for i in range(6)])
    use_fake_llm(monkeypatch, raw)
    assert len(generation.generate_quiz("doc1", TURNS, 3, CFG).items) == 3


def test_quiz_sans_conversation_porte_sur_le_document(fake_index, monkeypatch):
    raw = quiz_json(("Combien d'ouvrages ?", "5 ouvrages pour 15 jours.", [2]))
    fake = use_fake_llm(monkeypatch, raw)
    res = generation.generate_quiz("doc1", [], 3, CFG)
    assert res.items[0].basis == "document"
    assert "[Source 4]" in fake.prompts[0]                         # 4 chunks du document


def test_quiz_rien_de_valide(fake_index, monkeypatch):
    use_fake_llm(monkeypatch, "Désolé, je ne peux pas.")
    with pytest.raises(GenerationFailedError):
        generation.generate_quiz("doc1", TURNS, 3, CFG)


def test_quiz_count_borne(fake_index, monkeypatch):
    fake = use_fake_llm(monkeypatch, quiz_json(("Q ?", "5 ouvrages.", [1])))
    with pytest.raises(GenerationFailedError):
        generation.generate_quiz("doc1", TURNS, 100, CFG)
    assert "au plus 15 questions" in fake.prompts[0]


# ---------------------------------------------------------------- vrai index FAISS

@pytest.fixture(scope="module")
def real_cfg(tmp_path_factory):
    """Petit PDF de 3 pages indexé sous l'id "doc1" (modèle d'embedding réel)."""
    path = tmp_path_factory.mktemp("generation") / "doc.pdf"
    doc = pymupdf.open()
    for _, text in sorted(TEXTS.values())[:3]:
        doc.new_page().insert_textbox(pymupdf.Rect(50, 50, 550, 780), text)
    doc.save(str(path))
    doc.close()
    config = RAGConfig(index_dir=str(tmp_path_factory.mktemp("indexes")), top_k=2)
    pipeline.index_document(str(path), "doc1", config)
    return config


def test_index_inconnu(real_cfg, monkeypatch):
    use_fake_llm(monkeypatch, NOTE)
    with pytest.raises(IndexNotFoundError):
        generation.generate_note("inconnu", TURNS, real_cfg)


def test_note_sur_vrai_index(real_cfg, monkeypatch):
    fake = use_fake_llm(monkeypatch, "# Emprunts\n- 5 ouvrages [Source 1].")
    turns = [ConversationTurn("Combien de livres puis-je emprunter ?", "5 ouvrages [Page 2].")]
    res = generation.generate_note("doc1", turns, real_cfg)
    assert "Article 22" in fake.prompts[0]
    assert res.cited_pages and all(p in {1, 2, 3} for p in res.cited_pages)


def test_quiz_sur_vrai_index(real_cfg, monkeypatch):
    # Sans conversation : les 3 chunks du document, dans l'ordre -> Source 3 = page 3.
    use_fake_llm(monkeypatch, quiz_json(("Durée de la soutenance ?", "45 minutes.", [3]),
                                        ("Et le délai ?", "45 minutes.", [1])))
    res = generation.generate_quiz("doc1", [], 3, real_cfg)
    assert [c.page for c in res.passages] == [1, 2, 3]
    assert [(i.pages, i.basis) for i in res.items] == [([3], "document")]
