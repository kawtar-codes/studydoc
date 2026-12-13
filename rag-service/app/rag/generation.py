"""Génération à partir d'une conversation : note de révision (A) et quiz (B).

AJOUT (aucune fonction existante n'est modifiée) : ce module réutilise
load_index, retrieve, generate, convert_sources_to_pages et extract_cited_pages
tels quels. Les limites de longueur et de durée propres à la génération sont
passées au LLM par une COPIE de la config (dataclasses.replace) : les valeurs
par défaut de config.py ne changent pas, /ask garde son comportement.

Mêmes règles anti-hallucination que /ask :
  - le LLM ne reçoit que des extraits du document (et la conversation pour la note) ;
  - il cite [Source N] ; le CODE convertit en [Page X] ;
  - le code vérifie ce qu'il renvoie : pages parmi les extraits donnés, JSON
    valide pour le quiz. Une question douteuse est retirée, jamais complétée.
"""
import json
import logging
import re
import time
from dataclasses import dataclass, field, replace

from langchain_core.messages import BaseMessage
from langchain_core.prompts import ChatPromptTemplate

from app.config import RAGConfig
from app.exceptions import (
    ConversationTooLongError,
    EmptyConversationError,
    GenerationFailedError,
)
from app.rag.llm import generate
from app.rag.pipeline import (
    _normalize,
    contains_refusal,
    convert_sources_to_pages,
    extract_cited_pages,
    is_full_refusal,
)
from app.rag.prompt import REFUSAL_MESSAGE, format_context
from app.rag.retriever import RetrievedChunk, retrieve
from app.rag.vectorstore import load_index

logger = logging.getLogger(__name__)


# ---------------------------------------------------------------- limites

@dataclass(frozen=True)
class GenerationLimits:
    """Limites de la génération. Valeurs de départ proposées par l'équipe IA,
    à ajuster APRÈS les mesures sur un PC sans GPU (scripts/measure_generation.py).

    Ordre de grandeur (qwen2.5:3b sur CPU) : lecture ~20 tokens/s, écriture
    ~7,9 tokens/s, et ~3,5 caractères par token en français.
    """

    max_turns: int = 10                 # échanges question/réponse au plus
    max_conversation_chars: int = 6000  # questions + réponses, au plus
    max_question_chars: int = 1000      # comme /ask
    note_passages: int = 6              # extraits donnés au LLM pour la note
    note_max_tokens: int = 700          # longueur max de la note
    quiz_passages: int = 8              # extraits donnés au LLM pour le quiz
    quiz_min_count: int = 3
    quiz_max_count: int = 15
    quiz_tokens_per_item: int = 80      # longueur max du quiz = count x 80 + 100
    # Durée TOTALE max d'un appel au LLM pour la génération. Express coupe ces
    # routes plus tard (GENERATION_TIMEOUT_MS) pour renvoyer une erreur propre.
    llm_timeout_s: float = 210.0
    # Contrôles d'une question de quiz
    quiz_question_max_chars: int = 300
    quiz_answer_max_chars: int = 600
    # Part minimale des mots "pleins" de la réponse qui doivent apparaître dans
    # les extraits cités. Sous ce seuil, la réponse vient probablement de la
    # mémoire du modèle et pas du document : la question est retirée.
    quiz_min_word_overlap: float = 0.5


LIMITS = GenerationLimits()


# ---------------------------------------------------------------- entrées / sorties

@dataclass
class ConversationTurn:
    """Un échange de la conversation, tel que l'application l'a enregistré."""

    question: str
    answer: str
    pages: list[int] = field(default_factory=list)


@dataclass
class NoteResult:
    title: str
    body: str                     # Markdown, citations [Page X]
    cited_pages: list[int]
    duration_ms: int
    # --- champs de contrôle (non renvoyés par l'API) ---
    raw_answer: str = ""
    invalid_cited_sources: list[int] = field(default_factory=list)
    passages: list[RetrievedChunk] = field(default_factory=list)


@dataclass
class QuizItem:
    question: str
    answer: str
    pages: list[int]
    basis: str                    # "conversation" | "document"


@dataclass
class QuizResult:
    items: list[QuizItem]
    duration_ms: int
    # --- champs de contrôle (non renvoyés par l'API) ---
    raw_answer: str = ""
    rejected: list[str] = field(default_factory=list)   # raison de chaque question retirée
    passages: list[RetrievedChunk] = field(default_factory=list)


