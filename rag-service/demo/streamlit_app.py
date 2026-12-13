"""Interface de démonstration StudyDoc : un chat, comme une messagerie.

L'utilisateur joint un PDF dans la zone de message, puis pose ses questions.
L'interface n'importe pas app/rag/ : elle appelle le service par HTTP, comme Express.

À savoir : Streamlit relance TOUT ce script à chaque message envoyé.
Ce qui doit survivre entre deux exécutions est rangé dans st.session_state.

Lancer (racine du projet) : streamlit run demo/streamlit_app.py
"""
import hashlib
import os

import requests
import streamlit as st

# 127.0.0.1 plutôt que localhost : sous Windows, localhost essaie d'abord IPv6,
# ce qui peut ralentir chaque appel.
RAG_URL = os.getenv("RAG_URL", "http://127.0.0.1:8000")
REQUEST_TIMEOUT_S = 120  # même limite qu'Express dans le guide
HEALTH_TIMEOUT_S = 5     # court : on ne veut pas bloquer l'ouverture de la page

USER_AVATAR = ":material/person:"
ASSISTANT_AVATAR = ":material/school:"
WELCOME = ("Bonjour. Joignez un PDF avec l'icône de la zone de message, "
           "puis posez vos questions sur son contenu.")


# ------------------------------------------------------------ appels au service

class ServiceError(Exception):
    """Erreur à montrer à l'utilisateur : un code et un message lisible."""

    def __init__(self, code: str, message: str):
        super().__init__(message)
        self.code = code
        self.message = message


def call_service(method: str, path: str, timeout: int = REQUEST_TIMEOUT_S, **kwargs) -> dict:
    """Appelle le service et renvoie son JSON, ou lève une ServiceError.

    Toutes les requêtes passent ici : les erreurs sont traitées à un seul endroit.
    """
    try:
        response = requests.request(method, RAG_URL + path, timeout=timeout, **kwargs)
    # Timeout en premier : ConnectTimeout est aussi une ConnectionError.
    except requests.Timeout:
        raise ServiceError("TIMEOUT", f"Le service n'a pas répondu en {timeout} secondes.")
    except requests.RequestException:
        raise ServiceError("UNREACHABLE", "Le service est injoignable. Vérifiez qu'il est démarré.")

    try:
        data = response.json()
    except ValueError:
        raise ServiceError("BAD_RESPONSE", "Le service a renvoyé une réponse illisible.")

    if not response.ok:
        # Erreur métier : {"error", "message"}. Une erreur 422 de FastAPI n'a pas
        # ces champs, d'où les valeurs par défaut.
        raise ServiceError(data.get("error", "HTTP_ERROR"),
                           data.get("message", f"Erreur du service (code {response.status_code})."))
    return data


def health_warning() -> str | None:
    """Vérifie le service UNE fois par session ; renvoie un avertissement ou None.

    Le résultat est gardé dans st.session_state : sans ça, /health serait
    rappelé à chaque message (le script est relancé à chaque fois).
    """
    if "health_warning" not in st.session_state:
        try:
            health = call_service("GET", "/health", timeout=HEALTH_TIMEOUT_S)
            warning = None if health["ollama"] else (
                "Ollama est indisponible : les questions ne pourront pas recevoir de réponse.")
        except ServiceError:
            warning = "Le service est injoignable. Démarrez-le puis rechargez la page."
        st.session_state["health_warning"] = warning
    return st.session_state["health_warning"]


# ------------------------------------------------------------------ messages

def show_message(message: dict) -> None:
    """Affiche un message de la conversation, selon son type (kind)."""
    kind = message["kind"]
    if kind == "user":
        with st.chat_message("user", avatar=USER_AVATAR):
            if message["file"]:
                st.markdown(f":material/attach_file: {message['file']}")
            if message["text"]:
                st.text(message["text"])  # texte brut : pas d'interprétation Markdown
        return

    with st.chat_message("assistant", avatar=ASSISTANT_AVATAR):
        if kind == "info":        # message simple : accueil, document prêt...
            st.write(message["text"])
        elif kind == "error":
            st.error(message["text"])
        elif message["refused"]:  # kind == "answer" : refus du service
            st.info(message["answer"])
            show_duration(message["durationMs"])
        else:                     # kind == "answer" : réponse avec ses sources
            st.markdown(message["answer"])
            show_sources(message["sources"])
            show_duration(message["durationMs"])


