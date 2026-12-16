#!/usr/bin/env bash
# Source this script from either firmware build, or run it to check the TSX bundle alone.
set -eo pipefail
case "${1:-}" in
  sf32lb57|stopwatch) board="$1" ;;
  *) echo "Usage: bash examples/pocketjs/bundle.sh sf32lb57|stopwatch [app]" >&2; exit 2 ;;
esac
app="${2:-}"
example="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
POCKET_MOTE_ROOT="$(cd "$example/../.." && pwd)"
POCKETJS_ROOT="$(cd "${POCKETJS_ROOT:-$POCKET_MOTE_ROOT/../pocketjs}" && pwd)"
export POCKET_MOTE_ROOT POCKETJS_ROOT
project="$example/$board"
if [[ -z "$app" || "$app" == "ocean" || "$app" == "ocean-atlas" ]]; then
  cfg="$example/$board.config.ts"
  out="$POCKET_MOTE_ROOT/.pocket-build/pocketjs/$board"
else
  cfg="$example/$board-$app.config.ts"
  if [[ ! -f "$cfg" ]]; then
    echo "Unknown app '$app' for $board (missing $cfg)" >&2
    exit 2
  fi
  out="$POCKET_MOTE_ROOT/.pocket-build/pocketjs/$board-$app"
fi
export POCKET_PROFILE_EXPORT_DIR="$out/profile"
export POCKET_BUNDLE="$out/app.pkb"
export POCKETJS_MINIFY=1
cd "$POCKETJS_ROOT"
bun tools/pocket.ts host export --config "$cfg" --out "$POCKET_PROFILE_EXPORT_DIR"
bun tools/pocket.ts compile --config "$cfg" --project-root "$POCKET_MOTE_ROOT" \
  --outdir "$out" --output "$POCKET_BUNDLE"
