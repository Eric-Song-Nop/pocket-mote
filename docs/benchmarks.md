# SF32LB57 comparison firmware

The measurements below come from the **MosaicoX prototype before extraction into Mote**.
The tables identify those builds. The new demo includes the application scene in addition
to the original five models. Run the [probe](../tools/probe.py) to measure a new build.

The SF32LB57 drives the 480×480 CO5300 from RT-Thread. **The host uses
Three.js to build the meshes and sample the bone tracks. The HCPU skins the
vertices on every frame.** The full build includes two QuickJS-NG paths for
the rigid models. C owns lighting, visibility and presentation in all modes.

The demo starts with the application scene. Tap to cycle through the fox,
the orca reef, the 1,536-face trefoil, the heart and the 384-face trefoil.
Drag to orbit. KEY1 pauses or resumes the application, fox and orca scenes. On the rigid
models KEY1 cycles through the modes below. The first rigid mode is
`matrix` in the full build and `native` in the build without QuickJS.

## Skeletal animation

| UART command | Motion | Loop | Bones in scene | Vertices | Triangles |
| --- | --- | ---: | ---: | ---: | ---: |
| `three fox` | Crouch, jump and landing with a four-joint tail, a trailing scarf and a butterfly | 2.8 s | 27 | 2,454 | 3,880 |
| `three orca` | Five spine joints drive the flukes, with flipper strokes, fish and swaying kelp | 3.2 s | 23 | 2,634 | 4,466 |

Counts include the scene root, props and companion animals. Triangles exclude
the repeated indices at poles. The UART counts **2,613 and 2,835 index cells**
in `mesh`, each with one or two triangles. The trees, mushrooms, coral and
rocks share the depth buffer with the animals. The sky, mountains and distant
water use a fixed RGB565 backdrop with run-length compression.

[Fox](../examples/fox.ts) and [orca](../examples/orca.ts) use [rig.ts](../examples/rig.ts) to build a Three.js
`SkinnedMesh`, `Skeleton` and `AnimationClip`. The fox uses two-link inverse
kinematics for the paws during authoring. [benchmarks.ts](../compiler/benchmarks.ts) samples local
bone transforms with `AnimationMixer` at **48 times per loop**. It emits
`actors.inc` under the build directory. Each vertex occupies 16 bytes,
including two bone indices and an 8-bit blend weight. Each joint stores
a parent index and bind pivot in 8 bytes. Each key stores a quaternion
and a translation in 14 bytes. The mesh, skeleton and tracks occupy
78,528 bytes for the fox scene and 80,464 for the reef. The backdrops add
49,756 and 136,728 bytes.

