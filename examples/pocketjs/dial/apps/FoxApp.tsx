import { createMemo, createSignal, Show } from "solid-js";
import { Text, View, type NodeMirror } from "@pocketjs/framework/components";
import { createGesture } from "@pocketjs/framework/gesture";
import { BTN } from "@pocketjs/framework/input";
import { onButtonPress, onFrame } from "@pocketjs/framework/lifecycle";
import { Canvas, useScene } from "../../../../pocketjs/index.ts";
import { BezelPip, BezelRing } from "../BezelRing";
import { chime, createImuTracker, nowMs, pulse } from "../hardware";
import type { MiniAppProps } from "./ChronoApp";

const BREATH_PHASES = [
  { label: "INHALE", color: "#68f5d1", freq: 523 },
  { label: "HOLD", color: "#ffd26a", freq: 659 },
  { label: "EXHALE", color: "#70b8ff", freq: 440 },
  { label: "REST", color: "#b698ff", freq: 392 },
];

export function FoxApp(props: MiniAppProps) {
  const cx = props.w / 2;
  const cy = props.h / 2;
  let stage: NodeMirror | undefined;

  const [zenMode, setZenMode] = createSignal(false);
  const [mood, setMood] = createSignal(78);
  const [energy, setEnergy] = createSignal(72);
  const [treats, setTreats] = createSignal(0);
  const [status, setStatus] = createSignal("PET OR TOSS TREAT!");
  const [breathStage, setBreathStage] = createSignal(0);
  const [breathFrac, setBreathFrac] = createSignal(0);
  const [pitch, setPitch] = createSignal(0);
  const [yaw, setYaw] = createSignal(0);

  let dragPitch = 0;
  let dragYaw = 0;
  let spinBoost = 0;
  let petTravel = 0;
  let zenStartMs = nowMs();
  let lastBreathIdx = -1;
  let lastDecayMs = nowMs();
  const imu = createImuTracker();

  const fox = useScene("fox", { pitch, yaw, autoplay: true });

  function tossTreat() {
    if (props.launcherOpen()) return;
    if (zenMode()) {
      zenStartMs = nowMs();
      lastBreathIdx = -1;
      pulse(18, 45);
      chime(523, 60);
      return;
    }
    fox.play();
    fox.seek(fox.duration * 0.21);
    setTreats((n) => n + 1);
    setMood((m) => Math.min(100, m + 14));
    setEnergy((e) => Math.min(100, e + 12));
    setStatus("HAPPY LEAP! YUM!");
    spinBoost = 0.14;
    pulse(28, 75);
    chime(988, 65);
  }

  function toggleZen() {
    if (props.launcherOpen()) return;
    const next = !zenMode();
    setZenMode(next);
    if (next) {
      zenStartMs = nowMs();
      lastBreathIdx = -1;
      fox.pause();
      setStatus("4-4-4-4 BOX BREATH");
      pulse(20, 45);
      chime(523, 80);
    } else {
      fox.play();
      setStatus("PLAY TIME!");
      pulse(20, 65);
      chime(784, 55);
    }
  }

  onButtonPress(BTN.LTRIGGER, tossTreat);
  onButtonPress(BTN.RTRIGGER, toggleZen);

  createGesture({
    region: { node: () => stage },
    onPanMove({ fdx, fdy }) {
      dragPitch = Math.max(-0.85, Math.min(0.85, dragPitch + fdy * 0.0085));
      dragYaw += fdx * 0.0095;
      if (!zenMode()) {
        petTravel += Math.hypot(fdx, fdy);
        if (petTravel > 65) {
          petTravel = 0;
          setMood((m) => Math.min(100, m + 7));
          setStatus(mood() > 92 ? "PURRING HAPPILY!" : "LOVES PETS!");
          pulse(12, 35);
          chime(740, 30);
        }
      }
    },
    onTap() {
      tossTreat();
    },
  });

  onFrame(() => {
    const now = nowMs();
    const tilt = imu.sample(() => {
      if (!props.launcherOpen() && !zenMode()) {
        fox.play();
        fox.seek(fox.duration * 0.24);
        spinBoost = 0.34;
        setMood((m) => Math.min(100, m + 10));
        setEnergy((e) => Math.max(25, e - 5));
        setStatus("ZOOMIES!! WHEEE!");
        pulse(40, 85);
        chime(1175, 70);
      }
    });

    if (zenMode()) {
      const cycleMs = (now - zenStartMs) % 16000;
      const idx = Math.floor(cycleMs / 4000);
      const frac = (cycleMs % 4000) / 4000;
      setBreathStage(idx);
      setBreathFrac(frac);
      if (idx !== lastBreathIdx) {
        lastBreathIdx = idx;
        const p = BREATH_PHASES[idx]!;
        pulse(idx === 0 ? 22 : 14, 42);
        chime(p.freq, 90);
      }
      const smooth = idx === 0 ? frac : idx === 1 ? 1 : idx === 2 ? 1 - frac : 0;
      fox.seek((0.76 + smooth * 0.16) * fox.duration);
      dragYaw = Math.sin((cycleMs / 16000) * Math.PI * 2) * 0.22;
    } else {
      if (spinBoost > 0.004) {
        dragYaw += spinBoost;
        spinBoost *= 0.91;
      } else {
        spinBoost = 0;
      }
      if (now - lastDecayMs > 7000) {
        lastDecayMs = now;
        setMood((m) => Math.max(25, m - 1));
        setEnergy((e) => Math.max(20, e - 1));
      }
    }

    setPitch(Math.max(-0.9, Math.min(0.9, dragPitch + tilt.pitch)));
    setYaw(dragYaw + tilt.yaw);
  });

  const curBreath = () => BREATH_PHASES[breathStage()]!;
  const zenDeg = () => {
    const idx = breathStage();
    const f = breathFrac();
    if (idx === 0) return f * 360;
    if (idx === 1) return 360;
    if (idx === 2) return (1 - f) * 360;
    return 0;
  };

  const zenStep = createMemo(() => Math.round((zenDeg() / 360) * 36));

  return (
    <View class="absolute w-full h-full bg-[#102438]">
      {/* High-speed circular bezel: Mood (left) & Energy (right) in Play mode; Breath ring in Zen */}
      <BezelRing
        dotColor={(deg, i) => {
          if (zenMode()) {
            const z = zenStep();
            if (z > 0 && i <= z) return curBreath().color;
            return i % 3 === 0 ? "#244769" : "#18334d";
          }
          // Left side (210..330 deg): Mood meter bottom-to-top
          if (deg >= 210 && deg <= 330) {
            const pct = (deg - 210) / 120;
            return pct <= mood() / 100 ? "#ff9347" : "#1d3b57";
          }
          // Right side (30..150 deg): Energy meter bottom-to-top
          if (deg >= 30 && deg <= 150) {
            const pct = (150 - deg) / 120;
            return pct <= energy() / 100 ? "#68f5d1" : "#1d3b57";
          }
          return null;
        }}
        dotSize={(deg) => {
          if (zenMode()) return 8;
          return (deg >= 210 && deg <= 330) || (deg >= 30 && deg <= 150) ? 9 : 6;
        }}
      />
      <Show when={zenMode() && zenDeg() > 2}>
        <BezelPip deg={() => zenDeg() % 360} color={() => "#ffffff"} size={13} />
      </Show>

      {/* Native 1:1 256x220 framed diorama window so meadow sits cleanly above buttons */}
      <View
        ref={(node) => {
          stage = node;
        }}
        class="absolute overflow-hidden"
        style={{
          insetL: cx - 128,
          insetT: cy - 118,
          width: 256,
          height: 214,
          borderWidth: 2,
          borderColor: "#265070",
        }}
      >
        <Canvas scene={fox} class="absolute" style={{ insetL: 0, insetT: -22, width: 256, height: 256 }} />
      </View>

      {/* Header status or Zen Breathing prompt */}
      <View class="absolute flex-col items-center" style={{ insetL: 0, insetT: 66, width: props.w, hitPass: 1 }}>
        <Show
          when={zenMode()}
          fallback={
            <View class="flex-col items-center" style={{ hitPass: 1 }}>
              <Text class="text-sm font-bold text-[#ffbe6b]" style={{ hitPass: 1 }}>
                {status()}
              </Text>
              <Text class="text-sm text-[#9fd4e8]" style={{ hitPass: 1 }}>
                Mood {mood()}%   Energy {energy()}%
              </Text>
            </View>
          }
        >
          <View class="flex-col items-center" style={{ hitPass: 1 }}>
            <Text class="text-2xl font-bold" style={{ textColor: curBreath().color, hitPass: 1 }}>
              {curBreath().label}
            </Text>
            <Text class="text-sm text-[#a6cfe6]" style={{ hitPass: 1 }}>
              {Math.ceil(4 - breathFrac() * 4)}s  /  4-4-4-4 Calm
            </Text>
          </View>
        </Show>
      </View>

      {/* Treat count badge in Play mode */}
      <Show when={!zenMode()}>
        <View class="absolute flex-row items-center justify-center" style={{ insetL: 0, insetT: cy + 102, width: props.w, hitPass: 1 }}>
          <Text class="text-sm font-bold text-[#b7e2f5]" style={{ hitPass: 1 }}>
            Treats: {treats()}
          </Text>
        </View>
      </Show>

      {/* Bottom buttons mirroring KEYB (Zen/Play) and KEYA (Treat/Sync) */}
      <View
        class="absolute flex-row items-center justify-center bg-[#183550] active:bg-[#234d73]"
        focusable
        onPress={toggleZen}
        style={{
          insetL: cx - 120,
          insetT: cy + 132,
          width: 110,
          height: 44,
          radius: 22,
          borderWidth: 2,
          borderColor: zenMode() ? "#b698ff" : "#4da3ff",
        }}
      >
        <View class="w-2 h-2 mr-2 rounded-full" style={{ bgColor: zenMode() ? "#b698ff" : "#4da3ff" }} />
        <Text class="text-base font-bold text-[#def4ff]">{zenMode() ? "Play" : "Zen"}</Text>
      </View>

      <View
        class="absolute flex-row items-center justify-center bg-[#ff9347] active:bg-[#e07a32]"
        focusable
        onPress={tossTreat}
        style={{
          insetL: cx + 10,
          insetT: cy + 132,
          width: 110,
          height: 44,
          radius: 22,
        }}
      >
        <View class="w-2 h-2 mr-2 rounded-full bg-[#102438]" />
        <Text class="text-base font-bold text-[#102438]">{zenMode() ? "Sync" : "Treat"}</Text>
      </View>
    </View>
  );
}
