# Journal des expériences

Chaque entrée : date, changement testé, hypothèse, métriques avant/après, décision.
Toutes les comparaisons se font sur le split `dev` ; le split `test` n'est utilisé
qu'une seule fois, à la fin.

---

## Observation 0 — Baseline (2026-11-27)

> Observation préliminaire, **pas encore une expérience formelle** : 8 questions
> écrites à la main sur un seul document fictif de 5 pages, avant la création de
> `questions.json` et des scripts d'évaluation. Elle sert à vérifier que la
> recherche fonctionne et à repérer les premières limites.

**Configuration**

| Paramètre | Valeur |
|---|---|
| Modèle d'embedding | `paraphrase-multilingual-MiniLM-L12-v2` |
| chunk_size | 800 |
| chunk_overlap | 80 (10 %) |
| top_k | 4 |
| score_threshold | 0.3 |

**Données** : `evaluation/dataset/pdfs/reglement.pdf` (règlement intérieur fictif,
5 pages, 17 chunks) ; 7 questions répondables + 1 hors sujet
(script : `scripts/try_phase3.py`).

**Résultats**

| Question | Page attendue | Rang de la page attendue | Meilleur score |
|---|---|---|---|
| Délai pour justifier une absence | 2 | 1 | 0.574 |
| Retard de 20 minutes | 2 | 1 | 0.483 |
| Note maximale après rattrapage | 3 | 1 | 0.405 |
| Redoubler en cycle ingénieur | 3 | 4 | 0.341 |
| Nombre de livres empruntables | 4 | 1 | 0.675 |
| Durée de la soutenance du PFE | 4 | 1 | 0.471 |
| ChatGPT sans citation dans un rapport | 5 | 2 | 0.404 |
| Prix du ticket du restaurant *(hors sujet)* | — | REFUS | 0.263 |

| Métrique | Valeur |
|---|---|
| Recall@1 (par page) | 5/7 = **0.71** |
| Recall@4 (par page) | 7/7 = **1.0** |
| MRR | (1+1+1+¼+1+1+½)/7 = 5.75/7 ≈ **0.82** |
| Hors sujet correctement refusé | 1/1 (score 0.263 < 0.3) |
| Refus abusif | 0/7 |

**Observations**

1. **Article à cheval sur deux pages.** « Redoubler en cycle ingénieur » ne trouve
   la page 3 qu'en 4ᵉ position : l'article 16 commence page 3 et se termine page 4,
   et c'est le chunk de la page 4 qui sort en premier. C'est une limite de la
   métrique *par page*, pas forcément de la recherche → dans `questions.json`,
   `expected_pages` devra être `[3, 4]` pour cette question.
2. **Limite sémantique.** « ChatGPT » trouve la page 5 seulement en 2ᵉ position :
   le texte dit « outils d'intelligence artificielle » et MiniLM ne fait pas bien
   le lien entre les deux. À vérifier dans l'expérience 1 (e5, bge-m3).
3. **Marge faible pour le seuil.** La plus faible bonne réponse obtient 0.341, le
   hors sujet 0.263 (écart ≈ 0.08). Le seuil sera calibré dans l'expérience 3,
   pas maintenant : trop peu de questions pour conclure.

**Limites de cette observation** : document très court (5 pages pour un top-4,
donc Recall@4 est presque garanti) ; 8 questions seulement ; pas de séparation
dev/test.

**Décision** : aucun changement de configuration. Sert de point de départ.

---

## Observation 1 — Choix du LLM selon le matériel (2026-11-27)

**Contexte** : le LLM tourne en local sur CPU. Machine : Intel i7-8665U
(4 cœurs), 16 Go de RAM, pas de GPU. Contrainte : Express coupe la requête
à 120 s, notre timeout LLM est de 90 s (`llm_timeout_s`, inchangé).

**Hypothèse** : un modèle de 3B paramètres, environ 2 fois plus petit que
Mistral 7B, sera assez rapide pour rester sous le timeout tout en donnant
des réponses correctes.

**1. Mistral 7B dans le pipeline** (`scripts/try_phase4.py`, 8 questions,
`reglement.pdf`, top_k 4)

| Essai | Conditions | Résultat |
|---|---|---|
| 1 | machine chargée (navigateur, VS Code, PowerPoint ; ~1,7 Go de RAM libre) | 80 à 95 s par question, **3/7 dépassements du timeout** |
| 2 | machine moins chargée | 12,4 s en moyenne, 22,0 s au maximum, 0 dépassement |
| 3 | vers 21h, charge non notée | **7/7 dépassements du timeout** ; seule Q8, refusée par le seuil, est traitée |

Source de l'essai 3 et des vitesses ci-dessous : `evaluation/results/trials/try_phase4_sorties_2026-11-27.txt`
(sections 1 à 3). Les essais 1 et 2 ont eu lieu le matin et ne sont pas dans ce fichier.

