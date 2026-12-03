# Dade County Money

Where Dade County, Georgia's public money goes, built from the county's own records. Built by Daniel Lambert, [sociomagicka.com](https://sociomagicka.com/).

| Page | Built from | Years |
|---|---|---|
| `index.html` Overview | the other pages' data | |
| `budget.html` County budget | General Fund budget-vs-actual statements and federal award schedules in the county audits | FY2012 to FY2025 |
| `splost.html` SPLOST | SPLOST project schedules in the county audits | 2003, 2008, 2015 and 2021 rounds |
| `ida.html` IDA | the IDA's monthly financial sheets and minutes | June 2024 to now |

Every page checks the documents' own arithmetic before it shows a number, and every place a document doesn't add up is written down in `data/` with its source and shown on the page.

## How it stays current

A GitHub Actions job runs every morning (`.github/workflows/refresh.yml`) and runs `scripts/refresh.sh`. A failed check stops the job before anything is published.

**IDA** (`find_new_docs.py`, `parse_ledgers.py`, `build_data.py`). New `IDA-Financials` sheets are found by checking county document ids above the highest seen (`data/doc_ids.csv`). Every account block must reconcile (opening + in - out = closing, lines split by the printed subtotals) and every closing balance must be the next month's opening. A later upload of a month replaces the earlier one. `data/line_notes.csv` holds hand fixes and notes from the minutes, `data/names.csv` merges spellings, `data/categories.csv` sorts lines by purpose.

**Audits** (`find_new_audits.py`, then `parse_splost.py`, `parse_budget.py`, `parse_federal.py`, `build_splost.py`, `build_budget.py`). New audits are found in the county archive (Archive.aspx?AMID=38). A new audit that doesn't pass its checks is held back and the budget and SPLOST pages stay as they were.

- SPLOST: each audit's projects must add up to its total row, and each round's prior-years spending must equal the previous audit's prior plus current. Restatements, where an audit changed earlier years, are listed with their exact amounts in `data/splost_restatements.csv`; any other break stops the build. `data/splost_revisions.csv` holds the November 2025 reallocation (Resolution R-43-25) as the county's press release gives it.
- Budget: each department's final budget minus actual must equal the printed variance, departments must add to each function's total, and functions to total expenditures. `data/budget_exceptions.csv` lists the one audit slip (FY2023 total final budget, $76,450).
- Federal awards: programs must add to the printed total. Audits list them only in single-audit years.

## Known quirks in the records

- IDA, August 2024: posted as an unreadable scan; the September 2024 upload reprints July to September cleanly.
- IDA, September 2024, Construction account: printed closing balance is $5.00 lower than the sheet's own lines.
- IDA, January and March 2025: several checks printed as one deposit; named as printed in `data/line_notes.csv`.
- Audits FY2005, FY2007 and FY2009 to FY2011 are scans and aren't read.

## Preview locally

```bash
cd site && python3 -m http.server 8772
```
