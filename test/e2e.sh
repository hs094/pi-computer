#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
BROWSE_BIN="${PI_COMPUTER_BROWSE_BIN:-$HOME/.local/bin/browse}"
command -v pi >/dev/null || { echo 'Pi CLI is required for the e2e test' >&2; exit 1; }
[ -x "$BROWSE_BIN" ] || { echo "Browse is not executable: $BROWSE_BIN" >&2; exit 1; }
PI_COMPUTER_BROWSE_BIN="$BROWSE_BIN" pi --no-session -e ./src/index.ts --print '/computer status'
PI_COMPUTER_BROWSE_BIN="$BROWSE_BIN" node test/browse-e2e.mjs
