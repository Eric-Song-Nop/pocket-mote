// A Mote toadstool on the Sugarat round badge. Drag to orbit, tilt the badge
// to look around (IMU driver), click the key to pause or resume (button
// driver "key"), tap to reset. The page reaches hardware only through driver
// interfaces, so it runs unchanged on any target that provides them.
import { createSignal, onCleanup } from "solid-js";
import { Screen, Text, View, useViewport, type NodeMirror } from "@pocketjs/framework/components";
import { createGesture } from "@pocketjs/framework/gesture";
import { onFrame } from "@pocketjs/framework/lifecycle";
import { std } from "@pocketjs/targets/drivers";
import { useDriver } from "@pocketjs/targets/drivers/runtime";
import { Canvas, useScene } from "../../../pocketjs/index.ts";

const SIZE = 288; // canvas edge on the 360 px round panel
const TILT = 0.75; // radians per g

export function Toadstool() {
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
  const scene = useScene("toadstool", { autoplay: true, pitch, yaw });

  const imu = useDriver(std.imu);
  const key = useDriver(std.button, { name: "key" });
  imu.setRate(50);
  onCleanup(() => imu.setRate(0));
  onFrame(() => {
    const a = imu.accel();
    if (a.length < 2) return;
    // Device frame: +X right, +Y up. Low-pass the gravity direction.
    setTiltYaw((v) => v + 0.15 * (-(a[0] ?? 0) * TILT - v));
    setTiltPitch((v) => v + 0.15 * ((a[1] ?? 0) * TILT - v));
  });
  const toggle = () => (scene.playing() ? scene.pause() : scene.play());
  onCleanup(key.on("click", toggle));

  createGesture({
    region: { node: () => viewport },
    onPanMove({ fdx, fdy }) {
      setDragPitch((p) => Math.max(-1, Math.min(1, p + fdy * 0.009)));
      setDragYaw((y) => y + fdx * 0.009);
    },
    onTap() {
      setDragPitch(0);
      setDragYaw(0);
      scene.seek(0);
    },
  });

  return (
    <Screen class="relative w-full h-full overflow-hidden bg-[#14202e]">
      <View
        ref={(node) => {
          viewport = node;
        }}
        class="absolute overflow-hidden"
        style={{ insetL: cx - SIZE / 2, insetT: cy - SIZE / 2 + 8, width: SIZE, height: SIZE }}
      >
        <Canvas scene={scene} class="absolute" style={{ insetL: 0, insetT: 0, width: SIZE, height: SIZE }} />
      </View>
      <View class="absolute flex-col items-center" style={{ insetL: 0, insetT: 34, width: w }}>
        <Text class="text-sm font-bold text-[#ff6b5e]">MOTE · MESHY</Text>
      </View>
      <View class="absolute flex-col items-center" style={{ insetL: 0, insetT: h - 62, width: w }}>
        <Text class="text-sm text-[#b1cbd5]">
          {imu.available() ? "tilt or drag" : "drag"} · key {scene.playing() ? "pauses" : "plays"}
        </Text>
      </View>
    </Screen>
  );
}
