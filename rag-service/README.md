# StudyDoc — Service RAG

Service Python (FastAPI + LangChain + FAISS + Ollama) qui répond à des
questions sur des documents PDF en français. Contrat d'API : voir
[RAG_SERVICE_GUIDE.md](RAG_SERVICE_GUIDE.md).

## Dans StudyDoc (Docker)

Dans l'application StudyDoc, ce service est lancé par `docker compose up` à la racine du
dépôt (service `rag-service`, image construite avec `Dockerfile` et
`requirements-service.txt`, sans les dépendances de la démo et de l'évaluation).
Ollama tourne dans le conteneur `ollama`. Deux variables d'environnement, lues dans
`app/config.py` :

- `OLLAMA_URL` : adresse d'Ollama (par défaut `http://localhost:11434`) ;
- `INDEX_DIR` : dossier des index FAISS (par défaut `data/faiss_indexes`), monté sur un volume.

Sans ces variables, le service fonctionne comme avant (installation Windows ci-dessous).

## Installation (Windows)

```powershell
py -3.11 -m venv venv
venv\Scripts\activate
pip install -r requirements.txt   # installe PyTorch en version CPU
```

## Avancement

- [x] Phase 1 : structure, configuration (`app/config.py`), lecture PDF
  (`app/rag/loader.py`), découpage en chunks (`app/rag/splitter.py`)
- [x] Phase 2 : embeddings normalisés + cache + préfixes e5 (`app/rag/embeddings.py`),
  index FAISS en similarité cosinus, un dossier par document (`app/rag/vectorstore.py`)
- [x] Phase 3 : recherche top-k + scores + seuil de refus (`app/rag/retriever.py`)
- [x] Phase 4 : prompt anti-hallucination (`app/rag/prompt.py`), client Ollama
  (`app/rag/llm.py`), pipeline complet `index_document` / `answer_question`
  (`app/rag/pipeline.py`)
- [x] Phase 5 : API FastAPI (`app/main.py`, `app/schemas.py`) conforme au contrat
  de `RAG_SERVICE_GUIDE.md` : `/health`, `/index`, `/ask`, `DELETE /index/{documentId}`

- [x] Phase 6 : jeu d'évaluation (`evaluation/dataset/questions.json`, 40 questions)
  et son script de vérification (`evaluation/dataset/validate_questions.py`)
- [x] Phase 7 : évaluation de la recherche (expériences 1 et 2)
- [x] Phase 8 : génération (expérience 3), test final, configuration retenue dans `app/config.py`

## Jeu d'évaluation

| Document | Pages | Origine |
|---|---|---|
| `reglement.pdf` | 5 | Règlement intérieur fictif |
| `cours_bdd.pdf` | 21 | Polycopié fictif, généré par `python scripts/generate_cours_bdd.py` (reproductible) |

`hive.pdf` est exclu : c'est un scan (aucun texte extractible, `EMPTY_PDF`).
Les PDF ne sont pas commités ; `cours_bdd.pdf` se régénère avec le script.

`questions.json` : 40 questions (29 répondables, 11 hors sujet), séparées en
`dev` (25) et `test` (15). Le jeu `test` ne sert qu'une fois, à la fin ; les
questions déjà utilisées pendant le développement (`seen_during_dev`) sont toutes dans `dev`.

```powershell
python evaluation/dataset/validate_questions.py           # contrôles + statistiques
python evaluation/dataset/validate_questions.py --table   # + tableau de toutes les questions
```

## Évaluation de la recherche (phase 7)

Recherche seule (sans LLM), split `dev`, grille dans `evaluation/experiments.yaml`.
Ollama peut être arrêté. Le premier lancement télécharge e5-base (1,1 Go) et
bge-m3 (4,3 Go) ; les index sont mis en cache dans `evaluation/eval_indexes/`.

```powershell
python evaluation/run_retrieval_eval.py --experiment 1 --limit 3   # essai rapide
python evaluation/run_retrieval_eval.py --experiment 1             # expérience complète
```

Résultats : `evaluation/results/retrieval_exp<N>_<date>_{summary,questions,pairs}.csv`
(métriques par configuration, détail par question, comparaison par paires) ;
analyse et décisions dans `evaluation/results/experiments_log.md`.

## Évaluation de la génération et test final (phase 8)

```powershell
python evaluation/run_generation_eval.py                                       # 50 réponses (dev), ~30 min
python evaluation/make_grading_xlsx.py generation_exp3_<date>                  # fichiers à noter
python evaluation/analyze_generation.py generation_exp3_20261203-195844        # résultats dev
python evaluation/analyze_generation.py final_test_20261203-204339             # résultats test
```

Le test final (`run_final_test.py`) a été lancé une seule fois ; le script refuse de
recommencer. Les notes ont été données par un LLM externe, voir les limites dans le journal.

Configuration retenue (`app/config.py`) : `intfloat/multilingual-e5-base`, chunks de
400 caractères sans chevauchement, `top_k` 4, seuil 0.80, `qwen2.5:3b`, température 0,
seed 42.

| | dev | test |
|---|---|---|
| Réponses correctes | 11/18 | 8/11 |
| Refus à tort | 1/18 | 0/11 |
| Hors sujet refusés | 6/7 | 4/4 |

Peu de questions : ces chiffres sont à lire avec prudence. Limite principale : le système
donne parfois une réponse fausse au lieu de refuser (5 cas sur dev, 2 sur test).

## Résultats

Graphiques créés à partir des CSV, sans appel au LLM (`python evaluation/make_figures.py`,
ou le notebook `evaluation/analysis.ipynb`). Toutes les figures sont dans
`evaluation/results/figures/`.

![Recherche selon le modèle](evaluation/results/figures/exp1_recherche.png)
![Scores et seuil](evaluation/results/figures/scores_e5_seuil.png)
![Réponses selon le découpage](evaluation/results/figures/exp3_qualite.png)
![Causes des échecs](evaluation/results/figures/causes_echecs.png)
![Test final](evaluation/results/figures/test_final.png)

- Sur `dev`, e5-base trouve une bonne page dans les 4 extraits pour 18 questions sur 18
  (16 avec MiniLM) et reste assez rapide, contrairement à bge-m3.
- Le découpage 400/0 a été choisi par une règle fixée à l'avance : plus rapide et moins de
  refus à tort que 800/80, mais plus de réponses fausses données sans refuser (5 contre 1).
- Sur `test`, 8 réponses sur 11 sont correctes et les 4 questions hors sujet sont refusées.
- Le seuil ne bloque que le hors sujet lointain sur `dev` ; le reste dépend du LLM.
- Ces résultats reposent sur peu de questions, deux documents fictifs et des notes données
  par un LLM : ils indiquent une tendance, pas une preuve.

## Réindexer les documents (nouvelle configuration)

Un index créé avec MiniLM ne peut pas être lu avec e5 : `/ask` renvoie une erreur. Pour
chaque document déjà importé, service lancé, supprimer l'index puis renvoyer le PDF :

```bash
curl -X DELETE http://localhost:8000/index/<documentId>
curl -X POST http://localhost:8000/index -F "documentId=<documentId>" -F "file=@<fichier>.pdf"
```

Avec l'application MERN, réindexer aussi les documents déjà en base, avec le même
`documentId`. Compter environ 2 s par page : un cours de 21 pages prend environ 45 s.

## Lancer le service

```powershell
ollama pull qwen2.5:3b                       # une seule fois
uvicorn app.main:app --port 8000
```

- Documentation interactive : http://localhost:8000/docs
- Au démarrage, le modèle d'embedding est chargé une fois (téléchargement de 1,1 Go au
  premier lancement).
