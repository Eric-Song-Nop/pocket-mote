# Meshy gallery on Sugarat

The gallery cycles through the hermit crab, teapot and submarine every 12 seconds.
Tap anywhere to advance, drag to rotate the camera, or tilt the badge to adjust the
view. The hardware button pauses or resumes both the motion and automatic switching.
The scene uses one 256×256 canvas on the 360×360 circular display.

The three files in [models](models/) are unchanged, textured Meshy GLBs
without embedded skins or clips. Pi read the [purple mushroom](../../glb.ts)
example and wrote the following four TypeScript files. They run on the build
host. The ESP32-S3 interpolates the resulting 48 keys per loop and skins
each vertex with at most two influences.

- [studio.ts](studio.ts) loads the mesh, establishes the bind pose, normalizes
  the strongest weights and creates position and quaternion tracks.
- [crab.ts](crab.ts) alternates the claws and steps while the cottage and
  chimney follow with a delay.
- [teapot.ts](teapot.ts) tips toward the spout, with separate motion for the
  lid, handle and spout.
- [submarine.ts](submarine.ts) animates the periscope, skids and tail. The tail
  shares geometry with the hull, so it swings through a limited arc.

The rigging functions assume the proportions and axes of these three centered
meshes. Retune the pivots and weights for other models. Rebuilding this gallery
requires no Meshy or DeepSeek credentials.

## Sugarat run, 2026-12-30

| Hermit crab | Teapot | Submarine |
| --- | --- | --- |
| ![Crab carrying a cottage](captures/crab.png) | ![Purple teapot](captures/teapot.png) | ![Orange submarine](captures/submarine.png) |

These 256×256 readbacks passed whole-frame checksums. The measurement and
release builds used byte-identical scene payloads. Rates count 3D texture
updates on the ESP32-S3. The host tick was configured at 60 Hz.

| Piece | Bones | Duration | Mote bytes | Draw time | Updates/s | Prior rigid updates/s |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Hermit crab | 7 | 3.0 s | 70,664 | 29.91 ms | 18.34 | 18.33 |
| Teapot | 4 | 3.2 s | 68,720 | 27.67 ms | 20.00 | 20.00 |
| Submarine | 5 | 3.0 s | 69,424 | 25.99 ms | 20.00 | 20.00 |

The three pieces contributed 443, 324 and 322 timed frames. The crab averaged
15 updates/s on its first appearance and 20 on the next two. Upload took
another 4.53–4.56 ms per frame. The new poses and camera settings also affect
the timings, so these are end-to-end comparisons of the two galleries.

All three meshes retain 5,320 triangles each. The three skinned scenes take
208,808 bytes in total, an increase of 8,736 bytes over the rigid versions.
A host comparison of 391,216 projected vertices across all keys and the loop
boundary found a maximum error below 0.1 pixel between Three.js and Mote C.

This run reused the GLBs and consumed zero Meshy credits. Pi 1.12.0 used
DeepSeek Flash. The initial exploration took 375.0 s and 780,945 reported
tokens before interruption. With batched vertex summaries, code authoring
and revision took 531.8 s and 905,455 tokens, including 230.5 s awaiting
previews. The 30 returned usage records cover 1,686,400 tokens, including
1,473,536 cache hits. No final usage was available for the interrupted request.

## Preview and build

Run from the repository root after installing the [PocketJS prerequisites](../README.md#prerequisites).
Set `POCKETJS_ROOT` if your PocketJS checkout is outside the default search paths.

```sh
bun run preview examples/pocketjs/gallery/crab.ts --gif
bun run preview examples/pocketjs/gallery/teapot.ts --gif
bun run preview examples/pocketjs/gallery/submarine.ts --gif
bun run pocket build --config examples/pocketjs/sugarat-gallery.config.ts --out .pocket-build/gallery-release
```

The desktop preview uses the host renderer and its own resolution. For on-board
timing and exact 256×256 texture samples, use a separate build directory.
ESP-IDF reads the profile option at CMake configuration time.

```sh
MOTE_SUGARAT_PROFILE=1 bun run pocket build --config examples/pocketjs/sugarat-gallery.config.ts --out .pocket-build/gallery-profile
```

At 115200 baud, `MOTE_STAT` gives the number of texture updates and elapsed
microseconds for each window after a one-second warmup. Calculate FPS as
`frames * 1e6 / elapsed_us`. Drawing and texture upload exclude the LCD scan.
After two measurement windows per scene, the test build emits a snapshot
outside the timing window, up to six snapshots per boot. The USB transfer
briefly stalls animation. Use the ordinary build for viewing.
