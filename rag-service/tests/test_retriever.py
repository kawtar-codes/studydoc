"""Tests de retriever.py sur un petit index construit en mémoire."""
import pytest
from langchain_core.documents import Document

from app.config import RAGConfig
from app.rag.retriever import retrieve
from app.rag.vectorstore import build_index

CHUNKS = [
    Document(page_content="Toute absence doit être justifiée dans un délai de 48 heures.",
             metadata={"page": 2, "chunk_id": 0}),
    Document(page_content="Chaque étudiant peut emprunter au maximum 5 ouvrages à la bibliothèque.",
             metadata={"page": 4, "chunk_id": 1}),
    Document(page_content="La soutenance du PFE dure 45 minutes devant le jury.",
             metadata={"page": 4, "chunk_id": 2}),
    Document(page_content="Le plagiat dans un rapport est assimilé à une fraude.",
             metadata={"page": 5, "chunk_id": 3}),
]


@pytest.fixture(scope="module")
def store():
    """Index construit une seule fois pour tous les tests du fichier."""
    return build_index(CHUNKS, RAGConfig())


def test_top_k_et_tri_decroissant(store):
    res = retrieve(store, "Combien de livres puis-je emprunter ?", RAGConfig(top_k=3))
    assert len(res.chunks) == 3
    scores = [c.score for c in res.chunks]
    assert scores == sorted(scores, reverse=True)
    assert res.chunks[0].page == 4 and res.chunks[0].chunk_id == 1


def test_scores_sont_des_float_python(store):
    res = retrieve(store, "Durée de la soutenance ?", RAGConfig())
    assert all(type(c.score) is float for c in res.chunks)  # pas numpy.float32


def test_pas_de_refus_sous_seuil_bas(store):
    res = retrieve(store, "Combien de livres puis-je emprunter ?", RAGConfig(score_threshold=0.0))
    assert res.refused is False


def test_refus_mais_chunks_quand_meme_renvoyes(store):
    # Seuil impossible à atteindre (> 1) : on doit refuser...
    res = retrieve(store, "Combien de livres puis-je emprunter ?", RAGConfig(score_threshold=1.5))
    assert res.refused is True
    # ... mais garder les chunks pour l'évaluation.
    assert len(res.chunks) == RAGConfig().top_k


def test_coherence_question_identique_a_un_chunk():
    # Si la question EST le texte d'un chunk, son embedding est identique :
    # ce chunk doit sortir 1er avec un cosinus ≈ 1.0 (vecteurs normalisés).
    # MiniLM est imposé ici : avec e5, les préfixes query:/passage: différents
    # donnent un score un peu plus bas (environ 0,92).
    minilm = RAGConfig(embedding_model="sentence-transformers/paraphrase-multilingual-MiniLM-L12-v2")
    target = CHUNKS[2]
    res = retrieve(build_index(CHUNKS, minilm), target.page_content, minilm)
    assert res.chunks[0].chunk_id == target.metadata["chunk_id"]
    assert res.chunks[0].score == pytest.approx(1.0, abs=1e-3)