# ---------------------------------------------------------------- conversation

_PAGE_TAG = re.compile(r"\s*\[\s*pages?\s+[\d\s,et\-–]+\]", re.IGNORECASE)


def clean_conversation(turns: list[ConversationTurn], limits: GenerationLimits = LIMITS,
                       allow_empty: bool = False) -> list[ConversationTurn]:
    """Garde les échanges utiles et vérifie les limites.

    - Les refus ("Je ne trouve pas...") et les échanges vides sont retirés :
      ils n'apportent rien à une note ou à un quiz.
    - Les [Page X] des réponses sont retirés : dans le prompt, les seules
      citations possibles sont les [Source N] des extraits (même règle que /ask).
    """
    kept = []
    for turn in turns:
        question = " ".join((turn.question or "").split())
        answer = _PAGE_TAG.sub("", turn.answer or "").strip()
        if not question or not answer or is_full_refusal(answer):
            continue
        if len(question) > limits.max_question_chars:
            raise ConversationTooLongError(
                f"Une question dépasse {limits.max_question_chars} caractères."
            )
        kept.append(ConversationTurn(question=question, answer=answer, pages=list(turn.pages or [])))

    if not kept and not allow_empty:
        raise EmptyConversationError("La conversation ne contient aucun échange exploitable.")
    if len(kept) > limits.max_turns:
        raise ConversationTooLongError(
            f"La conversation compte {len(kept)} échanges : {limits.max_turns} au plus."
        )
    total = sum(len(t.question) + len(t.answer) for t in kept)
    if total > limits.max_conversation_chars:
        raise ConversationTooLongError(
            f"La conversation fait {total} caractères : {limits.max_conversation_chars} au plus."
        )
    return kept


# ---------------------------------------------------------------- extraits

def passages_for_questions(store, questions: list[str], cfg: RAGConfig, limit: int) -> list[RetrievedChunk]:
    """Extraits retrouvés pour les questions de la conversation (même recherche que /ask).

    Pour chaque question : les chunks au-dessus du seuil (au moins le meilleur).
    On prend ensuite tour à tour le 1er de chaque question, puis le 2e..., pour
    que chaque échange soit représenté, sans doublon, jusqu'à `limit`.
    """
    per_question = []
    for question in questions:
        chunks = retrieve(store, question, cfg).chunks
        good = [c for c in chunks if c.score >= cfg.score_threshold] or chunks[:1]
        per_question.append(good)

    chosen: dict[int, RetrievedChunk] = {}
    rank = 0
    while len(chosen) < limit and any(rank < len(chunks) for chunks in per_question):
        for chunks in per_question:
            if rank < len(chunks) and chunks[rank].chunk_id not in chosen and len(chosen) < limit:
                chosen[chunks[rank].chunk_id] = chunks[rank]
        rank += 1
    return list(chosen.values())


def spread_passages(store, exclude: set[int], count: int, min_chars: int = 60) -> list[RetrievedChunk]:
    """`count` chunks répartis régulièrement dans tout le document (hors `exclude`).

    Sert au quiz : sans eux, les questions ne porteraient que sur ce qui a
    déjà été demandé. Les chunks trop courts (titres, pieds de page) sont ignorés.
    """
    if count <= 0:
        return []
    docs = [store.docstore.search(doc_id) for doc_id in store.index_to_docstore_id.values()]
    candidates = sorted(
        (d for d in docs
         if hasattr(d, "metadata") and d.metadata.get("chunk_id") not in exclude
         and len(d.page_content.strip()) >= min_chars),
        key=lambda d: d.metadata["chunk_id"],
    )
    if not candidates:
        return []
    step = len(candidates) / min(count, len(candidates))
    picked = [candidates[int(i * step)] for i in range(min(count, len(candidates)))]
    # score=0.0 : ces extraits ne viennent pas d'une recherche.
    return [RetrievedChunk(text=d.page_content, page=d.metadata["page"],
                           chunk_id=d.metadata["chunk_id"], score=0.0) for d in picked]


def _in_document_order(chunks: list[RetrievedChunk]) -> list[RetrievedChunk]:
    """Source 1, 2, 3... dans l'ordre du document : la note suit le cours."""
    return sorted(chunks, key=lambda c: (c.page, c.chunk_id))


