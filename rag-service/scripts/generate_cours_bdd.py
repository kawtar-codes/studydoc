"""Génère le polycopié FICTIF « Bases de données relationnelles » du corpus d'évaluation.

Pourquoi un document fictif : les PDF de cours disponibles sont des scans (aucun
texte extractible), et un document inventé contient des détails que le LLM ne
peut PAS connaître (dates, coefficients, étude de cas, conventions) : s'il
répond juste, c'est donc grâce à la recherche, pas à sa mémoire.

Difficultés volontaires pour l'évaluation :
  - sections qui se ressemblent (contrôle continu / quiz de TP / rattrapage) ;
  - tableaux, listes, blocs de code SQL ;
  - paragraphes à cheval sur deux pages (mise en page continue, sans saut de
    page entre les chapitres) ;
  - en-tête et pied de page répétés sur chaque page.

Usage :
    python scripts/generate_cours_bdd.py
    -> evaluation/dataset/pdfs/cours_bdd.pdf

Le PDF est reproductible : même script = même contenu (rl_config.invariant
fixe aussi la date et l'identifiant internes du PDF).
"""
import re
import sys
from pathlib import Path
from xml.sax.saxutils import escape

from reportlab import rl_config
from reportlab.lib import colors
from reportlab.lib.enums import TA_CENTER, TA_JUSTIFY
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle
from reportlab.lib.units import cm
from reportlab.platypus import (
    PageBreak,
    Paragraph,
    Preformatted,
    SimpleDocTemplate,
    Spacer,
    Table,
    TableStyle,
)
from reportlab.platypus.tableofcontents import TableOfContents

rl_config.invariant = 1  # PDF identique à chaque génération (pas de date variable)

OUTPUT = Path("evaluation/dataset/pdfs/cours_bdd.pdf")

HEADER = "École Supérieure d'Ingénierie Atlas — Module BDR : Bases de données relationnelles — 2026-2027"
FOOTER = "Document fictif — usage pédagogique uniquement"

# ---------------------------------------------------------------- styles
# Polices standard du PDF (Helvetica, Courier) : pas de fichier de police à
# installer, donc le script marche sur n'importe quelle machine. Elles ne
# couvrent que l'alphabet latin : on évite les symboles comme ≥, →, σ.

BODY = ParagraphStyle("body", fontName="Helvetica", fontSize=10.5, leading=15,
                      alignment=TA_JUSTIFY, spaceAfter=6)
BULLET = ParagraphStyle("bullet", parent=BODY, leftIndent=16, bulletIndent=4, spaceAfter=3)
H1 = ParagraphStyle("h1", fontName="Helvetica-Bold", fontSize=15, leading=19,
                    spaceBefore=16, spaceAfter=8, keepWithNext=True)
H2 = ParagraphStyle("h2", fontName="Helvetica-Bold", fontSize=12, leading=15,
                    spaceBefore=10, spaceAfter=5, keepWithNext=True)
CODE = ParagraphStyle("code", fontName="Courier", fontSize=9, leading=11.5,
                      leftIndent=12, spaceBefore=4, spaceAfter=8,
                      backColor=colors.HexColor("#F2F2F2"))
CELL = ParagraphStyle("cell", fontName="Helvetica", fontSize=9, leading=11.5)
CELL_HEAD = ParagraphStyle("cellhead", parent=CELL, fontName="Helvetica-Bold")
TITLE = ParagraphStyle("title", fontName="Helvetica-Bold", fontSize=22, leading=28,
                       alignment=TA_CENTER, spaceAfter=14)
SUBTITLE = ParagraphStyle("subtitle", fontName="Helvetica", fontSize=13, leading=18,
                          alignment=TA_CENTER, spaceAfter=8)
TOC_TITLE = ParagraphStyle("toctitle", parent=H1, spaceBefore=0)


def fmt(text: str) -> str:
    """Échappe le texte pour reportlab puis transforme **gras** en <b>gras</b>."""
    return re.sub(r"\*\*(.+?)\*\*", r"<b>\1</b>", escape(text))


def p(text):
    """Paragraphe de texte courant."""
    return Paragraph(fmt(text), BODY)


def ul(*items):
    """Liste à puces."""
    return [Paragraph(fmt(item), BULLET, bulletText="•") for item in items]


def code(text):
    """Bloc de code SQL (police à chasse fixe, fond gris)."""
    return Preformatted(text.strip("\n"), CODE)


def table(rows, widths):
    """Tableau : la première ligne est l'en-tête ; les cellules passent à la ligne."""
    data = [[Paragraph(fmt(str(c)), CELL_HEAD if i == 0 else CELL) for c in row]
            for i, row in enumerate(rows)]
    t = Table(data, colWidths=[w * cm for w in widths], repeatRows=1)
    t.setStyle(TableStyle([
        ("GRID", (0, 0), (-1, -1), 0.5, colors.grey),
        ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#DDE4EE")),
        ("VALIGN", (0, 0), (-1, -1), "TOP"),
    ]))
    return [t, Spacer(1, 8)]


# ---------------------------------------------------------------- contenu

