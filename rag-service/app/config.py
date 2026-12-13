"""Configuration du pipeline RAG.

Configuration retenue après l'évaluation (expériences 1 à 3, puis test final) :
voir evaluation/results/experiments_log.md.

Changer le modèle ou le découpage oblige à supprimer puis réindexer les documents.
"""
import os
from dataclasses import dataclass


@dataclass
class RAGConfig:
    """Tous les paramètres du pipeline au même endroit.

    Pourquoi une dataclass passée en argument partout ? Le service ET l'évaluation
    utilisent le même code (app/rag/). Pour comparer plusieurs configurations,
    l'évaluation crée simplement des RAGConfig différentes, sans toucher au code.
    """

    # --- Embeddings ---
    # Identifiant Hugging Face complet (organisation/modèle) : non ambigu au téléchargement.
    embedding_model: str = "intfloat/multilingual-e5-base"

    # --- Découpage en chunks ---
    chunk_size: int = 400        # taille max d'un chunk, en caractères
    chunk_overlap: int = 0       # pas de chevauchement : peu utile ici (expérience 2)

    # --- Recherche ---
    top_k: int = 4               # nombre de chunks récupérés
    # Seuil de refus : si le meilleur score cosinus est en dessous, on refuse
    # sans appeler le LLM. Calibré sur dev pour e5-base, dont tous les scores sont
    # élevés (0,73 à 0,89) : à recalibrer si on change de modèle.
    score_threshold: float = 0.80

    # --- LLM (Ollama) ---
    # Choix du LLM selon le matériel (CPU i7-8665U, 16 Go RAM, pas de GPU),
    # mesuré avec `ollama run <modèle> --verbose` (vitesse lecture / écriture) :
    #   - mistral (7B)   :  6 tok/s /  3   tok/s -> trop lent (dépassements du timeout de 90 s)
    #   - qwen2.5:3b     : 20 tok/s /  7.9 tok/s -> réponse correcte  => RETENU
    #   - llama3.2:3b    : 17 tok/s /  6.7 tok/s -> réponse factuellement fausse
    # Détails : evaluation/results/experiments_log.md (Observation 1).
    llm_model: str = "qwen2.5:3b"
    # 0.0 + seed fixe : la même question donne, autant que possible, la même
    # réponse. Sans cela, on ne sait pas si un écart entre deux configurations
    # vient de la configuration ou du hasard.
    llm_temperature: float = 0.0
    llm_seed: int = 42
    # Adresse d'Ollama. Variable d'environnement OLLAMA_URL si elle existe (Docker :
    # http://ollama:11434), sinon Ollama sur la même machine.
    ollama_url: str = os.getenv("OLLAMA_URL", "http://localhost:11434")
    # Durée TOTALE maximale de la réponse du LLM. Express coupe la requête à 120 s :
    # on abandonne avant pour renvoyer une erreur propre (LLM_UNAVAILABLE).
    # Les 20 s restantes couvrent le reste de la requête (recherche, réseau).
    llm_timeout_s: float = 100.0
    # Longueur max de la réponse (en tokens) : sur CPU chaque token coûte du
    # temps, et une réponse sur un règlement n'a pas besoin d'être longue.
    llm_max_tokens: int = 512
    # Durée pendant laquelle Ollama garde le modèle (qwen2.5:3b) en RAM après un appel.
    # Par défaut Ollama le décharge après 5 min : la question suivante doit
    # alors le recharger (environ 2 Go), ce qui peut dépasser le timeout sur CPU.
    llm_keep_alive: str = "30m"

    # --- Citations (voir prompt.py et Observation 2 du journal) ---
    # "page"   (v1) : les extraits sont présentés avec leur numéro de page, le
    #                 LLM cite [Page X] directement.
    # "source" (v2) : les extraits sont numérotés [Source 1], [Source 2]... ; le
    #                 LLM cite [Source N] et le CODE convertit en [Page X].
    # v2 par défaut : un modèle 3B recopie mal les numéros de page (confusion
    # avec les numéros d'articles), il se trompe moins avec des petits numéros 1..k.
    citation_mode: str = "source"

    # --- Limites du contrat d'API ---
    max_question_length: int = 1000  # au-delà -> EMPTY_QUESTION
    source_max_chars: int = 300      # longueur max de l'extrait dans sources[].text

    # --- Stockage ---
    # Un sous-dossier par documentId. Variable d'environnement INDEX_DIR si elle existe
    # (Docker : un volume, pour garder les index après un redémarrage).
    index_dir: str = os.getenv("INDEX_DIR", "data/faiss_indexes")
