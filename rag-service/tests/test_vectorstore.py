"""Tests de embeddings.py et vectorstore.py.

Le premier lancement télécharge e5-base (~1,1 Go) et MiniLM (~470 Mo), ensuite il est en cache.
"""
import numpy as np
import pytest
from langchain_core.documents import Document

from app.config import RAGConfig
from app.exceptions import (
    AlreadyIndexedError,
    EmbeddingModelMismatchError,
    IndexNotFoundError,
    InvalidDocumentIdError,
)
from app.rag.embeddings import get_embeddings
from app.rag import vectorstore as vs

CHUNKS = [
    Document(page_content="Une table externe : quand on la supprime, les données restent dans HDFS.",
             metadata={"page": 11, "chunk_id": 0}),
    Document(page_content="Le format Parquet stocke les données en colonnes compressées.",
             metadata={"page": 6, "chunk_id": 1}),
    Document(page_content="La commande beeline se connecte à HiveServer via JDBC.",
             metadata={"page": 9, "chunk_id": 2}),
]


@pytest.fixture
def cfg(tmp_path):
    """Config de test : les index sont écrits dans un dossier temporaire."""
    return RAGConfig(index_dir=str(tmp_path / "indexes"))


def test_embeddings_normalises_et_cache(cfg):
    emb = get_embeddings(cfg.embedding_model)
    vec = np.array(emb.embed_query("Qu'est-ce que Hive ?"))
    assert abs(np.linalg.norm(vec) - 1.0) < 1e-4          # longueur 1
    assert get_embeddings(cfg.embedding_model) is emb      # même objet : cache


def test_prefixes_e5_configures_sans_telecharger(monkeypatch):
    # On remplace la classe HuggingFaceEmbeddings par une fonction qui renvoie
    # simplement ses arguments : on vérifie la config sans télécharger e5.
    from app.rag import embeddings as mod
    monkeypatch.setattr(mod, "HuggingFaceEmbeddings", lambda **kw: kw)
    kw = mod.get_embeddings.__wrapped__("intfloat/multilingual-e5-base")
    assert kw["encode_kwargs"] == {"normalize_embeddings": True, "prompt": "passage: "}
    assert kw["query_encode_kwargs"] == {"normalize_embeddings": True, "prompt": "query: "}
    kw = mod.get_embeddings.__wrapped__("BAAI/bge-m3")
    assert "prompt" not in kw["encode_kwargs"] and kw["query_encode_kwargs"] == {}


def test_recherche_et_score_cosinus(cfg):
    store = vs.build_index(CHUNKS, cfg)
    question = "Que se passe-t-il pour les données si on supprime une table externe ?"
    results = store.similarity_search_with_score(question, k=3)

    best_doc, best_score = results[0]
    assert best_doc.metadata["page"] == 11
    # Scores triés du plus grand au plus petit (plus grand = meilleur).
    scores = [s for _, s in results]
    assert scores == sorted(scores, reverse=True)
    # Le score FAISS est bien le cosinus : on le recalcule à la main.
    emb = get_embeddings(cfg.embedding_model)
    q = np.array(emb.embed_query(question))
    d = np.array(emb.embed_documents([best_doc.page_content])[0])
    assert abs(float(q @ d) - float(best_score)) < 1e-4


def test_sauvegarde_chargement_suppression(cfg):
    store = vs.build_index(CHUNKS, cfg)
    vs.save_index(store, "doc123", cfg)
    assert vs.index_exists("doc123", cfg)

    with pytest.raises(AlreadyIndexedError):
        vs.save_index(store, "doc123", cfg)

    loaded = vs.load_index("doc123", cfg)
    doc, _ = loaded.similarity_search_with_score("format en colonnes", k=1)[0]
    assert doc.metadata == {"page": 6, "chunk_id": 1}   # métadonnées conservées

    vs.delete_index("doc123", cfg)
    assert not vs.index_exists("doc123", cfg)
    with pytest.raises(IndexNotFoundError):
        vs.load_index("doc123", cfg)


def test_modele_different_refuse(cfg):
    vs.save_index(vs.build_index(CHUNKS, cfg), "doc1", cfg)
    autre = RAGConfig(index_dir=cfg.index_dir, embedding_model="sentence-transformers/paraphrase-multilingual-MiniLM-L12-v2")
    with pytest.raises(EmbeddingModelMismatchError):
        vs.load_index("doc1", autre)


@pytest.mark.parametrize("bad_id", ["../app", "a/b", "", "doc 1", "..\\x"])
def test_document_id_dangereux_refuse(cfg, bad_id):
    with pytest.raises(InvalidDocumentIdError):
        vs.index_path(bad_id, cfg)
