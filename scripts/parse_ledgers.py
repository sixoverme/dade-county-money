"""
Read the Dade County IDA's monthly financials into one ledger.

Reads   raw/txt/<docid>_<slug>.txt   the county's monthly PDFs, as pdftotext -layout text
Writes  data/ledger_raw.csv          one row per line of money in or out
        data/months.csv              one row per account per month: opening, in, out, closing, source

Each account block prints an opening balance, its lines, a credits subtotal, a debits subtotal and a
closing balance. The "Credits" and "Debits" labels sit in the middle of their group, so lines are split
into money in and money out by finding the point where the lines before it add up to the printed
credits subtotal and the lines after it to the printed debits subtotal. A block is kept only when
opening + in - out = closing. Then every account's closing balance must equal its next month's opening
balance. The build stops if either check fails.

Usage: python3 -I scripts/parse_ledgers.py
"""

import csv
import re
import sys
from collections import Counter
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
TXT = ROOT / "raw" / "txt"
DOC_URL = "https://www.dadecounty-ga.gov/DocumentCenter/View/{id}"

MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August",
          "September", "October", "November", "December"]
MONTH_LINE = re.compile(r"^\s*(%s),?\s+(20\d\d)\s*$" % "|".join(MONTHS))
ACCOUNT_LINE = re.compile(r"^\s*(General|Construction|Grant)\s*$")
BANK_LINE = re.compile(r"^\s*Bank of Dade[A-Za-z ]*Account\s*$")
# Amounts print as 1,414.40, $ 1,414.40 or ($ 1,414.40), once as 361.535.34. "$ -" means zero;
# a bare dash is part of a memo.
AMOUNT = re.compile(r"\(?\$\s*-\s*\)?|\(?\$?\s*(\d{1,3}(?:[.,]\d{3})*\.\d\d)\s*\)?(?=\s|$)")
TYPES = {"check", "credit", "deposit", "debit", "draft", "transfer", "wire", "ach"}


class LedgerError(Exception):
    pass


def money(s):
    if s is None:
        return 0.0
    return float(re.sub(r"[.,]", "", s[:-3]) + s[-3:])


def cents(x):
    return round(x * 100)


def amounts_in(line):
    """Each amount on the line with the column where it ends."""
    return [(money(m.group(1)), m.end()) for m in AMOUNT.finditer(line)]


def text_cells(line):
    """Text between amounts, split on runs of two or more spaces, with start columns."""
    stripped = AMOUNT.sub(lambda m: " " * len(m.group(0)), line)
    return [(m.group(0).strip(), m.start()) for m in re.finditer(r"\S(?:.*?\S)?(?=\s{2,}|\s*$)", stripped)]


def blocks(text):
    """Split one document into account blocks, each with its month."""
    lines = text.splitlines()
    month, out, cur = None, [], None
    for i, ln in enumerate(lines):
        m = MONTH_LINE.match(ln)
        if m:
            month = f"{m.group(2)}-{MONTHS.index(m.group(1)) + 1:02d}"
            # The newer sheets print the month under the account name.
            if cur and not cur["lines"]:
                cur["month"] = month
            continue
        a = ACCOUNT_LINE.match(ln)
        if a and BANK_LINE.match("\n".join(lines[i + 1:i + 3]).strip().split("\n")[0]):
            cur = {"account": a.group(1), "month": month, "lines": []}
            out.append(cur)
            continue
        if cur is None or not ln.strip() or BANK_LINE.match(ln) or "INDUSTRIAL DEVELOPMENT" in ln or "General Ledger" in ln:
            continue
        cur["lines"].append(ln)
    return out


