"""
Read the schedule of federal awards from each county audit that has one.

Reads   raw/audits/FY<year>.txt
Writes  data/federal_rows.csv   one row per federal program per year

Audits include this schedule only in years the county spent enough federal money to need a federal
single audit. Each program line carries an Assistance Listing number (like 21.027) and an amount.
Check, which stops the build: programs add up to the printed total.

Usage: python3 -I scripts/parse_federal.py
"""

import csv
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
AUDITS = ROOT / "raw" / "audits"
TOTAL = re.compile(r"total expenditures of federal awards", re.I)
LISTING = re.compile(r"\b(\d{2}\.\d{3}[A-Z]?)\b")
AMOUNT = re.compile(r"\$?\s*(\d{1,3}(?:,\d{3})*)\s*$")


def main():
    out, problems = [], []
    for path in sorted(AUDITS.glob("FY*.txt")):
        year = int(path.stem[2:])
        lines = path.read_text().splitlines()
        end = next((i for i, l in enumerate(lines) if TOTAL.search(l) and AMOUNT.search(l)), None)
        if end is None or year < 2012:
            continue
        start = max(i for i in range(end) if "SCHEDULE OF EXPENDITURES OF FEDERAL AWARDS" in lines[i].upper())
        total = int(AMOUNT.search(lines[end]).group(1).replace(",", ""))
        agency, pending, rows, passing = "", "", [], False
        for ln in lines[start + 1:end]:
            s = ln.strip()
            if not s:
                continue
            if re.match(r"^U\.?\s?S\.? [A-Z ]*(DEPARTMENT OF|COMMISSION|AGENCY)", s, re.I) and not LISTING.search(s):
                agency = re.sub(r"\s+", " ", s).title().replace(" Of ", " of ")
                pending, passing = "", False
                continue
            # "Passed through ..." names the state agency in between; its wrapped second line goes with it.
            if re.match(r"^passed through", s, re.I):
                pending, passing = "", True
                continue
            if passing and not LISTING.search(s):
                passing = False
                continue
            passing = False
            if re.match(r"^(total|passed through|federal grantor|program title|number|assistance|listing|identifying|entity|year ended|dade county|cfda)", s, re.I):
                pending = ""
                continue
            m = LISTING.search(ln)
            a = AMOUNT.search(ln)
            if m and a:
                name = re.sub(r"\s+", " ", (pending + " " + ln[:m.start()]).strip())
                name = re.sub(r"^U\.?S\.? ELECTION ASSISTANCE COMMISSION\s+", "", name)
                rows.append({"fiscal_year": year, "agency": agency, "program": name, "listing": m.group(1),
                             "amount": int(a.group(1).replace(",", ""))})
                pending = ""
            elif not a:
                pending = (pending + " " + s).strip()
        got = sum(r["amount"] for r in rows)
        if got != total:
            problems.append(f"FY{year}: programs add to {got:,}, total says {total:,}")
        out += rows
        print(f"FY{year}: {len(rows)} programs, ${total:,}")
    for p in problems:
        print("CHECK FAILED: " + p, file=sys.stderr)
    if problems:
        sys.exit(1)
    with (ROOT / "data" / "federal_rows.csv").open("w", newline="") as f:
        w = csv.DictWriter(f, fieldnames=["fiscal_year", "agency", "program", "listing", "amount"])
        w.writeheader()
        w.writerows(out)


if __name__ == "__main__":
    main()
