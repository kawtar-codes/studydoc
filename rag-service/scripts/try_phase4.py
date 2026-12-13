"""Essai manuel du pipeline complet avec le VRAI LLM (Ollama doit être lancé).

Usage :
    python scripts/try_phase4.py [pdf] [--model qwen2.5:3b] [--top-k 3] [--citation-mode page|source]

Les options permettent de comparer des réglages sans modifier app/config.py
(les valeurs par défaut sont celles de RAGConfig).
L'index est créé dans un dossier temporaire (supprimé à la fin) pour ne pas
polluer data/faiss_indexes/.
"""
import argparse
import sys
import tempfile
from dataclasses import replace
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from langchain_core.messages import HumanMessage

from app.config import RAGConfig
from app.exceptions import LLMUnavailableError
from app.rag.llm import generate, is_ollama_available
from app.rag.pipeline import AnswerResult, answer_question, index_document
from app.rag.prompt import CITATION_MODES

# (question, pages attendues) ; None = hors sujet -> on attend un REFUS.
# "redoubler" : l'article 16 est à cheval sur les pages 3 et 4 (Observation 0).
QUESTIONS = [
    ("J'ai combien de temps pour justifier une absence ?", [2]),
    ("Un retard de 20 minutes compte comme quoi ?", [2]),
    ("Quelle est la note maximale après un rattrapage ?", [3]),
    ("Combien de fois peut-on redoubler en cycle ingénieur ?", [3, 4]),
    ("Combien de livres puis-je emprunter ?", [4]),
    ("Combien de temps dure la soutenance du PFE ?", [4]),
    ("Que risque-t-on si on utilise ChatGPT sans le citer dans un rapport ?", [5]),
    ("Quel est le prix du ticket du restaurant universitaire ?", None),
]


def citation_in_context(res: AnswerResult) -> bool:
    """Vérification 1 : toutes les citations renvoient à un extrait réellement récupéré."""
    return res.has_citation and not res.invalid_cited_pages and not res.invalid_cited_sources


def citation_correct(res: AnswerResult, expected: list[int]) -> bool:
    """Vérification 2 (plus stricte) : toutes les pages citées font partie des pages attendues.

    Une citation peut être "dans le contexte" (page récupérée) mais fausse :
    le LLM a cité un extrait récupéré qui ne contient pas la réponse.
    """
    return citation_in_context(res) and set(res.cited_pages) <= set(expected)


