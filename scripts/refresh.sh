#!/usr/bin/env bash
# Find new IDA sheets and county audits on the county website, then rebuild site/data.

set -euo pipefail
cd "$(dirname "$0")/.."

# IDA monthly financials. A sheet that doesn't reconcile stops the job.
python3 -I scripts/find_new_docs.py
python3 -I scripts/parse_ledgers.py
python3 -I scripts/build_data.py

# County audits, about once a year. A new audit that doesn't pass its checks is held back,
# and the budget and SPLOST pages stay as they were.
status=0
python3 -I scripts/find_new_audits.py || status=$?
if [ "$status" -eq 0 ]; then
  if ! { python3 -I scripts/parse_splost.py && python3 -I scripts/parse_budget.py && python3 -I scripts/parse_federal.py \
         && python3 -I scripts/build_splost.py && python3 -I scripts/build_budget.py; }; then
    echo "A new audit did not pass its checks. Holding it back; the budget and SPLOST pages are unchanged."
    git checkout -- data/audits.csv data/splost_rows.csv data/budget_rows.csv data/federal_rows.csv site/data/splost site/data/budget site/data/audits.csv
    git clean -fq raw/audits
  fi
elif [ "$status" -ne 3 ]; then
  echo "Could not check the county audit archive; the budget and SPLOST pages are unchanged."
fi
