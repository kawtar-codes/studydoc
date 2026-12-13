# StudyDoc — Assistant de questions-réponses sur documents (RAG)

> Guide commun du projet : idée, architecture, répartition du travail et **contrat d'API** entre l'application MERN et le service RAG.
> Ce document fait référence : si on change un endpoint, on met d'abord ce fichier à jour.

---

## 1. L'idée du projet

**StudyDoc** est une petite application web pour les étudiants :

1. L'étudiant **importe un PDF** (un cours, un règlement intérieur, un règlement d'examens…).
2. Il voit la **liste de ses documents**.
3. Il **choisit un document** et ouvre un chat.
4. Il **pose des questions** en français ; l'assistant répond **uniquement à partir du document**.
5. Chaque réponse affiche ses **sources** : numéro de page + extrait utilisé, pour que l'étudiant puisse vérifier.
6. Si l'information n'est pas dans le document, l'assistant **refuse de répondre** au lieu d'inventer :
   *« Je ne trouve pas cette information dans le document. »*

Le projet est présenté dans deux modules :

| Module | Partie | Responsable |
|---|---|---|
| Développement web | Application MERN (React, Express, MongoDB) | Binôme dev |
| Intelligence artificielle | Service RAG (Python, LangChain, FAISS, LLM) + partie expérimentale | Binôme IA |

---

## 2. Architecture globale

```
┌──────────────┐      HTTP/JSON       ┌──────────────────┐     HTTP (JSON / multipart)    ┌──────────────────────┐
│    React     │ ───────────────────► │  Express + Node  │ ─────────────────────────────► │   Service RAG        │
│  (front-end) │ ◄─────────────────── │   (API de l'app) │ ◄───────────────────────────── │   Python / FastAPI   │
└──────────────┘                      └────────┬─────────┘                                └─────────┬────────────┘
                                               │                                                    │
                                               ▼                                                    ▼
                                      ┌──────────────────┐                                ┌──────────────────────┐
                                      │     MongoDB      │                                │  FAISS (sur disque)  │
                                      │ documents, chats │                                │ + Ollama (qwen2.5:3b)│
                                      └──────────────────┘                                └──────────────────────┘

              ◄──────────── Partie DEV (MERN) ────────────►                     ◄──────── Partie IA (RAG) ────────►
```

### Règles importantes

