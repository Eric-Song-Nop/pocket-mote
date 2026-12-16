import { createSignal, Show } from "solid-js";
import { Screen, Text, View, useViewport } from "@pocketjs/framework/components";
import { onFrame } from "@pocketjs/framework/lifecycle";
import { ChronoApp } from "./apps/ChronoApp";
import { DiceApp } from "./apps/DiceApp";
import { FoxApp } from "./apps/FoxApp";
import { OrbitApp } from "./apps/OrbitApp";
import {
  chime,
  imuEnabled,
  nowMs,
  pulse,
  readBattery,
  setImuEnabled,
  setSoundEnabled,
  soundEnabled,
} from "./hardware";

interface AppEntry {
  id: "chrono" | "dice" | "orbit" | "fox";
  name: string;
  sub: string;
  accent: string;
  cardBg: string;
}

const APPS: AppEntry[] = [
  { id: "chrono", name: "CHRONO", sub: "3D Tourbillon", accent: "#63e4d9", cardBg: "#11223d" },
  { id: "dice", name: "FATE D20", sub: "Dice & Oracle", accent: "#f4bf4f", cardBg: "#251842" },
  { id: "orbit", name: "ORBIT", sub: "Timing Lock", accent: "#ffae42", cardBg: "#122142" },
  { id: "fox", name: "FOX PET", sub: "Buddy & Zen", accent: "#ff9347", cardBg: "#15324a" },
];

