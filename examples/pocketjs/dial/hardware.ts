import { createSignal } from "solid-js";

interface StopwatchNative {
  imu?(): number[] | null;
  battery?(): { level: number; charging: boolean } | null;
  vibrate?(ms: number, strength?: number): void;
  tone?(freqHz: number, ms?: number): void;
}

interface MoteClock {
  now?(): number;
}

function bridge(): StopwatchNative | undefined {
  return (globalThis as { __stopwatch?: StopwatchNative }).__stopwatch;
}

export function nowMs(): number {
  const m = (globalThis as { __pocketMote?: MoteClock }).__pocketMote;
  return m?.now ? m.now() : Date.now();
}

export const [soundEnabled, setSoundEnabled] = createSignal(true);
export const [imuEnabled, setImuEnabled] = createSignal(true);
export const [hapticsEnabled, setHapticsEnabled] = createSignal(true);

export function pulse(ms: number, strength = 60): void {
  if (!hapticsEnabled()) return;
  bridge()?.vibrate?.(ms, strength);
}

export function chime(freqHz: number, ms = 55): void {
  if (!soundEnabled()) return;
  bridge()?.tone?.(freqHz, ms);
}

export function readBattery(): { level: number; charging: boolean } {
  const b = bridge()?.battery?.();
  if (!b) return { level: 100, charging: false };
  return { level: Math.max(0, Math.min(100, Math.round(b.level))), charging: !!b.charging };
}

export interface ImuReading {
  ax: number;
  ay: number;
  az: number;
  gx: number;
  gy: number;
  gz: number;
}

export function readImu(): ImuReading | null {
  const raw = bridge()?.imu?.();
  if (!raw || raw.length < 6) return null;
  return {
    ax: raw[0] ?? 0,
    ay: raw[1] ?? 0,
    az: raw[2] ?? 1,
    gx: raw[3] ?? 0,
    gy: raw[4] ?? 0,
    gz: raw[5] ?? 0,
  };
}

/** Smooth IMU tilt helper with deadzone (so flat resting watch stays motionless) and shake detector. */
export function createImuTracker() {
  let smoothYaw = 0;
  let smoothPitch = 0;
  let lastShakeAt = 0;

  return {
    sample(onShake?: () => void): { yaw: number; pitch: number } {
      const sample = readImu();
      if (!sample) return { yaw: 0, pitch: 0 };

      const mag = Math.hypot(sample.ax, sample.ay, sample.az);
      const t = nowMs();
      if (onShake && mag > 2.05 && t - lastShakeAt > 650) {
        lastShakeAt = t;
        onShake();
      }

      if (!imuEnabled()) {
        smoothYaw *= 0.85;
        smoothPitch *= 0.85;
        if (Math.abs(smoothYaw) < 0.004) smoothYaw = 0;
        if (Math.abs(smoothPitch) < 0.004) smoothPitch = 0;
        return { yaw: smoothYaw, pitch: smoothPitch };
      }

      // Apply a small resting deadzone so table vibrations don't wake the 3D rasterizer.
      const tx = Math.abs(sample.ax) > 0.07 ? Math.max(-0.8, Math.min(0.8, sample.ax)) * 0.55 : 0;
      const ty = Math.abs(sample.ay) > 0.07 ? Math.max(-0.8, Math.min(0.8, sample.ay)) * 0.48 : 0;
      smoothYaw += (tx - smoothYaw) * 0.16;
      smoothPitch += (ty - smoothPitch) * 0.16;
      if (Math.abs(smoothYaw) < 0.005) smoothYaw = 0;
      if (Math.abs(smoothPitch) < 0.005) smoothPitch = 0;
      return { yaw: smoothYaw, pitch: smoothPitch };
    },
  };
}

export function formatChrono(ms: number): string {
  const clamped = Math.max(0, Math.floor(ms));
  const mins = Math.floor(clamped / 60000);
  const secs = Math.floor((clamped % 60000) / 1000);
  const cs = Math.floor((clamped % 1000) / 10);
  const mm = mins < 10 ? "0" + mins : String(mins);
  const ss = secs < 10 ? "0" + secs : String(secs);
  const cc = cs < 10 ? "0" + cs : String(cs);
  return mm + ":" + ss + "." + cc;
}
