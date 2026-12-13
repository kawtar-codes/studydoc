# Modifications du service IA (rag-service)

Branche : `feature/ai-generation` (pas fusionnée dans `main`).
Objet : générer une **note de révision** et un **quiz** à partir de la conversation d'un étudiant sur un document.

## En résumé

- **Uniquement des ajouts** : 1 394 lignes ajoutées, 1 ligne modifiée (la commande `pytest` du CI, pour lancer les nouveaux tests).
- **Deux nouvelles routes** : `POST /notes/generate` et `POST /quiz/generate`. Contrat complet : section 13 de `RAG_SERVICE_GUIDE.md`.
- **Trois nouveaux codes d'erreur** : `EMPTY_CONVERSATION` (400), `CONVERSATION_TOO_LONG` (400), `GENERATION_FAILED` (500).
- **Mêmes règles anti-hallucination que `/ask`** : extraits seulement, `[Source N]` converties en `[Page X]` par le code, pages vérifiées. Pour le quiz, chaque question est contrôlée et retirée si elle est douteuse.

## Ce qui ne change pas

| Élément | État |
|---|---|
| `GET /health`, `POST /index`, `POST /ask`, `DELETE /index/{documentId}` | inchangés (code et contrat) |
| `app/config.py` (toutes les valeurs par défaut) | inchangé |
| `loader.py`, `splitter.py`, `embeddings.py`, `retriever.py`, `vectorstore.py`, `llm.py`, `prompt.py`, `pipeline.py` | inchangés |
| Sections 1 à 12 de `RAG_SERVICE_GUIDE.md` | inchangées |
| Modèles Pydantic existants de `schemas.py` | inchangés |

La génération utilise ses propres limites via une **copie** de la config :
`dataclasses.replace(cfg, llm_max_tokens=..., llm_timeout_s=...)`. Le test `test_existing_routes_unchanged` vérifie que la config du service reste à 512 tokens et 100 s.

## Fichiers

### Ajoutés

| Fichier | Contenu |
|---|---|
| `app/rag/generation.py` | Toute la logique : nettoyage de la conversation, choix des extraits, prompts, note (A), quiz (B), lecture du JSON, contrôle de chaque question |
| `tests/test_generation.py` | 48 tests avec un faux LLM (comme `test_pipeline.py`) ; 45 sans modèle d'embedding, 3 sur un vrai index FAISS |
| `tests/test_generation_api.py` | 21 tests de la couche HTTP (comme `test_api.py`) |
| `scripts/measure_generation.py` | Mesure des durées réelles avec Ollama, résultats dans `evaluation/results/generation_timings.json` |
| `AI_SERVICE_CHANGES.md` | Ce fichier |

### Complétés (ajouts en fin de fichier ou de liste, rien de modifié)

| Fichier | Ajout |
|---|---|
| `app/exceptions.py` | `EmptyConversationError`, `ConversationTooLongError`, `GenerationFailedError` |
| `app/schemas.py` | `ConversationTurnIn`, `NoteGenerateRequest/Response`, `QuizGenerateRequest/Response`, `QuizItemOut` |
| `app/main.py` | 2 imports, 3 entrées dans `HTTP_STATUS`, les 2 routes et leur gestion d'erreurs (même schéma que `/ask`) |
| `RAG_SERVICE_GUIDE.md` | Section 13 « Génération à partir d'une conversation » |
| `.github/workflows/ci.yml` | `tests/test_generation.py tests/test_generation_api.py` ajoutés à la commande pytest |

## Fonctionnement

### A. `POST /notes/generate`

