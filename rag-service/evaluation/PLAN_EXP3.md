# Plan de l'expérience 3 : génération, seuil, citations

Plan validé le 2026-12-03, **avant** toute réponse du LLM. Rien n'est encore codé.
À lire pour reprendre : ce fichier, les règles du projet, `evaluation/results/experiments_log.md`.

## Point de départ

- Split `dev` : 25 questions (18 répondables, 7 hors sujet). Le split `test`
  (15 questions) n'est pas touché avant l'étape 8b.
- Embedding : `intfloat/multilingual-e5-base`. LLM : `qwen2.5:3b` (Ollama).
- `top_k = 4`, `citation_mode = "source"`, timeout LLM 90 s, 512 tokens max.
- **Température 0.0, seed 42** (déjà corrigés dans `app/config.py` et `app/rag/llm.py`).
- Finalistes : **400/0** et **800/80** (taille / chevauchement, en caractères).
- Scores et pages déjà enregistrés :
  `evaluation/results/retrieval_exp2_20261203-183054_questions.csv`.
- `config.py` garde MiniLM, 800/80 et le seuil 0.3 jusqu'à la fin de 8b.

## 1. Seuil : 0.80 pour les deux finalistes

Règle : score le plus bas d'une question répondable, moins 0.01, arrondi au
centième inférieur. La marge évite de coller à 18 questions ; refuser à tort est
pire que laisser le LLM refuser.

| | 400/0 | 800/80 |
|---|---|---|
| Score répondable le plus bas (reg_05) | 0.8193 | 0.8169 |
| Moins 0.01, arrondi en dessous | 0.80 | 0.80 |
| Refus abusifs à 0.80 | 0/18 | 0/18 |
| Hors sujet rejetés à 0.80 | 2/7 (reg_13, bdd_24) | 2/7 (les mêmes) |
| Hors sujet rejetés au score le plus bas | 3/7 | 3/7 |

Les scores avaient été vus avant d'écrire la règle, mais aucune réponse du LLM.
5 hors sujet sur 7 reposent sur le LLM. Avec e5, le filtre d'affichage des sources
(`score >= seuil`) ne retirera presque plus rien.

## 2. Réponses du LLM

- `evaluation/run_generation_eval.py` : réutilise `app/rag/` et les index en cache
  (`evaluation/eval_indexes/`) ; 25 questions x 2 finalistes = 50 réponses.
- Seuil **désactivé pendant le calcul**, appliqué après : on mesure le LLM seul
  puis le système complet, sans relancer.
- Configurations alternées à chaque question (charge du PC équitable) ;
  préchauffage du LLM avant les mesures.
- CSV sauvegardé au fur et à mesure : réponse, réponse brute, durée, meilleur score,
  refus (seuil / LLM), refus partiel, pages récupérées et citées, citations dans le
  contexte, citations correctes, erreur.
- Panne ou dépassement de 90 s = échec compté.
- Durée estimée : 20 à 40 min, 75 min au pire. Fermer les applications lourdes.

Définitions :
- citation **dans le contexte** : toutes les citations renvoient à un extrait récupéré ;
- citation **correcte** : en plus, toutes les pages citées sont dans `expected_pages`.

## 3. Justesse : notation à l'aveugle

1. Fichier de faits-clés (nombre, date, terme) écrit **avant** de lancer le LLM.
2. Verdict automatique proposé par le script (fait-clé présent ou non).
3. Notation manuelle `correcte / partielle / fausse` des **36 réponses répondables**,
   car un fait-clé peut être présent dans une réponse fausse.
4. Lignes mélangées, configuration cachée (correspondance dans un fichier séparé).
5. Hors sujet : jugés automatiquement ; relecture de ceux qui ne sont pas refusés.

Temps de notation : 30 à 40 min.

## 4. Métriques, par finaliste

- réponses correctes / partielles / fausses (sur 18) ;
- refus corrects (sur 7) : LLM seul, puis avec le seuil ;
- refus abusifs (sur 18) ;
- citations dans le contexte, citations correctes ;
- latence moyenne et maximale, quand le LLM est appelé ;
- cause de chaque échec : `retrieval`, `generation` ou `threshold`.

La notation manuelle remplace faithfulness et answer relevance. Pas de RAGAS : un
LLM juge serait trop lourd pour la machine.

## 5. Règle de décision entre 400/0 et 800/80

Dans l'ordre ; **un écart d'une question ou moins est une égalité** :

1. **Faisabilité** : aucune réponse au-delà de 90 s. Si les deux échouent, une seule
   relance, PC déchargé, puis on garde celle qui dépasse le moins.
2. **Réponses correctes** (une partielle ne compte pas).
3. **Erreurs de refus** : refus abusifs + hors sujet non refusés.
4. **Latence moyenne** : la plus rapide gagne si l'écart dépasse 10 %.
5. Sinon : 800/80 (valeur actuelle).

Contexte moyen envoyé au LLM (top-4) : 1 358 caractères (400/0), 2 633 (800/80).

## 6. Déroulement

**8a** : faits-clés, code, tests, essai sur 2 questions, puis les 50 réponses.
ARRÊT : notation manuelle.

**8b** :
1. Résultats, analyse des erreurs, choix avec la règle du point 5. ARRÊT : accord.
2. Écrire la configuration retenue dans le journal, avant de toucher au test.
3. Une seule exécution sur les 15 questions `test`. Aucun réglage ensuite.
4. Mettre à jour `config.py` en une fois : modèle, découpage et seuil. Les documents
   déjà indexés doivent être supprimés puis réindexés (index MiniLM illisibles par e5).

## 7. Limites

- Une seule exécution par question. Température 0.0 et seed 42 réduisent fortement le
  hasard, mais ne garantissent pas des réponses identiques sur une autre machine ou
  une autre version d'Ollama. La **latence**, elle, varie avec la charge du PC.
- Peu de questions : 1 répondable = 5,6 points, 1 hors sujet = 14 points.
- Seuil calibré et évalué sur les mêmes questions `dev` : résultat optimiste,
  seul le `test` le vérifiera.
- 8 questions `dev` ont déjà servi au développement (`seen_during_dev`).
- Les réponses sont notées par une seule personne.

## 8. Précision ajoutée pendant 8a

Les notes manuelles sont lues à l'étape 8b depuis les fichiers `.xlsx`
(`..._a_noter.xlsx` et `..._hors_sujet.xlsx`, créés par `make_grading_xlsx.py`),
pas depuis les CSV.

## 9. Écart constaté à l'étape 8b

La notation n'a pas été faite à la main mais par un LLM externe, à l'aveugle. Méthode
et limites : `experiments_log.md`, Expérience 3. La limite « notées par une seule
personne » (point 7) devient « notées par un seul LLM ».
