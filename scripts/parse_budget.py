"""
Read General Fund spending by department from every county audit.

Reads   raw/audits/FY<year>.txt     audits as pdftotext -layout text
Writes  data/budget_rows.csv        one row per department per year: original budget, final budget, actual

Each audit's "Budget and Actual - General Fund" statement lists departments under functions such as
general government and public safety, each with a total line, ending in total expenditures. Checks,
which stop the build:
  - each department's final budget minus actual equals the variance printed beside it;
  - departments add up to each function's total line, for budget and actual;
  - functions and stand-alone departments add up to total expenditures.

Usage: python3 -I scripts/parse_budget.py
"""

import csv
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
AUDITS = ROOT / "raw" / "audits"
NUM = re.compile(r"\(?\$?\s*(\d{1,3}(?:,\d{3})*|-)\)?(?=\s|$)")
HEADER = re.compile(r"BUDGET AND ACTUAL\s*-\s*GAAP BASIS\s*-\s*GENERAL FUND", re.I)


def values(line):
    out = []
    for m in NUM.finditer(line):
        raw = m.group(1)
        v = 0 if raw == "-" else int(raw.replace(",", ""))
        if m.group(0).strip().startswith("(") and m.group(0).strip().endswith(")"):
            v = -v
        out.append((v, m.start()))
    return out


def statement_lines(text):
    """The General Fund budget-and-actual pages, in order."""
    lines = text.splitlines()
    out, inside = [], False
    for i, ln in enumerate(lines):
        if HEADER.search(ln) or (i + 1 < len(lines) and HEADER.search(lines[i + 1]) and "BALANCE" in ln.upper()):
            inside = True
            continue
        if inside and re.search(r"BUDGET AND ACTUAL\s*-\s*GAAP BASIS\s*-\s*(?!GENERAL)", ln, re.I):
            break
        if inside and re.search(r"STATEMENT OF NET POSITION|FIDUCIARY|PROPRIETARY", ln):
            break
        if inside:
            out.append(ln)
    return out


def parse(text, year):
    lines = statement_lines(text)
    start = next((i for i, l in enumerate(lines) if re.match(r"^\s*Expenditures\s*:?\s*$", l, re.I)), None)
    if start is None:
        raise ValueError("no expenditures section")
    rows, groups, problems = [], [], []
    group, pending, total_exp = None, "", None
    for ln in lines[start + 1:]:
        s = ln.strip()
        if not s or "accompanying notes" in s or re.match(r"^(DADE COUNTY|STATEMENT OF|BALANCE|YEAR ENDED|Budgeted|Original|Actual|\(Continued\)|Amounts|\d+$)", s, re.I):
            continue
        vals = values(ln)
        label = re.sub(r"\s+", " ", ln[:vals[0][1]] if vals else ln).replace("$", "").strip(" –-:")
        if len(vals) < 3:
            if vals:
                problems.append(f"FY{year}: odd line {s}")
                continue
            if re.search(r"[–:-]\s*$", s) or s.endswith("–"):
                group, pending = label, ""
            else:
                pending = (pending + " " + label).strip()
            continue
        label = (pending + " " + label).strip()
        pending = ""
        nums = [v for v, _ in vals]
        if len(nums) == 3:
            orig, final, actual = nums[0], nums[0], nums[1]
            var = nums[2]
        else:
            orig, final, actual, var = nums[-4:]
        if re.match(r"^total expenditures", label, re.I):
            total_exp = (orig, final, actual)
            break
        if re.match(r"^total\b", label, re.I):
            groups.append({"function": group, "label": label, "original": orig, "final": final, "actual": actual})
            members = [r for r in rows if r["function"] == group and r["_open"]]
            for k in ("final", "actual"):
                got = sum(r[k] for r in members)
                want = {"final": final, "actual": actual}[k]
                if got != want:
                    problems.append(f"FY{year} {group}: departments' {k} add to {got:,}, total line says {want:,}")
            for r in members:
                r["_open"] = False
            group = None
            continue
        if final - actual != var:
            problems.append(f"FY{year} {label}: final {final:,} - actual {actual:,} != variance {var:,}")
        rows.append({"fiscal_year": year, "function": group or label, "department": label, "original": orig,
                     "final": final, "actual": actual, "_open": group is not None})
    if total_exp is None:
        raise ValueError("no total expenditures line")
    allowed = {}
    with (ROOT / "data" / "budget_exceptions.csv").open(newline="") as f:
        for e in csv.DictReader(f):
            allowed[(int(e["fiscal_year"]), e["column"])] = int(e["difference"])
    for k, i in (("final", 1), ("actual", 2)):
        got = sum(r[k] for r in rows)
        if got - total_exp[i] != allowed.get((year, k), 0):
            problems.append(f"FY{year}: departments' {k} add to {got:,}, total expenditures says {total_exp[i]:,}")
    return rows, total_exp, problems


def main():
    out, problems, done = [], [], []
    for path in sorted(AUDITS.glob("FY*.txt")):
        year = int(path.stem[2:])
        text = path.read_text()
        if len(text) < 5000 or year < 2012:
            continue
        try:
            rows, total, probs = parse(text, year)
        except ValueError as e:
            problems.append(f"FY{year}: {e}")
            continue
        problems += probs
        out += rows
        done.append((year, total[2], len(rows)))
    for p in problems:
        print("CHECK FAILED: " + p, file=sys.stderr)
    for y, t, n in done:
        print(f"FY{y}: {n} departments, ${t:,} spent")
    if problems:
        sys.exit(f"{len(problems)} checks failed")
    with (ROOT / "data" / "budget_rows.csv").open("w", newline="") as f:
        w = csv.DictWriter(f, fieldnames=["fiscal_year", "function", "department", "original", "final", "actual"], extrasaction="ignore")
        w.writeheader()
        w.writerows(out)


if __name__ == "__main__":
    main()
