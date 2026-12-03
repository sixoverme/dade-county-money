"""
Read the SPLOST project schedule from every county audit.

Reads   raw/audits/FY<year>.txt     audits as pdftotext -layout text
Writes  data/splost_rows.csv        one row per project per round per audit year

Each audit prints, for every SPLOST round still being spent, a table of projects with original and
revised estimates, spending in prior years and spending in the audit year, ending in a total row.
Numbers are placed in columns by lining them up with the header. Checks, which stop the build:
  - the project rows add up to the printed total row, column by column;
  - each round's prior-years total equals the previous audit's prior-years total plus its
    current-year total, so the years chain together.

Usage: python3 -I scripts/parse_splost.py
"""

import csv
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
AUDITS = ROOT / "raw" / "audits"
COLS = ["original", "revised", "prior", "current"]
NUM = re.compile(r"\(?\$?\s*(\d{1,3}(?:,\d{3})*|-)\)?(?=\s|$)")


def numbers(line):
    """Each number on the line with the column where it ends; a dash is zero."""
    out = []
    for m in NUM.finditer(line):
        raw = m.group(1)
        v = 0 if raw == "-" else int(raw.replace(",", ""))
        if m.group(0).startswith("(") and m.group(0).endswith(")"):
            v = -v
        out.append((v, m.end()))
    return out


def label_of(line):
    first = NUM.search(line)
    text = line[:first.start()] if first else line
    return re.sub(r"\s+", " ", text.replace("$", "")).strip()


def sections(text, year):
    """Every referendum table in one audit."""
    lines = text.splitlines()
    out, i = [], 0
    while i < len(lines):
        m = re.match(r"^\s*(\d{4}) Referendum\s*$", lines[i])
        if not m:
            i += 1
            continue
        # The column header is the line with "Costs ... Expenditures".
        j = i + 1
        while j < len(lines) and not re.search(r"Costs\s+Costs\s+Expenditures\s+Expenditures", lines[j]):
            j += 1
        head = lines[j]
        ends = [m2.end() for m2 in re.finditer(r"Costs|Expenditures", head)]
        if len(ends) != 4:
            raise SystemExit(f"FY{year} {m.group(1)}: can't read the column header")
        rows, pending, group, total = [], "", "", None
        k = j + 1
        while k < len(lines):
            ln = lines[k]
            s = ln.strip()
            if not s:
                k += 1
                continue
            if re.match(r"^(reconciling items|total ex|\d{4} referendum|see independent|dade county, georgia)", s, re.I) or "accompanying notes" in s:
                break
            # Only numbers in the table's columns count; "E-911" and "County projects - other" are labels.
            nums = [n for n in numbers(ln) if n[1] >= min(ends) - 14]
            lab = re.sub(r"\s+", " ", ln[:min(n[1] for n in nums) - 1].rsplit("  ", 1)[0] if nums else ln).replace("$", "").strip()
            if nums:
                first_start = min(m.start() for m in NUM.finditer(ln) if m.end() >= min(ends) - 14)
                lab = re.sub(r"\s+", " ", ln[:first_start].replace("$", "")).strip()
            # A wrapped label can carry one stray dash ("Dade County Water and   -"); a real row of
            # zeros prints a dash in every column.
            if len(nums) == 1 and nums[0][0] == 0 and "-" in ln and not re.search(r"\d", ln):
                nums = []
            if not nums:
                text = re.sub(r"\s+-\s*$", "", s).strip()
                if text.rstrip(":") in ("County", "Payments to"):
                    group = text.rstrip(":")
                else:
                    pending = (pending + " " + text).strip()
                k += 1
                continue
            vals = dict.fromkeys(COLS)
            for v, end in nums:
                col = min(range(4), key=lambda c: abs(ends[c] - end))
                vals[COLS[col]] = v
            name = (pending + " " + lab).strip()
            pending = ""
            if not name:
                total = vals
            else:
                rows.append({"label": name, "group": group, **vals})
            k += 1
        out.append({"round": m.group(1), "rows": rows, "total": total})
        i = k
    return out


def main():
    found, problems = [], []
    for path in sorted(AUDITS.glob("FY*.txt")):
        year = int(path.stem[2:])
        text = path.read_text()
        if len(text) < 5000:
            continue
        for sec in sections(text, year):
            rows, total = sec["rows"], sec["total"]
            if total is None:
                problems.append(f"FY{year} {sec['round']}: no total row")
                continue
            for c in COLS:
                got = sum(r[c] or 0 for r in rows)
                if total[c] is not None and got != total[c]:
                    problems.append(f"FY{year} {sec['round']} {c}: rows add to {got:,}, total row says {total[c]:,}")
            found.append({"year": year, "round": sec["round"], "rows": rows, "total": total})

    # Prior-years spending must chain from one audit to the next, except where an audit restated
    # earlier years. Each restatement is listed, with its exact amount, in data/splost_restatements.csv.
    restated = {}
    with (ROOT / "data" / "splost_restatements.csv").open(newline="") as fh:
        for r in csv.DictReader(fh):
            restated[(r["round"], int(r["fiscal_year"]))] = int(r["difference"])
    by_round = {}
    for f in sorted(found, key=lambda f: (f["round"], f["year"])):
        prev = by_round.get(f["round"])
        if prev and prev["year"] == f["year"] - 1:
            want = (prev["total"]["prior"] or 0) + (prev["total"]["current"] or 0)
            got = f["total"]["prior"] or 0
            if got - want != restated.get((f["round"], f["year"]), 0):
                problems.append(f"{f['round']} round: FY{f['year']} prior years {got:,} but FY{prev['year']} adds to {want:,}")
        by_round[f["round"]] = f

    for p in problems:
        print("CHECK FAILED: " + p, file=sys.stderr)
    if problems:
        sys.exit(f"{len(problems)} checks failed")

    out = []
    for f in found:
        for r in f["rows"]:
            out.append({"fiscal_year": f["year"], "round": f["round"], "group": r["group"], "project": r["label"],
                        **{c: "" if r[c] is None else r[c] for c in COLS}})
        out.append({"fiscal_year": f["year"], "round": f["round"], "group": "", "project": "TOTAL",
                    **{c: "" if f["total"][c] is None else f["total"][c] for c in COLS}})
    with (ROOT / "data" / "splost_rows.csv").open("w", newline="") as fh:
        w = csv.DictWriter(fh, fieldnames=["fiscal_year", "round", "group", "project"] + COLS)
        w.writeheader()
        w.writerows(out)
    rounds = sorted({(f["round"], f["year"]) for f in found})
    summary = {}
    for rnd, y in rounds:
        summary.setdefault(rnd, []).append(y)
    for rnd, ys in summary.items():
        print(f"{rnd} round: audits FY{min(ys)} to FY{max(ys)} ({len(ys)})")
    print(f"{len(out)} rows; every table adds up and every round chains year to year")


if __name__ == "__main__":
    main()
