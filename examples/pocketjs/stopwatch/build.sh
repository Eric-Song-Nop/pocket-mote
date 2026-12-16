#!/usr/bin/env bash
set -euo pipefail
: "${IDF_PATH:?Source the ESP-IDF export.sh before building}"
if [[ -n "${M5STACK_ROOT:-}" ]]; then
  M5STACK_ROOT="$(cd "$M5STACK_ROOT" && pwd)"
fi
app="${1:-}"
source "$(dirname "$0")/../bundle.sh" stopwatch "$app"
export M5STACK_ROOT="${M5STACK_ROOT:-$POCKET_MOTE_ROOT/../m5stack-firmware}"
test -f "$M5STACK_ROOT/platforms/esp-idf/m5_bsp_stopwatch/CMakeLists.txt"
cd "$project"
idf.py -B "$out/idf" -D SDKCONFIG="$out/sdkconfig" -D POCKET_GENERATED="$out" build
