import { createMemo, createSignal, Show } from "solid-js";
import { Text, View, type NodeMirror } from "@pocketjs/framework/components";
import { createGesture } from "@pocketjs/framework/gesture";
import { BTN } from "@pocketjs/framework/input";
import { onButtonPress, onFrame } from "@pocketjs/framework/lifecycle";
import { Canvas, useScene } from "../../../../pocketjs/index.ts";
import { BezelPip, BezelRing } from "../BezelRing";
import { chime, createImuTracker, formatChrono, nowMs, pulse } from "../hardware";

export interface MiniAppProps {
  w: number;
  h: number;
  launcherOpen: () => boolean;
}

interface LapEntry {
  index: number;
  splitMs: number;
  totalMs: number;
}

export function ChronoApp(props: MiniAppProps) {
  const cx = props.w / 2;
  const cy = props.h / 2;
  let stage: NodeMirror | undefined;

  const [running, setRunning] = createSignal(false);
  const [elapsedMs, setElapsedMs] = createSignal(0);
  const [laps, setLaps] = createSignal<LapEntry[]>([]);
  const [pitch, setPitch] = createSignal(0);
  const [yaw, setYaw] = createSignal(0);

  let baseElapsed = 0;
  let startedAt = 0;
  let dragPitch = 0;
  let dragYaw = 0;
  let velPitch = 0;
  let velYaw = 0;
  let dragging = false;
  let unwinding = false;
  let unwindMs = 0;
  let lastSecTick = 0;
  const imu = createImuTracker();

  const tourbillon = useScene("tourbillon", { pitch, yaw, autoplay: false });

  function toggleRun() {
    if (props.launcherOpen()) return;
    unwinding = false;
    if (running()) {
      baseElapsed = baseElapsed + (nowMs() - startedAt);
      setElapsedMs(baseElapsed);
      setRunning(false);
      pulse(22, 65);
      chime(523, 55);
    } else {
      startedAt = nowMs();
      lastSecTick = Math.floor(baseElapsed / 1000);
      setRunning(true);
      pulse(28, 80);
      chime(880, 60);
    }
  }

  function lapOrReset() {
    if (props.launcherOpen()) return;
    if (running()) {
      const total = baseElapsed + (nowMs() - startedAt);
      const prev = laps()[0]?.totalMs ?? 0;
      const next: LapEntry = {
        index: laps().length + 1,
        splitMs: Math.max(0, total - prev),
        totalMs: total,
      };
      setLaps((arr) => [next, ...arr.slice(0, 2)]);
      pulse(18, 70);
      chime(1175, 45);
    } else if (baseElapsed > 0 || laps().length > 0) {
      unwindMs = Math.min(baseElapsed, 2400);
      unwinding = unwindMs > 40;
      baseElapsed = 0;
      if (!unwinding) {
        setElapsedMs(0);
        tourbillon.seek(0);
      }
      setLaps([]);
      dragPitch = 0;
      dragYaw = 0;
      velPitch = 0;
      velYaw = 0;
      pulse(35, 55);
      chime(392, 70);
    }
  }

  onButtonPress(BTN.LTRIGGER, toggleRun);
  onButtonPress(BTN.RTRIGGER, lapOrReset);

  createGesture({
    region: { node: () => stage },
    onPanStart() {
      dragging = true;
      velPitch = 0;
      velYaw = 0;
    },
    onPanMove({ fdx, fdy }) {
      dragPitch = Math.max(-0.95, Math.min(0.95, dragPitch + fdy * 0.0085));
      dragYaw += fdx * 0.009;
    },
    onPanEnd({ vx, vy }) {
      dragging = false;
      velYaw = Math.max(-0.18, Math.min(0.18, vx * 0.00018));
      velPitch = Math.max(-0.12, Math.min(0.12, vy * 0.00015));
    },
    onTap() {
      if (!props.launcherOpen()) {
        dragPitch = 0;
        dragYaw = 0;
        velPitch = 0;
        velYaw = 0;
        toggleRun();
      }
    },
  });

  onFrame(() => {
    if (running()) {
      const total = baseElapsed + (nowMs() - startedAt);
      setElapsedMs(total);
      tourbillon.seek(total / 1000);
      const sec = Math.floor(total / 1000);
      if (sec !== lastSecTick) {
        lastSecTick = sec;
        if (sec % 10 === 0 && sec > 0) {
          pulse(14, 45);
          chime(1046, 35);
        }
      }
    } else if (unwinding) {
      unwindMs = Math.max(0, unwindMs - 95);
      setElapsedMs(unwindMs);
      tourbillon.seek(unwindMs / 1000);
      if (unwindMs <= 0) {
        unwinding = false;
      }
    }

    if (!dragging) {
      if (Math.abs(velYaw) > 0.001 || Math.abs(velPitch) > 0.001) {
        dragYaw += velYaw;
        dragPitch = Math.max(-0.95, Math.min(0.95, dragPitch + velPitch));
        velYaw *= 0.9;
        velPitch *= 0.9;
      } else {
        velYaw = 0;
        velPitch = 0;
      }
    }

    const tilt = imu.sample();
    const nextPitch = Math.max(-1.0, Math.min(1.0, dragPitch + tilt.pitch));
    const nextYaw = dragYaw + tilt.yaw;
    if (Math.abs(nextPitch - pitch()) > 0.004) setPitch(nextPitch);
    if (Math.abs(nextYaw - yaw()) > 0.004) setYaw(nextYaw);
  });

  const secDeg = () => ((elapsedMs() % 60000) / 60000) * 360;
  const litStep = createMemo(() => (elapsedMs() > 0 ? Math.floor(((elapsedMs() % 60000) / 60000) * 36) : -1));
  const lapAngle = () => {
    const last = laps()[0];
    if (!last) return -1;
    return ((last.totalMs % 60000) / 60000) * 360;
  };

  return (
    <View class="absolute w-full h-full bg-[#081020]">
      {/* Luminous 36-dot circular seconds bezel */}
      <BezelRing
        dotColor={(_deg, i) => {
          if (i <= litStep()) return running() ? "#63e4d9" : "#f4c55b";
          return i % 3 === 0 ? "#28436b" : "#152642";
        }}
      />
      <Show when={elapsedMs() > 0}>
        <BezelPip deg={secDeg} color={() => (running() ? "#ffffff" : "#ffe28a")} size={12} />
      </Show>
      <Show when={lapAngle() >= 0}>
        <BezelPip deg={() => Math.max(0, lapAngle())} color={() => "#ff5277"} size={12} />
      </Show>

      {/* Native 1:1 256x256 seamless 3D tourbillon viewport (zero scaling overhead) */}
      <View
        ref={(node) => {
          stage = node;
        }}
        class="absolute overflow-hidden"
        style={{ insetL: cx - 128, insetT: cy - 122, width: 256, height: 256 }}
      >
        <Canvas scene={tourbillon} class="absolute" style={{ insetL: 0, insetT: 0, width: 256, height: 256 }} />
      </View>

      {/* Digital chronograph readout */}
      <View class="absolute flex-col items-center" style={{ insetL: 0, insetT: 68, width: props.w, hitPass: 1 }}>
        <Text class="text-4xl font-bold text-white" style={{ hitPass: 1 }}>
          {formatChrono(elapsedMs())}
        </Text>
      </View>

      {/* Latest lap split pill */}
      <Show when={laps().length > 0}>
        <View
          class="absolute flex-row items-center justify-center bg-[#12223a]"
          style={{
            insetL: cx - 96,
            insetT: cy + 96,
            width: 192,
            height: 26,
            radius: 13,
            borderWidth: 1,
            borderColor: "#2e4d73",
            hitPass: 1,
          }}
        >
          <Text class="text-sm font-bold text-[#f4c55b]" style={{ hitPass: 1 }}>
            {"L" + laps()[0]!.index + " "}
          </Text>
          <Text class="text-sm text-[#d4ecff]" style={{ hitPass: 1 }}>
            {"+" + formatChrono(laps()[0]!.splitMs)}
          </Text>
        </View>
      </Show>

      {/* Dual bottom buttons mirroring physical KEYB (blue) and KEYA (yellow) */}
      <View
        class="absolute flex-row items-center justify-center bg-[#162944] active:bg-[#223d63]"
        focusable
        onPress={lapOrReset}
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
        <Text class="text-base font-bold text-[#d4ecff]">{running() ? "Lap" : "Reset"}</Text>
      </View>

      <View
        class={
          running()
            ? "absolute flex-row items-center justify-center bg-[#ff5277] active:bg-[#d93d60]"
            : "absolute flex-row items-center justify-center bg-[#63e4d9] active:bg-[#4ac4ba]"
        }
        focusable
        onPress={toggleRun}
        style={{
          insetL: cx + 10,
          insetT: cy + 132,
          width: 110,
          height: 44,
          radius: 22,
        }}
      >
        <View
          class="w-2 h-2 mr-2 rounded-full"
          style={{ bgColor: running() ? "#ffe382" : "#081020" }}
        />
        <Text class={running() ? "text-base font-bold text-white" : "text-base font-bold text-[#081020]"}>
          {running() ? "Pause" : "Start"}
        </Text>
      </View>
    </View>
  );
}
