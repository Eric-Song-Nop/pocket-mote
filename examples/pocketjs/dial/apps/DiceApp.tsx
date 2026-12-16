import { createMemo, createSignal, Show } from "solid-js";
import { Text, View, type NodeMirror } from "@pocketjs/framework/components";
import { createGesture } from "@pocketjs/framework/gesture";
import { BTN } from "@pocketjs/framework/input";
import { onButtonPress, onFrame } from "@pocketjs/framework/lifecycle";
import { Canvas, useScene } from "../../../../pocketjs/index.ts";
import { BezelRing } from "../BezelRing";
import { chime, createImuTracker, nowMs, pulse } from "../hardware";
import type { MiniAppProps } from "./ChronoApp";

type DiceMode = "D20" | "D6" | "D100" | "ORACLE";

const MODES: DiceMode[] = ["D20", "D6", "D100", "ORACLE"];
const ORACLES = [
  "YES!",
  "BOLD MOVE",
  "FORTUNE",
  "ASK AGAIN",
  "WAIT",
  "NOT YET",
  "TRUST IT",
  "LUCKY!",
];

export function DiceApp(props: MiniAppProps) {
  const cx = props.w / 2;
  const cy = props.h / 2;
  let stage: NodeMirror | undefined;

  const [modeIdx, setModeIdx] = createSignal(0);
  const [rolling, setRolling] = createSignal(false);
  const [result, setResult] = createSignal("20");
  const [banner, setBanner] = createSignal("FLICK OR SHAKE");
  const [history, setHistory] = createSignal<string[]>([]);
  const [energy, setEnergy] = createSignal(0);
  const [pitch, setPitch] = createSignal(0);
  const [yaw, setYaw] = createSignal(0);

  let curPitch = 0;
  let curYaw = 0;
  let velPitch = 0; // rad/s
  let velYaw = 0;   // rad/s
  let phaseSec = 0;
  let dragging = false;
  let tickAccum = 0;
  let lastFrameMs = nowMs();
  let seed = (nowMs() ^ 0x5bd1e995) >>> 0;
  const imu = createImuTracker();

  const crystal = useScene("dice", { pitch, yaw, autoplay: false });

  function nextRand(): number {
    seed = (seed * 1664525 + 1013904223 + (nowMs() & 0xff)) >>> 0;
    return (seed >>> 8) / 16777216;
  }

  function pickResult(mode: DiceMode): { text: string; tag: string; crit: number } {
    if (mode === "D20") {
      const n = 1 + Math.floor(nextRand() * 20);
      return {
        text: String(n),
        tag: n === 20 ? "NATURAL 20!" : n === 1 ? "CRIT FAIL!" : "D20 ROLLED",
        crit: n === 20 ? 1 : n === 1 ? -1 : 0,
      };
    }
    if (mode === "D6") {
      const n = 1 + Math.floor(nextRand() * 6);
      return { text: String(n), tag: n === 6 ? "MAX SIX!" : "D6 ROLLED", crit: n === 6 ? 1 : 0 };
    }
    if (mode === "D100") {
      const n = 1 + Math.floor(nextRand() * 100);
      return {
        text: String(n),
        tag: n >= 95 ? "EPIC ROLL!" : n <= 5 ? "LOW ROLL" : "PERCENTILE",
        crit: n >= 95 ? 1 : 0,
      };
    }
    const word = ORACLES[Math.floor(nextRand() * ORACLES.length)]!;
    return { text: word, tag: "ORACLE SPEAKS", crit: word === "YES!" || word === "LUCKY!" ? 1 : 0 };
  }

  function launchRoll(vx = 0, vy = 0, label = "ROLLING...") {
    if (props.launcherOpen()) return;
    const kickYaw = Math.abs(vx) > 80 ? vx * 0.018 : (nextRand() > 0.5 ? 1 : -1) * (10 + nextRand() * 5);
    const kickPitch = Math.abs(vy) > 80 ? vy * 0.015 : (nextRand() - 0.5) * 9;
    velYaw = Math.max(-18, Math.min(18, kickYaw));
    velPitch = Math.max(-14, Math.min(14, kickPitch));
    if (Math.hypot(velYaw, velPitch) < 9) {
      velYaw = velYaw >= 0 ? 11 : -11;
      velPitch = 5.5;
    }
    tickAccum = 0;
    lastFrameMs = nowMs();
    setRolling(true);
    setBanner(label);
    pulse(28, 80);
    chime(660, 45);
  }

  function cycleMode() {
    if (props.launcherOpen()) return;
    const next = (modeIdx() + 1) % MODES.length;
    setModeIdx(next);
    const m = MODES[next]!;
    setResult(m === "ORACLE" ? "?" : m === "D100" ? "100" : m.slice(1));
    setBanner(m + " READY");
    setHistory([]);
    pulse(16, 55);
    chime(784, 40);
  }

  onButtonPress(BTN.LTRIGGER, () => launchRoll(0, 0, "CASTING..."));
  onButtonPress(BTN.RTRIGGER, cycleMode);

  createGesture({
    region: { node: () => stage },
    onPanStart() {
      dragging = true;
    },
    onPanMove({ fdx, fdy }) {
      curYaw += fdx * 0.011;
      curPitch += fdy * 0.011;
    },
    onPanEnd({ vx, vy }) {
      dragging = false;
      if (Math.hypot(vx, vy) > 190) {
        launchRoll(vx, vy, "FLICKED!");
      }
    },
    onTap() {
      if (!props.launcherOpen()) {
        launchRoll(0, 0, "ROLLING...");
      }
    },
  });

  onFrame(() => {
    const now = nowMs();
    const dt = Math.min(0.08, Math.max(0.004, (now - lastFrameMs) / 1000));
    lastFrameMs = now;

    const tilt = imu.sample(() => {
      if (!props.launcherOpen()) {
        launchRoll(0, 0, "SHAKEN!");
      }
    });

    if (!dragging) {
      const speed = Math.hypot(velYaw, velPitch);
      if (rolling()) {
        curYaw += velYaw * dt;
        curPitch += velPitch * dt;
        // Frame-rate independent exponential friction (~1.4s snappy roll).
        const damp = Math.pow(0.14, dt);
        velYaw *= damp;
        velPitch *= damp;
        phaseSec = (phaseSec + dt * (0.9 + speed * 0.16)) % crystal.duration;
        crystal.seek(phaseSec);
        setEnergy(Math.min(1, speed / 12));

        tickAccum += speed * dt;
        if (tickAccum > 0.95) {
          tickAccum = 0;
          pulse(10, Math.min(70, Math.round(28 + speed * 3.5)));
          chime(440 + Math.round(speed * 38), 22);
          const m = MODES[modeIdx()]!;
          if (m !== "ORACLE") {
            const max = m === "D20" ? 20 : m === "D6" ? 6 : 100;
            setResult(String(1 + Math.floor(nextRand() * max)));
          }
        }

        if (speed < 0.75) {
          velYaw = 0;
          velPitch = 0;
          setRolling(false);
          setEnergy(0);
          const picked = pickResult(MODES[modeIdx()]!);
          setResult(picked.text);
          setBanner(picked.tag);
          setHistory((h) => [picked.text, ...h.slice(0, 3)]);
          if (picked.crit > 0) {
            pulse(65, 95);
            chime(1318, 120);
          } else if (picked.crit < 0) {
            pulse(75, 90);
            chime(220, 140);
          } else {
            pulse(30, 75);
            chime(988, 75);
          }
        }
      } else {
        phaseSec = (phaseSec + dt * 0.45) % crystal.duration;
        crystal.seek(phaseSec);
        curYaw += dt * 0.18;
      }
    }

    setPitch(curPitch + tilt.pitch);
    setYaw(curYaw + tilt.yaw);
  });

  const mode = () => MODES[modeIdx()]!;
  const isLongText = () => result().length > 3;

  const energyStep = createMemo(() => Math.round(energy() * 18));

  return (
    <View class="absolute w-full h-full bg-[#100c20]">
      {/* Symmetrical energy dot bezel */}
      <BezelRing
        dotColor={(_deg, i) => {
          const e = energyStep();
          if (e > 0) {
            const dist = Math.min(i, 36 - i);
            if (dist <= e) return "#f4bf4f";
          }
          return i % 3 === 0 ? "#3c2a66" : "#22173d";
        }}
      />

      {/* Native 1:1 256x256 seamless 3D D20 crystal stage */}
      <View
        ref={(node) => {
          stage = node;
        }}
        class="absolute overflow-hidden"
        style={{ insetL: cx - 128, insetT: cy - 126, width: 256, height: 256 }}
      >
        <Canvas scene={crystal} class="absolute" style={{ insetL: 0, insetT: 0, width: 256, height: 256 }} />
      </View>

      {/* Center result medallion floating over the crystal */}
      <View
        class="absolute flex-col items-center justify-center bg-[#181130]"
        style={{
          insetL: cx - (isLongText() ? 86 : 44),
          insetT: cy - 32,
          width: isLongText() ? 172 : 88,
          height: 64,
          radius: 32,
          borderWidth: 2,
          borderColor: rolling() ? "#4de6ff" : "#f4bf4f",
          opacity: rolling() ? 0.84 : 0.94,
          hitPass: 1,
        }}
      >
        <Text
          class={isLongText() ? "text-xl font-bold text-[#ffe68a]" : "text-4xl font-bold text-white"}
          style={{ hitPass: 1 }}
        >
          {result()}
        </Text>
      </View>

      {/* Status banner */}
      <View class="absolute flex-col items-center" style={{ insetL: 0, insetT: 72, width: props.w, hitPass: 1 }}>
        <Text class="text-sm font-bold text-[#c6b5ff]" style={{ hitPass: 1 }}>
          {banner()}
        </Text>
      </View>

      {/* Recent rolls strip */}
      <Show when={history().length > 0}>
        <View class="absolute flex-row items-center justify-center" style={{ insetL: 0, insetT: cy + 98, width: props.w, hitPass: 1 }}>
          <Text class="text-sm text-[#9c8cc9]" style={{ hitPass: 1 }}>
            Last: {history().join(" / ")}
          </Text>
        </View>
      </Show>

      {/* Bottom controls mirroring KEYB (Mode) & KEYA (Roll) */}
      <View
        class="absolute flex-row items-center justify-center bg-[#231942] active:bg-[#352663]"
        focusable
        onPress={cycleMode}
        style={{
          insetL: cx - 120,
          insetT: cy + 132,
          width: 110,
          height: 44,
          radius: 22,
          borderWidth: 2,
          borderColor: "#4da3ff",
        }}
      >
        <View class="w-2 h-2 mr-2 rounded-full bg-[#4da3ff]" />
        <Text class="text-base font-bold text-[#e6dcff]">{mode()}</Text>
      </View>

      <View
        class="absolute flex-row items-center justify-center bg-[#f4bf4f] active:bg-[#d9a234]"
        focusable
        onPress={() => launchRoll(0, 0, "ROLLING...")}
        style={{
          insetL: cx + 10,
          insetT: cy + 132,
          width: 110,
          height: 44,
          radius: 22,
        }}
      >
        <View class="w-2 h-2 mr-2 rounded-full bg-[#100c20]" />
        <Text class="text-base font-bold text-[#100c20]">Roll</Text>
      </View>
    </View>
  );
}