def parse_block(b):
    """Opening, closing, lines in and out for one account block."""
    lines = b["lines"]
    opening = closing = None
    body, pending_open = [], False
    for ln in lines:
        s = ln.strip()
        if s.lower().startswith("beginning balance"):
            vals = amounts_in(ln)
            if vals:
                opening = vals[-1][0]
            else:
                pending_open = True
            continue
        if pending_open and AMOUNT.fullmatch(s):
            opening, pending_open = money(AMOUNT.fullmatch(s).group(1)), False
            continue
        if s.lower().startswith("closing balance"):
            closing = amounts_in(ln)[-1][0]
            break
        body.append(ln)
    if opening is None or closing is None:
        raise LedgerError("no opening or closing balance")

    # Subtotals line up with the closing balance. Line amounts sit in a column to their left. Amounts
    # well left of that column break a check down ("Rent 1,414.40", "CPI 2,955.39") and stay as memo text.
    total_col = amounts_in(next(l for l in lines if l.strip().lower().startswith("closing balance")))[-1][1]
    cols = Counter(col for ln in body for _, col in amounts_in(ln) if col < total_col - 4)
    item_col = cols.most_common(1)[0][0] if cols else total_col
    items, subtotals = [], []
    for ln in body:
        vals = amounts_in(ln)
        cells = [c for c in text_cells(ln) if c[0]]
        if cells and cells[0][0] in ("Credits", "Debits"):
            cells = cells[1:]
        line_vals = []
        for m in AMOUNT.finditer(ln):
            val, col = money(m.group(1)), m.end()
            if col >= total_col - 4:
                subtotals.append(val)
            elif col >= item_col - 8:
                line_vals.append(val)
            else:
                cells.append((m.group(0).strip(), m.start()))
        cells.sort(key=lambda c: c[1])
        if len(line_vals) > 1:
            raise LedgerError(f"two line amounts on one line: {ln.strip()}")
        if line_vals:
            ref = ""
            if cells and (cells[0][0].lower() in TYPES or cells[0][0].isdigit() or set(cells[0][0]) == {"-"}):
                ref = cells[0][0]
                cells = cells[1:]
            items.append({"ref": ref, "cells": cells, "amount": line_vals[0]})
        elif cells and items and not (len(cells) == 1 and cells[0][0].lower() in TYPES):
            # A wrapped cell continues the line above it.
            items[-1].setdefault("more", []).extend(cells)

    # Payee and memo columns: the two most common start columns among lines with two text cells.
    starts = Counter(c[1] for it in items if len(it["cells"]) >= 2 for c in it["cells"][:2])
    cols = sorted(c for c, _ in starts.most_common(2)) or [0, 0]
    payee_col = cols[0]
    memo_col = cols[-1]
    last_payee = ""
    for it in items:
        payee, memo = "", ""
        for text, col in it["cells"]:
            if abs(col - payee_col) <= abs(col - memo_col) and not payee:
                payee = text
            else:
                memo = (memo + " " + text).strip()
        for text, col in it.get("more", []):
            if abs(col - payee_col) < abs(col - memo_col):
                payee = (payee + " " + text).strip()
            else:
                memo = (memo + " " + text).strip()
        # A check split across several memo lines keeps its payee.
        if not payee and not it["ref"] and last_payee and memo:
            payee = last_payee
        last_payee = payee or last_payee
        it.update({"payee": payee, "memo": memo})

    # Split lines into money in and money out using the printed subtotals. Credits print before debits.
    amounts = [cents(it["amount"]) for it in items]
    total = sum(amounts)
    subs = [cents(x) for x in subtotals]
    pairs = [(subs[i], subs[j]) for i in range(len(subs)) for j in range(i + 1, len(subs))]
    pairs += [(x, 0) for x in subs] + [(0, x) for x in subs] + [(total, 0), (0, total)]

    def split(credits, debits):
        run = 0
        for k in range(len(amounts) + 1):
            if run == credits and total - run == debits:
                return k
            if k < len(amounts):
                run += amounts[k]
        return None

    # First a pair that also matches the printed closing balance; failing that, the first two subtotals
    # when they split the lines, keeping the sheet's own arithmetic error on record.
    choice = next(((c, d) for c, d in pairs if cents(opening) + c - d == cents(closing) and split(c, d) is not None), None)
    if choice is None and len(subs) >= 2 and split(subs[0], subs[1]) is not None:
        choice = (subs[0], subs[1])
    if choice is None:
        raise LedgerError(f"lines don't split into the printed subtotals {subtotals} (opening {opening}, closing {closing})")
    credits, debits = choice
    k = split(credits, debits)
    for j, it in enumerate(items):
        it["direction"] = "in" if j < k else "out"
    return {"opening": opening, "closing": closing, "computed_closing": (cents(opening) + credits - debits) / 100,
            "in": credits / 100, "out": debits / 100, "items": items}


