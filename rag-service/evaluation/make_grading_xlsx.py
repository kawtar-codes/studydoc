"""Copie les fichiers à noter (CSV) au format Excel, avec une liste déroulante.

Usage : python evaluation/make_grading_xlsx.py generation_exp3_<date>
Refuse d'écraser un .xlsx existant : il contient peut-être déjà des notes.
"""
import argparse
from pathlib import Path

import pandas as pd
from openpyxl import Workbook
from openpyxl.styles import Alignment, Font
from openpyxl.worksheet.datavalidation import DataValidation

RESULTS_DIR = Path(__file__).resolve().parent / "results"
WIDTHS = {"numero": 9, "question": 40, "reference": 45, "reponse": 70, "note": 14}
GRADES = "correcte,partielle,fausse"


def csv_to_xlsx(csv_path: Path) -> Path:
    """Crée le .xlsx à côté du CSV et renvoie son chemin."""
    xlsx_path = csv_path.with_suffix(".xlsx")
    if xlsx_path.exists():
        raise SystemExit(f"{xlsx_path.name} existe déjà : supprimer à la main pour le recréer.")
    # dtype=str et keep_default_na=False : le texte est copié tel quel.
    df = pd.read_csv(csv_path, sep=";", encoding="utf-8-sig", dtype=str, keep_default_na=False)
    if list(df.columns) != list(WIDTHS):
        raise SystemExit(f"Colonnes inattendues dans {csv_path.name}.")

    wb = Workbook()
    ws = wb.active
    ws.title = "notes"
    ws.append(list(df.columns))
    for r, values in enumerate(df.itertuples(index=False), start=2):
        for c, value in enumerate(values, start=1):
            cell = ws.cell(row=r, column=c)
            if c == 1:
                cell.value = int(value)
            elif value:
                cell.value = value
                cell.data_type = "s"   # un texte qui commence par "=" n'est pas une formule
            cell.alignment = Alignment(wrap_text=True, vertical="top")
    for c, width in enumerate(WIDTHS.values(), start=1):
        ws.cell(row=1, column=c).font = Font(bold=True)
        ws.column_dimensions["ABCDE"[c - 1]].width = width
    ws.freeze_panes = "A2"   # l'en-tête reste visible

    if len(df):
        validation = DataValidation(type="list", formula1=f'"{GRADES}"', allow_blank=True,
                                    showErrorMessage=True, errorTitle="Note invalide",
                                    error="Choisir : correcte, partielle ou fausse.")
        ws.add_data_validation(validation)
        validation.add(f"E2:E{len(df) + 1}")
    wb.save(xlsx_path)
    return xlsx_path


def main() -> None:
    """Convertit les deux fichiers de notation d'un run."""
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("prefix", help="ex. generation_exp3_20261203-195844")
    args = parser.parse_args()
    for name in ("a_noter", "hors_sujet"):
        print(csv_to_xlsx(RESULTS_DIR / f"{args.prefix}_{name}.csv").name)


if __name__ == "__main__":
    main()
