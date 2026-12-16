# Ocean Atlas in PocketJS

[The shared TSX page](app/OceanAtlas.tsx) embeds the
[Three.js reef](../swim.ts) in a clipped viewport with a playback button,
a timeline and touch gestures. Both builds use [the same manifest](app/mote.json)
and the same 3.2-second skeletal animation. The host runs Three.js. The device
runs the PocketJS guest, Mote renderer and display driver.

| Board | Build and verify | Display path |
| --- | --- | --- |
| SF32LB57 MosaicoX | [SiFli SDK](sf32lb57/README.md) | 480×480 with EPIC scaling |
| ESP32-S3 M5Stack StopWatch | [ESP-IDF](stopwatch/README.md) | 466×466 with software scaling and DMA |

## Build the application packages

Use this checkout and a [PocketJS](https://github.com/pocket-nexus/pocketjs)
checkout with Mote support. While [#811](https://github.com/pocket-nexus/pocketjs/pull/811)
and [#814](https://github.com/pocket-nexus/pocketjs/pull/814) are pending,
`feat/mote-stopwatch` contains the runtime support for both boards.
Set `POCKETJS_ROOT` if the PocketJS checkout is outside `../pocketjs`.
Run the commands from the Mote root.

```sh
export POCKETJS_ROOT=/path/to/pocketjs
bun install --frozen-lockfile
(cd "$POCKETJS_ROOT" && bun install --frozen-lockfile)
bash examples/pocketjs/bundle.sh sf32lb57
bash examples/pocketjs/bundle.sh stopwatch
```

The PocketJS compiler type-checks the TSX page and produces
`.pocket-build/pocketjs/<board>/app.pkb` without a device SDK.
With `POCKETJS_ROOT` set, `bun run test` checks the clip header and the geometry
dependencies collected by the PocketJS compiler. The firmware scripts run
the same package step before cross-compiling.
They set `POCKET_MOTE_ROOT` to this repository for the compiler and native build.
The board verification scripts use Python and `pyserial`.
The standalone `bun run firmware` and `bun run preview` commands have no
PocketJS dependency.

## Embed a scene

Put `mote.json` next to the TSX entry. A path is relative to that file.
The `mote:` prefix resolves from `POCKET_MOTE_ROOT`. This example uses
[`mote:examples/swim.ts`](app/mote.json) from the Mote checkout.

```json
{ "reef": "./reef.ts" }
```

In `reef.ts`, import `three` and export a `THREE.Scene` as `scene` or
`default`. Export a `PerspectiveCamera` as `camera` or add one to the scene.
Export an `AnimationClip` as `clip` or use one entry in `scene.animations`.
Install `three` where the scene module resolves it. Keep the Three.js imports
in the host module. The TSX bundle refers to the compiled scene by name.

```tsx
import { createSignal } from "solid-js";
import { View } from "@pocketjs/framework/components";
import { Canvas, useScene } from "@pocketjs/framework/mote";

export function Reef() {
  const [yaw, turn] = createSignal(0);
  const scene = useScene("reef", { yaw });
  return (
    <View style={{ width: 256, height: 256 }} onPress={() => turn(a => a + 0.2)}>
      <Canvas scene={scene} style={{ width: 256, height: 256 }} />
    </View>
  );
}
```

`pitch` and `yaw` are accessors in radians. `play()`, `pause()` and
`seek(seconds)` control a loop. `time()` and `duration` are in seconds.
`playing()` reports playback state. Animated clips start on mount unless
`autoplay: false` is set. Canvases bound to the same scene share one texture.
Removing the last canvas releases the native scene and texture.