# ---------------------------------------------------------------- A. note

_LANG = {"fr": "en français", "en": "in English"}

NOTE_SYSTEM = """Tu rédiges une note de révision pour un étudiant, à partir d'extraits d'un document et d'une conversation où il a posé des questions sur ce document.

Règles à respecter strictement :
1. Utilise UNIQUEMENT les informations des extraits. La conversation sert à savoir ce qui intéresse l'étudiant ; si une réponse de la conversation contient une information absente des extraits, ne la reprends pas.
2. N'invente rien : aucun chiffre, aucune date, aucune règle qui n'apparaît pas dans les extraits.
3. Après chaque information, cite l'extrait d'où elle vient sous la forme [Source N], où N est le numéro indiqué devant l'extrait (par exemple [Source 1]).
4. Format Markdown : une première ligne de titre qui commence par "# ", puis quelques sections "## " avec des listes à puces courtes. Pas d'introduction ni de conclusion.
5. Rédige {language}, de façon concise.
6. Si les extraits ne contiennent aucune information utile, réponds exactement, sans rien ajouter :
{refusal}"""

NOTE_USER = """Extraits du document :

{context}

Conversation de l'étudiant :

{conversation}

Rédige la note de révision."""


def format_conversation(turns: list[ConversationTurn]) -> str:
    return "\n\n".join(f"Question {i} : {t.question}\nRéponse {i} : {t.answer}"
                       for i, t in enumerate(turns, start=1))


def build_note_prompt(turns: list[ConversationTurn], passages: list[RetrievedChunk],
                      language: str) -> list[BaseMessage]:
    prompt = ChatPromptTemplate.from_messages([("system", NOTE_SYSTEM), ("human", NOTE_USER)])
    return prompt.format_messages(
        language=_LANG.get(language, _LANG["fr"]), refusal=REFUSAL_MESSAGE,
        context=format_context(passages, "source"), conversation=format_conversation(turns),
    )


def split_title(markdown: str, fallback: str) -> tuple[str, str]:
    """Sépare la ligne "# Titre" du reste. Sans titre, on prend `fallback`."""
    lines = markdown.strip().splitlines()
    if lines and lines[0].lstrip().startswith("#"):
        title = lines[0].lstrip("# ").strip()
        body = "\n".join(lines[1:]).strip()
        if title:
            return title[:120], body
    return fallback[:120], markdown.strip()


def generate_note(document_id: str, turns: list[ConversationTurn], cfg: RAGConfig,
                  language: str = "fr", limits: GenerationLimits = LIMITS) -> NoteResult:
    """Proposition A : note de révision à partir de toute la conversation."""
    start = time.perf_counter()
    turns = clean_conversation(turns, limits)

    store = load_index(document_id, cfg)                       # INDEX_NOT_FOUND si absent
    passages = _in_document_order(
        passages_for_questions(store, [t.question for t in turns], cfg, limits.note_passages)
    )

    gen_cfg = replace(cfg, llm_max_tokens=limits.note_max_tokens, llm_timeout_s=limits.llm_timeout_s)
    raw = generate(build_note_prompt(turns, passages, language), gen_cfg)  # LLM_UNAVAILABLE

    if not raw.strip() or is_full_refusal(raw):
        raise GenerationFailedError("Le modèle n'a pas trouvé de quoi rédiger une note dans les extraits.")

    text, invalid_sources = convert_sources_to_pages(raw, passages)
    if invalid_sources:
        # Comme /ask : laissé visible, mesuré, pas corrigé en silence.
        logger.warning("Note : citations invalides %s (%d extraits)", invalid_sources, len(passages))
    valid_pages = {c.page for c in passages}
    cited = [p for p in extract_cited_pages(text) if p in valid_pages]

    title, body = split_title(text, fallback=f"Note : {turns[0].question}")
    if not body:
        raise GenerationFailedError("La note générée est vide.")
    return NoteResult(title=title, body=body, cited_pages=cited, duration_ms=_elapsed_ms(start),
                      raw_answer=raw, invalid_cited_sources=invalid_sources, passages=passages)


# ---------------------------------------------------------------- B. quiz