- La **première** question après le démarrage d'Ollama est lente (~60 s : chargement
  de `qwen2.5:3b` en RAM). Les suivantes prennent de 5 à 40 s selon la charge de la
  machine. Faire une question « de chauffe » avant une démo.

Exemples (Git Bash) :

```bash
curl http://localhost:8000/health
curl -X POST http://localhost:8000/index -F "documentId=demo" -F "file=@evaluation/dataset/pdfs/reglement.pdf"
curl -X POST http://localhost:8000/ask -H "Content-Type: application/json" \
     -d '{"documentId":"demo","question":"Combien de livres peut-on emprunter ?"}'
curl -X DELETE http://localhost:8000/index/demo
```

## Démo Streamlit

Interface de démonstration (`demo/streamlit_app.py`) : un chat, comme une messagerie. Elle
appelle le service par HTTP, comme Express, et n'importe pas `app/rag/`. Ollama doit être
démarré. Dans deux terminaux, à la racine du projet :

```powershell
venv\Scripts\python -m uvicorn app.main:app --port 8000
```

```powershell
venv\Scripts\python -m streamlit run demo/streamlit_app.py
```

Puis ouvrir http://localhost:8501, joindre un PDF avec l'icône de la zone de message et
poser ses questions (on peut joindre le PDF et écrire la question dans le même message).
Poser une première question avant une présentation : le chargement du LLM la rend plus lente.

