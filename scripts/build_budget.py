"""
Turn parsed General Fund and federal award rows into the files the county budget page reads.

Reads   data/budget_rows.csv, data/budget_names.csv, data/budget_exceptions.csv,
        data/federal_rows.csv, data/audits.csv
Writes  site/data/budget/departments.csv, federal.csv, notes.csv

Each department is filed under the function its most recent audit uses, so a department the audits
moved between functions (courts went from public safety to judicial) stays in one place.

Usage: python3 -I scripts/build_budget.py
"""

import csv
from collections import defaultdict
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / "data"
OUT = ROOT / "site" / "data" / "budget"


def read(name):
    with (DATA / name).open(newline="") as f:
        return list(csv.DictReader(f))


def write(name, rows, cols):
    with (OUT / name).open("w", newline="") as f:
        w = csv.DictWriter(f, fieldnames=cols, extrasaction="ignore")
        w.writeheader()
        w.writerows(rows)


def main():
    names = {r["printed"]: r["department"] for r in read("budget_names.csv")}
    rows = read("budget_rows.csv")
    for r in rows:
        r["department"] = names.get(r["department"], r["department"])
    latest = {}
    for r in sorted(rows, key=lambda r: int(r["fiscal_year"])):
        latest[r["department"]] = r["function"]
    # Departments merged by name add together within a year.
    merged = defaultdict(lambda: {"original": 0, "final": 0, "actual": 0})
    for r in rows:
        k = (int(r["fiscal_year"]), r["department"])
        for c in ("original", "final", "actual"):
            merged[k][c] += int(r[c])
    out = [{"fiscal_year": y, "function": latest[d], "department": d, **v} for (y, d), v in sorted(merged.items())]
    OUT.mkdir(parents=True, exist_ok=True)
    write("departments.csv", out, ["fiscal_year", "function", "department", "original", "final", "actual"])
    write("federal.csv", read("federal_rows.csv"), ["fiscal_year", "agency", "program", "listing", "amount"])
    write("notes.csv", read("budget_exceptions.csv"), ["fiscal_year", "column", "difference", "note", "source_url"])
    years = sorted({o["fiscal_year"] for o in out})
    for y in (years[0], years[-1]):
        print(f"FY{y}: ${sum(o['actual'] for o in out if o['fiscal_year'] == y):,} across {sum(1 for o in out if o['fiscal_year'] == y)} departments")


if __name__ == "__main__":
    main()
