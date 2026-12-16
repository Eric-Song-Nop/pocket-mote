# Three.js scenes in PocketJS on SF32LB57

**Ocean Atlas runs a Solid TSX page, one QuickJS-NG guest and one display loop.**
The build host evaluates a Three.js module. The compiler writes a binary scene
to the application pack. Mote reads the scene on the device, interpolates
its skeleton and renders a **256×256 texture**. PocketJS handles layout,
clipping, touch, overlays and the **480×480 display**.

The [shared page](../app/OceanAtlas.tsx) uses a 352×264 viewport. A 352×352 canvas
offset by −55 pixels samples source rows [40, 232). **EPIC scales the
RGB565 image when the crop lands on integer texel edges.** Fractional
edges take the CPU path. The scene renderer handles 3D on the CPU.
The current Mote limits are 2,816 vertices, 3,072 index cells, 32 transforms,
two bone influences per vertex and one 48-key animation. The orca scene
has 2,634 vertices, 2,835 cells, 23 transforms and a 3.2 s loop.
Its binary asset occupies **80,408 bytes**.

## Build

Follow the [PocketJS setup](../README.md#build-the-application-packages).
The MosaicoX N16R8 QSPI board package lives in this checkout. The tested toolchain was
Bun 1.4.2, SiFli SDK 2.5.0 (`c236c76d`) and Arm GCC 14.2.1.

From the Mote repository root, run

```sh
export POCKETJS_ROOT=/path/to/pocketjs
rustup target add thumbv8m.main-none-eabihf
source /path/to/SiFli-SDK/export.sh
bash examples/pocketjs/sf32lb57/build.sh
```

The build outputs `.pocket-build/pocketjs/sf32lb57/app.pkb` and embeds it in
`project/build_sf32lb57ey_mosaicox_n16r8-qspi_hcpu/main.bin` under this
directory. **The build leaves the board unchanged.** The following command
overwrites the application and flash table on a board with the matching
bootloader and NOR layout. Set `PORT` to that board's console.

```sh
image=examples/pocketjs/sf32lb57/project/build_sf32lb57ey_mosaicox_n16r8-qspi_hcpu
sftool -c SF32LB57 -p "$PORT" -b 1000000 -m nor write_flash --verify \
  "$image/main.bin"@0x14020000 "$image/ftab/ftab.bin"@0x14000000
```

Drag on the reef to orbit. Tap it to reset the angle and time. Tap the
button or press KEY1 to pause and resume.

For a different SiFli host, enable `POCKETJS_MOTE` with the QuickJS-NG
guest. Set `POCKETJS_EPIC_BGR565` for the SF32LB57 texture conversion path.
Declare `ui.mote` in the host capabilities and app features.
[The program](src/main.c) calls `pocket_mote_create` before boot. It calls
`pocket_mote_draw` after `pocket_runtime_boot_deferred` and each
`pocket_runtime_advance`, before `pocket_runtime_present`. A port that
tears down the guest destroys the runtime, the bridge, then the guest.
The bridge uses the QuickJS context opaque slot.

## Verify on the board

With playback active, run

```sh
python examples/pocketjs/sf32lb57/verify.py "$PORT" --runs 5
```

Each run waits for the last transfer before starting, performs 90 updates
and waits for the last LCD completion before stopping. FPS is completed
LCD transfers divided by elapsed time. DWT counters measure the guest
update, 3D rendering, texture upload and presentation calls. The LCD
transfer overlaps other work. The probe saves logs and a checksummed
RGB565 readback as PNG under `.pocket-build/validation/mote-board/`.
Frame capture suspends the render loop and runs outside the benchmark.

The RT-Thread console accepts `mote bench`, `mote status` and `mote snap`.
`mote tap` sends a contact at the playback button. `mote drag` and
`mote reset` send contacts inside the scene. With playback paused, two
resets around a drag should produce the same frame hash, and a benchmark
with no input should report zero draws and zero LCD transfers.