[actors.c](../runtime/actors.c) interpolates translations and uses shortest-arc
normalized linear interpolation for rotations. It composes the parent
transforms, applies inverse bind translations and blends positions and
normals. These rigs have parallel bind axes, unit scale and at most two
influences per vertex. They use a custom geometry builder. For embedded
glTF rigs, use the [GLB importer](../README.md#import-an-animated-glb)
within Mote's transform budget. Shaders and morph animation remain unsupported.

[raster.c](../runtime/raster.c) computes a horizontal gradient for depth and each
color channel per triangle in a strip. The pixel loop uses fixed-point
additions, a 16-bit depth test and RGB565 output. EPIC copies each completed
strip into the back buffer during playback. Both builds run this path in C.

| Scene | FPS | Skeleton, skinning and projection ms | Lighting ms | Draw ms | Mean front-facing triangles |
| --- | ---: | ---: | ---: | ---: | ---: |
| Fox | 19.16 | 2.743 | 1.830 | 47.113 | 2,002 |
| Orca | 19.89 | 3.063 | 1.865 | 44.900 | 2,334 |

`three skin` runs six warmup frames and 60 measured frames per scene.
The timing includes the last LCD transfer. Values are medians of three
runs on the full build at 240 MHz. The C skinning test compares every vertex
with Three.js at nine times, including fractional keys and the loop boundary,
with a limit of 0.001 mesh units. Checksummed board captures at fox keys
0 and 21 and orca keys 11 and 32 matched the host RGB565 frames at all
230,400 pixels per frame.

## Time a GLB on the host

The host test below runs the C renderer at 256×256 without the device SDK.
It compares the same simplified vertices and camera with and without a clip.
Load the model once so that motion-aware simplification stays identical.

```sh
export MOTE_GLB=/path/to/animated.glb
out=.pocket-build/glb-bench
mkdir -p "$out"
MOTE_GLB_ANIM=native bun -e '
  import { compileAsset } from "./compiler/scene.ts";
  import scene, { camera } from "./examples/glb.ts";
  await Bun.write(".pocket-build/glb-bench/moving.mote", compileAsset(scene, camera));
  scene.animations.length = 0;
  await Bun.write(".pocket-build/glb-bench/still.mote", compileAsset(scene, camera));
'
cc -std=c11 -O3 -DMOTE_LIBRARY -DMOTE_SIZE=256 -Iruntime tools/bench-asset.c \
  runtime/scene.c runtime/actors.c runtime/raster.c runtime/asset.c -lm -o "$out/bench"
"$out/bench" "$out/still.mote" "$out/moving.mote"
```

Each number is the median of 11 rounds of 192 frames after one warmup
round. `transform` measures palette interpolation, skinning and projection.
`total` times the complete `mote_draw` call including those steps, lighting,
BGR565 conversion and rasterization. Changing silhouettes and overdraw can
change total time even with identical vertex counts. Neither timing includes
JS scheduling or LCD transfer. Host timings cannot predict board FPS.

Each animated transform occupies 48 × 14 = 672 bytes in the asset, including
the identity slot. A static asset needs one key per transform. Vertex records
remain 16 bytes. At runtime, the transform cost depends on both the slot count
and how many vertices take the static, single-joint or two-joint path.

## CPU rendering with and without display transfers

`three soft` runs the **same CPU triangle renderer** with three output paths.
The clock is 240 MHz. The CPU uses its FPU and caches. Each path produces a
480×480 RGB565 frame in PSRAM2. Every 24-row strip holds 23,040 bytes.

- **`cpu-ram`** uses CPU loads and stores for all 20 strip copies. It waits
  for any preceding LCD transfer before warmup and submits no display jobs.
  The rate measures complete frames in RAM. EPIC and display DMA do no work
  for these frames.
- **`cpu-lcd`** adds the asynchronous LCD transfer to the CPU path. The
  next frame can overlap that transfer. Timing includes the final transfer.
- **`epic-lcd`** uses EPIC to copy strips and the LCD controller to present
  the frame. Geometry, lighting, color interpolation and depth tests run
  on the CPU in all three cases.

| Mesh | CPU to RAM FPS | CPU with LCD FPS | EPIC copy with LCD FPS |
| --- | ---: | ---: | ---: |
| Fox | 16.02 | 15.65 | 19.25 |
| Orca | 16.46 | 16.06 | 19.97 |
| Trefoil, 384 quads | 34.34 | 32.72 | 49.96 |
| Trefoil, 1,536 quads | 26.22 | 25.35 | 36.34 |

The table uses the median of three runs with six warmup frames and 60
measured frames per cell. The probe compares the final frame hash across
all three paths and runs for each mesh. Hashing runs outside the timed
loop. `copy_us` measures the CPU copy plus a write barrier inside `draw_us`.
`epic_wait_us` measures CPU stalls waiting for EPIC, excluding the time
EPIC works in parallel with rasterization. On the fox and orca scenes,
the CPU took 11.38 and 11.39 ms to copy 460,800 bytes per offscreen frame.
With LCD transfers active the same copies took 12.25 and 12.33 ms.

## Rigid models

| UART mode | Work per frame | Pixel generation |
| --- | --- | --- |
| `native` | C constructs the rotation and projects the vertices | EPIC maps quads |
| `cpu` | Same C transform | HCPU rasterizes triangles with 16-bit depth, EPIC copies strips |
| `matrix` | Three.js updates `Object3D.matrixWorld` and writes 16 floats, C projects the vertices | EPIC maps quads |
| `vertices` | Three.js updates the object and transforms positions and normals with a reused `Vector3`, JS projects the vertices | EPIC maps quads |

### Measurements

SF32LB57E at 240 MHz, RGB565, full-screen DMA, two framebuffers, SDK 2.5.0
`c236c76d`, Arm GCC 14.2.1, Bun 1.4.2, Three.js 0.185.1 and QuickJS-NG
0.14.0. Each cell is the median of three runs of the full build. FPS uses
the wall time from the start of the first frame through the last LCD transfer.
The table rounds `frames * 1000 / ms`. The UART's `fps` field truncates to tenths.

| Mode | 384 quads FPS | 1,536 quads FPS | Transform ms at 1,536 | Draw ms at 1,536 | EPIC wait within draw ms |
| --- | ---: | ---: | ---: | ---: | ---: |
| `native` | 59.1 | 44.5 | 0.785 | 19.322 | 15.648 |
| `cpu` | 48.7 | 36.0 | 0.787 | 25.846 | 0.113 |
| `matrix` | 59.1 | 41.4 | 1.231 | 19.074 | 15.395 |
| `vertices` | 12.4 | 3.3 | 281.862 | 17.147 | 13.478 |

**One Three.js transform per object added 0.446 ms** to the transform stage
for the dense knot. Use `matrix` for script control of a rigid object. For
fixed application logic, `native` removes the interpreter and its heap.
The `vertices` result measures this QuickJS loop over packed data. It includes
one JS call per frame and no per-vertex calls across the C boundary.

**The HCPU sorts quads by mean reciprocal depth** in 512 buckets. It builds a
2×2 ARGB patch from the four lit corners of each visible face, then sets the
inverse projective map for EPIC. Adjacent patches overlap by half a pixel to
cover seams. Faces that cross or fold can occlude each other in the wrong
order. Use `cpu` when per-pixel visibility matters. It splits the same quads
along Three's diagonal, interpolates color across each triangle and reuses
one 24-row depth buffer and two color strips in SRAM. The two paths differ
in coverage and interpolation.

For the fixed dense pose, `matrix` and `vertices` each changed 3 of 230,400
RGB565 pixels against `native`, with identical foreground coverage. The CPU
path changed 43,601 pixels, including 937 where coverage differed. The
captures come from the completed framebuffer before panel rotation. They
do not measure panel scanout or touch latency.

The original `three skin` and `three bench` results used the full build
in this table. The table includes the size of its C-only counterpart.

| Build | main.bin bytes | Linked SRAM bytes | JS heap reservation | main.bin SHA-256 prefix |
| --- | ---: | ---: | ---: | --- |
| Full | 1,382,880 | 288,496 | 512 KiB in PSRAM1 | `a64a05a218f93f7d` |
| Host bake and C | 688,812 | 255,040 | 0 | `0497a84db0f2645c` |

The full build loaded 65,108 bytes of bytecode. JS startup took 52 ms and
the heap peaked at 317,056 bytes. Both builds use 921,600 bytes in PSRAM2 for
the framebuffers. Linked SRAM excludes RT-Thread heap allocations such as
the 96 KiB main stack. The build without QuickJS passed cross-compilation.

The copy comparison ran on full build `704abee323165dfa` (SHA-256 prefix),
1,384,240 bytes of application flash and 288,608 bytes of linked SRAM.
The matching build without QuickJS (`f73f1ff84b6a39ff`) cross-compiled to
688,812 bytes and 255,144 bytes of linked SRAM.

## Build and run

Activate the SiFli SDK environment and use a C compiler on the host.
Run these commands from the repository root.

```sh
bun install --frozen-lockfile
bun run test
bun run firmware --demo
board=sf32lb57ey_mosaicox_n16r8-qspi
build="$PWD/ports/sifli/project/build_${board}_hcpu"
```

Use `bun run firmware --demo --native` for the comparison build without
QuickJS. The configurations share an output directory. A full build fetches
QuickJS-NG at `3c051980ab7e783dfbfb1c70c014ce5e05ecf24c` into
`.pocket-build/quickjs/`. Set `MOTE_QUICKJS_SOURCE` to an existing clean Git
checkout at that revision for offline use.

The board package targets MosaicoX N16R8 QSPI with TCA9555 power control,
CO5300 and CST9220. Check the [board wiring](https://github.com/weixuna/sf-mosaico)
and the [partition table](https://github.com/pocket-nexus/pocket-targets/blob/main/targets/sifli-sf32lb57-mosaicox/boards/sf32lb57ey_mosaicox_n16r8-qspi/ptab.json)
before flashing. Set `port` to the board's UART. This replaces the HCPU
application and flash table on a board with the matching bootloader.
For a blank board, include `"$build/bootloader/bootloader.bin"@0x14010000`.

```sh
sftool -p "$port" -c SF32LB57 -m nor write_flash --verify \
  "$build/main.bin"@0x14020000 "$build/ftab/ftab.bin"@0x14000000
```

Wait for `[three] ready` and release the serial port before running the probe.
The SDK Python environment supplies pyserial. Omit `matrix vertices` for the
build without QuickJS. Use a fresh output directory per run.

```sh
out="$PWD/.pocket-build/validation/mote/$(date +%Y%m%d-%H%M%S)"
python tools/probe.py --runs 3 "$port" "$out" soft
python tools/probe.py --runs 3 "$port" "$out" skin fox:0 fox:21 orca:11 orca:32
python tools/probe.py --runs 3 "$port" "$out" bench native matrix vertices cpu heart
```

Use `three app` to return to the selected scene. Use `three snap app 0` for the first pose.
The probe saves one log per run and writes medians to `soft.csv`,
`skin.csv` and `medians.csv`. It verifies a checksum over every RGB565 word before writing
PNGs. `three snap fox 21` and `three snap orca 11` select a pose by key
from 0 to 47.
At 1,000,000 baud, `three matrix` selects a live mode and `three snap native`
dumps a fixed pose. `three bench` replays six warmup frames, drains the LCD
and measures the same 60 poses per mode and mesh. `prim` counts submitted
quads or front-facing CPU triangles per frame. DWT timings report mean
microseconds. `submit` includes the wait for the previous DMA and the new
submission. `worst` is the longest frame through submission. The next frame
overlaps the transfer. The probe captures images outside the timing window.

## Host preview

Use the C runtime on a little-endian host with Bun, a C compiler and FFmpeg.

```sh
bun run preview --fox --gif
bun run preview --orca --gif
```

The command leaves the `show` executable beside the GIF. Run `./show fox 48`
from that directory to emit the 48 key poses to stdout. Each raw RGB565
frame occupies **460,800 bytes**. Compare this data with UART readback
before GIF palette quantization.

## Rigid mesh format

[`bake.ts`](../compiler/bake.ts) accepts the regular closed grids generated by
`TorusKnotGeometry` and `TubeGeometry`. It checks the two-triangle index
pattern, welds both periodic seams and normalizes the mesh into a unit
sphere. The generated C arrays contain one **12-byte vertex** (three signed
16-bit positions, three signed 8-bit normals and three sRGB bytes) and one
**8-byte quad** (four unsigned 16-bit indices) per grid cell. The three meshes
occupy 7,680, 30,720 and 15,360 bytes. One mesh resides in SRAM at a time.

This converter assumes a closed tube, a continuous color gradient, rigid
rotation and a camera outside the sphere. It does not translate arbitrary
triangle soups, materials, glTF animations or WebGL shaders. The host tests
check seam closure, winding, and agreement with the board C transform to
0.001 pixel for positions and 0.000001 for matrix entries, normals and depth.

The [third-party notices](../THIRD_PARTY_NOTICES.txt) cover the Three.js code and
QuickJS-NG interpreter in the full firmware.
