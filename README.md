# Mote

**Mote compiles Three.js scenes into a C player for microcontrollers.** Write a
scene with `three` on the host. The compiler samples animation tracks and packs
geometry into flash. The device interpolates transforms, skins vertices, shades
triangles and draws into a 480×480 RGB565 framebuffer.

The first port targets the **SF32LB57 MosaicoX N16R8 QSPI** with a CO5300
display and CST9220 touch input. The default player uses C and EPIC strip
copies. A PocketJS checkout, JavaScript VM and WebGL context are unnecessary
for that build.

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

`bun run bake cube.ts` writes `.pocket-build/bake/actors.inc`. For an existing
build pipeline, [compileScene(scene, camera?, clip?)](compiler/scene.ts)
returns those C declarations as a string. Both entry points take standard
Three.js objects.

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
each cell 8 bytes, and each transform 14 bytes per key plus 8 bytes of bind data.
The [C runtime](runtime/actors.c) interpolates the last key back to the first.

## Tests

```sh
bun run typecheck
bun run test
```

The tests compare projected positions with Three.js, verify two-weight
skinning and animation loops, and run the C rasterizer on the host.
With `arm-none-eabi-gcc` and `qemu-system-arm` on PATH,
`bash tests/mve/check.sh` compares scalar and Helium RGB565 output for
60 frames of each scene on an emulated Cortex-M55. The SF32LB57 uses the
scalar loop. The emulation checks pixel equality and provides no board timing.

See [LICENSE](LICENSE) and [third-party notices](THIRD_PARTY_NOTICES.txt).
