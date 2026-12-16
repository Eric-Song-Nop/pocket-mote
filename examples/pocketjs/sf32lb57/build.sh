#!/usr/bin/env bash
set -eo pipefail
: "${SIFLI_SDK:?Source the SiFli SDK export.sh before building}"
source "$(dirname "$0")/../bundle.sh" sf32lb57
export SIFLI_SDK_BOARD_SEARCH_PATH="$POCKET_MOTE_ROOT/ports/sifli/boards"
POCKETJS_QUICKJS_SOURCE="$(bun -e '
  import { ensureQuickJsSource } from "./tools/quickjs-bytecode.ts";
  import { ESP_IDF_QUICKJS_NG_0_14_0 } from "./contracts/spec/quickjs-bytecode.ts";
  process.stdout.write(ensureQuickJsSource(ESP_IDF_QUICKJS_NG_0_14_0).directory)
')"
export POCKETJS_QUICKJS_SOURCE
test -f "$POCKETJS_QUICKJS_SOURCE/quickjs.h"
target=thumbv8m.main-none-eabihf
CARGO_TARGET_DIR="$out/cargo" CARGO_PROFILE_RELEASE_PANIC=abort cargo build --release --locked \
  --no-default-features --target "$target" --manifest-path programs/sifli/archive/Cargo.toml
export POCKET_RUNTIME_ARCHIVE="$out/cargo/$target/release/libpocket_sifli_runtime.a"
cd "$project/project"
scons --board=sf32lb57ey_mosaicox_n16r8-qspi -j8 "$@"
