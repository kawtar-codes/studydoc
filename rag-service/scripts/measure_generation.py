"""Mesure la durée réelle de la génération (note et quiz) avec le vrai Ollama.

But : fixer les limites de app/rag/generation.py (GenerationLimits) à partir
de mesures sur la machine cible, et pas d'estimations.

Le script indexe le PDF d'évaluation dans un dossier temporaire, construit des
conversations de 2, 5 et 10 échanges avec le VRAI /ask (pipeline.answer_question),
puis génère une note et un quiz pour chacune et affiche les durées.
Rien n'est écrit dans data/faiss_indexes.

Usage (Ollama lancé, qwen2.5:3b installé, venv du service activé) :
    python scripts/measure_generation.py [chemin/vers/document.pdf]
    -> tableau dans le terminal + evaluation/results/generation_timings.json

Avec Docker (le conteneur ne contient que app/) :
    docker compose cp rag-service/scripts rag-service:/app/scripts
    docker compose cp cours_bdd.pdf rag-service:/tmp/cours_bdd.pdf
    docker compose exec rag-service python scripts/measure_generation.py /tmp/cours_bdd.pdf
    docker compose cp rag-service:/tmp/generation_timings.json .
"""
import json
import statistics
import sys
import tempfile
import time
from dataclasses import asdict, replace
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from langchain_core.messages import HumanMessage  # noqa: E402

from app.config import RAGConfig  # noqa: E402
from app.exceptions import RAGError  # noqa: E402
from app.rag import generation, llm, pipeline  # noqa: E402
from app.rag.generation import ConversationTurn, GenerationLimits  # noqa: E402

ROOT = Path(__file__).resolve().parent.parent
DEFAULT_PDF = ROOT / "evaluation" / "dataset" / "pdfs" / "cours_bdd.pdf"
OUT = ROOT / "evaluation" / "results" / "generation_timings.json"

# Questions posées sur le polycopié fictif de bases de données (cours_bdd.pdf).
QUESTIONS = [
    "Quel est le coefficient de l'examen final ?",
    "Comment est calculée la note de contrôle continu ?",
    "Qu'est-ce qu'une clé étrangère ?",
    "Quelle est la différence entre une jointure interne et une jointure externe ?",
    "Que signifie la troisième forme normale ?",
    "Quand a lieu la session de rattrapage ?",
    "À quoi sert un index dans une base de données ?",
    "Quelles sont les propriétés ACID d'une transaction ?",
    "Comment se déroulent les quiz de TP ?",
    "Que présente l'étude de cas du cours ?",
]
SIZES = (2, 5, 10)
QUIZ_COUNTS = (5, 10)


def tokens(text: str) -> int:
    """Estimation : ~3,5 caractères par token en français (pour comparer, pas pour facturer)."""
    return round(len(text) / 3.5)


def main(pdf: str) -> None:
    if not Path(pdf).exists():
        sys.exit(f"{pdf} introuvable : lancer d'abord `python scripts/generate_cours_bdd.py`.")
    if not llm.is_ollama_available(RAGConfig()):
        sys.exit("Ollama ou qwen2.5:3b indisponible : lancer `ollama serve` et `ollama pull qwen2.5:3b`.")

    # Pas de limite pendant la mesure : on veut la vraie durée, même au-delà de 210 s.
    limits = replace(GenerationLimits(), llm_timeout_s=900, max_turns=50, max_conversation_chars=100_000)
    with tempfile.TemporaryDirectory() as tmp:
        cfg = RAGConfig(index_dir=tmp)
        print(f"Indexation de {pdf} ...")
        pipeline.index_document(pdf, "mesure", cfg)

        print("Conversation de référence (vrai /ask) ...")
        turns, ask_ms = [], []
        for q in QUESTIONS:
            res = pipeline.answer_question(q, "mesure", cfg)
            ask_ms.append(res.duration_ms)
            turns.append(ConversationTurn(q, res.answer, sorted({s.page for s in res.sources})))
            print(f"  {res.duration_ms / 1000:6.1f} s  {q}")

        # Un appel à vide pour que le modèle soit chargé en RAM (pas compté).
        llm.generate([HumanMessage("Bonjour")], replace(cfg, llm_max_tokens=1))

        rows = []
        for n in SIZES:
            conv = turns[:n]
            kept = generation.clean_conversation(conv, limits)
            chars = sum(len(t.question) + len(t.answer) for t in kept)
            row = {"exchanges": n, "kept": len(kept), "conversation_chars": chars}
            try:
                note = generation.generate_note("mesure", conv, cfg, limits=limits)
                row.update(note_s=note.duration_ms / 1000, note_out_tokens=tokens(note.raw_answer),
                           note_cited_pages=note.cited_pages, note_invalid=note.invalid_cited_sources,
                           note_title=note.title)
            except RAGError as e:
                row.update(note_error=e.code)
            for count in QUIZ_COUNTS:
                try:
                    quiz = generation.generate_quiz("mesure", conv, count, cfg, limits=limits)
                    row[f"quiz{count}_s"] = quiz.duration_ms / 1000
                    row[f"quiz{count}_kept"] = len(quiz.items)
                    row[f"quiz{count}_rejected"] = quiz.rejected
                    row[f"quiz{count}_items"] = [asdict(i) for i in quiz.items]
                except RAGError as e:
                    row[f"quiz{count}_error"] = e.code
            rows.append(row)
            print(f"\n{n} échanges ({chars} caractères) : note {row.get('note_s', row.get('note_error'))} s, "
                  + ", ".join(f"quiz {c} : {row.get(f'quiz{c}_s', row.get(f'quiz{c}_error'))} s "
                              f"({row.get(f'quiz{c}_kept', 0)} gardées)" for c in QUIZ_COUNTS))

    result = {
        "date": time.strftime("%Y-%m-%d %H:%M"),
        "llm_model": cfg.llm_model,
        "pdf": Path(pdf).name,
        "ask_median_s": statistics.median(ask_ms) / 1000,
        "limits_tested": asdict(GenerationLimits()),
        "runs": rows,
    }
    text = json.dumps(result, ensure_ascii=False, indent=2)
    out = OUT
    try:
        out.parent.mkdir(parents=True, exist_ok=True)
        out.write_text(text, encoding="utf-8")
    except OSError:
        # Dans le conteneur Docker, /app n'est pas modifiable : on écrit dans /tmp.
        out = Path(tempfile.gettempdir()) / OUT.name
        out.write_text(text, encoding="utf-8")
    print(f"\nRésultats : {out}")


if __name__ == "__main__":
    main(sys.argv[1] if len(sys.argv) > 1 else str(DEFAULT_PDF))