Qualité (essai 2) : 5/6 réponses correctes avec citation valide ;
1 refus abusif (redoublement) ; 1 citation mal formée (`[Page 12, Article 12]`,
numéro d'article pris pour un numéro de page).
→ Durée très instable selon la charge de la machine : risque réel de timeout
pendant une démo.

**2. Comparaison des modèles** (`ollama run <modèle> --verbose`, même question :
« Explique en 3 phrases ce qu'est un règlement intérieur. », sans document, chargeur
branché). Une mesure de Mistral faite juste avant donne 3,9 tok/s en lecture et
2,9 en écriture.

| Modèle | Taille | Lecture du prompt | Écriture | Réponse |
|---|---|---|---|---|
| `mistral` (7B) | 4,4 Go | 6 tok/s | 3 tok/s | correcte mais lente |
| **`qwen2.5:3b`** | 1,9 Go | **20 tok/s** | **7,9 tok/s** | **correcte** |
| `llama3.2:3b` | 2,0 Go | 17 tok/s | 6,7 tok/s | **factuellement fausse** |

**Décision** : `llm_model = "qwen2.5:3b"` par défaut dans `app/config.py`
(provisoire). C'est environ 2,6 fois plus rapide en écriture que Mistral, la
réponse est correcte, et le modèle pèse 2,5 Go de moins sur le disque (4,4 contre
1,9 Go ; la RAM n'a pas été mesurée), ce qui compte avec 16 Go de RAM partagés
avec les autres applications. `llama3.2:3b` est
écarté : il est plus rapide que Mistral mais a donné une réponse fausse, ce
qui est rédhibitoire pour un assistant qui doit être fiable.

**Limites et suite**

- La comparaison des modèles repose sur **une seule question** : elle justifie
  le choix pour la vitesse, pas pour la qualité.
- Les vitesses mesurées varient avec la charge de la machine et avec le cache
  du prompt d'Ollama : à comparer seulement dans des conditions identiques.
- Fait ensuite : `try_phase4.py` avec `qwen2.5:3b` (top_k 4 puis 3), voir les
  Observations 2 et 3 ; la qualité sera ensuite mesurée sur `dev` lors de
  l'évaluation de la génération (faithfulness, citations, refus abusifs).

---

## Observation 2 — Citations (2026-11-27)

**Contexte** : premiers essais de `qwen2.5:3b` dans le pipeline
(`scripts/try_phase4.py`, `reglement.pdf`, 8 questions, prompt v1 : les extraits
sont présentés avec `[Page X]` et le LLM doit citer `[Page X]`).
Les 8 questions ont été traitées (aucun dépassement du timeout).

**Problème constaté : citations fausses, pourtant marquées « valides »**

Le contrôle de la phase 4 vérifiait seulement que la page citée fait partie
des pages *récupérées*. Une page récupérée mais qui ne contient pas la réponse
passait donc le contrôle.

| top_k | Question | Page attendue | Page citée | Problème |
|---|---|---|---|---|
| 3 | Q1 justifier une absence | 2 | 3 | mauvaise page (récupérée) |
| 3 | Q2 retard de 20 minutes | 2 | 4 | mauvaise page (récupérée) |
| 3 | Q3 note après rattrapage | 3 | 4 | mauvaise page (récupérée) |
| 3 | Q4 redoubler | 3, 4 | 4 | page acceptée mais **réponse fausse** (« exclu de la filière ») ; la page 3 n'est **pas récupérée** avec top_k 3 (échec de recherche) |
| 4 | Q2 retard de 20 minutes | 2 | 3 | mauvaise page (récupérée) |
| 4 | Q4 redoubler | 3, 4 | « Page 17 » | confusion avec l'**article 17** |
| 4 | Q7 ChatGPT | 5 | — | **refus du LLM** alors que la page 5 était dans le contexte |

Source : `evaluation/results/trials/try_phase4_sorties_2026-11-27.txt`, section 4
(lignes Q2 à top_k 4 et Q4 à top_k 3 corrigées le 03/12 d'après ce fichier).

**Analyse des erreurs**

- Citations Q1–Q3 (top_k 3), Q2 (top_k 4) et « Page 17 » → **génération** : le modèle 3B
  recopie mal les numéros de page, et les confond avec les numéros d'articles
  présents dans le texte (« Article 17 »).
- Q4 avec top_k 3 → **recherche** : la page attendue sort en 4ᵉ position
  (Observation 0), un top_k de 3 la fait disparaître du contexte.
- Q7 avec top_k 4 → **génération** : refus abusif, le bon passage était fourni.

**Changements (un à la fois, mesurables)**

1. **Prompt v2** (`citation_mode = "source"`) : les extraits sont numérotés
   `[Source 1]`, `[Source 2]`... sans numéro de page visible ; le LLM cite
   `[Source N]` et le **code** convertit en `[Page X]` (le contrat d'API ne change
   pas). Un `[Source N]` inexistant est laissé tel quel et compté comme
   citation invalide. La v1 reste disponible (`citation_mode = "page"`) pour
   comparer.
   *Hypothèse* : le LLM n'a plus à recopier de numéro de page ; des petits
   numéros 1..k ne se confondent pas avec des articles.
2. **Deux contrôles de citation dans `try_phase4.py`** :
   « dans le contexte » (page citée ∈ pages récupérées) et « correcte »
   (pages citées ⊆ pages attendues de la question ; `[3, 4]` pour « redoubler »).

**Premier essai de la v2** (un seul run, qwen2.5:3b, top_k 4, `citation_mode = source`)

| Métrique | Valeur |
|---|---|
| Réponses (non refusées) | 6 / 7 répondables |
| Citations dans le contexte | 5 / 6 |
| Citations correctes | 5 / 6 |
| Refus (seuil / LLM) | 1 / 1 (Q8 hors sujet ✅ ; Q7 refus abusif ❌, à nouveau) |
| Durée moyenne / max | 43,9 s / 53,9 s |

- Q2 : le LLM a cité `[Source 8]` alors qu'il n'y avait que 4 extraits →
  détecté comme invalide (le mécanisme fonctionne, mais le modèle invente
  encore des numéros).
- Q4 : citation « correcte » (page 4) mais **réponse fausse** (« le redoublement
  est exclu de la filière », au lieu de « une seule fois par cycle »). Une
  citation correcte ne garantit pas une réponse correcte : il faudra mesurer
  aussi l'exactitude de la réponse (faithfulness / comparaison à la réponse
  de référence).
- Les durées sont plus élevées que prévu : elles dépendent de la charge de la
  machine pendant le run, à recomparer dans les mêmes conditions que la v1.

**Décision** : `citation_mode = "source"` par défaut (provisoire). À confirmer
par la comparaison v1 / v2 à top_k 4 dans les mêmes conditions, puis sur le
jeu `dev`. Le refus abusif Q7 (génération) reste ouvert.

---

## Observation 3 — Prompt v1 contre v2 et variabilité (2026-11-27)

> **Rédigée a posteriori (03/12) à partir des sorties réelles de try_phase4.py du
> 27/11, qwen2.5:3b, top_k 4, temperature 0.2 sans seed.**
>
> Source : `evaluation/results/trials/try_phase4_sorties_2026-11-27.txt`, sections 4 (lancement 1) et 5 (lancement 2).
> Le lancement 1 comprend aussi un essai à top_k 3.

Citations correctes, sur les 6 questions répondues (pages citées ⊆ pages attendues ;
Q4 attend [3, 4]). Le script du lancement 1 n'avait pas encore ce contrôle : ses
valeurs sont recalculées à partir des sorties.

| Lancement | Mode | top_k | Correctes | Durée moyenne | Durée max |
|---|---|---|---|---|---|
| 1, 1er essai | page | 4 | 4/6 | 40,2 s | 46,3 s |
| 1, 2e essai | page | 3 | 3/6 | 7,6 s | 10,3 s |
| 2, 1er essai | page | 4 | 6/6 | 16,5 s | 22,3 s |
| 2, 2e essai | source | 4 | 6/6 | 6,4 s | 8,1 s |

**Lancement 1**

- top_k 3 : citations dans le contexte mais fausses. Q1 cite p.3 au lieu de 2,
  Q2 p.4 au lieu de 2, Q3 p.4 au lieu de 3.
- top_k 4 : Q2 cite p.3 au lieu de 2, et Q4 cite « Page 17 », qui n'existe pas
  (confusion probable avec l'article 17).
- → Passage au prompt v2 `[Source N]`, où les pages sont fournies par le code.

**Lancement 2** : 6/6 dans les deux modes, page et source.

- Le mode page à top_k 4 passe de 4/6 à 6/6 entre les deux lancements, à temperature
  0.2. Les résultats varient donc d'un lancement à l'autre (le script a été modifié
  entre les deux).
- Un autre essai de la v2 (Observation 2, absent du fichier source) avait donné 5/6 :
  Q2 citait `[Source 8]`, inexistante.
- On ne peut pas conclure que v2 est plus précise sur 8 questions, mais elle est
  sûre par construction : un numéro de page ne peut pas être inventé.
  Limite : le LLM peut encore citer un mauvais extrait, ou un numéro de source
  inexistant (que le code détecte).

**Effet de l'ordre** : dans les deux lancements, le 2e essai est plus rapide (7,6 s
contre 40,2 s ; 6,4 s contre 16,5 s). Mais le réglage change aussi à chaque fois
(top_k, puis mode) : on ne peut pas séparer l'ordre du réglage. Ne pas comparer des
durées sans alterner ni répéter (l'expérience 3 alterne, mais ne répète pas).

**Q4 (redoubler)** : réponse fausse dans les quatre essais.

- 1er essai (page, top_k 4) : « ne précise pas combien de fois », citation « Page 17 ».
- Trois autres essais : « Article 17 [...] redoublement est exclu de la filière »,
  citation correcte (p.4). Le mode page du lancement 2 ajoute : « on ne peut pas
  redoubler ».
- Le chunk de la page 4 commence au milieu de l'article 16 (vérifié : il débute par
  « redoublement est exclu de la filière », juste avant l'article 17). C'est une
  cause probable, non prouvée.
- → Besoin d'une métrique de justesse des réponses (expérience 3).

**Q7 (ChatGPT)** : refus du LLM dans les quatre essais. Dans les deux essais du
lancement 2, la page 5 est dans le contexte (pages 3, 5, 2, 4) → échec de génération.
Le lancement 1 n'affiche pas les pages récupérées en cas de refus.

**Conséquence** : temperature 0 + seed décidés à ce moment-là (selon l'auteur ; le
fichier source n'en parle pas), mais appliqués seulement le 03/12 (voir la note de
correction en fin de journal).

---

## Observation 4 — Test de l'API (2026-11-30)

**Contexte** : premiers essais du service complet via l'API FastAPI
(`uvicorn app.main:app`, page `/docs`), sur `reglement.pdf`, configuration
inchangée (MiniLM-L12, chunk 800 / overlap 80, top_k 4, seuil 0.3,
`qwen2.5:3b`, `citation_mode = "source"`).

**1. Sources sous le seuil affichées à l'étudiant**

Sur une question correctement répondue, 3 des 4 sources renvoyées avaient un
score **sous le seuil** (0.26, 0.25, 0.23) et ne parlaient pas du sujet de la
question. Le seuil ne s'appliquait qu'au **meilleur** chunk (décision de refus) ;
les autres chunks du top_k étaient tous affichés. Pour l'étudiant, c'est
déroutant : il voit des « sources » sans rapport avec sa question.

*Changement* : filtrage des sources par seuil, **affichage seulement**
(`pipeline.answer_question`, étape 8) : `sources` ne contient que les chunks
dont le score est ≥ `score_threshold`.

- Le LLM reçoit toujours les top_k chunks : ni la recherche ni le contexte ne
  changent, donc **aucun effet sur les métriques** de recherche ou de génération.
- `AnswerResult.retrieved` garde tous les chunks pour l'évaluation.
- Le contrat d'API ne change pas (`sources` reste une liste, triée par score).
- Il reste toujours au moins une source : si le meilleur score est sous le
  seuil, la question est refusée avant le LLM.

*Point à surveiller* : le LLM peut citer une page dont le chunk est sous le
seuil (il l'a reçu dans son contexte). La réponse contient alors un `[Page X]`
absent de `sources`. À compter lors de l'évaluation des citations.

**2. En-têtes et pieds de page répétés dans les chunks**

Le texte extrait de chaque page contient l'en-tête et le pied de page du PDF :
« École Supérieure d'Ingénierie Atlas - Règlement intérieur 2026-2027 »,
« Document fictif - usage pédagogique uniquement », « Page X ». On les retrouve
dans les chunks (visible dans `sources[].text`).

*Hypothèse* : ce texte identique dans beaucoup de chunks pollue probablement les
embeddings (les chunks se ressemblent davantage entre eux, ce qui rapproche les
scores des bons et des mauvais passages et réduit la marge du seuil), et
« Page X » peut aussi être confondu avec un numéro de page par le LLM.

*Décision* : **pas de correction maintenant**. C'est la piste d'amélioration
« nettoyage du texte » : elle deviendra une option de `RAGConfig` (désactivée
par défaut), mesurée avec / sans sur `dev` (Recall@K, MRR, marge du seuil).

**3. Temps de réponse**

- 1ʳᵉ requête `/ask` : **22 s** (chargement de `qwen2.5:3b` en RAM par Ollama).
  Lors d'un autre essai le même jour, cette première requête a pris 61 s :
  la durée dépend fortement de la charge de la machine.
- Requêtes suivantes : plus rapides (7 s à 36 s observés), modèle déjà chargé.
- Refus par le seuil : quelques dizaines de ms (pas d'appel au LLM).

→ Avant une démo, poser une question « de chauffe » (noté dans le README et le guide).

---

## Jeu d'évaluation (2026-11-30)

Pas une expérience : description des données sur lesquelles toutes les
expériences suivantes seront mesurées.

**Corpus**

| Document | Pages | Remarque |
|---|---|---|
| `reglement.pdf` | 5 | Règlement intérieur fictif (articles numérotés) |
| `cours_bdd.pdf` | 21 | Polycopié fictif « Bases de données relationnelles », généré par `scripts/generate_cours_bdd.py` |
| ~~`hive.pdf`~~ | 22 | **Exclu** : PDF scanné, 0 caractère extractible (OCR hors de la stack) |

Pourquoi un document fictif : les cours disponibles sont des scans, et un
document inventé contient des détails que le LLM ne peut pas connaître (dates,
coefficients, étude de cas TransAtlas, conventions). Une bonne réponse vient
donc de la recherche, pas de la mémoire du modèle. Difficultés volontaires :
sections proches (CC / quiz / rattrapage, et leur reprise dans la FAQ),
tableaux extraits cellule par cellule, contenu à cheval sur deux pages,
en-têtes et pieds de page répétés.

**Questions** (`evaluation/dataset/questions.json`) : 38 questions, 13 sur le
règlement et 25 sur le cours.

| Catégorie | Nombre | dev / test |
|---|---|---|
| reformulee | 13 | 8 / 5 |
| multi_pages | 6 | 3 / 3 |
| numerique | 3 | 2 / 1 |
| tableau | 3 | 2 / 1 |
| fait_simple | 2 | 1 / 1 |
| hors_sujet_proche | 8 | 5 / 3 |
| hors_sujet_lointain | 3 | 2 / 1 |
| **Total** | **38** | **23 / 15** |

**Règles de construction**

- Questions écrites comme un étudiant, sans recopier le texte du PDF.
- `expected_pages` contient **toutes** les pages qui contiennent la réponse
  (contenu répété dans la FAQ ou le calendrier, contenu à cheval sur deux
  pages) ; les pages du sommaire (2-3 du cours) ne sont jamais attendues.
- `expected_passage` est recopié tel quel du PDF ; `validate_questions.py`
  vérifie qu'il est présent sur une page attendue et sur aucune autre page.
- Questions hors sujet proches : information plausible mais absente ; le
  mot-clé `absent_keyword` est vérifié absent du document par le script.
- Vérification complémentaire (manuelle) : le fait-clé de chaque réponse a été
  cherché dans toutes les pages ; cela a ajouté la page 6 à `bdd_16` (MySQL).

**Limites** : 38 questions, c'est peu ; une question représente environ 4 % des
questions de `dev`. Les écarts de quelques points entre deux configurations
devront donc être interprétés avec prudence. Les questions ont été écrites par
la même personne que le document, ce qui peut les rendre plus faciles que de
vraies questions d'étudiants.

### Correction du jeu d'évaluation : fuite de données (2026-11-30)

**Problème** : les questions reg_01 à reg_07 et reg_10 reprennent (reformulées)
les 8 questions utilisées pendant le développement : `scripts/try_phase3.py` et
`try_phase4.py`, Observations 0 à 2 (choix du LLM `qwen2.5:3b`, choix du prompt
v2 « source », premières remarques sur le seuil). reg_05 (ChatGPT) et reg_07
(soutenance du PFE) avaient été placées dans `test`.

**Pourquoi c'est un problème** : ces questions ont déjà influencé nos choix.
Par exemple, le prompt v2 a été retenu en partie parce qu'il citait mieux les
pages sur ces questions précises. Les garder dans `test` rendrait la mesure
finale trop optimiste : le jeu `test` doit estimer le comportement du système
sur des questions **qu'il n'a jamais servies à régler**. C'est le même principe
que de ne pas évaluer un modèle sur ses données d'entraînement.

**Corrections**

1. reg_05 et reg_07 passent dans `dev`. Les 8 questions concernées portent le
   champ `seen_during_dev: true`, et `validate_questions.py` refuse qu'une telle
   question soit dans `test` (champ obligatoire pour chaque question).
2. Deux nouvelles questions jamais utilisées sont ajoutées au `test` sur le
   règlement : reg_14 (`numerique`, pénalité de retard d'un livre, art. 23) et
   reg_15 (`reformulee`, convention de stage, art. 19).
3. bdd_07 (date limite du jalon J2) était classée `tableau`, alors que la date
   apparaît aussi dans le texte (calendrier et section 1.5). Elle est remplacée
   par une question dont la réponse n'est **que** dans un tableau : le nombre de
   véhicules rattachés à l'entrepôt de Berrechid (tableau de la page 14).

**Nouveaux comptes** : 40 questions (15 règlement, 25 cours) ; dev 25 / test 15 ;
29 répondables (18 / 11) et 11 hors sujet (7 / 4) ; reformulee 14, multi_pages 6,
numerique 4, tableau 3, fait_simple 2, hors_sujet_proche 8, hors_sujet_lointain 3.

**Conséquence** : sur le règlement, les 5 questions de `test` sont toutes
nouvelles. Les questions de `dev` du règlement sont en majorité déjà vues : les
résultats sur `dev` peuvent donc être un peu meilleurs que sur `test`. On
s'attend à cet écart et il ne faut pas l'interpréter comme un défaut.

---

## Expérience 1 — Modèles d'embedding (2026-12-03)

**Question** : quel modèle d'embedding retrouve le mieux les bons passages ?
**Un seul paramètre varie** : le modèle. Chunk 800, overlap 80 (10 %), top-5
(Recall@K calculé pour K = 1, 3, 4, 5 sur la même recherche). Split `dev` :
18 questions répondables + 7 hors sujet. Recherche seule, sans LLM.

Commande : `python evaluation/run_retrieval_eval.py --experiment 1`
CSV : `evaluation/results/retrieval_exp1_20261203-142356_{summary,questions,pairs}.csv`

**Règle de décision (fixée avant les résultats)** : critère principal Recall@4
par page ; à égalité, MRR puis Recall@4 par passage ; un écart d'une question ou
moins compte comme une égalité, et départage en faveur du modèle le plus léger.

**Résultats (18 questions répondables)**

| Modèle | Recall@1 page | Recall@4 page | Recall@5 page | Recall@4 passage | MRR page |
|---|---|---|---|---|---|
| MiniLM-L12 | 0,611 (11/18) | 0,889 (16/18) | 0,889 | 0,667 (12/18) | 0,741 |
| e5-base | 0,833 (15/18) | **1,000** (18/18) | 1,000 | 0,833 (15/18) | 0,917 |
| bge-m3 | **0,889** (16/18) | **1,000** (18/18) | 1,000 | **0,944** (17/18) | **0,931** |

Comparaison par paires (rang de la bonne page, 18 questions) :

| A contre B | A meilleur | B meilleur | Égalité |
|---|---|---|---|
| MiniLM / e5-base | 1 | 7 | 10 |
| MiniLM / bge-m3 | 0 | 7 | 11 |
| e5-base / bge-m3 | 1 | 1 | 16 |

**Coût (CPU i7-8665U, 16 Go, mesuré avec environ 3 Go de RAM libre)**

| Modèle | Cours (21 pages) | Par page (cours) | Règlement (5 pages) | Total | Requête | Taille sur disque |
|---|---|---|---|---|---|---|
| MiniLM-L12 | 9,7 s | 0,5 s | 1,8 s | 11,5 s | 53 ms | 0,46 Go |
| e5-base | 43,8 s | 2,1 s | 8,2 s | 52,0 s | 117 ms | 1,1 Go |
| bge-m3 | **174,2 s** | **8,3 s** | 22,6 s | 196,8 s | 424 ms | 4,3 Go |

Chargement de bge-m3 : 112 s à froid. Le lancement suivant, fichiers déjà en
mémoire cache du système, a été bien plus court (20 s pour toute la configuration).

**Troncature** (`max_seq_length` mesuré avec le tokenizer de chaque modèle) :
un chunk de 800 caractères fait en moyenne 185 tokens. MiniLM ne lit que
**128 tokens** : **89,7 % des chunks sont tronqués**, et pour **11 questions
sur 18** le passage attendu se trouve dans la partie ignorée par le modèle.
e5-base (512) et bge-m3 (8 192) lisent tous les chunks en entier.

C'est une explication **possible** de la faiblesse de la baseline, mais ces
données ne la démontrent pas : MiniLM trouve une bonne page dans le top-4 pour
10/11 questions au passage tronqué et pour 6/7 questions au passage visible.
« Tronqué » signifie que le passage dépasse, au moins en partie, la limite lue.

**Analyse des erreurs (toutes des erreurs de `retrieval`)**

- **MiniLM** : bdd_07 et bdd_12 ne sont pas trouvées dans le top-5 ; reg_03
  trouve la page mais le passage n'arrive qu'en 5ᵉ position. Le passage de
  bdd_07 est tronqué, celui de bdd_12 est **visible** : la troncature
  n'explique donc pas cet échec.
- **Tableaux** : c'est la catégorie la plus difficile pour tous les modèles.
  MRR tableau : MiniLM 0,25, e5 0,75, bge-m3 0,625. bdd_07 (véhicules de
  Berrechid) : rang 4 avec bge-m3, rang 2 avec e5. Le chunk de la page 7, qui
  cite Berrechid et « 17 véhicules », passe devant le tableau.
- **Recall par passage < Recall par page** :
  - bdd_02 : aucun modèle ne remonte le passage de la section 1.4, mais la
    réponse est aussi dans la FAQ et le calendrier (pages trouvées au rang 1).
    C'est une limite de la métrique par passage, qui ne teste qu'un seul passage.
  - e5 : bdd_06 et bdd_09 trouvent la bonne page avec un autre chunk de cette
    page. Pour bdd_09 (à cheval sur les pages 7 et 8), le chunk de la page 8
    contient la moitié de la réponse.
- `passages_coupes` = 0 : avec 800 / 80, aucun passage n'est coupé par une
  limite de chunk.

**Observations pour le seuil (expérience 3)** : meilleur score des
questions répondables contre hors sujet.

- **e5-base** : tous les scores sont compressés entre **0,73 et 0,89**
  (répondables 0,817 à 0,894 ; hors sujet 0,733 à 0,866). Le seuil actuel de 0,3
  ne refuserait jamais rien. Il faut un seuil propre à chaque modèle (prévu
  dans les règles du projet).
- **bge-m3** : répondables 0,423 à 0,728 ; hors sujet lointain 0,27 et 0,35
  (bien séparés) ; hors sujet proches 0,48 à 0,64, **au milieu** des répondables.
- AUC (probabilité qu'une question répondable ait un meilleur score qu'une
  hors sujet) : MiniLM 0,61, e5 0,73, bge-m3 0,71.
- Conclusion provisoire : le seuil peut écarter le hors sujet lointain, mais
  **pas le hors sujet proche** ; celui-ci devra être refusé par le LLM.

**Choix du modèle : faisabilité, puis règle de décision**

La règle de décision ne portait que sur la qualité du retrieval. Elle a omis une
contrainte de faisabilité du service : l'indexation d'un document du corpus doit
passer sous le timeout de **120 s** d'Express, avec un temps de chargement
acceptable au démarrage.

Méthode corrigée : filtrer les modèles faisables, puis appliquer la règle.

1. **Faisabilité** : bge-m3 est éliminé. Le cours de 21 pages prend 174 s
   (8,3 s par page), auxquelles s'ajoutent 112 s de chargement à froid.
2. **Règle** parmi MiniLM et e5-base : e5-base, Recall@4 page 18/18 contre 16/18.

**Cette contrainte a été ajoutée APRÈS avoir vu les résultats.** Leçon
méthodologique : les contraintes de latence auraient dû faire partie de la règle
dès le départ. Elle est ajoutée à la règle de l'expérience 2.

Sur le critère principal, e5 et bge-m3 sont équivalents (18/18 chacun ; paires :
1 / 1 / 16 égalités). L'écart de 2 questions au Recall par passage (bdd_06 et
bdd_09) est fragile : bdd_09 est à cheval sur deux pages, et bdd_02 a montré la
limite de cette métrique, qui ne teste qu'un seul passage.

**Décision** : **e5-base** pour l'expérience 2. `app/config.py` ne change pas :
avec e5 les scores vont de 0,73 à 0,89 et le seuil 0,3 ne refuserait plus rien.
Modèle et seuil du service changeront ensemble après l'expérience 3.

**Erreurs corrigées dans cette entrée** : les 197 s de bge-m3 (7,6 s par page)
couvraient les deux documents et étaient présentées comme le temps du cours ;
bdd_12 était dite tronquée ; la troncature était présentée comme une cause établie.

**Règle de l'expérience 2 (écrite avant les résultats)** : (0) faisabilité,
indexation de chaque document du corpus <= 120 s ; (1) Recall@4 page ; (2) MRR ;
(3) Recall@4 passage. Un écart d'une question ou moins est une égalité, au profit
de la configuration la plus légère.

---

## Expérience 2 — Découpage avec e5-base (2026-12-03)

Grille : taille 400 / 800 / 1200 x overlap 0 / 10 / 20 %. Split `dev`, 18 questions
répondables, sans LLM. Index tous recalculés dans la même session (`--rebuild`).
CSV : `retrieval_exp2_20261203-183054_{summary,questions,pairs}.csv`.

| Taille / overlap | Chunks | Cours (s) | s/page (max) | Recall@4 page | Recall@3 page | Recall@4 passage | MRR | Recall@1 page (info) |
|---|---|---|---|---|---|---|---|
| 400 / 0 | 186 | 43,7 | 2,08 | 18/18 | 17/18 | **17/18** | 0,894 | 15/18 |
| 400 / 40 | 194 | 48,0 | 2,29 | 18/18 | 17/18 | **17/18** | 0,894 | 15/18 |
| 400 / 80 | 199 | 44,8 | 2,13 | 18/18 | 18/18 | 16/18 | 0,907 | 15/18 |
| 800 / 0 | 95 | 40,1 | 1,91 | 18/18 | 18/18 | 15/18 | **0,917** | 15/18 |
| 800 / 80 (baseline) | 97 | 46,8 | 2,23 | 18/18 | 18/18 | 15/18 | **0,917** | 15/18 |
| 800 / 160 | 109 | 54,3 | 2,59 | 18/18 | 18/18 | 15/18 | 0,907 | 15/18 |
| 1200 / 0 | 69 | 52,7 | 2,51 | 18/18 | 18/18 | 16/18 | 0,898 | 15/18 |
| 1200 / 120 | 71 | 52,9 | 2,52 | 18/18 | 18/18 | 16/18 | 0,898 | 15/18 |
| 1200 / 240 | 73 | 48,5 | 2,31 | 18/18 | 18/18 | 16/18 | 0,889 | 14/18 |

Faisabilité : les 9 configurations passent (document le plus long : 40 à 54 s,
limite 120 s). Aucun chunk tronqué, aucun passage coupé. Les écarts de quelques
secondes ne sont pas fiables : 800 / 80 a pris 43,8 s à l'expérience 1, 46,8 s ici.

Paires sur le rang de page (36 paires, détail dans le CSV) : de 14 à 18 questions
sur 18 à égalité, au plus 3 victoires d'un côté. Contre 800 / 80 (victoires de
l'autre / de 800 / 80) : 400/0 1/2 ; 400/40 1/2 ; 400/80 1/1 ; 800/0 0/0 ;
800/160 0/1 ; 1200/0 0/2 ; 1200/120 0/2 ; 1200/240 0/1.

Questions qui changent (passage dans le top-4, 400/0 contre 800/80) : bdd_02,
bdd_06 et bdd_09 gagnées, bdd_01 perdue. Page : bdd_06 passe du rang 2 au 1,
bdd_10 recule du rang 1 au 4 et bdd_07 du rang 2 au 3.

Chevauchement réel : le splitter ne reprend que des lignes entières. Part des chunks
voisins (même page) qui partagent vraiment du texte : 400/40 44/168, 400/80 70/173,
800/80 24/71, 800/160 83/83, 1200/120 45/45, 1200/240 47/47. À 800/80, le
chevauchement est donc souvent nul : cela explique que 800/0 donne les mêmes rangs.

Application de la règle : (0) toutes faisables ; (1) égalité à 18/18 ; (2) MRR,
compté en paires : 1200/0 et 1200/120 perdent de 2 questions contre 800/80, les
autres sont à égalité ; (3) passage : 400/0 et 400/40 ont 2 questions d'avance sur
800/80 ; la plus légère des deux est 400/0. La règle désigne donc **400/0**.

Réserves : avance nette de 2 questions (3 gagnées, 1 perdue), sur une métrique déjà
jugée fragile ; bdd_10 n'est plus qu'au rang 4, à la limite du top-4 ; l'égalité
« à une question près » n'est pas transitive. Ces données ne séparent pas vraiment
les découpages. Le seuil reste à traiter : le score max hors sujet (0,86) dépasse
toujours le score min répondable (0,82 ou moins).

**Effet plafond** : 18/18 au Recall@4 page pour les 9 configurations. Le jeu `dev`
ne discrimine pas les découpages par le retrieval seul : c'est une limite du jeu.
C'est aussi un résultat : avec e5-base, sur ce corpus, le système est robuste à la
taille des chunks. Le Recall@1 est donné pour information, la règle ne change pas.

**Overlap** : peu efficace avec ce splitter, qui reprend des lignes entières. À 10 %
de 400 ou 800, la plupart des chunks voisins ne partagent rien. À 800/160 et pour
1200 avec overlap, ils partagent tous du texte, sans gain mesuré.

**Décision** : 400/0 et 800/80 sont les deux finalistes de l'expérience 3. 400/0
divise par deux environ le contexte envoyé au LLM (latence sur CPU) mais risque de
perdre du contexte ; seule la qualité des réponses peut trancher.

---

## Correction avant l'expérience 3 — température et seed (2026-12-03)

Décision voulue en phase 4 : température 0.0 et seed 42. Vérification : elle n'avait
pas été appliquée. `config.py` valait 0.2, aucun seed n'était transmis à Ollama, et
l'Observation 3 qui devait la noter est absente du journal et de l'historique git.
Correction : `llm_temperature = 0.0`, `llm_seed = 42` (`app/config.py`), seed transmis
dans `app/rag/llm.py`. Les Observations 1 et 2, et le test de l'API, sont antérieurs :
ceux passés par le pipeline ont tourné à 0.2 sans seed et ne sont pas comparables
à l'expérience 3. Cette correction a été faite avant toute réponse de l'expérience 3.

Complément du même jour : l'Observation 3 a ensuite été ajoutée a posteriori, avec
cette mention en tête. Les règles du projet indiquent désormais 0.0 et 42. Vérifié aussi :
`citation_mode = "source"` était déjà la valeur par défaut depuis la phase 4
(commit 4558d84), aucune correction nécessaire.

---

## Expérience 3 — Génération : 400/0 contre 800/80 (2026-12-03)

Fichiers : `generation_exp3_20261203-195844_*` (50 réponses, commit 209eb5e).
Analyse : `python evaluation/analyze_generation.py generation_exp3_20261203-195844`.
e5-base, top_k 4, seuil 0.80, qwen2.5:3b, temperature 0.0, seed 42, split `dev`.

**Méthode de notation : LLM-as-a-judge (écart par rapport au plan)**

Le plan prévoyait une notation à la main. Elle a été faite par un **LLM externe**,
à l'aveugle (configuration inconnue, lignes mélangées). Règle :
- `fausse` : une partie contredit le document ou est inventée ;
- `partielle` : incomplète, mais rien de faux ;
- refus sur une question répondable : `fausse`.

Les justifications sont dans la feuille `justifications` des `.xlsx`, seule source des
notes. Vérifié : 36 + 3 lignes, toutes notées, mêmes textes que `_answers.csv`.

**Limites de cette notation** : un LLM peut se tromper ou être trop sévère ; un seul
juge, une seule notation, aucune note humaine pour comparer. La règle est plus précise
que celle du plan. Deux cas limites signalés ou discutables : bdd_09 (400/0) et
reg_09 (800/80).

**Résultats**

| | 400/0 | 800/80 |
|---|---|---|
| Correctes / partielles / fausses (sur 18) | 11 / 1 / 6 | 12 / 1 / 5 |
| dont fausses par refus abusif | 1 | 4 |
| dont fausses avec une réponse donnée | 5 | 1 |
| Hors sujet refusés, LLM seul (sur 7) | 6 | 5 |
| Hors sujet refusés, avec le seuil (sur 7) | 6 | 5 |
| Hors sujet sans invention, après relecture | 7 | 6 |
| Citations dans le contexte | 17/17 | 13/13 |
| Citations correctes | 14/17 | 11/13 |
| Latence moyenne / maximale | 20,7 s / 30,9 s | 31,3 s / 44,4 s |
| Dépassements de 90 s | 0 | 0 |
| Causes sur les répondables : retrieval / generation / threshold (critère du passage) | 1 / 6 / 0 | 2 / 4 / 0 |

(Citations : réponses répondables non refusées qui citent une page.)

**Erreurs** (classement corrigé après le test final, sans relancer le LLM ni changer
les notes). Première version : 7 `generation` sur 7, d'après la bonne *page*. Ce critère
était trop large : l'extrait peut être un autre morceau de la page. Nouveau critère : le
*passage attendu* est-il entier dans les 4 extraits ? Non → `retrieval`.

| | Échecs répondables | `retrieval` | `generation` | `threshold` |
|---|---|---|---|---|
| 400/0 | 7 | 1 (bdd_01) | 6 | 0 |
| 800/80 | 6 | 2 (bdd_06, bdd_09) | 4 | 0 |

800/80 a aussi un échec hors sujet (bdd_19), classé `generation` : soit 5 au total.

Ce critère ne teste qu'un seul passage. Lecture des extraits des échecs de `dev` (textes
retrouvés à partir des numéros de chunks des CSV) :
- bdd_01 (400/0) : la réponse est dans un autre extrait (FAQ, page 20) → plutôt
  `generation`.
- reg_03 (400/0) : le passage attendu est là, mais la suite (l'exclusion) est coupée par
  le découpage → plutôt `retrieval`.
- bdd_06 (800/80) : la pénalité n'est dans aucun extrait ; le refus du LLM était donc
  justifié par ce qu'il avait reçu.
- bdd_09 (800/80) : le nombre de clients manque dans les extraits ; le LLM aurait dû le
  dire, il a inventé un calcul.

Après lecture, les totaux sont les mêmes : 1 / 6 pour 400/0, 2 / 4 pour 800/80. Donc la
plupart des échecs restent des échecs de **génération**. La règle de décision n'utilise
pas ces causes : le choix de 400/0 ne change pas.

- 800/80 refuse reg_05, bdd_01, bdd_03, bdd_06. 400/0 refuse reg_05 et répond faux
  aux trois autres.
- bdd_19 (hors sujet) : 800/80 invente une salle d'examen (B-206).
- Le seuil ne change rien au total : il rejette reg_13 et bdd_24, que le LLM refusait
  déjà. Il évite seulement d'appeler le LLM.

**Règle de décision (point 5 du plan)**

1. Faisabilité : égalité, aucun dépassement.
2. Réponses correctes : 11 contre 12, un écart d'une question = égalité.
3. Erreurs de refus : 2 contre 6 (1 contre 5 en comptant comme refus les réponses
   hors sujet jugées correctes à la relecture). **400/0 gagne.**

La règle désigne **400/0**. Si le critère 3 était à égalité, la latence (critère 4)
donnerait aussi 400/0 : 34 % plus rapide.

**Réserves**

- La règle ne compte pas les réponses fausses données avec assurance. Sur les
  répondables, 400/0 en donne 5 et 800/80 une seule ; en ajoutant le hors sujet,
  5 contre 2.
- Une seule note changée suffit : si reg_09 (800/80) passait de `partielle` à
  `correcte`, 800/80 gagnerait au critère 2 (13 contre 11).
- 18 questions et une seule exécution : l'écart de qualité n'est pas solide.
- Latence : reg_01 (5 à 6 s) et bdd_01 (4 à 10 s) sont anormalement rapides. Ce sont
  les questions de l'essai fait avant ; cause probable, non prouvée : cache d'Ollama.
  Sans elles : 21,8 s contre 33,6 s, même conclusion.
- Les faits-clés ont été corrigés après l'essai de 4 réponses, avant les 50. Ils ne
  servent pas aux notes retenues.
- Le timeout de 90 s du client compte le silence entre deux morceaux de réponse, pas
  la durée totale. Le script a donc vérifié la durée totale lui-même.

**Décision : 400/0** (validée le 2026-12-03), selon la règle fixée avant les réponses :
1. faisabilité : égalité, 0 dépassement de 90 s de chaque côté ;
2. réponses correctes : 11 (400/0) contre 12 (800/80), écart d'une question = égalité ;
3. erreurs de refus : 2 contre 6 → 400/0 gagne, la règle s'arrête ici ;
4. et 5. : non utilisés.

La note de reg_09 n'est pas modifiée : donnée à l'aveugle avec une justification, la
changer maintenant que son effet est connu serait un biais.

**Compromis accepté**
- Pour 400/0 : 34 % plus rapide (20,7 s contre 31,3 s) et moins de refus à tort
  (1 contre 4). De plus, 800/80 a inventé une salle d'examen sur un hors sujet (bdd_19).
- Contre 400/0 : plus de réponses fausses données sans refuser sur les répondables
  (5 contre 1), dont bdd_01, bdd_03 et bdd_06, où 800/80 refuse.

**Faiblesse de la règle** : elle pénalisait les refus abusifs, mais pas spécifiquement
les réponses fausses données avec assurance, alors que l'objectif du projet est la
fiabilité. Un refus fait perdre du temps à l'étudiant, une réponse fausse le trompe.
*Leçon méthodologique* : l'objectif du projet doit être traduit dans la règle avant les
résultats. *Amélioration future* : pondérer davantage les réponses fausses que les refus.

**Fragilité** : une seule note (reg_09 en 800/80, `partielle` → `correcte`) aurait
inversé le résultat, et les notes ont été produites par un LLM.

---

## Configuration retenue — écrite AVANT l'évaluation sur `test` (2026-12-03)

| Paramètre | Valeur |
|---|---|
| Embedding | `intfloat/multilingual-e5-base` |
| chunk_size / chunk_overlap | 400 / 0 |
| top_k | 4 |
| score_threshold | 0.80 |
| LLM | `qwen2.5:3b` |
| temperature / seed | 0.0 / 42 |
| citation_mode | `source` (inchangé) |

**Protocole du test** : 15 questions (11 répondables, 4 hors sujet), une seule
exécution, aucun réglage ensuite. Retrieval (top-5 pour les métriques) puis génération.
Contrairement à `dev`, le seuil est **actif** : on mesure le système tel qu'il sera
utilisé. Pas de verdict automatique (aucun fait-clé écrit pour `test`). Même règle de
notation que l'expérience 3. Une panne ou plus de 90 s = échec compté. Aucune
configuration à comparer : la notation porte sur les réponses d'une seule configuration.

---

## Évaluation finale sur `test` (2026-12-03)

Fichiers : `final_test_20261203-204339_*`. Une seule exécution, aucun réglage ensuite.
Calcul : `python evaluation/analyze_generation.py final_test_20261203-204339`.

**Notation** : par un LLM externe, même règle que sur `dev`, notes lues dans le
`.xlsx`. **Limite en plus** : notation non aveugle vis-à-vis de la configuration (une
seule). Le fichier hors sujet est vide : les 4 questions ont été refusées.

| | `dev` (400/0) | `test` |
|---|---|---|
| Recall@1 page | 15/18 | 9/11 |
| Recall@4 page | 18/18 | 11/11 |
| Recall@4 passage | 17/18 | 8/11 |
| MRR | 0,894 | 0,894 |
| Correctes / partielles / fausses | 11 / 1 / 6 (sur 18) | 8 / 1 / 2 (sur 11) |
| Refus à tort | 1/18 | 0/11 |
| Hors sujet refusés | 6/7 | 4/4 |
| dont par le LLM / par le seuil seul | 6 / 0 | 2 / 2 |
| Citations dans le contexte | 17/17 | 10/10 |
| Citations correctes | 14/17 | 9/10 |
| Durée moyenne quand le LLM répond | 20,7 s | 31,1 s |
| Durée maximale | 30,9 s | 40,6 s |
| Dépassements de 90 s | 0 | 0 |

Attention : sur `dev`, le seuil était désactivé pendant le calcul. Sur `test` il était
actif : on ne sait pas si le LLM aurait refusé seul reg_12 et bdd_25. La citation de
reg_08 (« Source 1 » entre parenthèses, sans crochets) n'est pas reconnue : elle n'est
comptée ni bonne ni mauvaise.

**Analyse des échecs**

Le script classait d'abord les deux en `generation`, car une bonne page est dans le top-4. La
lecture des extraits (après la notation) montre que ce critère est trop large : la bonne
page y est, mais pas le bon passage. **Classement retenu après lecture :**

| Question | Note | Cause | Explication |
|---|---|---|---|
| bdd_14 | fausse | `retrieval` (et `generation`) | Aucun des 4 extraits ne contient la solution SERIALIZABLE ; l'extrait de la page 17 parle d'un index. Le LLM aurait dû refuser, il a répondu à côté. |
| bdd_05 | partielle | `retrieval` (découpage) | Le passage est coupé entre deux chunks ; la fin (convocation au rattrapage) n'est pas dans les extraits. Le LLM a utilisé ce qu'il avait. |
| bdd_18 | fausse (note corrigée) | `retrieval` (découpage) et `generation` | Le tableau des rôles est coupé juste avant la fin de la ligne de role_comptable. Le LLM a ajouté « interdit sur ta_livraison ». |

Aucun échec dû au seuil.

**Correction de la note de bdd_18 (`correcte` → `fausse`), après lecture des résultats.**
La page 18 donne à role_comptable « SELECT sur ta_client, ta_commande et
ta_ligne_commande ; aucun droit de modification ». Elle ne parle pas de ta_livraison
pour ce rôle (seulement pour role_planificateur). La réponse ajoute donc une information :
`fausse` selon la règle, même si sa conclusion (« non ») est juste et si l'absence
d'accès peut se déduire. Ancienne note : 9 / 1 / 1 ; nouvelle : 8 / 1 / 2.
*Limite* : seule cette note a été revérifiée contre le PDF ; aucune autre ne l'a été
de la même façon, ni sur `test` ni sur `dev`.

Le script utilise depuis le critère du passage et donne `retrieval` pour les deux (puis trois, voir la correction de bdd_18). Le
classement de `dev` a été refait de la même façon (voir Expérience 3, « Erreurs »).

**Comparaison avec `dev`, avec prudence** : 8/11 (73 %) contre 11/18 (61 %) correctes.
Avec si peu de questions, cet écart peut venir du hasard ou de questions plus faciles :
il ne prouve pas que le système est meilleur sur `test`. Une question vaut 9 points.
La durée est plus longue, sans cause établie (la charge du PC n'est pas contrôlée).

**Limites connues du système final**
- Il peut donner une réponse fausse au lieu de refuser (5 cas sur `dev`, 2 sur `test`).
- 400/0 coupe certains passages (bdd_05 et bdd_18).
- Le seuil bloque les questions hors sujet les plus éloignées (2/4 ici).

**Pas de réglage** à partir de ces résultats : le jeu `test` a servi une fois.

**Configuration appliquée** dans `app/config.py` : e5-base, 400/0, top_k 4, seuil 0.80,
qwen2.5:3b, temperature 0.0, seed 42.

---

## Correction après l'évaluation — durée totale du LLM (2026-12-03)

Avant : le timeout de 90 s comptait seulement le silence entre deux morceaux de réponse.
Maintenant : `llm_timeout_s = 100` limite la durée **totale** (`asyncio.wait_for` dans
`app/rag/llm.py`), avec l'erreur `LLM_UNAVAILABLE`, pour rester sous les 120 s d'Express.
Les 50 réponses de `dev` et les 15 de `test` ont été faites avant ce changement ; la plus
longue a duré 44,4 s, donc aucune n'aurait été coupée.
