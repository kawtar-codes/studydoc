"""Pipeline RAG complet : indexer un document, répondre à une question.

C'est le seul module que main.py (l'API) et l'évaluation appellent.
"""
import logging
import re
import time
import unicodedata
from dataclasses import dataclass, field

from app.config import RAGConfig
from app.exceptions import AlreadyIndexedError, EmptyQuestionError
from app.rag.llm import generate
from app.rag.loader import load_pdf
from app.rag.prompt import REFUSAL_MESSAGE, build_prompt
from app.rag.retriever import RetrievedChunk, retrieve
from app.rag.splitter import split_pages
from app.rag.vectorstore import build_index, index_exists, load_index, save_index

logger = logging.getLogger(__name__)


# ---------------------------------------------------------------- résultats

@dataclass
class IndexResult:
    """Résultat de l'indexation (champs de la réponse de POST /index)."""

    nb_pages: int
    nb_chunks: int
    duration_ms: int


@dataclass
class Source:
    """Une source affichée à l'étudiant (sources[] de POST /ask)."""

    page: int
    text: str     # extrait ≤ cfg.source_max_chars caractères
    score: float


@dataclass
class AnswerResult:
    """Résultat d'une question.

    Les 4 premiers champs = la réponse de POST /ask (contrat d'API).
    Les suivants servent UNIQUEMENT à l'évaluation et ne sont pas renvoyés par l'API.
    """

    answer: str
    refused: bool
    sources: list[Source]
    duration_ms: int
    # --- champs d'évaluation ---
    refusal_reason: str | None = None   # "threshold" (seuil) / "llm" (le LLM a refusé) / None
    partial_refusal: bool = False       # phrase de refus + d'autres informations
    has_citation: bool = False          # au moins une citation ([Page X] ou [Source N])
    cited_pages: list[int] = field(default_factory=list)
    invalid_cited_pages: list[int] = field(default_factory=list)  # citées mais non récupérées
    # Mode "source" : numéros [Source N] qui ne correspondent à aucun extrait
    # (ex. [Source 7] avec seulement 4 extraits). Laissés tels quels dans le texte.
    invalid_cited_sources: list[int] = field(default_factory=list)
    raw_answer: str = ""                # texte brut du LLM, AVANT conversion ("" si non appelé)
    retrieved: list[RetrievedChunk] = field(default_factory=list)  # tous les chunks + scores


# ---------------------------------------------------------------- indexation

def index_document(pdf_path: str, document_id: str, cfg: RAGConfig) -> IndexResult:
    """Lit le PDF, le découpe, calcule les embeddings et sauvegarde l'index FAISS."""
    start = time.perf_counter()
    # Vérification AVANT le calcul des embeddings (l'étape la plus coûteuse) :
    # inutile de travailler si on va refuser à la fin.
    if index_exists(document_id, cfg):
        raise AlreadyIndexedError(f"Un index existe déjà pour le document {document_id}.")

    pages = load_pdf(pdf_path)
    chunks = split_pages(pages, cfg)
    store = build_index(chunks, cfg)
    save_index(store, document_id, cfg)

    return IndexResult(nb_pages=len(pages), nb_chunks=len(chunks), duration_ms=_elapsed_ms(start))


# ---------------------------------------------------------------- question

def answer_question(question: str, document_id: str, cfg: RAGConfig) -> AnswerResult:
    """Répond à une question sur un document indexé (recherche + seuil + LLM + contrôles)."""
    start = time.perf_counter()

    # 1. Validation de la question.
    question = question.strip()
    if not question or len(question) > cfg.max_question_length:
        raise EmptyQuestionError(
            f"La question doit contenir entre 1 et {cfg.max_question_length} caractères."
        )

    # 2. Recherche des chunks les plus proches.
    store = load_index(document_id, cfg)           # INDEX_NOT_FOUND si absent
    retrieval = retrieve(store, question, cfg)

    # 3. Seuil : passage trop éloigné -> refus SANS appeler le LLM (rapide,
    #    et aucune chance d'hallucination).
    if retrieval.refused:
        return AnswerResult(
            answer=REFUSAL_MESSAGE, refused=True, sources=[], duration_ms=_elapsed_ms(start),
            refusal_reason="threshold", retrieved=retrieval.chunks,
        )

    # 4. Génération par le LLM.
    raw_answer = generate(build_prompt(question, retrieval.chunks, cfg.citation_mode), cfg)

    # 5. Mode "source" (v2) : le code remplace chaque [Source N] par [Page X].
    #    Le LLM n'a donc jamais à recopier un numéro de page, et la réponse
    #    garde le format [Page X] attendu par le contrat d'API.
    answer, invalid_sources = raw_answer, []
    if cfg.citation_mode == "source":
        answer, invalid_sources = convert_sources_to_pages(raw_answer, retrieval.chunks)

    # 6. Contrôle des citations : les pages citées doivent faire partie des
    #    pages réellement récupérées (sinon le LLM a inventé une référence).
    cited = extract_cited_pages(answer)
    retrieved_pages = {c.page for c in retrieval.chunks}
    invalid = sorted(set(cited) - retrieved_pages)
    if invalid or invalid_sources:
        # Choix : on garde la réponse et on mesure le problème (métrique
        # "exactitude des citations") avant de décider comment le corriger.
        logger.warning("Citations invalides : pages %s, sources %s (pages récupérées : %s)",
                       invalid, invalid_sources, sorted(retrieved_pages))

    common = dict(
        has_citation=bool(cited or invalid_sources), cited_pages=cited,
        invalid_cited_pages=invalid, invalid_cited_sources=invalid_sources,
        raw_answer=raw_answer, retrieved=retrieval.chunks,
    )

    # 7. Le LLM a-t-il refusé ?
    if is_full_refusal(answer):
        # Refus "pur" : on renvoie la phrase exacte, sans sources (comme le seuil).
        return AnswerResult(
            answer=REFUSAL_MESSAGE, refused=True, sources=[], duration_ms=_elapsed_ms(start),
            refusal_reason="llm", **common,
        )

    # 8. Réponse normale. Les sources viennent des chunks récupérés (le code),
    #    JAMAIS du texte généré : elles sont donc fiables.
    #    Filtrage par seuil (AFFICHAGE seulement, Observation 4 du journal) :
    #    un chunk sous le seuil n'est pas assez proche de la question ; l'afficher
    #    comme "source" dérouterait l'étudiant. Le LLM, lui, a bien reçu les top_k
    #    chunks, et `retrieved` les garde tous pour l'évaluation.
    #    Il reste au moins une source : le meilleur chunk a passé le seuil (étape 3).
    sources = [
        Source(page=c.page, text=make_excerpt(c.text, cfg.source_max_chars), score=c.score)
        for c in retrieval.chunks
        if c.score >= cfg.score_threshold
    ]
    return AnswerResult(
        answer=answer, refused=False, sources=sources, duration_ms=_elapsed_ms(start),
        # Refus partiel : la phrase de refus est là, mais avec d'autres infos.
        # On garde la réponse (elle peut être utile) et on le signale pour l'évaluation.
        partial_refusal=contains_refusal(answer), **common,
    )