L'identifiant du document est calculé à partir de son contenu (SHA-256) : joindre un PDF
déjà indexé est instantané, le service répond `ALREADY_INDEXED` et l'index est réutilisé.

Limites connues :

- **Rechargement de la page** : la conversation est perdue et plus aucun document n'est
  actif. L'index reste sur le disque : joindre à nouveau le même PDF le réutilise sans
  réindexer. En revanche, un index qu'on ne rejoint plus jamais reste sur le disque.
- **Un seul document à la fois** : joindre un nouveau PDF remplace le précédent et supprime
  son index. Si deux onglets utilisent le même PDF et que l'un en joint un autre, l'index
  est supprimé pour les deux : il suffit de rejoindre le PDF.
- **Longs PDF** : au-delà de 50 pages environ (estimation), l'indexation peut dépasser
  120 s. L'interface affiche une erreur, mais le service peut finir l'indexation : joindre
  à nouveau le même PDF un peu plus tard le rendra alors actif tout de suite.
- **État du service** : vérifié une seule fois, à l'ouverture de la page. S'il change
  ensuite, l'erreur apparaît au message suivant ; recharger la page met l'avertissement à jour.
## Notes sur le service

> Le LLM tourne sur CPU. Modèle par défaut : `qwen2.5:3b`, plus rapide que
> Mistral 7B sur une machine sans GPU (voir l'Observation 1 dans
> `evaluation/results/experiments_log.md`). L'installer avec `ollama pull qwen2.5:3b`.
> La réponse du LLM est coupée après 100 s au total (`llm_timeout_s` dans `app/config.py`) : fermer les
> applications lourdes pendant une démo.

> Les PDF doivent contenir du texte (pas seulement des images scannées) :
> sinon l'indexation renvoie `EMPTY_PDF`.

## Note : avertissement `langchain-community`

Au lancement, Python affiche :
`DeprecationWarning: langchain-community is being sunset and is no longer actively maintained`.

- **Pourquoi** : LangChain déplace progressivement les intégrations dans des
  paquets dédiés (`langchain-huggingface`, `langchain-ollama`, ...). Le paquet
  `langchain-community` reste installable et fonctionne, mais ne reçoit plus
  de nouvelles fonctionnalités.
- **Ce qu'on en utilise** : `PyMuPDFLoader` (lecture des PDF) et la classe `FAISS`
  (base vectorielle), qui n'ont pas encore d'équivalent dédié dans notre stack.
- **Impact** : aucun sur le fonctionnement ; les versions sont figées dans
  `requirements.txt`, donc une mise à jour ne peut pas casser le projet par surprise.
- **Si besoin plus tard** : remplacer `PyMuPDFLoader` par un appel direct à
  `pymupdf` (quelques lignes) et `FAISS` de LangChain par `faiss` directement.

## Tests

```powershell
python -m pytest -q tests                  # dont tests/test_api.py (sans Ollama)
python scripts/try_phase1.py evaluation/dataset/pdfs/mon_document.pdf
python scripts/try_phase2.py evaluation/dataset/pdfs/mon_document.pdf "ma question"
python scripts/try_phase3.py evaluation/dataset/pdfs/reglement.pdf
python scripts/try_phase4.py evaluation/dataset/pdfs/reglement.pdf   # Ollama doit être lancé
```
