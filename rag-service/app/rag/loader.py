"""Lecture d'un PDF : fichier -> liste de pages (texte + numéro de page)."""
from langchain_community.document_loaders import PyMuPDFLoader
from langchain_core.documents import Document

from app.exceptions import EmptyPDFError, InvalidFileError


def load_pdf(path: str) -> list[Document]:
    """Lit un PDF et renvoie une page = un Document, avec metadata["page"] à partir de 1.

    Lève InvalidFileError si le fichier n'est pas un PDF lisible,
    EmptyPDFError s'il n'y a aucun texte (PDF scanné).
    """
    try:
        raw_pages = PyMuPDFLoader(path).load()
    except Exception as e:
        raise InvalidFileError(f"Impossible de lire le PDF : {e}")

    pages = []
    for doc in raw_pages:
        # On ignore les pages sans texte (page blanche, image seule).
        if not doc.page_content.strip():
            continue
        # PyMuPDFLoader numérote les pages à partir de 0 ; le contrat d'API
        # (et l'étudiant qui ouvre le PDF) attend 1 pour la première page.
        page_number = doc.metadata["page"] + 1
        pages.append(Document(page_content=doc.page_content, metadata={"page": page_number}))

    # Si aucune page n'a de texte, le PDF est probablement scanné : sans OCR,
    # on ne peut rien indexer, donc on le signale clairement plutôt que de
    # créer un index vide.
    if not pages:
        raise EmptyPDFError("Aucun texte trouvé dans le PDF (document scanné ?).")

    return pages
