"""
Look for county audits not yet downloaded and download them.

The county lists its audited financial statements in its archive (Archive.aspx?AMID=38), one entry
per fiscal year. Each new year's PDF goes to raw/audits/FY<year>.pdf with a text copy, and gets a row
in data/audits.csv.

Exit code 0 means at least one new audit was downloaded; 3 means none.

Usage: python3 -I scripts/find_new_audits.py
"""

import csv
import html
import re
import subprocess
import sys
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
LIST = ROOT / "data" / "audits.csv"
ARCHIVE = "https://dadecounty-ga.gov/Archive.aspx?AMID=38"
UA = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36"


def main():
    req = urllib.request.Request(ARCHIVE, headers={"User-Agent": UA})
    page = urllib.request.urlopen(req, timeout=60).read().decode("utf-8", "ignore")
    rows = list(csv.DictReader(LIST.open()))
    have = {int(r["fiscal_year"]) for r in rows}
    new = []
    for m in re.finditer(r'href="Archive\.aspx\?ADID=(\d+)"[^>]*>(.*?)</a>', page, re.S):
        title = html.unescape(re.sub(r"<[^>]+>", "", m.group(2)))
        fy = re.search(r"FY\s?(20\d\d)", title)
        if not fy or int(fy.group(1)) in have:
            continue
        year, adid = int(fy.group(1)), m.group(1)
        url = f"https://dadecounty-ga.gov/Archive.aspx?ADID={adid}"
        pdf = ROOT / "raw" / "audits" / f"FY{year}.pdf"
        subprocess.run(["curl", "-sfL", "--retry", "3", "-A", UA, "-o", str(pdf), url], check=True)
        if pdf.read_bytes()[:4] != b"%PDF":
            pdf.unlink()
            print(f"FY{year} audit link did not return a PDF; skipped", file=sys.stderr)
            continue
        subprocess.run(["pdftotext", "-layout", str(pdf), str(pdf.with_suffix(".txt"))], check=True)
        rows.append({"fiscal_year": year, "adid": adid, "url": url})
        new.append(year)
        print(f"New audit: FY{year}")
    if not new:
        print("No new audits")
        sys.exit(3)
    rows.sort(key=lambda r: int(r["fiscal_year"]))
    with LIST.open("w", newline="") as f:
        w = csv.DictWriter(f, fieldnames=["fiscal_year", "adid", "url"])
        w.writeheader()
        w.writerows(rows)


if __name__ == "__main__":
    main()
