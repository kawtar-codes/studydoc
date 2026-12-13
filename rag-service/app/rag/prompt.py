"""Prompt anti-hallucination envoyé au LLM.

Deux versions, choisies par cfg.citation_mode :
- "page"   (v1) : extraits précédés de [Page X], le LLM cite [Page X].
- "source" (v2) : extraits précédés de [Source N], le LLM cite [Source N] ;
                  le pipeline convertit ensuite [Source N] -> [Page X].
"""
from langchain_core.messages import BaseMessage
from langchain_core.prompts import ChatPromptTemplate

from app.rag.retriever import RetrievedChunk

# Phrase de refus : UNIQUE source de vérité. Le prompt, le pipeline (détection
# du refus) et les tests importent cette constante -> aucune faute de frappe
# possible entre les fichiers.
REFUSAL_MESSAGE = "Je ne trouve pas cette information dans le document."

CITATION_MODES = ("page", "source")

# Règle de citation, différente selon la version du prompt.
_CITATION_RULE = {
    "page": "Après chaque information, cite la page d'où elle vient sous la forme [Page X], "
            "en utilisant le numéro de page indiqué devant l'extrait.",
    # v2 : le LLM ne voit plus de numéro de page, seulement des petits numéros
    # 1..k. Il ne peut donc plus confondre une page avec un numéro d'article.
    "source": "Après chaque information, cite l'extrait d'où elle vient sous la forme [Source N], "
              "où N est le numéro indiqué devant l'extrait (par exemple [Source 1]).",
}


def _system_rules(citation_mode: str) -> str:
    """Message "système" : les règles du LLM. Chaque règle vise un risque d'hallucination."""
    return f"""Tu es un assistant qui répond aux questions d'étudiants à partir d'extraits d'un document.

Règles à respecter strictement :
1. Réponds UNIQUEMENT à partir des extraits fournis. N'utilise jamais tes connaissances générales.
2. N'invente rien : aucun chiffre, aucune date, aucune règle qui n'apparaît pas dans les extraits.
3. {_CITATION_RULE[citation_mode]}
4. Réponds en français, de façon concise (quelques phrases au maximum).
5. Si les extraits ne permettent pas de répondre à la question, réponds exactement, sans rien ajouter :
{REFUSAL_MESSAGE}"""


# Message "utilisateur" : le contexte (extraits) puis la question.
USER_TEMPLATE = """Extraits du document :

{context}

Question : {question}"""


def format_context(chunks: list[RetrievedChunk], citation_mode: str) -> str:
    """Met les chunks en forme, chacun précédé de son étiquette, séparés par ---.

    - "page"   : [Page 4]   (numéro de page réel)
    - "source" : [Source 1] (position dans la liste ; Source 1 = meilleur score)
    """
    if citation_mode == "page":
        labels = [f"[Page {c.page}]" for c in chunks]
    else:
        labels = [f"[Source {i}]" for i in range(1, len(chunks) + 1)]
    return "\n\n---\n\n".join(f"{label}\n{c.text}" for label, c in zip(labels, chunks))


def build_prompt(question: str, chunks: list[RetrievedChunk], citation_mode: str) -> list[BaseMessage]:
    """Construit les messages (système + utilisateur) à envoyer au LLM."""
    if citation_mode not in CITATION_MODES:
        raise ValueError(f"citation_mode inconnu : {citation_mode!r} (attendu : {CITATION_MODES})")
    prompt = ChatPromptTemplate.from_messages(
        [("system", _system_rules(citation_mode)), ("human", USER_TEMPLATE)]
    )
    return prompt.format_messages(context=format_context(chunks, citation_mode), question=question)