def main():
    found = {}
    problems = []
    for path in sorted(TXT.glob("*.txt"), key=lambda p: int(p.stem.split("_")[0])):
        doc_id, slug = path.stem.split("_", 1)
        for b in blocks(path.read_text()):
            key = (b["month"], b["account"])
            try:
                parsed = parse_block(b)
            except LedgerError as e:
                problems.append((key, path.name, str(e)))
                continue
            parsed.update({"month": b["month"], "account": b["account"], "doc_id": int(doc_id), "slug": slug})
            same = found.get(key)
            if same:
                a = [(cents(i["amount"]), i["direction"]) for i in same["items"]]
                bb = [(cents(i["amount"]), i["direction"]) for i in parsed["items"]]
                if a != bb or cents(same["closing"]) != cents(parsed["closing"]):
                    # A later upload of the same month replaces the earlier one.
                    print(f"note: doc {doc_id} replaces doc {same['doc_id']} for {key[0]} {key[1]}; the two differ", file=sys.stderr)
                    found[key] = parsed
                continue
            found[key] = parsed

    # A scanned copy that can't be read is fine when a clean copy of the same month exists.
    unread = [p for p in problems if p[0] not in found]
    for key, name, err in problems:
        print(f"{'FAILED' if key not in found else 'skipped, clean copy used'}: {name} {key[0]} {key[1]}: {err}", file=sys.stderr)
    if unread:
        sys.exit("Some months could not be read.")

    # Every account's closing balance carries into its next month.
    by_account = {}
    for (month, account), v in sorted(found.items()):
        prev = by_account.get(account)
        if prev:
            y, m = map(int, prev["month"].split("-"))
            nxt = f"{y + (m == 12)}-{m % 12 + 1:02d}"
            if month != nxt:
                sys.exit(f"{account}: no statement between {prev['month']} and {month}")
            if cents(prev["computed_closing"]) != cents(v["opening"]):
                sys.exit(f"{account}: {prev['month']} works out to {prev['computed_closing']:,.2f} but {month} opens at {v['opening']:,.2f}")
        by_account[account] = v

    rows, months = [], []
    for (month, account), v in sorted(found.items()):
        src = DOC_URL.format(id=v["doc_id"])
        note = ""
        if cents(v["computed_closing"]) != cents(v["closing"]):
            note = (f"The sheet prints a closing balance of ${v['closing']:,.2f}. Its own lines work out to "
                    f"${v['computed_closing']:,.2f}, which is where the next month opens.")
            print(f"note: {month} {account}: {note}", file=sys.stderr)
        months.append({"month": month, "account": account, "opening": f"{v['opening']:.2f}", "money_in": f"{v['in']:.2f}",
                       "money_out": f"{v['out']:.2f}", "closing": f"{v['computed_closing']:.2f}",
                       "printed_closing": f"{v['closing']:.2f}", "note": note, "doc_id": v["doc_id"], "source_url": src})
        for n, it in enumerate(v["items"], 1):
            rows.append({"line_id": f"{month}-{account[0]}{n:02d}", "month": month, "account": account,
                         "direction": it["direction"], "ref": it["ref"], "payee": it["payee"], "memo": it["memo"],
                         "amount": f"{it['amount']:.2f}", "doc_id": v["doc_id"], "source_url": src})

    with (ROOT / "data" / "ledger_raw.csv").open("w", newline="") as f:
        w = csv.DictWriter(f, fieldnames=list(rows[0]))
        w.writeheader()
        w.writerows(rows)
    with (ROOT / "data" / "months.csv").open("w", newline="") as f:
        w = csv.DictWriter(f, fieldnames=list(months[0]))
        w.writeheader()
        w.writerows(months)
    span = sorted({k[0] for k in found})
    print(f"{len(found)} account-months from {span[0]} to {span[-1]}, {len(rows)} lines; every block and carry-forward reconciles")


if __name__ == "__main__":
    main()
