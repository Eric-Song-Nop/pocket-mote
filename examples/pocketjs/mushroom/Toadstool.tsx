// A Mote toadstool on the Sugarat round badge. Drag to orbit, tilt the badge
// to look around (IMU driver), click the key to pause or resume (button
// driver "key"), tap to reset or advance a multi-model gallery.
// The page reaches hardware only through driver
// interfaces, so it runs unchanged on any target that provides them.
import { createSignal, onCleanup } from "solid-js";
import { Screen, View, useViewport, type NodeMirror } from "@pocketjs/framework/components";
import { createGesture } from "@pocketjs/framework/gesture";
import { onFrame } from "@pocketjs/framework/lifecycle";
import { std } from "@pocketjs/targets/drivers";
import { useDriver } from "@pocketjs/targets/drivers/runtime";
import { Canvas, useScene } from "../../../pocketjs/index.ts";

const SIZE = 256; // 1:1 with MOTE_SIZE on the 360 px round panel (zero upscale blur)
const TILT = 0.75; // radians per g

export function Toadstool(props: { models?: readonly string[] } = {}) {
  const { w, h } = useViewport()();
  const cx = w / 2, cy = h / 2;
  let viewport: NodeMirror | undefined;

  // Drag offsets plus a smoothed IMU tilt.
  const [dragPitch, setDragPitch] = createSignal(0);
  const [dragYaw, setDragYaw] = createSignal(0);
  const [tiltPitch, setTiltPitch] = createSignal(0);
  const [tiltYaw, setTiltYaw] = createSignal(0);
  const pitch = () => Math.max(-1, Math.min(1, dragPitch() + tiltPitch()));
  const yaw = () => dragYaw() + tiltYaw();
  // Only Canvas acquires the texture. Inactive scenes retain no native layer.
  const scenes = (props.models ?? ["toadstool"]).map((name) => useScene(name, { autoplay: true, pitch, yaw }));
  const [active, setActive] = createSignal(0);
  const scene = () => scenes[active()]!;
  const clock = (globalThis as { __pocketMote?: { now(): number } }).__pocketMote;
  const now = () => clock?.now() ?? Date.now();
  let since = now();
  function advance() {
    const playing = scene().playing();
    const next = (active() + 1) % scenes.length;
    setDragPitch(0);
    setDragYaw(0);
    scenes[next]!.seek(0);
    if (playing) scenes[next]!.play();
    else scenes[next]!.pause();
    setActive(next);
    since = now();
  }

  const imu = useDriver(std.imu);
  const key = useDriver(std.button, { name: "key" });
  imu.setRate(50);
  onCleanup(() => imu.setRate(0));
  onFrame(() => {
    if (scenes.length > 1 && scene().playing() && ((now() - since) >>> 0) >= 12000) advance();
    const a = imu.accel();
    if (a.length < 2) return;
    // Device frame: +X right, +Y up. Low-pass the gravity direction.
    setTiltYaw((v) => v + 0.15 * (-(a[0] ?? 0) * TILT - v));
    setTiltPitch((v) => v + 0.15 * ((a[1] ?? 0) * TILT - v));
  });
  const toggle = () => {
    if (scene().playing()) scene().pause();
    else scene().play();
    since = now();
  };
  onCleanup(key.on("click", toggle));

  createGesture({
    region: { node: () => viewport },
    onPanMove({ fdx, fdy }) {
      since = now();
      setDragPitch((p) => Math.max(-1, Math.min(1, p + fdy * 0.009)));
      setDragYaw((y) => y + fdx * 0.009);
    },
    onTap: advance,
  });

  return (
    <Screen
      ref={(node) => {
        viewport = node;
      }}
      class="relative w-full h-full overflow-hidden bg-[#141820]"
    >
      <View
        class="absolute overflow-hidden"
        style={{ insetL: cx - SIZE / 2, insetT: cy - SIZE / 2, width: SIZE, height: SIZE }}
      >
        <Canvas scene={scene()} class="absolute" style={{ insetL: 0, insetT: 0, width: SIZE, height: SIZE }} />
      </View>
    </Screen>
  );
}
