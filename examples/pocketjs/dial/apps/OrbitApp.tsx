import { createSignal } from "solid-js";
import { Text, View, type NodeMirror } from "@pocketjs/framework/components";
import { createGesture } from "@pocketjs/framework/gesture";
import { BTN } from "@pocketjs/framework/input";
import { onButtonPress, onFrame } from "@pocketjs/framework/lifecycle";
import { Canvas, useScene } from "../../../../pocketjs/index.ts";
import { BezelPip, BezelRing } from "../BezelRing";
import { chime, createImuTracker, nowMs, pulse } from "../hardware";
import type { MiniAppProps } from "./ChronoApp";

function angleDiff(a: number, b: number): number {
  return Math.abs(((a - b + 540) % 360) - 180);
}

export function OrbitApp(props: MiniAppProps) {
  const cx = props.w / 2;
  const cy = props.h / 2;
  let stage: NodeMirror | undefined;

  const [score, setScore] = createSignal(0);
  const [streak, setStreak] = createSignal(0);
  const [best, setBest] = createSignal(0);
  const [turbo, setTurbo] = createSignal(false);
  const [moonDeg, setMoonDeg] = createSignal(0);
  const [targetDeg, setTargetDeg] = createSignal(135);
  const [zoneWidth, setZoneWidth] = createSignal(56);
  const [feedback, setFeedback] = createSignal("LOCK THE MOON!");
  const [flashKind, setFlashKind] = createSignal<0 | 1 | 2 | -1>(0);
  const [pitch, setPitch] = createSignal(0);
  const [yaw, setYaw] = createSignal(0);

  let phaseDeg = 0;
  let direction = 1;
  let lastTickMs = nowMs();
  let flashUntil = 0;
  let dragPitch = 0;
  let dragYaw = 0;
  let wobble = 0;
  let seed = (nowMs() ^ 0x27d4eb2d) >>> 0;
  const imu = createImuTracker();

  const orrery = useScene("orrery", { pitch, yaw, autoplay: false });

  function rand(): number {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return (seed >>> 8) / 16777216;
  }

  function speedDegPerSec(): number {
    const base = turbo() ? 148 : 102;
    return Math.min(265, base + streak() * (turbo() ? 13 : 9));
  }

  function pickNextTarget(current: number) {
    const jump = 105 + rand() * 150;
    setTargetDeg((current + jump) % 360);
    const nextWidth = Math.max(28, (turbo() ? 46 : 56) - streak() * 2.5);
    setZoneWidth(nextWidth);
  }

  function attemptLock() {
    if (props.launcherOpen()) return;
    const diff = angleDiff(phaseDeg, targetDeg());
    const half = zoneWidth() * 0.54;
    const bull = zoneWidth() * 0.22;
    flashUntil = nowMs() + 520;

    if (diff <= half) {
      const perfect = diff <= bull;
      const gain = perfect ? 3 : 1;
      const nextStreak = streak() + 1;
      const nextScore = score() + gain;
      setStreak(nextStreak);
      setScore(nextScore);
      if (nextScore > best()) setBest(nextScore);
      setFlashKind(perfect ? 2 : 1);
      setFeedback(perfect ? "PERFECT! +" + gain : "LOCKED! +" + gain);
      wobble = perfect ? 0.34 : 0.18;
      if (nextStreak % 3 === 0) {
        direction = -direction;
      }
      pickNextTarget(targetDeg());
      pulse(perfect ? 38 : 20, perfect ? 90 : 65);
      chime(perfect ? 1318 : 880, perfect ? 85 : 55);
    } else {
      setStreak(0);
      setScore(0);
      setFlashKind(-1);
      setFeedback("MISSED! TRY AGAIN");
      direction = 1;
      wobble = -0.26;
      setZoneWidth(turbo() ? 46 : 56);
      pulse(65, 85);
      chime(240, 120);
    }
  }

  function toggleTurbo() {
    if (props.launcherOpen()) return;
    const next = !turbo();
    setTurbo(next);
    setStreak(0);
    setScore(0);
    setZoneWidth(next ? 46 : 56);
    setFeedback(next ? "TURBO ORBIT!" : "STANDARD ORBIT");
    pulse(18, 60);
    chime(next ? 1046 : 659, 50);
  }

  onButtonPress(BTN.LTRIGGER, attemptLock);
  onButtonPress(BTN.RTRIGGER, toggleTurbo);

  createGesture({
    region: { node: () => stage },
    onPanMove({ fdx, fdy }) {
      dragPitch = Math.max(-0.85, Math.min(0.85, dragPitch + fdy * 0.008));
      dragYaw = Math.max(-0.95, Math.min(0.95, dragYaw + fdx * 0.008));
    },
    onTap() {
      attemptLock();
    },
  });

  onFrame(() => {
    const now = nowMs();
    const dt = Math.min(0.08, Math.max(0.004, (now - lastTickMs) / 1000));
    lastTickMs = now;

    phaseDeg = (((phaseDeg + direction * speedDegPerSec() * dt) % 360) + 360) % 360;
    setMoonDeg(phaseDeg);
    orrery.seek((phaseDeg / 360) * orrery.duration);

    if (flashKind() !== 0 && now > flashUntil) {
      setFlashKind(0);
    }

    wobble *= 0.86;
    if (Math.abs(wobble) < 0.003) wobble = 0;

    const tilt = imu.sample(() => {
      if (!props.launcherOpen()) {
        dragPitch = 0;
        dragYaw = 0;
        pulse(15, 50);
      }
    });
    setPitch(Math.max(-0.9, Math.min(0.9, dragPitch + tilt.pitch + wobble)));
    setYaw(Math.max(-0.95, Math.min(0.95, dragYaw + tilt.yaw)));
  });

  const feedbackColor = () => {
    const k = flashKind();
    if (k === 2) return "#68f5d1";
    if (k === 1) return "#ffe17d";
    if (k === -1) return "#ff6484";
    return "#9ec2e8";
  };

  return (
    <View class="absolute w-full h-full bg-[#080c20]">
      {/* High-speed orbital target bezel: target dots glow amber/mint, live white orb tracks 3D moon */}
      <BezelRing
        dotColor={(deg, i) => {
          const diff = angleDiff(deg, targetDeg());
          if (diff <= zoneWidth() * 0.22) return "#68f5d1";
          if (diff <= zoneWidth() * 0.54) return flashKind() === -1 ? "#ff5277" : "#ffae42";
          return i % 3 === 0 ? "#243b66" : "#132240";
        }}
        dotSize={(deg, i) => {
          const diff = angleDiff(deg, targetDeg());
          if (diff <= zoneWidth() * 0.22) return 12;
          if (diff <= zoneWidth() * 0.54) return 10;
          return i % 3 === 0 ? 7 : 5;
        }}
      />
      <BezelPip deg={moonDeg} color={() => "#ffffff"} size={14} />

      {/* Native 1:1 256x256 seamless 3D ringed exoplanet & orbiting moon */}
      <View
        ref={(node) => {
          stage = node;
        }}
        class="absolute overflow-hidden"
        style={{ insetL: cx - 128, insetT: cy - 116, width: 256, height: 256 }}
      >
        <Canvas scene={orrery} class="absolute" style={{ insetL: 0, insetT: 0, width: 256, height: 256 }} />
      </View>

      {/* Score & Streak HUD */}
      <View class="absolute flex-col items-center" style={{ insetL: 0, insetT: 64, width: props.w, hitPass: 1 }}>
        <View class="flex-row items-center justify-center" style={{ hitPass: 1 }}>
          <Text class="text-4xl font-bold text-white" style={{ hitPass: 1 }}>
            {score()}
          </Text>
          <Text class="text-sm font-bold text-[#ffae42]" style={{ hitPass: 1 }}>
            {"  x" + streak()}
          </Text>
        </View>
        <Text class="text-sm font-bold" style={{ textColor: feedbackColor(), hitPass: 1 }}>
          {feedback()}
        </Text>
      </View>

      {/* Best score label */}
      <View class="absolute flex-row items-center justify-center" style={{ insetL: 0, insetT: cy + 100, width: props.w, hitPass: 1 }}>
        <Text class="text-sm text-[#89a6cc]" style={{ hitPass: 1 }}>
          BEST {best()}
        </Text>
      </View>

      {/* Bottom buttons mirroring KEYB (Speed) and KEYA (Lock) */}
      <View
        class="absolute flex-row items-center justify-center bg-[#142342] active:bg-[#1f3666]"
        focusable
        onPress={toggleTurbo}
        style={{
          insetL: cx - 120,
          insetT: cy + 132,
          width: 110,
          height: 44,
          radius: 22,
          borderWidth: 2,
          borderColor: turbo() ? "#ffae42" : "#4da3ff",
        }}
      >
        <View class="w-2 h-2 mr-2 rounded-full" style={{ bgColor: turbo() ? "#ffae42" : "#4da3ff" }} />
        <Text class="text-base font-bold text-[#d8eaff]">{turbo() ? "Turbo" : "Normal"}</Text>
      </View>

      <View
        class="absolute flex-row items-center justify-center bg-[#68f5d1] active:bg-[#49cca9]"
        focusable
        onPress={attemptLock}
        style={{
          insetL: cx + 10,
          insetT: cy + 132,
          width: 110,
          height: 44,
          radius: 22,
        }}
      >
        <View class="w-2 h-2 mr-2 rounded-full bg-[#080c20]" />
        <Text class="text-base font-bold text-[#080c20]">Lock!</Text>
      </View>
    </View>
  );
}