def show_sources(sources: list[dict]) -> None:
    """Affiche les passages utilisés, dans un bloc à déplier."""
    with st.expander(f"Sources ({len(sources)})", icon=":material/menu_book:"):
        for source in sources:
            # Score brut, pas de pourcentage : une similarité n'est pas une probabilité.
            score = f"{source['score']:.2f}".replace(".", ",")
            st.markdown(f"**Page {source['page']}** — score de pertinence : {score}")
            st.text(source["text"])


def show_duration(duration_ms: int) -> None:
    """Affiche la durée de la réponse, en petit."""
    st.caption(f"Réponse en {duration_ms / 1000:.1f} s".replace(".", ","))


def reply(message: dict) -> None:
    """Ajoute un message de l'assistant à l'historique et l'affiche."""
    st.session_state["history"].append(message)
    show_message(message)


# ------------------------------------------------------------------ actions

def document_id_for(content: bytes) -> str:
    """Identifiant calculé à partir du CONTENU du PDF (32 caractères hexadécimaux).

    Le même PDF donne toujours le même identifiant : s'il est déjà indexé, le
    service répond ALREADY_INDEXED et on le réutilise sans réindexer.
    Lettres et chiffres seulement : accepté par le validateur du service.
    """
    return hashlib.sha256(content).hexdigest()[:32]


def handle_attachment(file) -> bool:
    """Indexe le PDF joint et en fait le document actif. Renvoie True si c'est réussi."""
    content = file.getvalue()
    document_id = document_id_for(content)
    try:
        with st.spinner("Indexation du document…"):
            result = call_service("POST", "/index",
                                  data={"documentId": document_id},
                                  files={"file": (file.name, content, "application/pdf")})
        ready = f"Document « {file.name} » prêt ({result['nbPages']} pages). Posez votre question."
    except ServiceError as e:
        if e.code != "ALREADY_INDEXED":
            # Échec : le document actif précédent (s'il existe) reste actif.
            reply({"kind": "error", "text": e.message})
            return False
        # Déjà indexé (même contenu) : pas une erreur, le nombre de pages est inconnu.
        ready = f"Document « {file.name} » prêt. Posez votre question."

    # Le nouveau document remplace l'ancien : on supprime l'ancien index,
    # sauf s'il s'agit du même PDF (même identifiant), qu'on vient de réutiliser.
    old = st.session_state["active"]
    if old and old["documentId"] != document_id:
        try:
            call_service("DELETE", f"/index/{old['documentId']}")
        except ServiceError:
            pass  # pas bloquant : au pire, un index inutilisé reste sur le disque

    st.session_state["active"] = {"documentId": document_id, "fileName": file.name}
    reply({"kind": "info", "text": ready})
    return True


def handle_question(question: str) -> None:
    """Pose la question sur le document actif et affiche la réponse."""
    active = st.session_state["active"]
    if active is None:
        reply({"kind": "info", "text": "Joignez d'abord un PDF avec l'icône de la zone de message."})
        return
    try:
        with st.spinner("Recherche dans le document…"):
            result = call_service("POST", "/ask",
                                  json={"documentId": active["documentId"], "question": question})
    except ServiceError as e:
        reply({"kind": "error", "text": e.message})
        return
    reply({"kind": "answer", **result})  # answer, refused, sources, durationMs


# ----------------------------------------------------------------------- page

def main() -> None:
    """Assemble la page : titre, conversation, zone de message."""
    st.set_page_config(page_title="StudyDoc", page_icon=":material/school:", layout="centered")
    st.session_state.setdefault("history", [])   # messages de la conversation
    st.session_state.setdefault("active", None)  # document actif : {documentId, fileName}

    st.subheader("StudyDoc")
    st.caption("Assistant de questions-réponses sur vos documents PDF")
    warning = health_warning()
    if warning:
        st.warning(warning)

    # Le message d'accueil n'est pas dans l'historique : il est toujours affiché en premier.
    show_message({"kind": "info", "text": WELCOME})
    for message in st.session_state["history"]:
        show_message(message)

    # submit_mode="disable" : la zone est désactivée pendant l'indexation ou la
    # réponse, ce qui évite d'interrompre un traitement en cours.
    value = st.chat_input("Votre question", accept_file=True, file_type=["pdf"],
                          max_upload_size=20, max_chars=1000, submit_mode="disable")
    if not value:
        return
    question = value.text.strip()
    file = value.files[0] if value.files else None
    if not question and file is None:
        return

    # Le message de l'utilisateur est gardé AVANT le traitement.
    st.session_state["history"].append(
        {"kind": "user", "text": question, "file": file.name if file else None})
    show_message(st.session_state["history"][-1])

    if file is not None and not handle_attachment(file):
        return  # indexation ratée : on ne pose pas la question
    if question:
        handle_question(question)


main()
