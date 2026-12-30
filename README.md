# Mote

**Mote compiles Three.js scenes for microcontrollers.** The host samples
animation tracks and packs geometry. The C renderer interpolates transforms,
skins vertices, shades triangles and writes a texture or framebuffer.

The SF32LB57 MosaicoX N16R8 QSPI port drives a CO5300 panel and CST9220 touch
input. **PocketJS embeds a scene as a texture inside a TSX page.** Its host
links the renderer and loads scene bytes from the application pack. The
standalone player links scene arrays and owns the 480×480 framebuffer.

## Preview a scene

Use Bun, a C11 compiler (`cc`) and FFmpeg. The host preview runs the same
transform, lighting and raster code as the board. It replaces the EPIC transfer
with a memory copy. Each invocation prints the path of the PNG or looping GIF.

```sh
bun install --frozen-lockfile
bun run preview examples/scene.ts
bun run preview examples/swim.ts --gif
```

[The planet](examples/scene.ts) uses nested groups, a rotating sphere,
vertex colors and a moon. [The reef](examples/swim.ts) uses a Three.js
`SkinnedMesh` with 2,634 vertices and a 3.2-second animation clip.

## Preview a small-screen figure

Run [preview_gallery](tools/preview_gallery) from a local shell. The C renderer
builds on first use. Only GIF export needs FFmpeg. No server or API key is
needed for local inputs.

```sh
bun run preview_gallery examples/pocketjs/sea-duo/crabLive.mote --out .pocket-build/crab --gif
tools/preview_gallery model.glb --out .pocket-build/still
tools/preview_gallery model.glb --rig rig.js --out .pocket-build/live
```

Each run writes a binary scene, an eight-panel PNG and a JSON report with
the geometry budget, pose checks and motion measurements. Static panels
show camera angles. Animated panels sample one loop at a fixed angle.
Use a trusted TypeScript scene to select a native GLB clip. Custom rigs run
in a separate QuickJS VM. See the [Mote Gallery skill](.pi/skills/mote-gallery/SKILL.md)
and the [crab and jellyfish experiment](examples/pocketjs/sea-duo/README.md).

## Import an animated GLB

```sh
export MOTE_GLB=/path/to/character.glb
bun run preview examples/glb.ts --gif
MOTE_GLB_CLIP=Walk bun run bake examples/glb.ts --binary
```

The [viewer](examples/glb.ts) plays the first native clip by default. Set
`MOTE_GLB_CLIP` to an exact name or a zero-based index to bake a different
loop. A rig without a clip keeps its initial pose. An unrigged, static model
uses the four-bone bounce. Set `MOTE_GLB_ANIM=native` to require an embedded
clip, or use `static`, `turntable` or `bounce` to override playback.
The Sugarat example uses this same viewer when building its
PocketJS pack.

In your own scene, add the returned mesh and select its clip explicitly.

```ts
import { loadGlb } from "./compiler/gltf.ts";
const { mesh, clip, stats } = await loadGlb("character.glb", { clip: 0 });
scene.add(mesh);
if (clip) scene.animations.push(clip);
console.log(stats.clips, stats.joints, stats.reducedWeights);
```

Omit the selector for automatic selection or pass `clip: false` to keep the
rig for your own tracks. Only the selected clip is loaded. The importer
retains parent motion, inverse bind matrices, rigid attachments and multiple
skins. It supports translation and quaternion rotation with `LINEAR`, `STEP`
and `CUBICSPLINE` interpolation. Mote samples 48 poses per loop, so a step can
blend over one sample interval and the last pose blends back to the first.
Use in-place loops to avoid a jump when root motion wraps.

Use embedded, uncompressed glTF 2.0 triangle meshes with PNG/JPEG base
colors. The host bakes textures into vertex colors, interpolates weights at
new vertices and keeps the strongest two distinct influences per vertex,
renormalized. Check elbows and fingers in the preview if `reducedWeights`
is high. Sparse accessors, animated scale and morph animation are unsupported.

