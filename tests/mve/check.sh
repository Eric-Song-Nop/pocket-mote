#!/usr/bin/env bash
# Build the same rasterizer twice and compare every output pixel under QEMU.
set -eu
cd "$(dirname "$0")/../.."
out=".pocket-build/validation/mve/$(date +%Y%m%d-%H%M%S)-$$"
bun run bake examples/scene.ts "$out" --demo --native
flags=(-mcpu=cortex-m55 -mthumb -mfloat-abi=hard -O3 -fno-math-errno -fno-trapping-math
  -std=c11 -DMOTE_HOST -DMOTE_DEMO -ffunction-sections -fdata-sections -I runtime -I "$out")
arm-none-eabi-gcc "${flags[@]}" -DMOTE_USE_MVE -Draster_draw=simd_draw \
  -c runtime/raster.c -o "$out/simd.o"
arm-none-eabi-gcc "${flags[@]}" -nostartfiles --specs=nosys.specs -Wl,--gc-sections \
  -T tests/mve/test.ld tests/mve/run.c runtime/{scene,actors,raster}.c "$out/simd.o" -lm -o "$out/run.elf"
qemu-system-arm -M mps3-an547 -nographic -monitor none -serial null \
  -semihosting-config enable=on,target=native -kernel "$out/run.elf"