export function DialApp() {
  const { w, h } = useViewport()();
  const cx = w / 2;
  const cy = h / 2;

  const [activeIdx, setActiveIdx] = createSignal(0);
  const [launcherOpen, setLauncherOpen] = createSignal(false);
  const [battery, setBattery] = createSignal(readBattery());

  let lastBattCheck = 0;

  onFrame(() => {
    const t = nowMs();
    if (t - lastBattCheck > 3000) {
      lastBattCheck = t;
      setBattery(readBattery());
    }
  });

  function selectApp(idx: number) {
    const wrapped = ((idx % APPS.length) + APPS.length) % APPS.length;
    setActiveIdx(wrapped);
    setLauncherOpen(false);
    pulse(22, 65);
    chime(740 + wrapped * 110, 45);
  }

  function toggleLauncher() {
    const next = !launcherOpen();
    setLauncherOpen(next);
    if (next) setBattery(readBattery());
    pulse(18, 55);
    chime(next ? 620 : 520, 40);
  }

  const current = () => APPS[activeIdx()]!;

  return (
    <Screen class="relative w-full h-full overflow-hidden bg-[#081020]">
      {/* Active 3D mini-app (unmounting releases its native Mote texture cleanly) */}
      <Show when={activeIdx() === 0}>
        <ChronoApp w={w} h={h} launcherOpen={launcherOpen} />
      </Show>
      <Show when={activeIdx() === 1}>
        <DiceApp w={w} h={h} launcherOpen={launcherOpen} />
      </Show>
      <Show when={activeIdx() === 2}>
        <OrbitApp w={w} h={h} launcherOpen={launcherOpen} />
      </Show>
      <Show when={activeIdx() === 3}>
        <FoxApp w={w} h={h} launcherOpen={launcherOpen} />
      </Show>

      {/* Top curved navigation bar: <  [ APP NAME + dots ]  > */}
      <View
        class="absolute items-center justify-center bg-[#101c30] active:bg-[#1e3354]"
        focusable
        onPress={() => selectApp(activeIdx() - 1)}
        style={{
          insetL: cx - 122,
          insetT: 28,
          width: 36,
          height: 32,
          radius: 16,
          borderWidth: 1,
          borderColor: "#2a4468",
        }}
      >
        <Text class="text-base font-bold text-[#a9c7e8]">{"<"}</Text>
      </View>

      <View
        class="absolute flex-col items-center justify-center bg-[#101c30] active:bg-[#1e3354]"
        focusable
        onPress={toggleLauncher}
        style={{
          insetL: cx - 80,
          insetT: 28,
          width: 160,
          height: 32,
          radius: 16,
          borderWidth: 1,
          borderColor: current().accent,
        }}
      >
        <Text class="text-sm font-bold text-white">{current().name}</Text>
        <View class="flex-row items-center justify-center" style={{ gap: 6, marginT: 2 }}>
          <View
            style={{
              width: activeIdx() === 0 ? 12 : 5,
              height: 4,
              radius: 2,
              bgColor: activeIdx() === 0 ? APPS[0]!.accent : "#3a5373",
            }}
          />
          <View
            style={{
              width: activeIdx() === 1 ? 12 : 5,
              height: 4,
              radius: 2,
              bgColor: activeIdx() === 1 ? APPS[1]!.accent : "#3a5373",
            }}
          />
          <View
            style={{
              width: activeIdx() === 2 ? 12 : 5,
              height: 4,
              radius: 2,
              bgColor: activeIdx() === 2 ? APPS[2]!.accent : "#3a5373",
            }}
          />
          <View
            style={{
              width: activeIdx() === 3 ? 12 : 5,
              height: 4,
              radius: 2,
              bgColor: activeIdx() === 3 ? APPS[3]!.accent : "#3a5373",
            }}
          />
        </View>
      </View>

      <View
        class="absolute items-center justify-center bg-[#101c30] active:bg-[#1e3354]"
        focusable
        onPress={() => selectApp(activeIdx() + 1)}
        style={{
          insetL: cx + 86,
          insetT: 28,
          width: 36,
          height: 32,
          radius: 16,
          borderWidth: 1,
          borderColor: "#2a4468",
        }}
      >
        <Text class="text-base font-bold text-[#a9c7e8]">{">"}</Text>
      </View>

      {/* Circular 4-Quadrant App Hub Overlay */}
      <Show when={launcherOpen()}>
        <View class="absolute w-full h-full bg-[#070e1c]">
          <View
            class="absolute bg-[#1b3152]"
            style={{
              insetL: 6,
              insetT: 6,
              width: w - 12,
              height: h - 12,
              arcStart: 0,
              arcSweep: 360,
              arcWidth: 5,
              hitPass: 1,
            }}
          />

          <View class="absolute flex-col items-center" style={{ insetL: 0, insetT: 32, width: w, hitPass: 1 }}>
            <Text class="text-sm font-bold text-[#63e4d9]">MOTE DIAL</Text>
            <Text class="text-sm text-[#89a6cc]">
              BAT {battery().level}%{battery().charging ? " CHG" : ""}
            </Text>
          </View>

          {/* 2x2 Grid of round-screen-safe app tiles */}
          <View
            class="absolute flex-col items-center justify-center active:bg-[#1c3863]"
            focusable
            onPress={() => selectApp(0)}
            style={{
              insetL: cx - 148,
              insetT: cy - 126,
              width: 140,
              height: 108,
              radius: 26,
              bgColor: APPS[0]!.cardBg,
              borderWidth: activeIdx() === 0 ? 3 : 1,
              borderColor: APPS[0]!.accent,
            }}
          >
            <Text class="text-base font-bold" style={{ textColor: APPS[0]!.accent }}>
              CHRONO
            </Text>
            <Text class="text-sm text-[#bfd4ec]">3D Tourbillon</Text>
          </View>

          <View
            class="absolute flex-col items-center justify-center active:bg-[#3a2666]"
            focusable
            onPress={() => selectApp(1)}
            style={{
              insetL: cx + 8,
              insetT: cy - 126,
              width: 140,
              height: 108,
              radius: 26,
              bgColor: APPS[1]!.cardBg,
              borderWidth: activeIdx() === 1 ? 3 : 1,
              borderColor: APPS[1]!.accent,
            }}
          >
            <Text class="text-base font-bold" style={{ textColor: APPS[1]!.accent }}>
              FATE D20
            </Text>
            <Text class="text-sm text-[#d6c7f5]">{"Dice & Oracle"}</Text>
          </View>

          <View
            class="absolute flex-col items-center justify-center active:bg-[#1e3566]"
            focusable
            onPress={() => selectApp(2)}
            style={{
              insetL: cx - 148,
              insetT: cy - 6,
              width: 140,
              height: 108,
              radius: 26,
              bgColor: APPS[2]!.cardBg,
              borderWidth: activeIdx() === 2 ? 3 : 1,
              borderColor: APPS[2]!.accent,
            }}
          >
            <Text class="text-base font-bold" style={{ textColor: APPS[2]!.accent }}>
              ORBIT
            </Text>
            <Text class="text-sm text-[#c7daf2]">Timing Lock</Text>
          </View>

          <View
            class="absolute flex-col items-center justify-center active:bg-[#224e73]"
            focusable
            onPress={() => selectApp(3)}
            style={{
              insetL: cx + 8,
              insetT: cy - 6,
              width: 140,
              height: 108,
              radius: 26,
              bgColor: APPS[3]!.cardBg,
              borderWidth: activeIdx() === 3 ? 3 : 1,
              borderColor: APPS[3]!.accent,
            }}
          >
            <Text class="text-base font-bold" style={{ textColor: APPS[3]!.accent }}>
              FOX PET
            </Text>
            <Text class="text-sm text-[#c4e6f5]">{"Buddy & Zen"}</Text>
          </View>

          {/* Hardware feature quick toggles (IMU Tilt & Speaker SFX) */}
          <View
            class="absolute items-center justify-center bg-[#13243e] active:bg-[#203c66]"
            focusable
            onPress={() => {
              setImuEnabled((v) => !v);
              pulse(16, 55);
            }}
            style={{
              insetL: cx - 122,
              insetT: cy + 116,
              width: 112,
              height: 38,
              radius: 19,
              borderWidth: 1,
              borderColor: imuEnabled() ? "#63e4d9" : "#3a4c66",
            }}
          >
            <Text class="text-sm font-bold" style={{ textColor: imuEnabled() ? "#63e4d9" : "#7d93ad" }}>
              Tilt {imuEnabled() ? "ON" : "OFF"}
            </Text>
          </View>

          <View
            class="absolute items-center justify-center bg-[#13243e] active:bg-[#203c66]"
            focusable
            onPress={() => {
              const next = !soundEnabled();
              setSoundEnabled(next);
              pulse(16, 55);
              if (next) chime(880, 45);
            }}
            style={{
              insetL: cx + 10,
              insetT: cy + 116,
              width: 112,
              height: 38,
              radius: 19,
              borderWidth: 1,
              borderColor: soundEnabled() ? "#f4bf4f" : "#3a4c66",
            }}
          >
            <Text class="text-sm font-bold" style={{ textColor: soundEnabled() ? "#f4bf4f" : "#7d93ad" }}>
              SFX {soundEnabled() ? "ON" : "OFF"}
            </Text>
          </View>

          {/* Close hub pill */}
          <View
            class="absolute items-center justify-center bg-[#1e314d] active:bg-[#2d4870]"
            focusable
            onPress={toggleLauncher}
            style={{
              insetL: cx - 54,
              insetT: cy + 166,
              width: 108,
              height: 36,
              radius: 18,
            }}
          >
            <Text class="text-sm font-bold text-white">Close</Text>
          </View>
        </View>
      </Show>
    </Screen>
  );
}
