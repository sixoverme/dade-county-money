"""
Turn the parsed SPLOST schedules into the files the SPLOST page reads.

Reads   data/splost_rows.csv, data/splost_names.csv, data/splost_revisions.csv,
        data/splost_restatements.csv, data/splost_rounds.csv, data/audits.csv
Writes  site/data/splost/rounds.csv, projects.csv, years.csv, project_years.csv, notes.csv

Usage: python3 -I scripts/build_splost.py
"""

import csv
from collections import defaultdict
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / "data"
OUT = ROOT / "site" / "data" / "splost"


def read(name):
    with (DATA / name).open(newline="") as f:
        return list(csv.DictReader(f))


def write(name, rows, cols):
    with (OUT / name).open("w", newline="") as f:
        w = csv.DictWriter(f, fieldnames=cols, extrasaction="ignore")
        w.writeheader()
        w.writerows(rows)


def num(v):
    return int(v) if v not in ("", None) else None


def main():
    rows = read("splost_rows.csv")
    names = {(r["round"], r["printed"]): r for r in read("splost_names.csv")}
    audits = {int(r["fiscal_year"]): r["url"] for r in read("audits.csv")}
    revisions = {(r["round"], r["project"]): r for r in read("splost_revisions.csv")}
    meta = {r["round"]: r for r in read("splost_rounds.csv")}
    # Spending an audit added for earlier years, shown in the year it was added.
    restated = {(r["round"], int(r["fiscal_year"])): int(r["difference"]) for r in read("splost_restatements.csv")}

    def name_of(rnd, printed):
        n = names.get((rnd, printed)) or names.get(("*", printed))
        return (n["project"], n["paid_to"]) if n else (printed, "")

    by_round = defaultdict(lambda: defaultdict(list))
    for r in rows:
        by_round[r["round"]][int(r["fiscal_year"])].append(r)

    rounds_out, projects_out, years_out, pyears_out = [], [], [], []
    for rnd, years in sorted(by_round.items(), reverse=True):
        last = max(years)
        first = min(years)
        total = next(r for r in years[last] if r["project"] == "TOTAL")
        first_total = next(r for r in years[first] if r["project"] == "TOTAL")
        spent = (num(total["prior"]) or 0) + (num(total["current"]) or 0)
        m = meta.get(rnd, {})
        paid_out = 0
        for r in years[last]:
            if r["project"] == "TOTAL":
                continue
            project, paid_to = name_of(rnd, r["project"])
            done = (num(r["prior"]) or 0) + (num(r["current"]) or 0)
            if paid_to:
                paid_out += done
            rev = revisions.get((rnd, project), {})
            projects_out.append({
                "round": rnd, "project": project, "paid_to": paid_to, "lump": "yes" if r["project"] == "County" else "",
                "original": r["original"], "revised": r["revised"], "spent": done,
                "revised_2025": rev.get("revised", ""), "revised_2025_approx": rev.get("approximate", ""),
                "revised_2025_note": rev.get("note", ""), "revised_2025_source": rev.get("source_url", ""),
                "as_of": last,
            })
        # Spending before the first audit read here, then each year's own spending.
        before = num(first_total["prior"]) or 0
        if before:
            years_out.append({"round": rnd, "fiscal_year": "", "label": f"Before FY{first}", "spent": before, "source_url": audits.get(first, "")})
        for y in sorted(years):
            t = next(r for r in years[y] if r["project"] == "TOTAL")
            years_out.append({"round": rnd, "fiscal_year": y, "label": f"FY{y}", "spent": num(t["current"]) or 0,
                              "restated": restated.get((rnd, y), 0), "source_url": audits.get(y, "")})
            per = defaultdict(int)
            for r in years[y]:
                if r["project"] != "TOTAL" and r["project"] != "County":
                    per[name_of(rnd, r["project"])[0]] += num(r["current"]) or 0
            for project, v in per.items():
                pyears_out.append({"round": rnd, "fiscal_year": y, "project": project, "spent": v})
        rounds_out.append({
            "round": rnd, "name": m.get("name", f"{rnd} SPLOST"), "voted": m.get("voted", ""), "collected": m.get("collected", ""),
            "original": total["original"], "revised": total["revised"], "spent": spent, "paid_out": paid_out,
            "first_audit": first, "last_audit": last, "source_url": audits.get(last, ""),
            "note": m.get("note", ""), "note_sources": m.get("sources", ""),
        })

    notes = [{"round": r["round"], "fiscal_year": r["fiscal_year"], "note": r["note"], "source_url": r["source_url"]}
             for r in read("splost_restatements.csv")]

    OUT.mkdir(parents=True, exist_ok=True)
    write("rounds.csv", rounds_out, list(rounds_out[0]))
    write("projects.csv", projects_out, list(projects_out[0]))
    write("years.csv", years_out, ["round", "fiscal_year", "label", "spent", "restated", "source_url"])
    write("project_years.csv", pyears_out, ["round", "fiscal_year", "project", "spent"])
    write("notes.csv", notes, ["round", "fiscal_year", "note", "source_url"])
    write("../audits.csv", read("audits.csv"), ["fiscal_year", "adid", "url"])
    for r in rounds_out:
        bars = sum(int(y["spent"]) + int(y.get("restated") or 0) for y in years_out if y["round"] == r["round"])
        if bars != r["spent"]:
            raise SystemExit(f"{r['name']}: yearly spending adds to {bars:,} but the latest audit shows {r['spent']:,}")
        print(f"{r['name']}: original ${int(r['original'] or 0):,}, spent ${r['spent']:,} through FY{r['last_audit']}, paid to other governments ${r['paid_out']:,}")


if __name__ == "__main__":
    main()
