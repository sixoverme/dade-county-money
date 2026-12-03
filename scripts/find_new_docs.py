"""
Look for new IDA monthly financials on the county website and download them.

The county's Document Center has no index. Each /DocumentCenter/View/<id> answers with a redirect
whose path carries the document's title, and ids only go up. So this checks ids above the highest one
seen, records every title, and downloads any whose title starts with "IDA-Financials".

Reads and writes  data/doc_ids.csv   every id checked and its title
Downloads         raw/pdf/<id>_<title>.pdf and raw/txt/<id>_<title>.txt

Usage: python3 -I scripts/find_new_docs.py
"""

import csv
import http.client
import re
import subprocess
import sys
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SEEN = ROOT / "data" / "doc_ids.csv"
HOST = "www.dadecounty-ga.gov"
UA = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36"
GIVE_UP_AFTER = 40  # empty ids in a row before stopping


def title_of(doc_id):
    for attempt in range(3):
        try:
            c = http.client.HTTPSConnection(HOST, timeout=30)
            c.request("GET", f"/DocumentCenter/View/{doc_id}", headers={"User-Agent": UA})
            r = c.getresponse()
            loc = r.getheader("Location") or ""
            r.read()
            c.close()
            m = re.search(r"/View/\d+/([^?]+)", loc)
            return r.status, (m.group(1) if m else "")
        except OSError:
            time.sleep(3 * (attempt + 1))
    return 0, ""


def main():
    rows = list(csv.DictReader(SEEN.open())) if SEEN.exists() else []
    known = {int(r["id"]) for r in rows if r["title"]}
    start = max(known) + 1 if known else 1
    misses, found = 0, []
    doc_id = start
    while misses < GIVE_UP_AFTER:
        status, title = title_of(doc_id)
        if status == 0:
            sys.exit(f"The county site did not answer for document {doc_id}")
        if title:
            rows.append({"id": doc_id, "title": title})
            found.append((doc_id, title))
            misses = 0
        else:
            misses += 1
        doc_id += 1
        time.sleep(0.5)
    rows.sort(key=lambda r: int(r["id"]))
    with SEEN.open("w", newline="") as f:
        w = csv.DictWriter(f, fieldnames=["id", "title"])
        w.writeheader()
        w.writerows(r for r in rows if r["title"])

    for doc_id, title in found:
        if not title.startswith("IDA-Financials"):
            continue
        pdf = ROOT / "raw" / "pdf" / f"{doc_id}_{title}.pdf"
        subprocess.run(["curl", "-sfL", "--retry", "3", "-A", UA, "-o", str(pdf),
                        f"https://{HOST}/DocumentCenter/View/{doc_id}"], check=True)
        if pdf.read_bytes()[:4] != b"%PDF":
            pdf.unlink()
            print(f"document {doc_id} is not a PDF; skipped", file=sys.stderr)
            continue
        subprocess.run(["pdftotext", "-layout", str(pdf), str(ROOT / "raw" / "txt" / f"{doc_id}_{title}.txt")], check=True)
        print(f"New IDA financials: {doc_id} {title}")
    print(f"Checked documents {start} to {doc_id - 1}; {len(found)} new")


if __name__ == "__main__":
    main()