# ---------------------------------------------------------------- outils

def _normalize(text: str) -> str:
    """Normalise un texte pour comparer des phrases : minuscules, sans ponctuation ni espaces multiples.

    Pourquoi : Mistral écrit souvent l'apostrophe typographique (’ au lieu de '),
    oublie le point final, ou met des guillemets. Ce ne sont pas de vraies
    différences : on les efface avant de comparer.
    """
    text = unicodedata.normalize("NFC", text).lower()
    # \w garde les lettres (accents compris) et les chiffres ; tout le reste
    # (ponctuation, apostrophes, guillemets) devient un espace.
    text = re.sub(r"[^\w]+", " ", text)
    return " ".join(text.split())


_REFUSAL_NORMALIZED = _normalize(REFUSAL_MESSAGE)


def is_full_refusal(answer: str) -> bool:
    """Vrai si la réponse se limite à la phrase de refus (à la ponctuation/casse/espaces près)."""
    return _normalize(answer) == _REFUSAL_NORMALIZED


def contains_refusal(answer: str) -> bool:
    """Vrai si la phrase de refus apparaît quelque part dans la réponse."""
    return _REFUSAL_NORMALIZED in _normalize(answer)


# [Page 3], [page 3], [Pages 3 et 4], [Page 3, 4], [Pages 3-4]...
_CITATION = re.compile(r"\[\s*pages?\s+(\d+(?:\s*(?:,|et|-|–)\s*\d+)*)\s*\]", re.IGNORECASE)


def extract_cited_pages(answer: str) -> list[int]:
    """Renvoie les numéros de pages cités sous la forme [Page X] (triés, sans doublon)."""
    pages = set()
    for match in _CITATION.finditer(answer):
        pages.update(int(n) for n in re.findall(r"\d+", match.group(1)))
    return sorted(pages)


# [Source 1], [source 2], [Sources 1 et 3], [Source 1, 2]...
_SOURCE_CITATION = re.compile(r"\[\s*sources?\s+(\d+(?:\s*(?:,|et|-|–)\s*\d+)*)\s*\]", re.IGNORECASE)


def convert_sources_to_pages(answer: str, chunks: list[RetrievedChunk]) -> tuple[str, list[int]]:
    """Remplace chaque [Source N] par [Page X], X = page du N-ième chunk (N commence à 1).

    Renvoie (texte converti, numéros de sources invalides).
    Une citation dont un numéro n'existe pas (N = 0 ou N > nombre de chunks) est
    laissée TELLE QUELLE dans le texte et signalée comme invalide : on ne
    corrige pas en silence ce qu'on veut pouvoir mesurer.
    """
    invalid: set[int] = set()

    def replace(match: re.Match) -> str:
        numbers = [int(n) for n in re.findall(r"\d+", match.group(1))]
        bad = [n for n in numbers if not 1 <= n <= len(chunks)]
        if bad:
            invalid.update(bad)
            return match.group(0)  # on ne touche pas au texte
        # Plusieurs sources peuvent venir de la même page : on évite les doublons
        # tout en gardant l'ordre de citation.
        pages = list(dict.fromkeys(chunks[n - 1].page for n in numbers))
        return " ".join(f"[Page {p}]" for p in pages)

    return _SOURCE_CITATION.sub(replace, answer), sorted(invalid)


def make_excerpt(text: str, max_chars: int) -> str:
    """Raccourcit un chunk à max_chars caractères max, sans couper un mot en deux."""
    text = " ".join(text.split())  # retire retours à la ligne et espaces multiples
    if len(text) <= max_chars:
        return text
    cut = text[: max_chars - 1]    # -1 : place pour le caractère "…"
    last_space = cut.rfind(" ")
    if last_space > max_chars // 2:  # on ne recule pas trop si le mot est très long
        cut = cut[:last_space]
    return cut.rstrip() + "…"


def _elapsed_ms(start: float) -> int:
    """Temps écoulé depuis `start` (time.perf_counter), en millisecondes."""
    return int((time.perf_counter() - start) * 1000)
