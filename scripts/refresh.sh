#!/usr/bin/env bash
# Find new IDA monthly financials on the county website, then rebuild site/data.

set -euo pipefail
cd "$(dirname "$0")/.."

python3 -I scripts/find_new_docs.py
python3 -I scripts/parse_ledgers.py
python3 -I scripts/build_data.py
