#!/usr/bin/env bash
# One-time setup: geometry, Python environment, viewer data.
set -euo pipefail
cd "$(dirname "$0")/.."
bash tools/fetch_geometry.sh
if [ ! -x .venv/bin/python ]; then
  if command -v uv >/dev/null; then uv venv -q .venv; else python3 -m venv .venv; fi
fi
if command -v uv >/dev/null; then uv pip install -q --python .venv/bin/python -r requirements.txt
else .venv/bin/pip install -q -r requirements.txt; fi
.venv/bin/python tools/build_data.py