def content():
    """Renvoie la liste des éléments (flowables) du polycopié, dans l'ordre."""
    s = []
    h1 = lambda t: s.append(Paragraph(fmt(t), H1))
    h2 = lambda t: s.append(Paragraph(fmt(t), H2))
    add = lambda *items: [s.extend(i) if isinstance(i, list) else s.append(i) for i in items]

    # ------------------------------------------------ couverture
    add(Spacer(1, 4 * cm),
        Paragraph("École Supérieure d'Ingénierie Atlas", SUBTITLE),
        Paragraph("Cycle ingénieur — Filière Génie Informatique et Données (GID) — Semestre 5", SUBTITLE),
        Spacer(1, 1.5 * cm),
        Paragraph("Module BDR<br/>Bases de données relationnelles", TITLE),
        Paragraph("Polycopié de cours et organisation du module", SUBTITLE),
        Spacer(1, 1.5 * cm),
        Paragraph("Année universitaire 2026-2027 — Version 2.3 du 1er septembre 2026", SUBTITLE),
        Paragraph("Responsable du module : Pr. N. Ouazzani — Département Informatique", SUBTITLE),
        Spacer(1, 2 * cm),
        Paragraph(FOOTER, SUBTITLE),
        PageBreak())

    # ------------------------------------------------ sommaire
    toc = TableOfContents()
    # Pas de pointillés entre le titre et le numéro de page : ils ne servent qu'à
    # l'œil et donneraient des chunks remplis de " . . . . " à l'extraction.
    toc.dotsMinLevel = 99
    toc.levelStyles = [
        ParagraphStyle("toc0", fontName="Helvetica-Bold", fontSize=10, leading=13, leftIndent=0),
        ParagraphStyle("toc1", fontName="Helvetica", fontSize=9.5, leading=12, leftIndent=16),
    ]
    add(Paragraph("Sommaire", TOC_TITLE), toc, PageBreak())

    # ------------------------------------------------ chapitre 1
    h1("Chapitre 1 — Organisation du module")
    h2("1.1 Objectifs et place du module")
    add(p("Le module BDR (Bases de données relationnelles) est enseigné au semestre 5 de la "
          "filière Génie Informatique et Données. Il fait partie de l'unité d'enseignement "
          "UE5.2 « Systèmes d'information », dans laquelle il a un **coefficient 3**, aux côtés du "
          "module « Génie logiciel » (coefficient 2). Le module correspond à **4 crédits ECTS**."),
        p("À la fin du module, l'étudiant doit être capable de : modéliser les données d'un "
          "système d'information à partir de règles de gestion ; traduire un modèle conceptuel "
          "en schéma relationnel ; écrire des requêtes SQL d'interrogation et de mise à jour, y "
          "compris des requêtes avec agrégats et sous-requêtes ; normaliser un schéma jusqu'à la "
          "troisième forme normale ; expliquer le fonctionnement des transactions et choisir un "
          "niveau d'isolation adapté ; utiliser des index pour améliorer les performances d'une "
          "requête et justifier ce choix avec un plan d'exécution."),
        p("Prérequis : le module « Algorithmique et structures de données » (S3) et le module "
          "« Logique et mathématiques discrètes » (S4). Les notions d'ensemble, de relation "
          "binaire et de produit cartésien sont supposées connues."))

    h2("1.2 Volume horaire")
    add(p("Le volume horaire présentiel du module est de **66 heures**, réparties comme indiqué "
          "dans le tableau ci-dessous. Le travail personnel attendu est estimé à 54 heures, soit "
          "une charge totale de 120 heures pour l'étudiant."),
        table([
            ["Activité", "Volume", "Organisation"],
            ["Cours magistral (CM)", "24 h", "12 séances de 2 h, en amphithéâtre A2, le lundi de 8h30 à 10h30"],
            ["Travaux dirigés (TD)", "18 h", "9 séances de 2 h, par groupe de TD (3 groupes)"],
            ["Travaux pratiques (TP)", "18 h", "9 séances de 2 h, en salles B-204 et B-206, par demi-groupe"],
            ["Suivi de projet", "6 h", "3 séances de suivi de 2 h, une par jalon du projet"],
            ["Total présentiel", "66 h", "Travail personnel estimé : 54 h"],
        ], [4.2, 1.8, 10.0]),
        p("Les séances de TP commencent en semaine 2 et se terminent en semaine 10. Les séances "
          "de suivi de projet ont lieu en semaines 6, 10 et 14, sur le créneau du TD."))

    h2("1.3 Modalités d'évaluation et coefficients")
    add(p("La note du module est calculée à partir de quatre épreuves. Chaque épreuve est notée "
          "sur 20. La formule de calcul est la suivante :"),
        code("Note module = 0,25 x CC + 0,10 x Quiz + 0,25 x Projet + 0,40 x Examen final"),
        table([
            ["Épreuve", "Poids", "Date", "Durée"],
            ["Contrôle continu écrit (CC)", "25 %", "Mardi 27 octobre 2026 (semaine 7)", "1 h 30"],
            ["Quiz de TP (moyenne)", "10 %", "Séances de TP 3, 5, 7 et 9", "20 min chacun"],
            ["Projet de groupe", "25 %", "Trois jalons (voir section 1.5)", "—"],
            ["Examen final", "40 %", "Mercredi 20 janvier 2027", "2 h"],
        ], [5.0, 1.6, 6.2, 3.2]),
        p("Le module est validé si la note du module est supérieure ou égale à **12/20** et si la "
          "note de l'examen final est supérieure ou égale à **6/20**. La note de 6/20 à l'examen "
          "final est une **note éliminatoire** : en dessous, le module n'est pas validé, quelle que "
          "soit la moyenne obtenue grâce aux autres épreuves, et l'étudiant est convoqué à la "
          "session de rattrapage."))

    h2("1.4 Contrôle continu, quiz de TP et rattrapage")
    add(p("Les étudiants confondent souvent le contrôle continu écrit et les quiz de TP. Ce sont "
          "deux épreuves différentes, avec des règles différentes. Les règles ci-dessous "
          "complètent le règlement intérieur de l'école."),
        p("**Contrôle continu écrit (CC).** Le CC est une épreuve écrite individuelle d'une heure "
          "trente, organisée en semaine 7. Il porte sur les chapitres 2 à 5 (modélisation, modèle "
          "relationnel et algèbre relationnelle). Les documents sont interdits, à l'exception "
          "d'une **fiche mémo manuscrite au format A4, recto seulement**, qui doit porter le nom "
          "de l'étudiant et sera ramassée avec la copie. La calculatrice est inutile et interdite. "
          "En cas d'absence **justifiée** dans les délais prévus par le règlement intérieur, "
          "l'étudiant passe un CC de rattrapage le **mardi 10 novembre 2026** (semaine 9). En cas "
          "d'absence non justifiée, la note du CC est 0."),
        p("**Quiz de TP.** Quatre quiz de 20 minutes ont lieu au début des séances de TP numéro 3, "
          "5, 7 et 9. Ils se font sur machine, sur la plateforme AtlasLearn, et portent sur le TP "
          "de la séance précédente. Contrairement au CC, **la documentation officielle de "
          "PostgreSQL est autorisée** pendant les quiz, mais pas les notes personnelles ni les "
          "outils d'intelligence artificielle. Il n'y a **pas de rattrapage** des quiz : la note "
          "de quiz est la moyenne des **trois meilleures notes sur quatre**, la plus basse étant "
          "supprimée. Un quiz manqué pour une absence justifiée est neutralisé (la moyenne est "
          "alors calculée sur les trois autres quiz) ; un quiz manqué sans justification compte "
          "pour 0, mais il peut être la note supprimée."),
        p("**Assiduité en TP.** La présence aux séances de TP est obligatoire. À partir de la "
          "troisième absence non justifiée en TP, une pénalité de 2 points est appliquée sur la "
          "note de quiz (et non sur la note du module)."),
        p("**Session de rattrapage.** L'étudiant qui n'a pas validé le module passe une épreuve "
          "écrite de rattrapage de 2 heures, prévue le **mercredi 17 février 2027**. La note de "
          "rattrapage remplace à la fois la note de l'examen final et celle du CC. Les notes de "
          "quiz et de projet sont conservées : le projet ne se rattrape pas. La note du module "
          "après rattrapage est calculée avec la formule suivante, puis **plafonnée à 12/20** :"),
        code("Note après rattrapage = 0,65 x Rattrapage + 0,10 x Quiz + 0,25 x Projet  (plafond : 12/20)"))

    h2("1.5 Projet de groupe")
    add(p("Le projet consiste à concevoir et à réaliser la base de données d'un système "
          "d'information, de l'analyse des règles de gestion jusqu'aux requêtes et à "
          "l'optimisation. Il se fait en **groupes de 3 étudiants**. Un groupe de 4 n'est accepté "
          "qu'avec l'accord écrit du responsable du module, lorsque l'effectif du groupe de TD "
          "n'est pas divisible par 3. Les groupes doivent être déclarés sur AtlasLearn avant le "
          "**vendredi 2 octobre 2026** ; les étudiants sans groupe à cette date sont répartis par "
          "l'enseignant."),
        p("Les sujets sont tirés au sort le 2 octobre 2026 parmi une liste de 8 sujets (gestion "
          "d'une médiathèque, d'une clinique vétérinaire, d'un club de sport, d'une agence de "
          "location de voitures, etc.). Deux groupes d'un même groupe de TD ne peuvent pas avoir "
          "le même sujet. Le SGBD imposé est **PostgreSQL 16** : un projet réalisé avec MySQL, "
          "SQLite ou un SGBD NoSQL n'est pas accepté."),
        p("Le projet est découpé en trois jalons, déposés sur AtlasLearn avant 23h59 à la date "
          "indiquée :"),
        table([
            ["Jalon", "Contenu à rendre", "Date limite", "Poids"],
            ["J1 — Conception", "Règles de gestion, MCD et MLD (dossier PDF de 10 pages maximum)",
             "Vendredi 30 octobre 2026", "20 %"],
            ["J2 — Réalisation", "Script de création des tables et des contraintes, jeu de données "
             "d'au moins 200 lignes dans la table principale", "Vendredi 27 novembre 2026", "30 %"],
            ["J3 — Exploitation", "Requêtes, transactions, index, rapport final et soutenance",
             "Vendredi 8 janvier 2027", "50 %"],
        ], [3.3, 7.0, 3.9, 1.8]),
        p("**Retards.** Tout retard dans le dépôt d'un jalon entraîne une pénalité de 2 points "
          "par jour de retard sur la note de ce jalon. Au-delà de 3 jours de retard, le jalon "
          "est noté 0. Un problème technique de la plateforme doit être signalé par courriel "
          "au responsable du module avant l'heure limite, avec une capture d'écran."),
        p("**Soutenance.** La soutenance a lieu le 8 janvier 2027 et dure **15 minutes par groupe** : "
          "10 minutes de démonstration sur la base réelle, puis 5 minutes de questions. Chaque "
          "membre du groupe doit prendre la parole pendant la démonstration. Un étudiant absent à "
          "la soutenance sans justification obtient 0 au jalon J3, même si son groupe est noté."),
        p("**Note individuelle.** La note de projet est d'abord une note de groupe. Elle est "
          "ensuite modulée de plus ou moins 3 points pour chaque étudiant, à partir de la fiche "
          "d'auto-évaluation remplie par les membres du groupe et des questions individuelles "
          "posées pendant la soutenance."),
        p("**Plagiat et outils d'IA.** Les scripts SQL rendus sont comparés automatiquement entre "
          "tous les groupes. Une similarité supérieure à 40 % entre deux groupes entraîne la "
          "convocation des deux groupes ; un plagiat avéré est sanctionné par la note 0 au "
          "projet, sans préjudice des sanctions prévues par le règlement intérieur. L'usage "
          "d'outils d'intelligence artificielle générative est autorisé pour s'aider dans la "
          "documentation, à condition d'être déclaré dans l'annexe « Déclaration d'usage de "
          "l'IA » du rapport final. Un usage non déclaré et détecté entraîne un retrait de 4 "
          "points sur la note du projet."))

    h2("1.6 Environnement technique")
    add(p("Tous les TP et le projet utilisent le serveur PostgreSQL 16 de l'école, nommé "
          "**pg-atlas**, accessible depuis le réseau de l'école sur le **port 5433** (et non sur "
          "le port 5432 par défaut). Chaque étudiant dispose d'un compte personnel de la forme "
          "etu_<matricule> et d'une base de données de la même forme, avec un quota de "
          "**500 Mo**. Le mot de passe initial est communiqué par la scolarité et doit être "
          "changé lors de la première connexion."),
        p("Le client conseillé est pgAdmin 4, installé sur les postes des salles B-204 et B-206. "
          "Depuis l'extérieur de l'école, le serveur n'est accessible qu'à travers le VPN de "
          "l'école. Les étudiants peuvent aussi installer PostgreSQL 16 sur leur ordinateur "
          "personnel, mais la démonstration de la soutenance doit se faire sur pg-atlas."))

    # ------------------------------------------------ chapitre 2
    h1("Chapitre 2 — Introduction aux bases de données")
    h2("2.1 Pourquoi un SGBD ?")
    add(p("Pendant longtemps, les applications ont stocké leurs données dans des fichiers : "
          "chaque programme définissait son propre format et ses propres règles. Cette approche "
          "pose plusieurs problèmes : la redondance (la même information est copiée dans "
          "plusieurs fichiers), l'incohérence (les copies finissent par ne plus être identiques), "
          "la difficulté d'accès (chaque nouvelle question demande d'écrire un nouveau "
          "programme), l'absence de contrôle des accès concurrents et la fragilité en cas de "
          "panne."),
        p("Un système de gestion de bases de données (SGBD) est un logiciel qui stocke les "
          "données de façon centralisée et offre des services communs à toutes les applications : "
          "description des données, langage de requêtes, contrôle de l'intégrité, gestion des "
          "droits d'accès, gestion de la concurrence et reprise après panne. Les SGBD "
          "relationnels, comme PostgreSQL, Oracle ou SQL Server, organisent les données sous "
          "forme de tables et utilisent le langage SQL."))

    h2("2.2 L'architecture à trois niveaux")
    add(p("La norme ANSI/SPARC propose de décrire une base de données à trois niveaux. Le "
          "**niveau externe** correspond aux vues propres à chaque utilisateur ou application. "
          "Le **niveau conceptuel** décrit l'ensemble des données de l'organisation et leurs "
          "relations, indépendamment de la façon dont elles sont stockées. Le **niveau interne** "
          "décrit le stockage physique : fichiers, index, organisation sur le disque."),
        p("Cette séparation garantit deux formes d'indépendance. L'indépendance physique permet "
          "de modifier le stockage (ajouter un index, déplacer un fichier) sans changer les "
          "programmes. L'indépendance logique permet de faire évoluer le schéma conceptuel (par "
          "exemple ajouter une colonne) sans modifier les vues des utilisateurs qui ne sont pas "
          "concernés."))

    h2("2.3 SGBD relationnels et SGBD NoSQL")
    add(p("Les SGBD relationnels dominent depuis les années 1980 grâce à leur modèle "
          "mathématique solide, au langage SQL normalisé et aux transactions. Depuis les années "
          "2010, des SGBD dits NoSQL se sont développés pour des besoins particuliers : bases "
          "orientées documents (MongoDB), clé-valeur (Redis), colonnes (Cassandra) ou graphes "
          "(Neo4j). Ils sacrifient souvent une partie des garanties transactionnelles ou de la "
          "richesse des requêtes au profit de la répartition sur de nombreux serveurs ou de la "
          "souplesse du schéma."),
        p("Ce module traite **uniquement du modèle relationnel**. Les bases NoSQL sont étudiées "
          "au semestre 7, dans le module « Big Data et bases NoSQL ». Pour un système de gestion "
          "comme celui de TransAtlas, où les données sont très structurées et où les règles "
          "de cohérence sont nombreuses, un SGBD relationnel est le choix le plus adapté."))

    h2("2.4 L'étude de cas du module : TransAtlas Logistique")
    add(p("Tout au long du module, les exemples du cours, des TD et des TP s'appuient sur la même "
          "étude de cas : l'entreprise fictive **TransAtlas Logistique**. Il s'agit d'une PME de "
          "livraison de colis pour les entreprises, fondée en **2011 à Berrechid**. Elle emploie "
          "**48 salariés**, dont 21 chauffeurs, et dispose de **17 véhicules** : 9 fourgonnettes "
          "de catégorie B et 8 utilitaires lourds de catégorie C."),
        p("TransAtlas possède **trois entrepôts** : à Casablanca (quartier d'Aïn Sebaâ), à "
          "Berrechid (zone industrielle) et à Marrakech. Elle compte environ **1 200 clients "
          "actifs**, dont 74 clients Premium, et effectue en moyenne 350 livraisons par jour "
          "ouvré."),
        p("Jusqu'en 2025, toute l'activité était suivie dans un unique classeur Excel, "
          "suivi_livraisons.xlsx, qui recevait environ 9 000 nouvelles lignes par mois. Un audit "
          "interne a relevé qu'environ **6 % des fiches clients étaient en double**, avec des "
          "adresses différentes, et que les modifications d'un chauffeur ou d'un véhicule "
          "devaient être répétées à la main sur des centaines de lignes. La direction a donc "
          "décidé de remplacer ce fichier par une base de données relationnelle : c'est le "
          "système que nous allons concevoir dans les chapitres suivants."),
        p("Les règles de gestion de TransAtlas, recueillies lors des entretiens avec la "
          "direction, sont les suivantes :"),
        *ul("**RG1** — Un client peut passer plusieurs commandes ; une commande est passée par un "
            "seul client.",
            "**RG2** — Une commande contient au moins une ligne ; chaque ligne concerne un seul "
            "produit et indique une quantité.",
            "**RG3** — Une commande peut être livrée en plusieurs fois, dans la limite de "
            "**3 livraisons** par commande.",
            "**RG4** — Chaque livraison est effectuée par un seul chauffeur avec un seul véhicule. "
            "Un chauffeur ne peut pas effectuer plus de **12 livraisons par jour**.",
            "**RG5** — Une livraison dont le poids total dépasse **30 kg** doit être effectuée "
            "avec un véhicule de catégorie C.",
            "**RG6** — Une commande a toujours l'un des statuts suivants : EN_ATTENTE, PREPAREE, "
            "EXPEDIEE, LIVREE ou ANNULEE.",
            "**RG7** — Une commande annulée moins de 24 heures après sa création n'est pas "
            "facturée ; au-delà, des frais d'annulation de **15 % du montant** hors taxes sont "
            "facturés.",
            "**RG8** — Un client qui a passé plus de 50 commandes au cours de l'année civile "
            "précédente obtient le statut Premium et bénéficie d'une remise de **8 %** sur toutes "
            "ses commandes."))

    # ------------------------------------------------ chapitre 3
    h1("Chapitre 3 — Le modèle entité-association")
    h2("3.1 Entités, attributs et identifiants")
    add(p("Le modèle entité-association (ou modèle conceptuel des données, MCD) décrit les "
          "données d'un système d'information sans se préoccuper de leur implantation dans un "
          "SGBD. Une **entité** représente un ensemble d'objets de même nature, identifiables et "
          "utiles pour l'organisation : un client, une commande, un véhicule. Chaque entité est "
          "décrite par des **attributs** (nom, ville, date de création) dont la valeur est "
          "atomique."),
        p("Chaque entité possède un **identifiant** : un attribut, ou un ensemble d'attributs, "
          "dont la valeur est différente pour chaque occurrence de l'entité. Dans les schémas du "
          "cours, l'identifiant est souligné. Lorsqu'aucun attribut naturel n'est fiable (un nom "
          "peut être partagé par deux clients, un numéro de téléphone peut changer), on ajoute un "
          "identifiant artificiel, par exemple un numéro de client."))

    h2("3.2 Associations et cardinalités")
    add(p("Une **association** relie deux entités ou plus : un client PASSE une commande. Une "
          "association peut porter des attributs, appelés attributs portés : la quantité d'un "
          "produit dans une commande n'appartient ni au produit ni à la commande, mais au lien "
          "entre les deux."),
        p("Les **cardinalités** indiquent, pour chaque entité participant à une association, le "
          "nombre minimum et maximum de fois où une occurrence de l'entité peut participer à "
          "l'association. Elles s'écrivent sous la forme (min, max), avec min égal à 0 ou 1 et "
          "max égal à 1 ou n. Par exemple, (0,n) du côté du client signifie qu'un client peut "
          "n'avoir encore passé aucune commande, ou en avoir passé plusieurs ; (1,1) du côté de "
          "la commande signifie qu'une commande est passée par exactement un client."))

    h2("3.3 Le MCD de TransAtlas")
    add(p("À partir des règles de gestion RG1 à RG8, on obtient sept entités : CLIENT, COMMANDE, "
          "PRODUIT, LIVRAISON, CHAUFFEUR, VEHICULE et ENTREPOT. Les associations et leurs "
          "cardinalités sont résumées dans le tableau suivant."),
        table([
            ["Association", "Côté 1 (cardinalité)", "Côté 2 (cardinalité)", "Règle"],
            ["PASSER", "CLIENT (0,n)", "COMMANDE (1,1)", "RG1"],
            ["CONTENIR (attribut porté : quantite)", "COMMANDE (1,n)", "PRODUIT (0,n)", "RG2"],
            ["CONCERNER", "COMMANDE (0,n)", "LIVRAISON (1,1)", "RG3"],
            ["EFFECTUER", "CHAUFFEUR (0,n)", "LIVRAISON (1,1)", "RG4"],
            ["UTILISER", "VEHICULE (0,n)", "LIVRAISON (1,1)", "RG4, RG5"],
            ["RATTACHER", "ENTREPOT (1,n)", "VEHICULE (1,1)", "—"],
        ], [5.4, 3.6, 3.6, 2.4]),
        p("Certaines règles ne peuvent pas être exprimées par des cardinalités. Le maximum de "
          "3 livraisons par commande (RG3), le maximum de 12 livraisons par jour pour un chauffeur "
          "(RG4) et la catégorie de véhicule obligatoire au-delà de 30 kg (RG5) sont des "
          "**contraintes d'intégrité supplémentaires**. Elles sont notées en annexe du MCD et "
          "seront implantées plus tard, par des contraintes CHECK, des triggers ou dans le code "
          "des transactions (voir le chapitre 9)."))

    h2("3.4 Erreurs fréquentes en modélisation")
    add(*ul("Représenter une information calculable comme un attribut, par exemple le nombre de "
            "commandes d'un client : elle se déduit des données et risque de devenir incohérente.",
            "Placer un attribut porté dans une entité : mettre la quantité dans PRODUIT oblige à "
            "créer un produit par commande.",
            "Oublier un identifiant, ou choisir un identifiant qui peut changer (numéro de "
            "téléphone, adresse électronique).",
            "Confondre la cardinalité minimale 0 et 1 : un véhicule sans entrepôt de rattachement "
            "est-il possible ? Pour TransAtlas, non (RATTACHER est en (1,1) côté VEHICULE).",
            "Créer une entité pour une simple valeur, comme une entité STATUT pour les cinq "
            "statuts de commande, alors qu'une contrainte CHECK suffit."))

    # ------------------------------------------------ chapitre 4
    h1("Chapitre 4 — Le modèle relationnel")
    h2("4.1 Relations, attributs et domaines")
    add(p("Le modèle relationnel, proposé par Edgar F. Codd en 1970, représente les données sous "
          "forme de **relations**. Une relation est un ensemble de **tuples** (les lignes) "
          "décrits par des **attributs** (les colonnes). Chaque attribut prend ses valeurs dans "
          "un **domaine**, c'est-à-dire un ensemble de valeurs possibles : les entiers positifs, "
          "les chaînes de 50 caractères au maximum, les dates."),
        p("Le **schéma** d'une relation est son nom suivi de la liste de ses attributs, par "
          "exemple CLIENT(id_client, nom, ville). Une relation étant un ensemble, deux tuples ne "
          "peuvent pas être identiques et l'ordre des lignes n'a pas de signification."))

    h2("4.2 Clés")
    add(p("Une **clé candidate** est un ensemble minimal d'attributs qui identifie chaque tuple "
          "de façon unique. Parmi les clés candidates, on en choisit une comme **clé primaire** ; "
          "elle ne peut pas contenir de valeur NULL. Une **clé étrangère** est un attribut (ou un "
          "ensemble d'attributs) dont les valeurs doivent exister dans la clé primaire d'une "
          "autre relation : c'est ce qu'on appelle la contrainte d'intégrité référentielle."))

    h2("4.3 Passage du MCD au modèle logique")
    add(p("Le passage du MCD au modèle logique des données (MLD) suit quelques règles simples :"),
        *ul("Chaque entité devient une relation ; son identifiant devient la clé primaire.",
            "Une association de type (x,1) – (x,n) disparaît : la clé primaire de l'entité côté n "
            "est ajoutée comme clé étrangère dans la relation côté 1.",
            "Une association de type (x,n) – (x,n) devient une relation à part entière, dont la "
            "clé primaire est composée des clés étrangères vers les deux entités ; les "
            "attributs portés deviennent des attributs de cette relation.",
            "Une association de type (1,1) – (0,1) se traduit par une clé étrangère munie d'une "
            "contrainte d'unicité."))

    h2("4.4 Conventions de nommage du cours")
    add(p("Dans les TP et le projet, les schémas doivent respecter les conventions de nommage "
          "ci-dessous. Elles sont vérifiées lors de la correction du jalon J2 : chaque type "
          "d'erreur de nommage coûte **1 point**, avec un retrait maximal de **3 points** sur la "
          "note du jalon."),
        *ul("Les noms sont écrits en minuscules, en snake_case, sans accent ni espace.",
            "Les noms de tables sont au **singulier** et préfixés par le code du projet suivi "
            "d'un tiret bas. Pour l'étude de cas, le préfixe est **ta_** : ta_client, ta_commande.",
            "La clé primaire s'appelle **id_** suivi du nom de la table sans préfixe (id_client "
            "pour ta_client). Son type est INTEGER GENERATED ALWAYS AS IDENTITY.",
            "Une clé étrangère porte le même nom que la clé primaire qu'elle référence. Si une "
            "table référence deux fois la même table, on ajoute un suffixe de rôle : "
            "id_entrepot_depart et id_entrepot_arrivee.",
            "Les colonnes de date ou d'horodatage se terminent par **_le** (cree_le, livree_le, "
            "prevue_le) ; les colonnes booléennes commencent par **est_** (est_premium, est_actif).",
            "Toutes les contraintes sont nommées : pk_<table> pour la clé primaire, "
            "fk_<table>_<table référencée> pour une clé étrangère, ck_<table>_<colonne> pour "
            "une contrainte CHECK et uq_<table>_<colonne> pour une contrainte d'unicité "
            "(les noms de tables sont pris sans le préfixe).",
            "Toute table possède une colonne **cree_le** de type TIMESTAMP avec la valeur par "
            "défaut now().",
            "Les mots réservés du SQL (user, order, group, date...) sont interdits comme noms "
            "de tables ou de colonnes."))

    h2("4.5 Le schéma relationnel de TransAtlas")
    add(p("En appliquant les règles de passage et les conventions de nommage, le MCD de "
          "TransAtlas donne les huit tables suivantes. Les clés primaires sont indiquées en "
          "premier ; la colonne cree_le, présente partout, n'est pas répétée."),
        table([
            ["Table", "Colonnes", "Clés étrangères"],
            ["ta_client", "id_client, nom, telephone, ville, est_premium", "—"],
            ["ta_commande", "id_commande, id_client, statut, montant_ht", "id_client"],
            ["ta_produit", "id_produit, libelle, poids_kg, prix_unitaire", "—"],
            ["ta_ligne_commande", "id_commande, id_produit, quantite (clé primaire composée)",
             "id_commande, id_produit"],
            ["ta_entrepot", "id_entrepot, ville, capacite_m3", "—"],
            ["ta_vehicule", "id_vehicule, immatriculation, categorie, id_entrepot", "id_entrepot"],
            ["ta_chauffeur", "id_chauffeur, nom, numero_permis, embauche_le", "—"],
            ["ta_livraison", "id_livraison, id_commande, id_chauffeur, id_vehicule, prevue_le, "
             "livree_le, statut", "id_commande, id_chauffeur, id_vehicule"],
        ], [3.6, 8.2, 4.2]),
        p("La table ta_ligne_commande provient de l'association CONTENIR, de type (1,n) – (0,n) : "
          "sa clé primaire est composée de id_commande et id_produit, et l'attribut porté "
          "quantite devient une de ses colonnes. Les autres associations, de type (x,1) – (x,n), "
          "ont disparu au profit de clés étrangères."))

    # ------------------------------------------------ chapitre 5
    h1("Chapitre 5 — L'algèbre relationnelle")
    h2("5.1 Les opérateurs de base")
    add(p("L'algèbre relationnelle est un ensemble d'opérateurs qui prennent une ou deux "
          "relations en entrée et produisent une nouvelle relation. Elle est la base théorique "
          "du langage SQL : toute requête SQL simple peut être traduite en une expression "
          "algébrique. Dans ce polycopié, les opérateurs sont écrits en toutes lettres."),
        *ul("La **sélection** SELECTION[condition](R) garde les tuples de R qui vérifient la "
            "condition. Exemple : SELECTION[ville = 'Marrakech'](ta_client).",
            "La **projection** PROJECTION[attributs](R) garde seulement certaines colonnes et "
            "supprime les doublons. Exemple : PROJECTION[ville](ta_client) donne la liste des "
            "villes où TransAtlas a des clients.",
            "La **jointure** JOINTURE[condition](R, S) associe les tuples de R et de S qui "
            "vérifient la condition. C'est un produit cartésien suivi d'une sélection.",
            "L'**union**, l'**intersection** et la **différence** s'appliquent à deux relations "
            "de même schéma.",
            "La **division** R / S donne les valeurs de R associées à toutes les valeurs de S. "
            "Exemple : les chauffeurs qui ont conduit tous les véhicules de catégorie C."))

    h2("5.2 Exemples sur l'étude de cas")
    add(p("Pour obtenir le nom des clients Premium de Casablanca, on combine une sélection et "
          "une projection :"),
        code("PROJECTION[nom]( SELECTION[est_premium = vrai ET ville = 'Casablanca'](ta_client) )"),
        p("Pour obtenir les immatriculations des véhicules utilisés pour livrer le client numéro "
          "42, il faut joindre trois tables. L'ordre des opérations a une grande influence sur le "
          "coût : il est préférable d'appliquer la sélection sur ta_commande avant les "
          "jointures, afin de travailler sur des relations plus petites. C'est exactement ce que "
          "fait l'optimiseur de requêtes d'un SGBD."),
        code("""PROJECTION[immatriculation](
   JOINTURE[ta_livraison.id_vehicule = ta_vehicule.id_vehicule](
      JOINTURE[ta_commande.id_commande = ta_livraison.id_commande](
         SELECTION[id_client = 42](ta_commande), ta_livraison),
      ta_vehicule))"""))

    # ------------------------------------------------ chapitre 6
    h1("Chapitre 6 — SQL : définition des données")
    h2("6.1 Créer une table")
    add(p("Le langage de définition des données (LDD) regroupe les instructions CREATE, ALTER "
          "et DROP. L'instruction CREATE TABLE définit les colonnes, leur type et les "
          "contraintes. Voici la création de la table des véhicules de TransAtlas, conforme aux "
          "conventions de nommage du cours :"),
        code("""CREATE TABLE ta_vehicule (
    id_vehicule      INTEGER GENERATED ALWAYS AS IDENTITY,
    immatriculation  VARCHAR(15) NOT NULL,
    categorie        CHAR(1)     NOT NULL,
    id_entrepot      INTEGER     NOT NULL,
    cree_le          TIMESTAMP   NOT NULL DEFAULT now(),
    CONSTRAINT pk_vehicule PRIMARY KEY (id_vehicule),
    CONSTRAINT uq_vehicule_immatriculation UNIQUE (immatriculation),
    CONSTRAINT ck_vehicule_categorie CHECK (categorie IN ('B', 'C')),
    CONSTRAINT fk_vehicule_entrepot FOREIGN KEY (id_entrepot)
        REFERENCES ta_entrepot (id_entrepot)
);"""),
        p("Nommer les contraintes n'est pas obligatoire en SQL, mais c'est exigé dans ce cours : "
          "lorsqu'une insertion échoue, PostgreSQL affiche le nom de la contrainte violée. Un "
          "message qui mentionne ck_vehicule_categorie est immédiatement compréhensible, alors "
          "qu'un nom généré automatiquement ne l'est pas."))

    h2("6.2 Types de données et contraintes")
    add(p("Les types les plus utilisés dans le module sont INTEGER, NUMERIC(p, s) pour les "
          "montants, VARCHAR(n) pour les textes courts, TEXT pour les textes longs, DATE, "
          "TIMESTAMP et BOOLEAN. Pour les montants en dirhams, le cours impose NUMERIC(10, 2) : "
          "le type REAL est interdit, car il provoque des erreurs d'arrondi."),
        p("Les contraintes disponibles sont NOT NULL, UNIQUE, PRIMARY KEY, FOREIGN KEY et CHECK. "
          "Une clé étrangère peut préciser le comportement en cas de suppression de la ligne "
          "référencée : ON DELETE RESTRICT (refuser, comportement par défaut), ON DELETE CASCADE "
          "(supprimer aussi les lignes qui référencent) ou ON DELETE SET NULL. Pour TransAtlas, "
          "seule la table ta_ligne_commande utilise ON DELETE CASCADE : supprimer une commande "
          "supprime ses lignes. Une commande qui a déjà une livraison ne peut pas être supprimée ; "
          "elle doit être passée au statut ANNULEE."))

    h2("6.3 Modifier et supprimer une table")
    add(p("L'instruction ALTER TABLE permet d'ajouter ou de supprimer une colonne ou une "
          "contrainte après la création. Par exemple, l'ajout d'une contrainte qui impose un "
          "poids strictement positif et d'au plus 500 kg pour chaque produit :"),
        code("ALTER TABLE ta_produit\n    ADD CONSTRAINT ck_produit_poids_kg CHECK (poids_kg > 0 AND poids_kg <= 500);"),
        p("L'instruction DROP TABLE supprime une table et toutes ses données. Dans le script du "
          "jalon J2, les tables doivent être supprimées dans l'ordre inverse de leur création "
          "(d'abord les tables qui contiennent des clés étrangères), et le script doit pouvoir "
          "être exécuté deux fois de suite sans erreur grâce à DROP TABLE IF EXISTS."))

    # ------------------------------------------------ chapitre 7
    h1("Chapitre 7 — SQL : interrogation des données")
    h2("7.1 La requête SELECT")
    add(p("Une requête SELECT indique les colonnes à afficher (SELECT), les tables utilisées "
          "(FROM), les conditions sur les lignes (WHERE), les regroupements (GROUP BY), les "
          "conditions sur les groupes (HAVING) et l'ordre du résultat (ORDER BY). Le SGBD "
          "n'exécute pas ces clauses dans l'ordre où elles sont écrites : il évalue d'abord FROM, "
          "puis WHERE, GROUP BY, HAVING, SELECT et enfin ORDER BY. C'est pourquoi un alias défini "
          "dans le SELECT ne peut pas être utilisé dans le WHERE."))

    h2("7.2 Jointures")
    add(p("La jointure interne (INNER JOIN) ne garde que les lignes qui ont une correspondance "
          "dans les deux tables. La jointure externe gauche (LEFT JOIN) garde toutes les lignes "
          "de la table de gauche, en complétant par NULL lorsqu'il n'y a pas de correspondance. "
          "Pour lister tous les chauffeurs avec leur nombre de livraisons, y compris ceux qui "
          "n'en ont fait aucune, il faut donc un LEFT JOIN :"),
        code("""SELECT ch.nom, COUNT(l.id_livraison) AS nb_livraisons
FROM ta_chauffeur ch
LEFT JOIN ta_livraison l ON l.id_chauffeur = ch.id_chauffeur
GROUP BY ch.id_chauffeur, ch.nom
ORDER BY nb_livraisons DESC;"""),
        p("Attention : on compte COUNT(l.id_livraison) et non COUNT(*). Avec COUNT(*), un "
          "chauffeur sans livraison serait compté avec 1 livraison, car la ligne complétée par "
          "NULL est quand même une ligne."))

    h2("7.3 Agrégats et regroupements")
    add(p("Les fonctions d'agrégat COUNT, SUM, AVG, MIN et MAX calculent une valeur pour un "
          "groupe de lignes. La clause WHERE filtre les lignes avant le regroupement, la clause "
          "HAVING filtre les groupes après le regroupement. Par exemple, pour trouver les "
          "clients qui remplissent la condition du statut Premium (RG8) :"),
        code("""SELECT id_client, COUNT(*) AS nb_commandes
FROM ta_commande
WHERE cree_le >= DATE '2025-01-01' AND cree_le < DATE '2026-01-01'
GROUP BY id_client
HAVING COUNT(*) > 50;"""),
        p("Les chiffres d'activité de TransAtlas pour l'année 2025, obtenus avec des requêtes de "
          "ce type, sont résumés dans le tableau ci-dessous. Une livraison est considérée en "
          "retard lorsque livree_le est postérieure de plus de 2 heures à prevue_le."),
        table([
            ["Entrepôt", "Livraisons en 2025", "Taux de retard", "Véhicules rattachés"],
            ["Casablanca (Aïn Sebaâ)", "41 200", "5,1 %", "8"],
            ["Berrechid (zone industrielle)", "27 900", "2,8 %", "5"],
            ["Marrakech", "17 300", "4,3 %", "4"],
            ["Total", "86 400", "4,2 %", "17"],
        ], [5.4, 3.6, 3.2, 3.8]),
        p("L'entrepôt de Casablanca réalise près de la moitié des livraisons mais a le taux de "
          "retard le plus élevé, à cause des embouteillages aux heures de pointe. La direction "
          "s'est fixé l'objectif de ramener le taux de retard global sous les **3 % en 2027**."))

    h2("7.4 Sous-requêtes")
    add(p("Une sous-requête est une requête SELECT placée à l'intérieur d'une autre requête. "
          "Avec IN, la sous-requête renvoie une liste de valeurs ; avec EXISTS, on teste "
          "seulement l'existence d'au moins une ligne. Une sous-requête est dite corrélée "
          "lorsqu'elle utilise une colonne de la requête principale : elle est alors "
          "réévaluée pour chaque ligne. L'exemple suivant liste les chauffeurs qui n'ont "
          "jamais conduit de véhicule de catégorie C :"),
        code("""SELECT ch.nom
FROM ta_chauffeur ch
WHERE NOT EXISTS (
    SELECT 1
    FROM ta_livraison l
    JOIN ta_vehicule v ON v.id_vehicule = l.id_vehicule
    WHERE l.id_chauffeur = ch.id_chauffeur AND v.categorie = 'C'
);"""),
        p("Une erreur classique consiste à utiliser NOT IN avec une sous-requête qui peut "
          "renvoyer NULL : dans ce cas, NOT IN ne renvoie aucune ligne. NOT EXISTS n'a pas ce "
          "problème, c'est pourquoi le cours recommande de l'utiliser."))

    h2("7.5 Mettre à jour les données")
    add(p("Les instructions INSERT, UPDATE et DELETE modifient le contenu des tables. Une "
          "instruction UPDATE ou DELETE sans clause WHERE s'applique à **toutes** les lignes de "
          "la table : c'est l'erreur la plus coûteuse en TP. Le cours recommande de toujours "
          "tester d'abord la condition avec un SELECT, puis de remplacer SELECT par UPDATE ou "
          "DELETE."),
        p("Exemple avec la règle RG7 : lorsqu'une commande est annulée plus de 24 heures après "
          "sa création, son statut passe à ANNULEE et des frais d'annulation de 15 % du montant "
          "hors taxes sont enregistrés dans la table ta_frais. Les deux modifications doivent "
          "être faites dans la même transaction (voir le chapitre 9) :"),
        code("""UPDATE ta_commande
   SET statut = 'ANNULEE'
 WHERE id_commande = 3051 AND statut IN ('EN_ATTENTE', 'PREPAREE');

INSERT INTO ta_frais (id_commande, motif, montant)
SELECT id_commande, 'ANNULATION', ROUND(montant_ht * 0.15, 2)
  FROM ta_commande
 WHERE id_commande = 3051 AND now() - cree_le > INTERVAL '24 hours';"""),
        p("On remarque qu'une commande déjà EXPEDIEE ou LIVREE ne peut pas être annulée par "
          "cette requête : la condition sur le statut l'en empêche. Chez TransAtlas, une "
          "commande expédiée ne peut plus être annulée ; le client doit faire une demande de "
          "retour, traitée par le service client."))

    # ------------------------------------------------ chapitre 8
    h1("Chapitre 8 — La normalisation")
    h2("8.1 Les anomalies du fichier suivi_livraisons.xlsx")
    add(p("Le fichier Excel utilisé par TransAtlas jusqu'en 2025 contenait une seule feuille, "
          "avec une ligne par livraison et les colonnes suivantes : num_livraison, date, "
          "client_nom, client_ville, chauffeur_nom, chauffeur_telephone, immatriculation, "
          "categorie_vehicule et produits. La colonne produits contenait une liste de la forme "
          "« P12:3; P40:1 », c'est-à-dire des codes de produits avec leurs quantités."),
        p("Cette structure provoque trois types d'anomalies. **Anomalie de modification** : "
          "lorsqu'un chauffeur change de numéro de téléphone, il faut corriger toutes ses "
          "lignes ; en 2024, un changement de numéro a dû être reporté sur 1 140 lignes, et 37 "
          "d'entre elles ont été oubliées. **Anomalie d'insertion** : on ne peut pas enregistrer "
          "un nouveau chauffeur tant qu'il n'a effectué aucune livraison. **Anomalie de "
          "suppression** : supprimer la dernière livraison d'un client fait disparaître toutes "
          "les informations sur ce client."))

    h2("8.2 Dépendances fonctionnelles")
    add(p("Il existe une **dépendance fonctionnelle** X -> Y lorsque la valeur de X détermine "
          "une seule valeur de Y. Dans le fichier de TransAtlas, on a par exemple "
          "num_livraison -> chauffeur_nom, chauffeur_nom -> chauffeur_telephone et "
          "immatriculation -> categorie_vehicule. Une dépendance X -> Y est **élémentaire** si "
          "aucune partie stricte de X ne détermine déjà Y. Elle est **transitive** si elle "
          "passe par un attribut intermédiaire : num_livraison -> chauffeur_nom -> "
          "chauffeur_telephone."))

    h2("8.3 Les formes normales")
    add(*ul("**Première forme normale (1FN)** : tous les attributs sont atomiques. La colonne "
            "produits du fichier Excel viole la 1FN, puisqu'elle contient une liste.",
            "**Deuxième forme normale (2FN)** : la relation est en 1FN et tout attribut qui "
            "n'appartient pas à la clé dépend de toute la clé, et non d'une partie seulement. "
            "Le problème ne se pose que pour les clés composées.",
            "**Troisième forme normale (3FN)** : la relation est en 2FN et aucun attribut non "
            "clé ne dépend d'un autre attribut non clé (pas de dépendance transitive).",
            "**Forme normale de Boyce-Codd (FNBC)** : toute dépendance fonctionnelle non "
            "triviale a pour partie gauche une clé candidate. La FNBC est plus stricte que la "
            "3FN, mais une décomposition en FNBC ne préserve pas toujours toutes les dépendances."),
        p("Dans le cadre du module, un schéma est considéré comme correct lorsqu'il est en "
          "**troisième forme normale**. La FNBC est présentée pour la culture générale ; elle "
          "n'est pas exigée dans le projet."))

    h2("8.4 Normalisation du fichier de TransAtlas")
    add(p("La normalisation du fichier se fait en trois étapes. Pour passer en 1FN, on "
          "remplace la colonne produits par une relation séparée contenant une ligne par "
          "produit livré, avec sa quantité. Pour passer en 2FN, on sépare les informations "
          "qui ne dépendent que d'une partie de la clé composée (num_livraison, code_produit) : "
          "le libellé et le poids d'un produit ne dépendent que du code du produit. Pour "
          "passer en 3FN, on supprime les dépendances transitives en créant des relations "
          "séparées pour les chauffeurs, les véhicules et les clients."),
        p("On retrouve ainsi, à quelques détails près, le schéma obtenu au chapitre 4 à partir "
          "du MCD. Ce n'est pas un hasard : un MCD bien construit donne en général un schéma "
          "déjà en 3FN. La normalisation sert surtout à **vérifier** un schéma, ou à corriger un "
          "schéma hérité d'un fichier existant, comme ici."))

    # ------------------------------------------------ chapitre 9
    h1("Chapitre 9 — Transactions et concurrence")
    h2("9.1 Les propriétés ACID")
    add(p("Une **transaction** est une suite d'opérations qui doit être exécutée en entier ou "
          "pas du tout. Elle commence par BEGIN et se termine par COMMIT (validation) ou par "
          "ROLLBACK (annulation). Un SGBD relationnel garantit quatre propriétés, résumées par "
          "le sigle ACID :"),
        *ul("**Atomicité** : toutes les opérations de la transaction sont appliquées, ou aucune.",
            "**Cohérence** : la transaction fait passer la base d'un état cohérent à un autre "
            "état cohérent, qui respecte toutes les contraintes.",
            "**Isolation** : les transactions exécutées en même temps ne se gênent pas ; chacune "
            "se déroule comme si elle était seule, selon le niveau d'isolation choisi.",
            "**Durabilité** : une fois validées, les modifications sont conservées, même en cas "
            "de panne."))

    h2("9.2 Niveaux d'isolation")
    add(p("La norme SQL définit quatre niveaux d'isolation, du plus permissif au plus strict : "
          "READ UNCOMMITTED, READ COMMITTED, REPEATABLE READ et SERIALIZABLE. Plus le niveau est "
          "strict, moins il y a d'anomalies possibles (lecture sale, lecture non répétable, "
          "lecture fantôme), mais plus les transactions risquent d'être bloquées ou annulées. "
          "PostgreSQL utilise READ COMMITTED par défaut ; il traite READ UNCOMMITTED comme READ "
          "COMMITTED."),
        p("Au niveau SERIALIZABLE, PostgreSQL peut annuler une transaction s'il détecte qu'elle "
          "entre en conflit avec une autre. L'application reçoit alors une erreur de "
          "sérialisation, de code SQLSTATE **40001**, et doit relancer la transaction."))

    h2("9.3 L'incident du 14 mars 2025 chez TransAtlas")
    add(p("Le **14 mars 2025**, lors des premiers essais de la nouvelle base, deux agents de "
          "planification de l'entrepôt de Berrechid ont affecté en même temps des livraisons au "
          "même chauffeur. Chacun des deux programmes a d'abord compté les livraisons déjà "
          "prévues pour ce chauffeur ce jour-là, et a trouvé 11. Comme 11 est inférieur au "
          "maximum de 12 fixé par la règle RG4, chaque programme a ajouté une livraison. Le "
          "chauffeur s'est retrouvé avec **13 livraisons** dans la journée, en violation de la "
          "règle RG4."),
        p("Ce problème, appelé lecture fantôme ou problème d'écriture biaisée, n'est pas "
          "empêché par le niveau READ COMMITTED. Deux solutions ont été étudiées : verrouiller "
          "la ligne du chauffeur avec SELECT ... FOR UPDATE avant de compter ses livraisons, ou "
          "exécuter la procédure d'affectation au niveau SERIALIZABLE. TransAtlas a retenu la "
          "seconde solution, plus simple à vérifier."),
        code("""BEGIN ISOLATION LEVEL SERIALIZABLE;
SELECT COUNT(*) FROM ta_livraison
 WHERE id_chauffeur = 7 AND prevue_le::date = DATE '2025-03-14';
-- si le résultat est inférieur à 12 :
INSERT INTO ta_livraison (id_commande, id_chauffeur, id_vehicule, prevue_le, statut)
VALUES (3051, 7, 12, TIMESTAMP '2025-03-14 15:00', 'PREVUE');
COMMIT;"""))

    h2("9.4 Règles imposées dans le projet")
    add(p("Pour le jalon J3, chaque groupe doit écrire au moins une transaction qui modifie "
          "plusieurs tables et la justifier dans le rapport. Les règles du cours sont les "
          "suivantes : le niveau READ COMMITTED (par défaut) est utilisé pour les opérations "
          "simples ; toute opération qui vérifie une règle de comptage ou de capacité avant "
          "d'insérer, comme la règle RG4, doit s'exécuter au niveau **SERIALIZABLE** ; en cas "
          "d'erreur 40001, la transaction est relancée **au maximum 3 fois**, puis l'erreur est "
          "signalée à l'utilisateur."))

    # ------------------------------------------------ chapitre 10
    h1("Chapitre 10 — Index et optimisation")
    h2("10.1 Le rôle des index")
    add(p("Sans index, le SGBD doit lire toute la table pour trouver les lignes qui vérifient "
          "une condition : c'est un parcours séquentiel (Seq Scan). Un **index** est une "
          "structure auxiliaire, en général un arbre B+ dans PostgreSQL, qui permet de "
          "retrouver rapidement les lignes à partir de la valeur d'une ou de plusieurs colonnes. "
          "Une clé primaire et une contrainte UNIQUE créent automatiquement un index ; une clé "
          "étrangère, en revanche, **n'en crée pas** dans PostgreSQL."),
        p("Un index accélère les lectures mais ralentit les insertions et les mises à jour, "
          "puisqu'il doit être maintenu, et il occupe de la place sur le disque. Il est inutile "
          "sur une colonne peu sélective, comme une colonne booléenne : un index sur "
          "est_premium n'apporte rien, car la moitié des lignes environ ont la même valeur."))

    h2("10.2 Lire un plan d'exécution avec EXPLAIN")
    add(p("La commande EXPLAIN affiche le plan d'exécution choisi par l'optimiseur ; EXPLAIN "
          "ANALYZE exécute réellement la requête et affiche les temps mesurés. Chez TransAtlas, "
          "la requête qui affiche les livraisons du jour d'un chauffeur était exécutée plus de "
          "2 000 fois par jour. Sur une table ta_livraison de 260 000 lignes (trois ans "
          "d'activité), elle prenait **380 ms** avec un parcours séquentiel."),
        code("""CREATE INDEX ix_livraison_chauffeur_prevue
    ON ta_livraison (id_chauffeur, prevue_le);"""),
        p("Après la création de cet index composé, le plan utilise un Index Scan et la requête "
          "ne prend plus que **4 ms**. L'ordre des colonnes compte : l'index commence par "
          "id_chauffeur, car la requête filtre d'abord sur une égalité sur le chauffeur, puis "
          "sur un intervalle de dates. Les index suivent la convention de nommage "
          "ix_<table>_<colonnes>."))

    h2("10.3 Exigences du projet")
    add(p("Pour le jalon J3, chaque groupe doit créer **au moins deux index** et justifier "
          "chacun par un EXPLAIN ANALYZE exécuté avant et après sa création, avec les temps "
          "mesurés. Un index sans justification mesurée ne rapporte aucun point, même s'il est "
          "pertinent."))

    # ------------------------------------------------ chapitre 11
    h1("Chapitre 11 — Vues, droits d'accès et triggers")
    h2("11.1 Les vues")
    add(p("Une **vue** est une requête enregistrée sous un nom, que l'on interroge ensuite "
          "comme une table. Elle ne stocke pas de données : à chaque interrogation, le SGBD "
          "exécute la requête qui la définit. Les vues servent à simplifier des requêtes "
          "fréquentes et à ne montrer à un utilisateur qu'une partie des données. Dans le cours, "
          "le nom d'une vue commence par **v_**."),
        code("""CREATE VIEW v_livraison_du_jour AS
SELECT l.id_livraison, l.id_chauffeur, c.nom AS client, c.ville, l.prevue_le
FROM ta_livraison l
JOIN ta_commande co ON co.id_commande = l.id_commande
JOIN ta_client c    ON c.id_client = co.id_client
WHERE l.prevue_le::date = CURRENT_DATE;"""),
        p("Une **vue matérialisée**, au contraire, stocke le résultat de sa requête. Elle est "
          "beaucoup plus rapide à interroger, mais ses données ne sont à jour qu'après un "
          "rafraîchissement explicite (REFRESH MATERIALIZED VIEW). TransAtlas utilise une vue "
          "matérialisée, v_stat_entrepot, pour le tableau de bord de la direction : elle "
          "calcule le nombre de livraisons et le taux de retard par entrepôt, et elle est "
          "rafraîchie **chaque nuit à 2h00**. Les chiffres du tableau de bord ont donc toujours "
          "jusqu'à un jour de retard, ce que la direction a accepté."))

    h2("11.2 Rôles et droits d'accès")
    add(p("PostgreSQL gère les droits avec des **rôles**. On accorde un droit avec GRANT et on "
          "le retire avec REVOKE. Le principe du **moindre privilège** consiste à ne donner à "
          "chaque rôle que les droits strictement nécessaires à son travail. TransAtlas a défini "
          "trois rôles :"),
        table([
            ["Rôle", "Utilisateurs", "Droits accordés"],
            ["role_planificateur", "Agents de planification des entrepôts",
             "SELECT sur toutes les tables ; INSERT et UPDATE sur ta_livraison"],
            ["role_comptable", "Service comptabilité",
             "SELECT sur ta_client, ta_commande et ta_ligne_commande ; aucun droit de modification"],
            ["role_chauffeur", "Application mobile des chauffeurs",
             "SELECT sur la vue v_livraison_du_jour uniquement ; aucun accès direct aux tables"],
        ], [3.8, 4.4, 7.8]),
        code("""GRANT SELECT ON v_livraison_du_jour TO role_chauffeur;
REVOKE ALL ON ta_client FROM role_chauffeur;"""),
        p("Le rôle role_chauffeur montre l'intérêt des vues pour la sécurité : l'application "
          "des chauffeurs ne voit que les livraisons du jour, et jamais les montants des "
          "commandes ni les numéros de téléphone des clients. Dans le projet, la définition de "
          "rôles est **facultative** : un groupe qui définit au moins deux rôles justifiés "
          "obtient un bonus d'un point sur le jalon J3, dans la limite de 20/20."))

    h2("11.3 Les triggers")
    add(p("Un **trigger** (ou déclencheur) est une fonction exécutée automatiquement par le SGBD "
          "lors d'un événement sur une table : INSERT, UPDATE ou DELETE. Un trigger BEFORE "
          "s'exécute avant la modification et peut la refuser en levant une exception ; un "
          "trigger AFTER s'exécute après. Dans PostgreSQL, on écrit d'abord une fonction en "
          "PL/pgSQL, puis on crée le trigger qui l'appelle. Les conventions du cours sont "
          "**fn_** pour les fonctions et **trg_** pour les triggers."),
        p("Chez TransAtlas, la règle RG3 (au maximum 3 livraisons par commande) est implantée "
          "par un trigger, car aucune contrainte CHECK ne peut compter des lignes dans une "
          "autre table :"),
        code("""CREATE FUNCTION fn_livraison_max3() RETURNS trigger AS $$
BEGIN
    IF (SELECT COUNT(*) FROM ta_livraison
         WHERE id_commande = NEW.id_commande) >= 3 THEN
        RAISE EXCEPTION 'RG3 : la commande % a deja 3 livraisons', NEW.id_commande;
    END IF;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_livraison_max3
    BEFORE INSERT ON ta_livraison
    FOR EACH ROW EXECUTE FUNCTION fn_livraison_max3();"""),
        p("La règle RG5 (catégorie C au-delà de 30 kg) est aussi implantée par un trigger "
          "BEFORE INSERT OR UPDATE sur ta_livraison, qui calcule le poids total de la commande "
          "à partir de ta_ligne_commande et de ta_produit. En revanche, le statut Premium "
          "(RG8) n'est pas géré par un trigger : il est recalculé une fois par an, **le 1er "
          "janvier**, par un script planifié qui met à jour la colonne est_premium."),
        p("Les triggers doivent rester rares : ils rendent le comportement de la base moins "
          "visible pour les développeurs. Le cours recommande de les réserver aux règles "
          "d'intégrité qu'aucune contrainte déclarative ne peut exprimer."))

    # ------------------------------------------------ annexes
    h1("Annexe A — Calendrier du module")
    add(p("Le calendrier ci-dessous est indicatif pour les séances de cours ; les dates des "
          "épreuves et des jalons du projet sont, elles, définitives."),
        table([
            ["Semaine", "Dates", "Cours", "Événements"],
            ["S1", "14 – 18 sept. 2026", "Ch. 1 et 2", "Présentation du module"],
            ["S2", "21 – 25 sept.", "Ch. 3", "Début des TP"],
            ["S3", "28 sept. – 2 oct.", "Ch. 3", "Déclaration des groupes et tirage des sujets (2 oct.)"],
            ["S4", "5 – 9 oct.", "Ch. 4", "Quiz 1 (TP 3)"],
            ["S5", "12 – 16 oct.", "Ch. 4", "—"],
            ["S6", "19 – 23 oct.", "Ch. 5", "Quiz 2 (TP 5) ; suivi de projet 1"],
            ["S7", "26 – 30 oct.", "Ch. 6", "CC le 27 oct. ; jalon J1 le 30 oct."],
            ["S8", "2 – 6 nov.", "Ch. 7", "Quiz 3 (TP 7)"],
            ["S9", "9 – 13 nov.", "Ch. 7", "CC de rattrapage le 10 nov."],
            ["S10", "16 – 20 nov.", "Ch. 8", "Quiz 4 (TP 9) ; fin des TP ; suivi de projet 2"],
            ["S11", "23 – 27 nov.", "Ch. 8", "Jalon J2 le 27 nov."],
            ["S12", "30 nov. – 4 déc.", "Ch. 9", "—"],
            ["S13", "7 – 11 déc.", "Ch. 9", "—"],
            ["S14", "14 – 18 déc.", "Ch. 10", "Suivi de projet 3"],
            ["—", "21 déc. – 3 janv. 2027", "—", "Vacances"],
            ["S15", "4 – 8 janv. 2027", "Révisions", "Jalon J3 et soutenances le 8 janv."],
            ["Examens", "18 – 22 janv. 2027", "—", "Examen final le 20 janv."],
            ["Rattrapage", "15 – 19 févr. 2027", "—", "Épreuve de rattrapage le 17 févr."],
        ], [2.2, 4.0, 2.4, 7.4]))

    h1("Annexe B — Barème détaillé du projet")
    add(p("Chaque jalon est noté sur 20 selon le barème ci-dessous. La note de projet est la "
          "moyenne pondérée des trois jalons (20 %, 30 % et 50 %), avant la modulation "
          "individuelle de plus ou moins 3 points."),
        table([
            ["Jalon", "Critère", "Points"],
            ["J1", "Règles de gestion complètes et non ambiguës", "4"],
            ["J1", "MCD (entités, associations, cardinalités)", "8"],
            ["J1", "MLD obtenu par les règles de passage", "6"],
            ["J1", "Qualité du dossier", "2"],
            ["J2", "Script de création exécutable deux fois sans erreur", "8"],
            ["J2", "Contraintes (clés, CHECK, unicité) traduisant les règles de gestion", "5"],
            ["J2", "Jeu de données (au moins 200 lignes dans la table principale)", "4"],
            ["J2", "Respect des conventions de nommage", "3"],
            ["J3", "15 requêtes, dont au moins 3 avec sous-requête et 3 avec agrégat", "6"],
            ["J3", "Transactions (niveau d'isolation justifié)", "4"],
            ["J3", "Index justifiés par EXPLAIN ANALYZE", "3"],
            ["J3", "Rapport final", "3"],
            ["J3", "Soutenance", "4"],
        ], [1.6, 12.2, 2.2]))

    h1("Annexe C — Questions fréquentes")
    add(p("Cette annexe regroupe les questions posées le plus souvent par les promotions "
          "précédentes. En cas de contradiction avec les chapitres du polycopié, ce sont les "
          "chapitres qui font foi."),
        p("**Puis-je changer de groupe de projet après le tirage des sujets ?** Uniquement avant "
          "le dépôt du jalon J1, avec l'accord écrit des deux groupes concernés et celui du "
          "responsable du module. Après le jalon J1, aucun changement de groupe n'est possible, "
          "sauf en cas d'abandon d'un étudiant."),
        p("**J'ai manqué un quiz de TP avec un certificat médical. Que se passe-t-il ?** Le quiz "
          "est neutralisé : votre note de quiz est calculée sur les trois autres. Il n'y a pas "
          "de quiz de rattrapage. Le certificat doit être déposé à la scolarité dans les délais "
          "prévus par le règlement intérieur."),
        p("**J'ai manqué le contrôle continu avec un certificat médical. Que se passe-t-il ?** "
          "Vous passez le CC de rattrapage le mardi 10 novembre 2026. Si vous manquez aussi ce "
          "rattrapage, même avec une justification, la note du CC est remplacée par la note de "
          "l'examen final."),
        p("**La fiche mémo est-elle autorisée à l'examen final ?** Non. La fiche mémo manuscrite "
          "A4 recto n'est autorisée qu'au contrôle continu. L'examen final et l'épreuve de "
          "rattrapage se passent sans aucun document."),
        p("**Peut-on rendre le dossier du jalon J1 au format Word ?** Non, le dossier est déposé "
          "au format PDF uniquement, en 10 pages au maximum ; les pages au-delà de la dixième ne "
          "sont pas lues. Le MCD doit être dessiné avec un outil de modélisation (Looping ou "
          "draw.io, par exemple) : les schémas dessinés à la main puis scannés sont refusés."),
        p("**Peut-on utiliser un ORM ou un générateur de code SQL pour le projet ?** Non. Les "
          "scripts des jalons J2 et J3 doivent être écrits à la main en SQL. Un ORM peut être "
          "utilisé dans une application qui accède à la base, mais cette application ne fait "
          "pas partie du projet et ne rapporte aucun point."),
        p("**Que faire si le serveur pg-atlas est en panne la veille d'un jalon ?** Si une panne "
          "de plus de 2 heures est annoncée sur AtlasLearn dans les 48 heures qui précèdent une "
          "date limite, cette date limite est automatiquement repoussée de 24 heures pour tous "
          "les groupes. Une panne de votre propre ordinateur ne donne droit à aucun délai."),
        p("**Les notes de quiz et de projet sont-elles conservées pour le rattrapage ?** Oui. "
          "Seules les notes de l'examen final et du CC sont remplacées par la note de "
          "rattrapage (voir la section 1.4)."),
        p("Contact : les questions sur le module se posent sur le forum du module sur "
          "AtlasLearn, et non par courriel, afin que la réponse profite à tous. Les courriels au "
          "responsable du module sont réservés aux situations personnelles et aux problèmes "
          "techniques de dépôt."))
    return s


