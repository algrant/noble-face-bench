#!/usr/bin/env bash
# Fetch Hill's noble polyhedra library (GPL-3.0) at the commit this project was built against.
set -euo pipefail
cd "$(dirname "$0")/.."
REPO=https://github.com/Plasmath/noble-tools-revised
COMMIT=a801da7582fa927ba07e0af74d7c9c39445b7264
DEST=third_party/noble-tools-revised
if [ -d "$DEST/library" ]; then echo "geometry already present in $DEST"; exit 0; fi
mkdir -p third_party
git clone --quiet "$REPO" "$DEST"
git -C "$DEST" checkout --quiet "$COMMIT"
echo "fetched $REPO@${COMMIT:0:7} into $DEST"