def main(pdf_path: str, overrides: dict) -> None:
    """Indexe le PDF puis pose chaque question au LLM et affiche les contrôles."""
    with tempfile.TemporaryDirectory() as tmp:
        # replace() crée une copie de la config par défaut en changeant
        # seulement les champs donnés en option.
        cfg = replace(RAGConfig(index_dir=tmp), **overrides)
        if not is_ollama_available(cfg):
            sys.exit(f"Ollama ou le modèle '{cfg.llm_model}' indisponible sur {cfg.ollama_url}.")

        idx = index_document(pdf_path, "reglement", cfg)
        print(f"Indexé : {idx.nb_pages} pages, {idx.nb_chunks} chunks en {idx.duration_ms} ms")
        print(f"LLM : {cfg.llm_model} (température {cfg.llm_temperature}) | top_k {cfg.top_k} | "
              f"seuil {cfg.score_threshold} | citations : {cfg.citation_mode} | "
              f"timeout {cfg.llm_timeout_s:.0f} s")

        # Préchauffage : le 1er appel charge le modèle en RAM (plusieurs secondes).
        # On le fait avant les mesures pour que les durées affichées soient
        # celles d'un service déjà démarré.
        print(f"Préchauffage de {cfg.llm_model}...", end=" ", flush=True)
        generate([HumanMessage("Bonjour")], cfg)
        print("ok\n")

        results = []  # (résultat, pages attendues)
        nb_errors = 0
        for i, (question, expected) in enumerate(QUESTIONS, 1):
            attendu = "hors sujet (REFUS attendu)" if expected is None else f"pages {expected}"
            print("=" * 90)
            print(f"Q{i}. {question}   [attendu : {attendu}]")
            try:
                res = answer_question(question, "reglement", cfg)
            except LLMUnavailableError as e:
                # Une question en échec ne doit pas faire perdre les autres résultats.
                nb_errors += 1
                print(f"  ERREUR LLM_UNAVAILABLE : {e.message}")
                continue
            results.append((res, expected))

            print(f"Réponse : {res.answer}")
            if res.raw_answer and res.raw_answer != res.answer:
                print(f"  (brute : {res.raw_answer})")   # avant conversion [Source N] -> [Page X]
            refus = f"True ({res.refusal_reason})" if res.refused else "False"
            print(f"  refused            : {refus}" + ("   ⚠ refus partiel" if res.partial_refusal else ""))
            print(f"  pages récupérées   : {[c.page for c in res.retrieved]}")
            print(f"  pages citées       : {res.cited_pages}"
                  + (f"   sources invalides : {res.invalid_cited_sources}" if res.invalid_cited_sources else ""))

            if res.refusal_reason == "threshold":
                print("  citations          : — (LLM non appelé)")
            elif res.refused:
                print("  citations          : — (refus du LLM)")
            elif not res.has_citation:
                print("  citations          : AUCUNE")
            else:
                ok_ctx = "oui" if citation_in_context(res) else "NON"
                ok_exp = "oui" if expected and citation_correct(res, expected) else "NON"
                print(f"  dans le contexte   : {ok_ctx}")
                print(f"  correcte           : {ok_exp}")
            print(f"  durée              : {res.duration_ms / 1000:.1f} s")

        # ---------------------------------------------------------- résumé
        answered = [(r, e) for r, e in results if not r.refused]
        llm_called = [r for r, _ in results if r.refusal_reason != "threshold"]
        n = len(answered)
        print("=" * 90)
        print(f"RÉSUMÉ  ({cfg.llm_model}, top_k {cfg.top_k}, citations : {cfg.citation_mode})")
        print(f"  Questions traitées                 : {len(results)} / {len(QUESTIONS)}"
              f"  (erreurs LLM : {nb_errors})")
        print(f"  Refus (seuil / LLM)                : "
              f"{sum(r.refusal_reason == 'threshold' for r, _ in results)} / "
              f"{sum(r.refusal_reason == 'llm' for r, _ in results)}")
        print(f"  Refus partiels                     : {sum(r.partial_refusal for r, _ in results)}")
        print(f"  Réponses sans citation             : {sum(not r.has_citation for r, _ in answered)} / {n}")
        print(f"  Citations dans le contexte         : {sum(citation_in_context(r) for r, _ in answered)} / {n}")
        print(f"  Citations correctes                : "
              f"{sum(bool(e) and citation_correct(r, e) for r, e in answered)} / {n}")
        if llm_called:
            # On ne compte que les questions qui ont appelé le LLM : un refus
            # par seuil (~0 s) ferait baisser artificiellement la moyenne.
            durations = [r.duration_ms / 1000 for r in llm_called]
            print(f"  Durée moyenne (avec LLM)           : {sum(durations) / len(durations):.1f} s")
            print(f"  Durée maximum (avec LLM)           : {max(durations):.1f} s")


def parse_args() -> argparse.Namespace:
    """Lit les arguments de la ligne de commande."""
    parser = argparse.ArgumentParser(description="Essai du pipeline RAG complet avec le vrai LLM.")
    parser.add_argument("pdf", nargs="?", default="evaluation/dataset/pdfs/reglement.pdf")
    parser.add_argument("--model", help="modèle Ollama (défaut : RAGConfig)")
    parser.add_argument("--top-k", type=int, help="nombre de chunks récupérés (défaut : RAGConfig)")
    parser.add_argument("--citation-mode", choices=CITATION_MODES,
                        help="page = prompt v1 [Page X] ; source = prompt v2 [Source N] (défaut : RAGConfig)")
    return parser.parse_args()


if __name__ == "__main__":
    args = parse_args()
    # On ne remplace que les options réellement données.
    overrides = {}
    if args.model:
        overrides["llm_model"] = args.model
    if args.top_k:
        overrides["top_k"] = args.top_k
    if args.citation_mode:
        overrides["citation_mode"] = args.citation_mode
    main(args.pdf, overrides)
