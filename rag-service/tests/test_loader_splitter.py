"""Tests de loader.py et splitter.py sur un petit PDF généré à la volée."""
import pymupdf as fitz  # PyMuPDF (le nom "fitz" seul est déprécié)
import pytest

from app.config import RAGConfig
from app.exceptions import EmptyPDFError, InvalidFileError
from app.rag.loader import load_pdf
from app.rag.splitter import split_pages


def make_pdf(path, pages_text):
    """Crée un PDF avec une page par texte fourni (texte vide = page blanche)."""
    doc = fitz.open()
    for text in pages_text:
        page = doc.new_page()
        if text:
            page.insert_textbox(fitz.Rect(50, 50, 550, 780), text)
    doc.save(str(path))
    doc.close()


def test_pages_numerotees_a_partir_de_1(tmp_path):
    pdf = tmp_path / "a.pdf"
    make_pdf(pdf, ["Texte de la page un.", "", "Texte de la page trois."])
    pages = load_pdf(str(pdf))
    # La page blanche (page 2) est ignorée, les numéros restent ceux du PDF.
    assert [p.metadata["page"] for p in pages] == [1, 3]


def test_pdf_sans_texte(tmp_path):
    pdf = tmp_path / "vide.pdf"
    make_pdf(pdf, ["", ""])
    with pytest.raises(EmptyPDFError):
        load_pdf(str(pdf))


def test_fichier_invalide(tmp_path):
    faux = tmp_path / "faux.pdf"
    faux.write_text("ceci n'est pas un pdf")
    with pytest.raises(InvalidFileError):
        load_pdf(str(faux))


def test_chunks_gardent_la_page_et_respectent_la_taille(tmp_path):
    pdf = tmp_path / "long.pdf"
    make_pdf(pdf, [("Une phrase de test sur le règlement. " * 30), "Courte page deux."])
    cfg = RAGConfig(chunk_size=200, chunk_overlap=20)
    chunks = split_pages(load_pdf(str(pdf)), cfg)

    assert len(chunks) > 2
    assert all(len(c.page_content) <= 200 for c in chunks)
    assert {c.metadata["page"] for c in chunks} == {1, 2}
    assert [c.metadata["chunk_id"] for c in chunks] == list(range(len(chunks)))