QUIZ_SYSTEM = """Tu écris des questions de révision pour un étudiant, à partir d'extraits d'un document.

Règles à respecter strictement :
1. Chaque question et sa réponse viennent UNIQUEMENT des extraits. N'utilise jamais tes connaissances générales.
2. N'invente rien : aucun chiffre, aucune date, aucune règle qui n'apparaît pas dans les extraits.
3. La réponse est courte (une ou deux phrases) et reprend les mots des extraits.
4. Pour chaque question, indique dans "sources" le ou les numéros des extraits qui contiennent la réponse.
5. Écris {language}.
6. S'il n'y a pas assez d'informations pour {count} questions, écris-en moins. Ne complète jamais avec des questions inventées.
7. Réponds UNIQUEMENT avec un tableau JSON, sans texte avant ni après, de cette forme :
[{{"question": "...", "answer": "...", "sources": [1]}}]"""

QUIZ_USER = """Extraits du document :

{context}

Écris au plus {count} questions."""


def build_quiz_prompt(passages: list[RetrievedChunk], count: int, language: str) -> list[BaseMessage]:
    prompt = ChatPromptTemplate.from_messages([("system", QUIZ_SYSTEM), ("human", QUIZ_USER)])
    return prompt.format_messages(
        language=_LANG.get(language, _LANG["fr"]), count=count,
        context=format_context(passages, "source"),
    )


def parse_json_items(raw: str) -> tuple[list, bool]:
    """Lit la liste JSON produite par le LLM. Renvoie (objets, json_valide).

    Un modèle de 3B entoure souvent le JSON de ``` ou de texte, ou le coupe en
    plein milieu (limite de tokens). On essaie d'abord le tableau entier ; s'il
    est invalide, on récupère un à un les objets {...} complets et valides.
    Un objet abîmé est perdu, jamais "réparé".
    """
    text = re.sub(r"```(?:json)?", "", raw).strip()
    start, end = text.find("["), text.rfind("]")
    if start != -1 and end > start:
        try:
            data = json.loads(text[start:end + 1])
            if isinstance(data, list):
                return data, True
        except json.JSONDecodeError:
            pass
    items = []
    for candidate in _balanced_objects(text):
        try:
            items.append(json.loads(candidate))
        except json.JSONDecodeError:
            continue
    return items, False


def _balanced_objects(text: str):
    """Les sous-chaînes {...} de premier niveau (accolades équilibrées, hors chaînes)."""
    depth, begin, in_string, escaped = 0, -1, False, False
    for i, ch in enumerate(text):
        if in_string:
            if escaped:
                escaped = False
            elif ch == "\\":
                escaped = True
            elif ch == '"':
                in_string = False
            continue
        if ch == '"':
            in_string = True
        elif ch == "{":
            if depth == 0:
                begin = i
            depth += 1
        elif ch == "}" and depth > 0:
            depth -= 1
            if depth == 0:
                yield text[begin:i + 1]


_WORD = re.compile(r"\w+")


def _content_words(text: str) -> set[str]:
    return {w for w in _WORD.findall(_normalize(text)) if len(w) >= 4 and not w.isdigit()}


def _numbers(text: str) -> set[str]:
    return set(re.findall(r"\d+(?:[.,]\d+)?", text))