- **React n'appelle jamais le service RAG directement.** Tout passe par Express.
- **Le service RAG n'accède pas à MongoDB.** Il ne connaît que ses index FAISS.
- **Express n'accède pas à FAISS.** Il ne connaît que MongoDB.
- Le **seul lien** entre les deux parties : le `documentId` (= l'`_id` MongoDB du document, en string) et les endpoints décrits en section 6.

### Ports utilisés en local

| Service | Port |
|---|---|
| React (Vite) | 5173 |
| Express | 5000 |
| **Service RAG (FastAPI)** | **8000** |
| MongoDB | 27017 |
| Ollama (LLM) | 11434 |

---

## 3. Comment fonctionne le RAG (explication simple)

**RAG = Retrieval-Augmented Generation** (génération augmentée par la recherche).
Au lieu de demander au modèle de langage de « savoir » la réponse, on **cherche d'abord** les passages utiles dans le document, puis on les donne au modèle pour qu'il **rédige** une réponse basée uniquement sur eux.

### Phase 1 — Indexation (une seule fois, à l'import du PDF)

```
PDF ──► extraction du texte ──► découpage en "chunks" ──► embeddings ──► index FAISS
        (page par page)          (~800 caractères,          (chaque chunk     (sauvegardé sur
                                  avec chevauchement)        devient un        le disque, un
                                                             vecteur)          dossier par document)
```

- **Chunk** : petit morceau de texte. Chaque chunk garde son **numéro de page**.
- **Embedding** : vecteur de nombres qui représente le **sens** d'un texte. Deux textes au sens proche ont des vecteurs proches.
- **FAISS** : bibliothèque qui retrouve très vite les vecteurs les plus proches d'un vecteur donné.

### Phase 2 — Question

```
question ──► embedding ──► FAISS : les 4 chunks les plus proches (+ score de similarité)
                                 │
                   score trop faible ? ──oui──► refus : "Je ne trouve pas cette information…"
                                 │ non
                                 ▼
             prompt = règles + extraits [Page X] + question ──► LLM (qwen2.5:3b via Ollama)
                                 ▼
                    réponse + sources (page, extrait, score)
```

Le LLM reçoit des règles strictes : répondre **uniquement** avec le contexte, citer les pages, refuser si le contexte est insuffisant. Les **sources** renvoyées viennent du code (les chunks réellement récupérés), pas du texte généré par le LLM : elles sont donc fiables.

---

## 4. Stack technique

### Partie IA (service RAG)

| Rôle | Technologie |
|---|---|
| Langage | Python 3.11 |
| API | FastAPI + Uvicorn + Pydantic (+ `python-multipart` pour l'upload) |
| Orchestration du pipeline | LangChain |
| Lecture des PDF | PyMuPDF (`PyMuPDFLoader`) |
| Découpage | `RecursiveCharacterTextSplitter` (LangChain) |
| Embeddings | Sentence Transformers (Hugging Face), modèles multilingues |
| Base vectorielle | FAISS (`faiss-cpu`) |
| LLM open source | qwen2.5:3b, exécuté en local avec Ollama |
| Évaluation | pandas, matplotlib, Jupyter (+ RAGAS en option) |

### Partie Dev (application)

| Rôle | Technologie |
|---|---|
| Front-end | React (Vite) |
| Back-end | Node.js (18+) + Express |
| Base de données | MongoDB + Mongoose |
| Upload | Multer |

---

## 5. Organisation du service RAG (pour information)

```
rag-service/
├── app/
│   ├── main.py            # Endpoints FastAPI
│   ├── schemas.py         # Modèles Pydantic (= le contrat d'API de ce document)
│   ├── config.py          # Configuration finale (provisoire tant que les expériences ne sont pas finies)
│   ├── exceptions.py      # Erreurs → codes HTTP
│   └── rag/
│       ├── loader.py      # PDF → pages
│       ├── splitter.py    # pages → chunks
│       ├── embeddings.py  # modèle d'embedding
│       ├── vectorstore.py # FAISS : créer / charger / supprimer
│       ├── retriever.py   # top-k + scores + seuil de refus
│       ├── prompt.py      # règles anti-hallucination
│       ├── llm.py         # connexion à Ollama
│       └── pipeline.py    # index_document() / answer_question()
├── evaluation/            # Partie expérimentale (voir section 10)
├── data/faiss_indexes/    # Un dossier par documentId
├── requirements.txt
└── .env
```

---

## 6. Contrat d'API (endpoints)

**URL de base :** `http://localhost:8000` (à mettre dans le `.env` d'Express : `RAG_URL=http://localhost:8000`)

Documentation interactive auto-générée (pour tester sans code) : **http://localhost:8000/docs**

Toutes les réponses sont en JSON. Les noms de champs sont en **camelCase**.

---

### 6.1 `GET /health` — Vérifier que le service tourne

**Réponse `200`**
```json
{
  "status": "ok",
  "ollama": true,
  "llmModel": "qwen2.5:3b",
  "embeddingModel": "intfloat/multilingual-e5-base"
}
```
`ollama: false` → le service tourne mais le LLM est indisponible (`/ask` renverra une erreur 503).

---

### 6.2 `POST /index` — Indexer un PDF

Appelé par Express **juste après** l'enregistrement du document dans MongoDB.

**Requête** : `multipart/form-data` (pas du JSON)

| Champ | Type | Description |
|---|---|---|
| `documentId` | texte | L'`_id` MongoDB du document (string) |
| `file` | fichier | Le fichier PDF |

**Réponse `200`**
```json
{
  "status": "indexed",
  "documentId": "6650f1c2a9e4b2d3c1f0a123",
  "nbPages": 37,
  "nbChunks": 142,
  "durationMs": 8420
}
```

**Erreurs possibles**

| Code | `error` | Quand |
|---|---|---|
| 400 | `INVALID_FILE` | Le fichier n'est pas un PDF, ou dépasse 20 Mo |
| 400 | `EMPTY_PDF` | Aucun texte extrait (PDF scanné / image) |
| 409 | `ALREADY_INDEXED` | Un index existe déjà pour ce `documentId` |
| 500 | `INDEXING_FAILED` | Erreur inattendue pendant l'indexation |

⏱️ **Durée** : environ 2 s par page (mesuré : environ 45 s pour 21 pages) → timeout côté Express : **120 s**. Un PDF de plus de 50 pages environ risque de dépasser cette limite (estimation, non mesurée).

⚠️ **Réindexation obligatoire après un changement de modèle d'embedding.** Le modèle est passé de MiniLM à `intfloat/multilingual-e5-base` : les anciens index ne sont plus lisibles et `/ask` renvoie `ANSWER_FAILED`. Pour chaque document déjà indexé : `DELETE /index/{documentId}`, puis `POST /index` avec le même `documentId` et le même PDF. Le contrat d'API ne change pas.

---

### 6.3 `POST /ask` — Poser une question sur un document

**Requête** : `application/json`
```json
{
  "documentId": "6650f1c2a9e4b2d3c1f0a123",
  "question": "Combien d'absences non justifiées sont tolérées par semestre ?"
}
```

**Réponse `200` — réponse trouvée**
```json
{
  "answer": "Le règlement tolère au maximum 3 absences non justifiées par semestre et par module [Page 12]. Au-delà, l'étudiant peut être exclu de l'examen [Page 13].",
  "refused": false,
  "sources": [
    {
      "page": 12,
      "text": "Article 8 — Toute absence non justifiée est comptabilisée. Au-delà de trois absences non justifiées par module et par semestre…",
      "score": 0.82
    },
    {
      "page": 13,
      "text": "…l'étudiant concerné peut être privé de passer l'examen final du module…",
      "score": 0.74
    }
  ],
  "durationMs": 9350
}
```

**Réponse `200` — information absente du document**
```json
{
  "answer": "Je ne trouve pas cette information dans le document.",
  "refused": true,
  "sources": [],
  "durationMs": 140
}
```

> Un refus n'est **pas** une erreur : c'est un code `200` avec `refused: true`.
> Côté React, on peut l'afficher avec un style différent (ex. message grisé, sans sources).

**Description des champs**

| Champ | Type | Description |
|---|---|---|
| `answer` | string | Réponse générée. Peut contenir des références du type `[Page 12]` |
| `refused` | boolean | `true` si l'assistant n'a pas trouvé l'information |
| `sources` | array | Passages utilisés, triés du plus pertinent au moins pertinent (vide si refus) |
| `sources[].page` | number | Numéro de page dans le PDF (commence à 1) |
| `sources[].text` | string | Extrait du passage (max ~300 caractères) |
| `sources[].score` | number | Similarité entre la question et le passage (plus grand = plus pertinent) |
| `durationMs` | number | Temps de traitement |

**Erreurs possibles**

| Code | `error` | Quand |
|---|---|---|
| 400 | `EMPTY_QUESTION` | Question vide ou trop longue (> 1000 caractères) |
| 404 | `INDEX_NOT_FOUND` | Aucun index pour ce `documentId` (document non indexé ou supprimé) |
| 503 | `LLM_UNAVAILABLE` | Ollama ne répond pas, ou réponse trop longue (plus de 100 s) |
| 500 | `ANSWER_FAILED` | Erreur inattendue |

⏱️ **Durée** : environ 20 à 45 s sur CPU (mesuré), moins d'une seconde si la question est refusée par le seuil. La première question après le démarrage d'Ollama est plus longue. Le LLM est coupé après 100 s au total (erreur `LLM_UNAVAILABLE`) → timeout côté Express : **120 s**, et afficher un indicateur « L'assistant réfléchit… » côté React.

---

### 6.4 `DELETE /index/{documentId}` — Supprimer l'index d'un document

Appelé par Express quand l'étudiant supprime un document (pour ne pas laisser d'index orphelin).

**Réponse `200`**
```json
{ "status": "deleted", "documentId": "6650f1c2a9e4b2d3c1f0a123" }
```

**Erreur** : `404 INDEX_NOT_FOUND` (peut être ignorée côté Express : l'index n'existe déjà plus).

---

### 6.5 Format commun des erreurs

Toutes les erreurs métier ont le même format :
```json
{
  "error": "INDEX_NOT_FOUND",
  "message": "Aucun index trouvé pour le document 6650f1c2a9e4b2d3c1f0a123."
}
```
- `error` : code stable, à utiliser dans le code Express (`if (data.error === "INDEX_NOT_FOUND")`).
- `message` : texte lisible, peut être affiché ou loggé.

> Exception : si le corps de la requête est mal formé (champ manquant, mauvais type), FastAPI renvoie automatiquement un `422` avec son propre format (`{"detail": [...]}`).

---

## 7. Ce que l'application MERN doit faire

### 7.1 Modèles MongoDB suggérés

**`Document`**
```js
{
  originalName: String,      // "reglement_interieur.pdf"
  storedPath: String,        // chemin du fichier enregistré par Multer
  status: { type: String, enum: ["indexing", "ready", "error"], default: "indexing" },
  nbPages: Number,           // rempli avec la réponse de /index
  nbChunks: Number,          // rempli avec la réponse de /index
  errorMessage: String,      // si status = "error"
  createdAt: Date
}
```

**`Message`** (historique du chat)
```js
{
  documentId: ObjectId,      // référence au Document
  question: String,
  answer: String,
  refused: Boolean,
  sources: [{ page: Number, text: String, score: Number }],
  createdAt: Date
}
```

> Le champ `status` est important : un document n'est interrogeable que quand il est `ready`.
> Côté React : désactiver le chat tant que le document est en `indexing`, afficher l'erreur si `error`.

### 7.2 Les trois flux

**Flux 1 — Import d'un PDF**
```
React ──(upload)──► Express
                    1. Multer enregistre le fichier
                    2. Crée le Document dans MongoDB (status: "indexing")
                    3. POST /index au service RAG (documentId = _id, file = le PDF)
                    4a. Succès → status: "ready", nbPages, nbChunks
                    4b. Erreur → status: "error", errorMessage
                    5. Renvoie le Document à React
```

**Flux 2 — Question**
```
React ──(question)──► Express
                      1. Vérifie que le Document existe et est "ready"
                      2. POST /ask au service RAG
                      3. Enregistre le Message (question, answer, refused, sources)
                      4. Renvoie le Message à React
```

**Flux 3 — Suppression**
```
React ──(supprimer)──► Express
                       1. DELETE /index/{documentId} au service RAG (ignorer un 404)
                       2. Supprime les Messages du document
                       3. Supprime le fichier PDF et le Document
```

### 7.3 Exemples de code côté Express (Node 18+, sans dépendance supplémentaire)

```js
// services/ragClient.js
const fs = require("fs");
const RAG_URL = process.env.RAG_URL || "http://localhost:8000";
const TIMEOUT = 120000; // 120 s

async function handle(res) {
  const data = await res.json();
  if (!res.ok) {
    const err = new Error(data.message || "Erreur du service RAG");
    err.code = data.error;          // ex. "INDEX_NOT_FOUND"
    err.status = res.status;
    throw err;
  }
  return data;
}

// Flux 1 : indexer un PDF
async function indexDocument(documentId, filePath, originalName) {
  const buffer = await fs.promises.readFile(filePath);
  const form = new FormData();
  form.append("documentId", documentId);
  form.append("file", new Blob([buffer], { type: "application/pdf" }), originalName);

  const res = await fetch(`${RAG_URL}/index`, {
    method: "POST",
    body: form,                      // ne PAS mettre de Content-Type à la main
    signal: AbortSignal.timeout(TIMEOUT),
  });
  return handle(res);                // { status, documentId, nbPages, nbChunks, durationMs }
}

// Flux 2 : poser une question
async function askQuestion(documentId, question) {
  const res = await fetch(`${RAG_URL}/ask`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ documentId, question }),
    signal: AbortSignal.timeout(TIMEOUT),
  });
  return handle(res);                // { answer, refused, sources, durationMs }
}

// Flux 3 : supprimer l'index
async function deleteIndex(documentId) {
  const res = await fetch(`${RAG_URL}/index/${documentId}`, { method: "DELETE" });
  if (res.status === 404) return { status: "not_found" }; // déjà supprimé : on ignore
  return handle(res);
}

module.exports = { indexDocument, askQuestion, deleteIndex };
```

### 7.4 Travailler sans le service RAG (mock)

Pour développer l'app avant que le service RAG soit prêt, on peut remplacer temporairement `askQuestion` par :

```js
async function askQuestion(documentId, question) {
  await new Promise(r => setTimeout(r, 1500)); // simule le temps de réponse
  return {
    answer: `Réponse simulée à : "${question}" [Page 3]`,
    refused: false,
    sources: [{ page: 3, text: "Extrait simulé du document…", score: 0.81 }],
    durationMs: 1500,
  };
}
```
Le format est **exactement** celui du vrai service : quand il sera prêt, il suffit de remettre la vraie fonction.

---

## 8. Lancer le service RAG en local

**Prérequis** : Python 3.11, ~8 Go de RAM (16 Go conseillés), ~6 Go d'espace disque.

```bash
# 1. Installer Ollama : https://ollama.com/download
#    puis télécharger le modèle (une seule fois, ~2 Go)
#    qwen2.5:3b remplace Mistral 7B : bien plus rapide sur un PC sans GPU
ollama pull qwen2.5:3b

# 2. Installer le service
cd rag-service
python -m venv venv
# Windows : venv\Scripts\activate     |  Mac/Linux : source venv/bin/activate
pip install -r requirements.txt

# 3. Lancer
uvicorn app.main:app --port 8000 --reload
```

Vérification : ouvrir **http://localhost:8000/health** puis **http://localhost:8000/docs**.

> Au premier lancement, le modèle d'embedding est téléchargé depuis Hugging Face (~1,1 Go) : c'est normal que ça prenne un peu de temps.
>
> La **première** question après le démarrage d'Ollama peut prendre ~60 s (chargement du LLM en mémoire) : faire une question de test avant la démo.

**Ordre de démarrage pour la démo** : MongoDB → Ollama → service RAG → Express → React.

---

## 9. Règles de fiabilité (anti-hallucination)

Le système limite les réponses inventées à **deux niveaux** :

1. **Avant le LLM — seuil de similarité** : si aucun passage n'est assez proche de la question, on refuse directement sans appeler le LLM (réponse rapide, `refused: true`).
2. **Dans le prompt** : le LLM doit
   - répondre uniquement à partir des extraits fournis,
   - ne rien inventer,
   - citer les pages utilisées sous la forme `[Page X]`,
   - répondre exactement *« Je ne trouve pas cette information dans le document. »* si le contexte est insuffisant.

Les **sources** affichées viennent du code (les passages réellement récupérés par FAISS), et le code vérifie que les pages citées par le LLM font bien partie de ces sources.

---

## 10. La partie expérimentale (module IA)

L'objectif n'est pas seulement d'avoir un assistant qui fonctionne, mais de **comparer et justifier** chaque choix technique avec des mesures.

### Jeu d'évaluation

20 à 30 questions sur 2–3 documents (un cours, un règlement…), dont 5 à 10 questions **hors sujet** (réponse absente du document). Pour chaque question :
- la question (reformulée comme un étudiant, sans recopier le texte du PDF),
- la réponse attendue (ground truth),
- la ou les pages de référence,
- le passage attendu,
- le type : répondable / hors sujet.

### Métriques

| Catégorie | Métrique | Ce qu'elle mesure |
|---|---|---|
| Recherche | **Recall@K** | La bonne page est-elle parmi les K passages récupérés ? |
| Recherche | **MRR** | À quelle position arrive le premier bon passage ? |
| Génération | **Faithfulness** | La réponse est-elle fidèle aux extraits (rien d'inventé) ? |
| Génération | **Answer relevance** | La réponse répond-elle vraiment à la question ? |
| Génération | **Exactitude des citations** | Les pages citées sont-elles correctes ? |
| Fiabilité | **Refus correct** | Les questions hors sujet sont-elles bien refusées ? |
| Fiabilité | **Refus abusif** | Des questions répondables sont-elles refusées à tort ? |

### Expériences

| # | Expérience | Ce qui varie | Résultat attendu |
|---|---|---|---|
| 1 | Modèles d'embeddings | MiniLM-L12 multilingue, multilingual-e5-base, bge-m3 | Le meilleur compromis précision / vitesse |
| 2 | Chunking | Taille 400 / 800 / 1200 × overlap 0 / 10 / 20 % | La configuration optimale pour notre corpus |
| 3 | Fiabilité et citations | Seuil de similarité | Le seuil qui refuse le hors sujet sans bloquer les bonnes questions |

Méthode : **un seul paramètre varie à la fois**, sur le **même jeu de questions**.
La configuration utilisée par l'application (`config.py`) est **provisoire** jusqu'à la fin des expériences, puis remplacée par la meilleure configuration mesurée.

> Ces changements de configuration **n'ont aucun impact** sur l'application MERN : le contrat d'API reste identique.

---

## 11. Checklist d'intégration

- [ ] Le service RAG répond sur `http://localhost:8000/health`
- [ ] `RAG_URL` est défini dans le `.env` d'Express
- [ ] Import d'un PDF → `status` passe de `indexing` à `ready`
- [ ] Import d'un PDF scanné → `status: error` avec un message clair
- [ ] Question sur un document `ready` → réponse + sources affichées (page + extrait)
- [ ] Question hors sujet → message de refus affiché (sans sources)
- [ ] Chat désactivé tant que le document est en `indexing`
- [ ] Indicateur de chargement pendant `/ask`
- [ ] Suppression d'un document → index supprimé côté RAG
- [ ] Service RAG arrêté → message d'erreur propre côté app (pas de crash)

---

## 12. Glossaire

| Terme | Définition |
|---|---|
| **RAG** | Retrieval-Augmented Generation : on cherche les passages pertinents, puis un LLM rédige la réponse à partir d'eux |
| **LLM** | Large Language Model, modèle de langage qui génère du texte (ici qwen2.5:3b, open source) |
| **Chunk** | Morceau de texte (~800 caractères) issu du découpage du PDF |
| **Embedding** | Vecteur numérique qui représente le sens d'un texte |
| **FAISS** | Bibliothèque de recherche rapide de vecteurs similaires (Facebook AI Similarity Search) |
| **Score de similarité** | Proximité entre la question et un passage (plus grand = plus pertinent) |
| **Top-K** | Les K passages les plus proches de la question (ici K = 4) |
| **Ollama** | Outil qui fait tourner un LLM en local sur le PC |
| **LangChain** | Bibliothèque Python qui assemble les étapes du pipeline RAG |
| **Hallucination** | Réponse inventée par le LLM, non fondée sur le document |
