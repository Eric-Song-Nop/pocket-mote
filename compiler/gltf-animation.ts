import * as THREE from "three";
import { type Gltf, readAccessor } from "./gltf-data.ts";

// glTF stores [in tangent, value, out tangent] at each key, not the
// auto-computed tangents of Three's InterpolateSmooth. Tangents are per second.
class Spline extends THREE.Interpolant {
  copySampleValue_(i: number) {
    const n = this.valueSize;
    this.resultBuffer.set(this.sampleValues.subarray((3 * i + 1) * n, (3 * i + 2) * n));
    return this.resultBuffer;
  }

  interpolate_(i: number, t0: number, time: number, t1: number) {
    const dt = t1 - t0;
    const u = (time - t0) / dt,
      v = 1 - u;
    const n = this.valueSize,
      values = this.sampleValues;
    for (let c = 0; c < n; c++) {
      const k = i * 3 * n + c;
      this.resultBuffer[c] =
        v * v * ((1 + 2 * u) * values[k - 2 * n] + u * dt * values[k - n]) +
        u * u * ((1 + 2 * v) * values[k + n] - v * dt * values[k]);
    }
    if (n === 4) new THREE.Quaternion().fromArray(this.resultBuffer).normalize().toArray(this.resultBuffer);
    return this.resultBuffer;
  }
}

export type ClipSelector = string | number | false;

/** Read just the chosen loop. An unsupported channel in another clip must not block it. */
export function readAnimation(
  gltf: Gltf,
  bin: Uint8Array,
  nodes: Map<number, THREE.Bone>,
  selector?: ClipSelector,
) {
  const animations = gltf.animations ?? [];
  const names = animations.map((a, i) => a.name || "animation_" + i);
  if (selector === false || (selector === undefined && !names.length)) return { names, clip: undefined };
  const index = typeof selector === "string" ? names.indexOf(selector) : selector ?? 0;
  const animation = animations[index];
  if (!animation || (typeof selector === "string" && names.lastIndexOf(selector) !== index)) {
    throw new Error(
      `Unknown or ambiguous GLB clip "${selector}". Choose by index: ` +
        (names.map((name, i) => `${i}=${name}`).join(", ") || "no animations"),
    );
  }

  const tracks: THREE.KeyframeTrack[] = [];
  let duration = 0;
  for (const { sampler, target } of animation.channels) {
    const node = target.node === undefined ? undefined : nodes.get(target.node);
    if (!node) {
      if (target.node !== undefined && gltf.nodes?.[target.node]) continue; // another scene
      throw new Error(`Invalid animation target in "${names[index]}"`);
    }
    const path = target.path;
    if (!node.matrixAutoUpdate)
      throw new Error(`GLB animation targets matrix node "${node.name}", expected TRS`);
    if (path !== "translation" && path !== "rotation" && path !== "scale") {
      throw new Error(`Unsupported GLB animation path "${path}" in "${names[index]}"`);
    }
    const data = animation.samplers[sampler];
    if (!data) throw new Error(`Missing animation sampler ${sampler}`);
    const { input, output, interpolation = "LINEAR" } = data;
    const cubic = interpolation === "CUBICSPLINE";
    if (!cubic && interpolation !== "STEP" && interpolation !== "LINEAR") {
      throw new Error(`Unsupported GLB interpolation: ${interpolation}`);
    }
    const times = readAccessor(gltf, bin, input);
    const values = readAccessor(gltf, bin, output);
    const rotation = path === "rotation";
    const width = rotation ? 4 : 3;
    if (
      gltf.accessors![input].type !== "SCALAR" ||
      gltf.accessors![input].componentType !== 5126 ||
      times.some((t, i) => !Number.isFinite(t) || t < 0 || (i > 0 && t <= times[i - 1])) ||
      gltf.accessors![output].type !== (rotation ? "VEC4" : "VEC3") ||
      values.length !== times.length * width * (cubic ? 3 : 1) ||
      !values.every(Number.isFinite)
    ) {
      throw new Error(`Invalid GLB animation sampler ${sampler} in "${names[index]}"`);
    }
    duration = Math.max(duration, times[times.length - 1]);
    if (rotation) {
      // In particular, quantized signed components need renormalization
      // after decoding. Never normalize a cubic spline's tangents.
      const q = new THREE.Quaternion();
      for (let i = cubic ? 4 : 0; i < values.length; i += cubic ? 12 : 4) {
        q.fromArray(values, i);
        if (!q.lengthSq()) throw new Error(`Zero quaternion in GLB clip "${names[index]}"`);
        q.normalize().toArray(values, i);
      }
    }
    if (path === "scale") {
      // Many exporters key the unchanged bind scale on every bone.
      if (
        values.some((value, i) => {
          const tangent = cubic && Math.floor(i / 3) % 3 !== 1;
          return Math.abs(value - (tangent ? 0 : node.scale.getComponent(i % 3))) > 1e-6;
        })
      )
        throw new Error(`Animated scale is unsupported in GLB clip "${names[index]}" (${node.name})`);
      continue;
    }

    // UUIDs avoid ambiguous tracks on unnamed joints and repeated bone names.
    const mode = interpolation === "STEP" ? THREE.InterpolateDiscrete : THREE.InterpolateLinear;
    const track = rotation
      ? new THREE.QuaternionKeyframeTrack(node.uuid + ".quaternion", times, values, mode)
      : new THREE.VectorKeyframeTrack(node.uuid + ".position", times, values, mode);
    if (cubic) {
      Object.assign(track, {
        getValueSize: () => width,
        createInterpolant: (result?: THREE.TypedArray) => new Spline(times, values, width, result),
      });
    }
    tracks.push(track);
  }
  if (!tracks.length || !duration)
    throw new Error(`GLB clip "${names[index]}" has no playable motion in this scene`);
  return { names, clip: new THREE.AnimationClip(names[index], duration, tracks) };
}