def check_quiz_item(item, passages: list[RetrievedChunk], limits: GenerationLimits = LIMITS):
    """Vérifie une question du LLM. Renvoie (QuizItem sans basis, None) ou (None, raison).

    Contrôles, dans l'ordre :
      - forme : objet avec question, answer (textes non vides, longueurs max) et sources ;
      - sources : numéros entiers parmi les extraits donnés (1..n), au moins un ;
      - pas de refus dans la réponse ;
      - ancrage : chaque nombre de la réponse figure dans les extraits cités,
        et au moins `quiz_min_word_overlap` de ses mots pleins aussi.
    """
    if not isinstance(item, dict):
        return None, "pas un objet JSON"
    question, answer, sources = item.get("question"), item.get("answer"), item.get("sources")
    if not isinstance(question, str) or not isinstance(answer, str):
        return None, "question ou réponse manquante"
    question, answer = " ".join(question.split()), " ".join(answer.split())
    if not question or not answer:
        return None, "question ou réponse vide"
    if len(question) > limits.quiz_question_max_chars or len(answer) > limits.quiz_answer_max_chars:
        return None, "trop long"
    if isinstance(sources, int) and not isinstance(sources, bool):
        sources = [sources]
    if (not isinstance(sources, list) or not sources
            or not all(isinstance(n, int) and not isinstance(n, bool) for n in sources)):
        return None, "sources absentes ou mal formées"
    if not all(1 <= n <= len(passages) for n in sources):
        return None, f"source hors des extraits donnés : {sources}"
    if contains_refusal(answer) or contains_refusal(question):
        return None, "refus"

    # Des [Source N] dans le texte : convertis comme /ask ; un numéro invalide retire la question.
    question, bad_q = convert_sources_to_pages(question, passages)
    answer, bad_a = convert_sources_to_pages(answer, passages)
    if bad_q or bad_a:
        return None, "citation [Source N] invalide dans le texte"

    cited = [passages[n - 1] for n in dict.fromkeys(sources)]
    cited_text = _normalize(" ".join(c.text for c in cited))
    plain_answer = _PAGE_TAG.sub("", answer)
    missing_numbers = {n for n in _numbers(plain_answer)
                       if n not in _numbers(cited_text) and n.replace(",", ".") not in _numbers(cited_text)}
    if missing_numbers:
        return None, f"nombres absents des extraits cités : {sorted(missing_numbers)}"
    words = _content_words(plain_answer)
    if words:
        cited_words = _content_words(cited_text)
        overlap = len(words & cited_words) / len(words)
        if overlap < limits.quiz_min_word_overlap:
            return None, f"réponse peu ancrée dans les extraits ({overlap:.0%})"

    pages = sorted({c.page for c in cited})
    return QuizItem(question=question, answer=answer, pages=pages, basis=""), None


def generate_quiz(document_id: str, turns: list[ConversationTurn], count: int, cfg: RAGConfig,
                  language: str = "fr", limits: GenerationLimits = LIMITS) -> QuizResult:
    """Proposition B : questions-réponses à partir du document et de la conversation.

    Extraits : ceux retrouvés pour les questions de la conversation (basis
    "conversation"), complétés par des extraits répartis dans tout le document
    (basis "document"). La conversation peut être vide : quiz sur le document.
    """
    start = time.perf_counter()
    count = max(limits.quiz_min_count, min(limits.quiz_max_count, count))
    turns = clean_conversation(turns, limits, allow_empty=True)

    store = load_index(document_id, cfg)                       # INDEX_NOT_FOUND si absent
    n_passages = min(limits.quiz_passages, count + 2)
    from_conversation = passages_for_questions(
        store, [t.question for t in turns], cfg, limit=(n_passages + 1) // 2 if turns else 0,
    )
    conversation_ids = {c.chunk_id for c in from_conversation}
    from_document = spread_passages(store, conversation_ids, n_passages - len(from_conversation))
    passages = _in_document_order(from_conversation + from_document)
    if not passages:
        raise GenerationFailedError("Le document ne contient pas d'extrait exploitable.")

    gen_cfg = replace(cfg, llm_max_tokens=count * limits.quiz_tokens_per_item + 100,
                      llm_timeout_s=limits.llm_timeout_s)
    raw = generate(build_quiz_prompt(passages, count, language), gen_cfg)   # LLM_UNAVAILABLE

    raw_items, valid_json = parse_json_items(raw)
    rejected = [] if valid_json else ["JSON invalide : objets récupérés un à un"]
    items, seen = [], set()
    for raw_item in raw_items:
        item, reason = check_quiz_item(raw_item, passages, limits)
        if item is None:
            rejected.append(reason)
            continue
        key = _normalize(item.question)
        if key in seen:
            rejected.append("doublon")
            continue
        seen.add(key)
        sources = {passages[n - 1].chunk_id for n in _source_numbers(raw_item)}
        item.basis = "conversation" if sources & conversation_ids else "document"
        items.append(item)
        if len(items) == count:
            break

    if rejected:
        logger.warning("Quiz : %d question(s) retirée(s) : %s", len(rejected), rejected)
    if not items:
        raise GenerationFailedError("Aucune question vérifiable n'a pu être générée à partir du document.")
    return QuizResult(items=items, duration_ms=_elapsed_ms(start), raw_answer=raw,
                      rejected=rejected, passages=passages)


def _source_numbers(item: dict) -> list[int]:
    sources = item.get("sources")
    return [sources] if isinstance(sources, int) else list(sources)


def _elapsed_ms(start: float) -> int:
    return int((time.perf_counter() - start) * 1000)
