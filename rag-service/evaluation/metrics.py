"""Métriques d'évaluation de la recherche (retrieval), sans LLM.

Toutes les fonctions sont PURES : elles reçoivent des listes (pages, textes,
rangs) et renvoient des nombres. Elles ne chargent aucun modèle ni fichier,
ce qui les rend faciles à tester et à expliquer.

Vocabulaire :
  - rang : position (à partir de 1) du premier chunk pertinent dans la liste
    triée renvoyée par FAISS ; None si aucun chunk récupéré n'est pertinent.
  - Recall@K : proportion de questions dont le rang est <= K
    (« la bonne information est-elle dans les K premiers chunks ? »).
  - MRR (Mean Reciprocal Rank) : moyenne de 1/rang (0 si non trouvé).
    Récompense une bonne réponse placée tôt : rang 1 -> 1, rang 2 -> 0,5...
"""
import re
import unicodedata
from collections.abc import Sequence


def normalize_text(text: str) -> str:
    """Met un texte sous une forme comparable : minuscules, espaces et apostrophes unifiés.

    Le texte extrait d'un PDF contient des retours à la ligne au milieu des
    phrases (et des cellules de tableau sur des lignes séparées) : on remplace
    toute suite d'espaces / retours à la ligne par un seul espace. Utilisée à
    la fois par validate_questions.py et par les métriques : un passage est
    comparé exactement de la même façon aux deux endroits.
    """
    text = unicodedata.normalize("NFC", text).replace("’", "'").lower()
    return re.sub(r"\s+", " ", text).strip()


def first_page_rank(retrieved_pages: Sequence[int], expected_pages: Sequence[int]) -> int | None:
    """Rang du premier chunk dont la page fait partie des pages attendues (None si aucun).

    Une seule page attendue suffit : si la réponse est sur les pages 3 et 4
    (article à cheval), récupérer un chunk de l'une OU l'autre compte.
    """
    expected = set(expected_pages)
    for rank, page in enumerate(retrieved_pages, start=1):
        if page in expected:
            return rank
    return None


def first_passage_rank(chunk_texts: Sequence[str], passage: str) -> int | None:
    """Rang du premier chunk qui contient le passage attendu en entier (None si aucun).

    Plus strict que le rang par page : si une limite de chunk coupe le passage
    en deux, aucun chunk ne le contient en entier -> None. C'est voulu : cela
    mesure l'effet du découpage (expérience 2).
    """
    target = normalize_text(passage)
    if not target:
        return None
    for rank, text in enumerate(chunk_texts, start=1):
        if target in normalize_text(text):
            return rank
    return None


def recall_at_k(ranks: Sequence[int | None], k: int) -> float:
    """Proportion des questions dont le rang est <= k (0.0 si la liste est vide)."""
    if not ranks:
        return 0.0
    return sum(r is not None and r <= k for r in ranks) / len(ranks)


def mrr(ranks: Sequence[int | None]) -> float:
    """Moyenne de 1/rang ; une question non trouvée compte pour 0 (0.0 si liste vide)."""
    if not ranks:
        return 0.0
    return sum(1 / r if r is not None else 0.0 for r in ranks) / len(ranks)


def compare_ranks(ranks_a: Sequence[int | None], ranks_b: Sequence[int | None]) -> tuple[int, int, int]:
    """Compare deux configurations question par question : (A meilleure, B meilleure, égalité).

    Les deux listes sont alignées (même question au même indice). Un rang plus
    petit est meilleur ; « non trouvé » (None) est pire que n'importe quel rang.
    Avec peu de questions, ce décompte est plus parlant qu'une différence de
    moyennes : on voit si un écart vient de 1 question ou de 5.
    """
    if len(ranks_a) != len(ranks_b):
        raise ValueError("Les deux listes de rangs doivent avoir la même longueur.")
    worst = float("inf")
    a_better = b_better = ties = 0
    for a, b in zip(ranks_a, ranks_b):
        a_val = worst if a is None else a
        b_val = worst if b is None else b
        if a_val < b_val:
            a_better += 1
        elif b_val < a_val:
            b_better += 1
        else:
            ties += 1
    return a_better, b_better, ties


def truncated_char_offset(token_offsets: Sequence[tuple[int, int]], max_tokens: int) -> int | None:
    """Position (en caractères) à partir de laquelle le texte est ignoré par le modèle.

    `token_offsets` = (début, fin) en caractères de chaque token du texte, SANS
    les tokens spéciaux ; `max_tokens` = nombre de tokens de texte que le modèle
    garde réellement. Renvoie None si le texte n'est pas tronqué.
    """
    if len(token_offsets) <= max_tokens:
        return None
    # Le texte gardé s'arrête à la fin du dernier token conservé.
    return token_offsets[max_tokens - 1][1]


# ---------------------------------------------------------------- génération (expérience 3)

def contains_fact(answer: str, variants: Sequence[str]) -> bool:
    """Vrai si une des formes acceptées du fait est dans la réponse (en mots entiers).

    Les citations sont retirées d'abord : le « 5 » de [Page 5] n'est pas une réponse.
    Le texte doit être entier : « 5 » ne doit être trouvé ni dans « 15 » ni dans « 2,5 ».
    """
    text = re.sub(r"\[\s*(?:pages?|sources?)\b[^\]]*\]", " ", answer, flags=re.IGNORECASE)
    text = normalize_text(re.sub(r"[*`]", "", text))   # gras et code Markdown
    for variant in variants:
        target = normalize_text(variant)
        # « _le » commence par un symbole : il peut suivre un mot (cree_le).
        left = r"(?<!\w)(?<!\d[.,])" if target[0].isalnum() else ""
        if re.search(left + re.escape(target) + r"(?!\w)(?![.,]\d)", text):
            return True
    return False


def propose_verdict(answer: str, facts: Sequence[Sequence[str]]) -> str:
    """Verdict proposé : tous les faits -> correcte, une partie -> partielle, aucun -> fausse.

    Ce n'est qu'une proposition : la note finale est donnée à la main.
    """
    found = sum(contains_fact(answer, variants) for variants in facts)
    if facts and found == len(facts):
        return "correcte"
    return "partielle" if found else "fausse"


def citations_in_context(has_citation: bool, invalid_pages: Sequence[int],
                         invalid_sources: Sequence[int]) -> bool | None:
    """Vrai si toutes les citations renvoient à un extrait récupéré (None sans citation)."""
    if not has_citation:
        return None
    return not invalid_pages and not invalid_sources


def citations_correct(in_context: bool | None, cited_pages: Sequence[int],
                      expected_pages: Sequence[int]) -> bool | None:
    """Vrai si, en plus, toutes les pages citées sont attendues (None sans citation)."""
    if in_context is None:
        return None
    return in_context and set(cited_pages) <= set(expected_pages)
