#!/usr/bin/env bash
# Pull the shared 8x8_ui core from the 8x8_esp32 monorepo into this module's vendor/8x8-ui.
#
# The UI's single source of truth is 8x8_esp32/8x8_ui. This module carries a committed plain-file
# copy (so the mirror gets it with a plain `git pull`). Run this after the UI changes upstream, then
# commit the result here.
#
# Usage:
#   ./update-8x8-ui.sh [SOURCE_8x8_UI_DIR]
# SOURCE defaults to a sibling checkout: ../../../8x8_esp32/8x8_ui (i.e. 8x8_esp32 next to
# MM-SmartScreen). Pass the path to your 8x8_esp32/8x8_ui if it lives elsewhere.
set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
DEST="$HERE/vendor/8x8-ui"
SRC_RAW="${1:-$HERE/../../../8x8_esp32/8x8_ui}"

if ! command -v rsync >/dev/null 2>&1; then
  echo "error: rsync not found on PATH" >&2
  exit 1
fi
if [ ! -d "$SRC_RAW" ] || [ ! -f "$SRC_RAW/src/app.js" ]; then
  echo "error: 8x8_ui source not found at: $SRC_RAW" >&2
  echo "       pass the path to 8x8_esp32/8x8_ui as the first argument." >&2
  exit 1
fi
SRC="$(cd "$SRC_RAW" && pwd)"
mkdir -p "$DEST"

# Only the runtime subset MMM-8x8.js loads. styles/material-symbols.css references ../assets/fonts,
# so assets/ must ship with styles/. Per-dir --delete prunes files removed upstream.
for d in src styles assets; do
  echo "updating $d/ from $SRC/$d/"
  rsync -a --delete "$SRC/$d/" "$DEST/$d/"
done

echo
echo "Done. Shared UI updated from: $SRC"
echo "Next: commit it here so the mirror gets it:"
echo "  cd \"$(cd "$HERE/../.." && pwd)\" && git add modules/MMM-8x8/vendor/8x8-ui && git commit -m 'MMM-8x8: update shared 8x8_ui'"
