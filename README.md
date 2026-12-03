# Dade County IDA: Where the Money Goes

Every dollar in and out of the Dade County Industrial Development Authority's bank accounts, month by month, built from the monthly "financials" sheets the IDA posts in the county's Document Center. Built by Daniel Lambert, [sociomagicka.com](https://sociomagicka.com/).

## How it stays current

A GitHub Actions job runs every morning (`.github/workflows/refresh.yml`) and runs `scripts/refresh.sh`.

- `scripts/find_new_docs.py` checks county document ids above the highest one seen (`data/doc_ids.csv`) and downloads any whose title starts with `IDA-Financials`.
- `scripts/parse_ledgers.py` reads every sheet in `raw/txt/`. Each account block must add up: opening + money in - money out = closing, with lines split into in and out by the printed subtotals. Each account's closing balance must be its next month's opening balance. A failed check stops the job before anything is published.
- `scripts/build_data.py` applies `data/line_notes.csv` (hand fixes and notes from the minutes, each with its source), `data/names.csv` (one name per payer or payee) and `data/categories.csv` (purpose rules, first match wins), and writes `site/data/`.

When the IDA uploads a month twice, the later upload wins.

## Known quirks in the sheets

- August 2024 was posted as an unreadable scan; the September 2024 upload reprints July through September cleanly.
- September 2024, Construction account: the printed closing balance is $5.00 lower than the sheet's own lines. October opens at the corrected figure. The page says so.
- January and March 2025 print several checks as one deposit with a breakdown; `data/line_notes.csv` names them as printed.

## Preview locally

```bash
cd site && python3 -m http.server 8772
```
