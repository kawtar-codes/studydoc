"""Client du LLM local (via Ollama)."""
import asyncio

import httpx
import ollama
from langchain_core.messages import BaseMessage
from langchain_ollama import ChatOllama

from app.config import RAGConfig
from app.exceptions import LLMUnavailableError


def get_llm(cfg: RAGConfig) -> ChatOllama:
    """Crée le client Ollama avec les paramètres de la config.

    Pas de cache ici (contrairement aux embeddings) : ChatOllama n'est qu'un
    client HTTP léger ; c'est Ollama qui garde le modèle chargé en mémoire.
    """
    return ChatOllama(
        model=cfg.llm_model,
        temperature=cfg.llm_temperature,     # 0.0 : pas de tirage au hasard
        seed=cfg.llm_seed,                   # fixe le hasard restant (reproductibilité)
        base_url=cfg.ollama_url,
        num_predict=cfg.llm_max_tokens,      # longueur max de la réponse
        keep_alive=cfg.llm_keep_alive,       # garder le modèle chargé en RAM
        client_kwargs={"timeout": cfg.llm_timeout_s},
    )


async def _invoke_with_deadline(messages: list[BaseMessage], cfg: RAGConfig) -> str:
    """Appelle le LLM et abandonne si la durée TOTALE dépasse cfg.llm_timeout_s.

    Pourquoi wait_for : le timeout du client HTTP ne mesure que le silence entre
    deux morceaux de réponse. Une réponse lente mais continue ne serait jamais
    coupée. wait_for limite la durée totale et annule la requête en cours.
    """
    response = await asyncio.wait_for(get_llm(cfg).ainvoke(messages), timeout=cfg.llm_timeout_s)
    return response.content.strip()


def generate(messages: list[BaseMessage], cfg: RAGConfig) -> str:
    """Envoie les messages au LLM et renvoie le texte de la réponse.

    Lève LLMUnavailableError si Ollama est arrêté, trop lent ou si le modèle
    n'est pas installé.
    """
    try:
        # asyncio.run : generate() reste une fonction normale pour le reste du code.
        return asyncio.run(_invoke_with_deadline(messages, cfg))
    except ollama.ResponseError as e:
        # 404 = Ollama répond, mais le modèle demandé n'est pas installé.
        if e.status_code == 404:
            raise LLMUnavailableError(
                f"Le modèle '{cfg.llm_model}' n'est pas installé dans Ollama "
                f"(lancer : ollama pull {cfg.llm_model})."
            )
        raise LLMUnavailableError(f"Erreur renvoyée par Ollama : {e}")
    except (TimeoutError, httpx.TimeoutException):
        # Ollama est lancé mais trop lent : modèle en cours de chargement,
        # ou machine saturée (CPU / RAM). Message différent pour aider au diagnostic.
        raise LLMUnavailableError(
            f"Ollama n'a pas terminé sa réponse en moins de {cfg.llm_timeout_s:.0f} s "
            "(modèle en cours de chargement ou machine trop chargée)."
        )
    except (ConnectionError, httpx.HTTPError) as e:
        # ConnectionError : Ollama n'est pas lancé (connexion refusée).
        raise LLMUnavailableError(
            f"Ollama ne répond pas sur {cfg.ollama_url} ({type(e).__name__}). "
            "Vérifier qu'Ollama est lancé."
        )


def is_ollama_available(cfg: RAGConfig) -> bool:
    """Vérifie rapidement qu'Ollama répond ET que le modèle est installé (pour /health)."""
    try:
        resp = httpx.get(f"{cfg.ollama_url}/api/tags", timeout=3)
        resp.raise_for_status()
    except httpx.HTTPError:
        return False
    names = [m["name"] for m in resp.json().get("models", [])]
    # Ollama nomme les modèles "mistral:latest" : on accepte "mistral" seul.
    return cfg.llm_model in names or f"{cfg.llm_model}:latest" in names
