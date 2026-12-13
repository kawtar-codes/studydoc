"""Modèles d'embedding : transforment un texte en vecteur qui représente son sens."""
from functools import lru_cache

from langchain_huggingface import HuggingFaceEmbeddings


def is_e5_model(model_name: str) -> bool:
    """Indique si le modèle fait partie de la famille e5 (qui exige des préfixes)."""
    return "e5" in model_name.lower()


@lru_cache(maxsize=4)
def get_embeddings(model_name: str) -> HuggingFaceEmbeddings:
    """Renvoie le modèle d'embedding `model_name`, chargé une seule fois (cache).

    Pourquoi le cache : charger un modèle prend plusieurs secondes et de la RAM.
    Avec lru_cache, le premier appel charge le modèle, les suivants réutilisent
    le même objet (le service ne le recharge pas à chaque requête).
    maxsize=4 : l'évaluation compare 3 modèles, on peut tous les garder en mémoire.
    """
    # normalize_embeddings=True : chaque vecteur est ramené à une longueur de 1.
    # Ainsi, le produit scalaire de deux vecteurs = leur similarité cosinus
    # (entre -1 et 1, plus grand = plus proche). C'est ce qui permet à FAISS
    # (en mode MAX_INNER_PRODUCT, voir vectorstore.py) de renvoyer un score
    # cosinus directement interprétable, et donc un seuil de refus simple.
    doc_kwargs = {"normalize_embeddings": True}
    query_kwargs = {}

    if is_e5_model(model_name):
        # Les modèles e5 ont été entraînés avec ces préfixes : sans eux, la
        # qualité de recherche baisse nettement. "prompt" est ajouté devant
        # chaque texte par sentence-transformers.
        doc_kwargs["prompt"] = "passage: "
        # Attention : dans LangChain, query_encode_kwargs REMPLACE encode_kwargs
        # pour les questions (pas de fusion) -> on doit répéter la normalisation.
        query_kwargs = {"normalize_embeddings": True, "prompt": "query: "}

    return HuggingFaceEmbeddings(
        model_name=model_name,
        model_kwargs={"device": "cpu"},  # pas de GPU sur la machine
        encode_kwargs=doc_kwargs,        # utilisé pour les chunks
        query_encode_kwargs=query_kwargs,  # utilisé pour les questions (si non vide)
    )