1. Les refus et les échanges vides sont retirés ; les `[Page X]` des réponses aussi (seules les `[Source N]` des extraits servent de citations).
2. Limites : 10 échanges, 6 000 caractères (vos valeurs de départ), 1 000 caractères par question. Au-delà : `CONVERSATION_TOO_LONG`.
3. Extraits : la **même recherche que `/ask`** pour chaque question (chunks au-dessus du seuil, au moins le meilleur), au plus 6, au moins un par question, dans l'ordre du document.
4. Prompt : règles de `/ask` adaptées (extraits seulement, rien d'inventé, `[Source N]`, phrase de refus), format Markdown.
5. Sortie : titre séparé du corps, `[Source N]` convertis, `citedPages` limitées aux pages des extraits donnés. Une citation invalide reste visible et est journalisée, comme `/ask`. Refus ou note vide : `GENERATION_FAILED`.

### B. `POST /quiz/generate`

1. Extraits : au plus 8 (et au plus `count + 2`). La moitié vient des questions de la conversation, le reste est réparti régulièrement dans tout le document. La conversation peut être vide.
2. Le LLM doit répondre par un tableau JSON `[{"question", "answer", "sources": [N]}]`, et en écrire **moins** s'il manque d'informations.
3. Lecture : le tableau entier, sinon chaque objet `{...}` complet un à un. Un objet abîmé est perdu, jamais réparé.
4. **Contrôle de chaque question**, retirée si :
   - JSON mal formé, question ou réponse vide ou trop longue ;
   - `sources` absent ou hors des extraits donnés ;
   - phrase de refus dans la réponse, ou `[Source N]` invalide dans le texte ;
   - un nombre de la réponse n'apparaît pas dans les extraits cités ;
   - moins de 50 % des mots pleins de la réponse apparaissent dans les extraits cités ;
   - doublon.
5. Le service renvoie les questions gardées (au plus `count`). Aucune : `GENERATION_FAILED`. Les raisons de retrait sont journalisées.

## Durées

| Réglage | Valeur | Pourquoi |
|---|---|---|
| Durée max d'un appel LLM de génération | 210 s | Express coupe ces routes à 240 s (sous la limite de 300 s de `fetch` dans Node) |
| Tokens max, note | 700 | Une note de quelques sections |
| Tokens max, quiz | `count x 80 + 100` | Environ 80 tokens par question en JSON |

**Mesures réelles : à faire sur la machine cible.** Le bac à sable de développement ne peut pas télécharger le modèle Ollama ni le modèle d'embedding. Commande :

```bash
python scripts/generate_cours_bdd.py      # si le PDF d'évaluation manque
python scripts/measure_generation.py
```

Les résultats seront ajoutés ici, et les limites ajustées si besoin.

| Conversation | Note | Quiz 5 | Quiz 10 |
|---|---|---|---|
| 2 échanges | à mesurer | à mesurer | à mesurer |
| 5 échanges | à mesurer | à mesurer | à mesurer |
| 10 échanges | à mesurer | à mesurer | à mesurer |

## Tests

- Les tests existants ne sont pas modifiés.
- 69 nouveaux tests (48 + 21), avec un faux LLM.
- En local (sans accès au modèle d'embedding) : les 129 tests existants qui n'en ont pas besoin passent, ainsi que 66 des 69 nouveaux. Les 28 tests existants et les 3 nouveaux qui ont besoin du modèle d'embedding tournent dans le CI.
- CI GitHub (PR 20) : vert pour `rag-service` (tests `test_api`, `test_pipeline`, `test_loader_splitter`, `test_generation`, `test_generation_api`, et construction de l'image Docker), `server` et `client`.

## Côté application (pour information, hors service IA)

- Express : `POST /api/documents/:id/note-draft` et `POST /api/documents/:id/quiz-draft`, avec leur propre timeout (`RAG_GENERATION_TIMEOUT_MS`, 240 s par défaut).
- Rien n'est enregistré automatiquement : l'étudiant relit et modifie le brouillon avant de l'enregistrer.
- L'écran d'attente indique que cela prend plusieurs minutes et permet d'annuler.
- Si l'IA échoue, le brouillon compilé sans IA reste disponible.
- Le mock (`mock-rag`) simule les deux nouvelles routes.