# ---------------------------------------------------------------- mise en page

class CourseDoc(SimpleDocTemplate):
    """Document qui alimente le sommaire avec les titres de chapitres et de sections."""

    def afterFlowable(self, flowable):
        """Appelé après chaque élément placé : on note les titres et leur page."""
        if isinstance(flowable, Paragraph) and flowable.style.name in ("h1", "h2"):
            level = 0 if flowable.style.name == "h1" else 1
            self.notify("TOCEntry", (level, flowable.getPlainText(), self.page))


def draw_header_footer(canvas, doc):
    """En-tête et pied de page répétés sur toutes les pages (comme un vrai polycopié)."""
    width, height = A4
    canvas.saveState()
    canvas.setFont("Helvetica", 8)
    canvas.drawString(2.2 * cm, height - 1.3 * cm, HEADER)
    canvas.line(2.2 * cm, height - 1.45 * cm, width - 2.2 * cm, height - 1.45 * cm)
    canvas.drawString(2.2 * cm, 1.2 * cm, FOOTER)
    canvas.drawRightString(width - 2.2 * cm, 1.2 * cm, f"Page {doc.page}")
    canvas.restoreState()


def build(output: Path) -> None:
    """Construit le PDF (deux passes : la 2e remplit les numéros de page du sommaire)."""
    output.parent.mkdir(parents=True, exist_ok=True)
    doc = CourseDoc(
        str(output), pagesize=A4,
        leftMargin=2.2 * cm, rightMargin=2.2 * cm, topMargin=2.2 * cm, bottomMargin=2.0 * cm,
        title="Module BDR — Bases de données relationnelles (fictif)",
        author="École Supérieure d'Ingénierie Atlas (fictive)",
    )
    doc.multiBuild(content(), onFirstPage=draw_header_footer, onLaterPages=draw_header_footer)


def check(output: Path) -> None:
    """Vérifie avec PyMuPDF que chaque page contient du texte extractible."""
    import pymupdf

    with pymupdf.open(str(output)) as pdf:
        lengths = [len(page.get_text().strip()) for page in pdf]
    print(f"{output} : {len(lengths)} pages")
    for i, n in enumerate(lengths, start=1):
        print(f"  page {i:2d} : {n:5d} caractères")
    empty = [i for i, n in enumerate(lengths, start=1) if n == 0]
    if empty:
        sys.exit(f"ERREUR : pages sans texte : {empty}")
    print("OK : toutes les pages contiennent du texte.")


if __name__ == "__main__":
    build(OUTPUT)
    check(OUTPUT)
