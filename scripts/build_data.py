"""
Turn the parsed IDA ledger into the files the page reads.

Reads   data/ledger_raw.csv     from parse_ledgers.py
        data/months.csv         from parse_ledgers.py
        data/line_notes.csv     hand fixes and sourced notes, matched by month, account, direction and amount
        data/names.csv          one name for each way the sheets print the same payer or payee
        data/categories.csv     rules that sort each line, first match wins
Writes  site/data/ledger.csv, site/data/months.csv

Usage: python3 -I scripts/build_data.py
"""

import csv
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / "data"
OUT = ROOT / "site" / "data"


def read(name):
    with (DATA / name).open(newline="") as f:
        return list(csv.DictReader(f))


def write(path, rows, columns):
    with path.open("w", newline="") as f:
        w = csv.DictWriter(f, fieldnames=columns, extrasaction="ignore")
        w.writeheader()
        w.writerows(rows)


def main():
    ledger = read("ledger_raw.csv")
    names = {r["printed"]: r["name"] for r in read("names.csv")}
    rules = [(r["direction"], re.compile(r["pattern"], re.I), r["category"]) for r in read("categories.csv")]

    for r in ledger:
        r["payee_printed"] = r["payee"]
        r["note"] = r["sources"] = ""

    for n in read("line_notes.csv"):
        hits = [r for r in ledger if (r["month"], r["account"], r["direction"]) == (n["month"], n["account"], n["direction"])
                and abs(float(r["amount"]) - float(n["amount"])) < 0.005]
        if len(hits) != 1:
            sys.exit(f"line_notes.csv: {n['month']} {n['account']} {n['direction']} {n['amount']} matches {len(hits)} lines")
        r = hits[0]
        r["payee"], r["memo"] = n["payee"] or r["payee"], n["memo"] or r["memo"]
        r["note"], r["sources"] = n["note"], n["sources"]

    other = []
    for r in ledger:
        r["who"] = names.get(r["payee"], r["payee"])
        text = f"{r['payee']} {r['memo']}"
        r["category"] = next((c for d, rx, c in rules if d == r["direction"] and rx.search(text)), "Other")
        if r["category"] == "Other":
            other.append(r)
    for r in other:
        print(f"no category: {r['line_id']} {r['direction']} {r['payee']} | {r['memo']} | {r['amount']}", file=sys.stderr)

    OUT.mkdir(parents=True, exist_ok=True)
    ledger.sort(key=lambda r: (r["month"], r["account"], r["line_id"]))
    write(OUT / "ledger.csv", ledger, ["line_id", "month", "account", "direction", "who", "payee_printed", "memo", "amount",
                                       "category", "ref", "note", "sources", "source_url"])
    write(OUT / "months.csv", read("months.csv"), ["month", "account", "opening", "money_in", "money_out", "closing",
                                                   "printed_closing", "note", "doc_id", "source_url"])
    print(f"{len(ledger)} lines, {len(other)} without a category")


if __name__ == "__main__":
    main()