Unweighted joints still move their descendants but consume no device slot.
Identical sampled transforms share a slot. If a rig exceeds the 32-slot
limit including identity, try `MOTE_GLB_JOINTS=31` or `jointBudget: 31`.
This **lossy, opt-in** step transfers the least total vertex weight to
weighted ancestors within the same skin. Independent roots cannot be merged.
See [host timing instructions](docs/benchmarks.md#time-a-glb-on-the-host)
for measuring an animation against its rest pose.

## Write a scene

Save this as `cube.ts` in the repository root and run `bun run preview cube.ts --gif`.

```ts
import * as THREE from "three";

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x0b1224);

const camera = new THREE.PerspectiveCamera(40, 1, 0.5, 12);
camera.position.set(0, 1.4, 4);
camera.lookAt(0, 0, 0);

const cube = new THREE.Mesh(
  new THREE.BoxGeometry(1.5, 1.5, 1.5),
  new THREE.MeshStandardMaterial({ color: 0x34dbb6 }),
);
cube.name = "cube";
const light = new THREE.DirectionalLight(0xffffff, 3);
light.position.set(3, 5, 4);
scene.add(camera, cube, light, new THREE.AmbientLight(0xffffff, 0.8));
scene.animations.push(new THREE.AnimationClip("spin", 3, [
  new THREE.NumberKeyframeTrack("cube.rotation[y]", [0, 3], [0, Math.PI * 2]),
]));

export default scene;
```

Export a scene as `default` or `scene`. Add one perspective camera to it or
export `camera` separately. Export `clip` to select an animation. With no
explicit clip, the compiler uses the single entry in `scene.animations` or a
static pose. Scene modules execute on the build host.

## Binary scenes for PocketJS

```sh
bun run bake examples/swim.ts --binary
```

This writes `.pocket-build/bake/scene.mote`. The PocketJS build invokes
[bakeMoteScenes](pocketjs/baker.ts) through PocketJS's `.pak` asset hook,
compiling each Three.js scene with [compileAsset(scene, camera?, clip?)](compiler/scene.ts)
and packing its `Uint8Array` under `mote:<name>`.
[PocketJS examples](examples/pocketjs/README.md) build firmware for the
[SF32LB57 MosaicoX](examples/pocketjs/sf32lb57.config.ts) and the
[ESP32-S3 StopWatch](examples/pocketjs/stopwatch.config.ts) (plus the
4-in-1 [Mote Dial](examples/pocketjs/stopwatch-dial.config.ts) suite)
by composing board targets from `@pocketjs/targets` with Mote's native
renderer module (`examples/pocketjs/native/mote.ts`). The scene, camera
and clip use Three.js on the build host. The TSX page controls playback,
seeking and view angles on the device through [`pocketjs/index.ts`](pocketjs/index.ts).

**The v1 binary is little-endian.** A 128-byte header stores the magic
`MOTE`, version, header and file sizes, vertex, cell, transform and key counts,
loop duration in seconds, RGB565 background, flags and 25 floats for the
camera and lights. The remaining arrays hold 16-byte vertices, 8-byte
index cells and 14-byte transform keys in frame order. Each key contains a
quaternion and translation that map the rest pose into world space.
[The reader](runtime/asset.c) checks lengths, limits, indices and transforms
before borrowing the arrays. Keep the input buffer aligned to four bytes and
alive for the lifetime of its `mote_asset`. Serialize calls to `mote_draw`,
which share raster scratch storage.

For the standalone player, `bun run bake cube.ts` writes
`.pocket-build/bake/actors.inc`. [compileScene](compiler/scene.ts) returns the
C declarations for that build.

## Build for the SF32LB57

Install the SiFli SDK and source its environment in the same shell. The build
was tested with SDK 2.5.0 at `c236c76d`, Arm GCC 14.2.1 and Bun 1.4.2.

```sh
source /path/to/SiFli-SDK/export.sh
bun run firmware examples/swim.ts
```

The program image is
`ports/sifli/project/build_sf32lb57ey_mosaicox_n16r8-qspi_hcpu/main.bin`.
**The build command leaves the board unchanged.** Check the hardware and
flash layout in the [board instructions](docs/benchmarks.md#build-and-run).
Drag to orbit the scene, tap to reset the view and animation, and press KEY1
to pause or resume.

| Command | Firmware contents |
| --- | --- |
| `bun run firmware` | Planet scene and native player |
| `bun run firmware cube.ts` | Your scene and native player |
| `bun run firmware --demo --native` | Selected scene, fox, orca, three rigid meshes and C benchmarks |
| `bun run firmware --demo` | Demo plus QuickJS-NG and the Three.js matrix and vertex benchmarks |

All configurations write to the same board build directory. The
[benchmark notes](docs/benchmarks.md) cover the original measurements,
the EPIC quad path, serial commands and flash procedure.

## Supported Three.js features

| Input | Device representation |
| --- | --- |
| `Scene`, `Group`, `Object3D`, `Mesh`, `SkinnedMesh` | Static world transforms folded into positions and normals. Nodes with equal motion share a transform. |
| Indexed and non-indexed `BufferGeometry` | Triangles with optional RGB vertex colors, normals, groups and draw ranges. Missing normals are computed on the host. |
| `MeshBasicMaterial` | Unlit color |
| `MeshLambertMaterial`, `MeshStandardMaterial` | Diffuse vertex lighting with ambient lights and one directional light. The player omits PBR, shadows and specular terms. |
| `PerspectiveCamera`, `Color` background | Fixed centered projection and RGB565 background. Triangles crossing the near or far plane are discarded. |
| `AnimationClip`, `Skeleton` | One loop with **48 keys**. Position, Euler and quaternion tracks drive rigid transforms. The player blends up to **two influences per vertex**. |

The renderer accepts opaque solid materials. Textures, custom shaders,
transparency, instancing, morph targets, animated scale, camera motion and
per-frame application JavaScript are outside this compiler's scope.

The port reserves **2,816 vertices, 3,072 index cells and 32 transforms**
including the identity slot. A cell holds a triangle or a matching pair.
Positions and transform translations use signed 16-bit units of 1/4096.
Keep magnitudes below 8 scene units. Each skinned vertex costs 16 bytes,
each cell 8 bytes, and each transform 14 bytes per key. The standalone C
arrays include 8 bytes of bind data per transform.
The [C runtime](runtime/actors.c) interpolates the last key back to the first.

## Tests

```sh
bun run typecheck
bun run test
```

The tests compare projected positions with Three.js, verify two-weight
skinning and animation loops, and run the C rasterizer on the host. The
binary reader test compares four orca frames against the linked C arrays
and rejects truncated data and an index outside the vertex array.
With `arm-none-eabi-gcc` and `qemu-system-arm` on PATH,
`bash tests/mve/check.sh` compares scalar and Helium RGB565 output for
60 frames of each scene on an emulated Cortex-M55. The SF32LB57 uses the
scalar loop. The emulation checks pixel equality and provides no board timing.

See [LICENSE](LICENSE) and [third-party notices](THIRD_PARTY_NOTICES.txt).
