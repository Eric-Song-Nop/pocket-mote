// Shared studio helpers: load a Meshy GLB into Mote budget, lift vertex colours,
// build a real THREE.Skeleton / SkinnedMesh with exactly two influences per
// vertex, and bake 48-key looping clips from procedural pose functions.
import { join } from "node:path";
import * as THREE from "three";
import { loadGlb } from "../../../compiler/gltf.ts";

export type Vec3 = [number, number, number];
export type BonePose = { pos?: Vec3; rot?: Vec3 };
export type Pose = Record<string, BonePose>;

const clamp01 = (x: number) => (x < 0 ? 0 : x > 1 ? 1 : x);

/** Smooth C1 step between a and b (a may be greater than b for a falling edge). */
export function smooth(a: number, b: number, x: number) {
  const t = clamp01((x - a) / (b - a));
  return t * t * (3 - 2 * t);
}

/** Periodic C1 pulse on phase p in [0,1): 1 at center, 0 outside +-half. */
export function bump(p: number, center: number, half: number) {
  const d = Math.abs((((p - center + 0.5) % 1) + 1) % 1 - 0.5);
  if (d >= half) return 0;
  const t = 1 - d / half;
  return t * t * (3 - 2 * t);
}

export interface Model {
  name: string;
  geometry: THREE.BufferGeometry;
  material: THREE.Material;
}

export async function loadPiece(name: string, lift = 1): Promise<Model> {
  const { mesh } = await loadGlb(join(import.meta.dir, "models", name + ".glb"), {
    clip: false,
    size: 1.9,
    vertices: 2780,
    triangles: 5600,
  });
  mesh.geometry.center();
  const colors = mesh.geometry.getAttribute("color") as THREE.BufferAttribute;
  const c = new THREE.Color();
  for (let i = 0; i < colors.count; ++i) {
    c.fromBufferAttribute(colors, i);
    // Lift dark paint values without shifting hue or clipping whites.
    const value = Math.max(c.r, c.g, c.b);
    if (value > 0) c.multiplyScalar(Math.pow(value, -0.5 * lift));
    colors.setXYZ(i, c.r, c.g, c.b);
  }
  colors.needsUpdate = true;
  const material = Array.isArray(mesh.material) ? mesh.material[0]! : mesh.material;
  return { name, geometry: mesh.geometry, material };
}

/** Fixed stage shared by the three pieces: deep background, camera, key + ambient. */
export function stage(scene: THREE.Scene, zoom = 1.04, ambient = 1.05) {
  scene.background = new THREE.Color(0x141820);
  const camera = new THREE.PerspectiveCamera(34, 1, 0.5, 12);
  camera.position.set(0, 0.6, 4.05);
  camera.lookAt(0, 0, 0);
  camera.zoom = zoom;
  camera.updateProjectionMatrix();
  const key = new THREE.DirectionalLight(0xfff3e5, 2.3);
  key.position.set(-3, 5, 4);
  scene.add(camera, key, new THREE.AmbientLight(0xfffaff, ambient));
  return camera;
}

export class Rig {
  bones: THREE.Bone[] = [];
  pivots: THREE.Vector3[] = [];
  index: Record<string, number> = {};
  skinned!: THREE.SkinnedMesh;

  /** Declare a bone at a world-space (rest) pivot, parented to an existing bone. */
  bone(name: string, parent: string | null, x: number, y: number, z: number) {
    const bone = new THREE.Bone();
    bone.name = name;
    const world = new THREE.Vector3(x, y, z);
    if (parent === null) {
      bone.position.copy(world);
    } else {
      const pi = this.index[parent]!;
      bone.position.copy(world).sub(this.pivots[pi]!);
      this.bones[pi]!.add(bone);
    }
    this.index[name] = this.bones.length;
    this.bones.push(bone);
    this.pivots.push(world);
    return this;
  }

  /**
   * Skin the model. `weights` returns (boneIndex, weight) candidates per vertex;
   * the two largest are kept and normalised, so every vertex has 1..2 unit
   * influences and an untouched vertex falls back to the root bone.
   */
  bind(model: Model, weights: (x: number, y: number, z: number) => Array<[number, number]>) {
    const geometry = model.geometry;
    const pos = geometry.getAttribute("position") as THREE.BufferAttribute;
    const skinIndex = new Uint16Array(pos.count * 4);
    const skinWeight = new Float32Array(pos.count * 4);
    for (let i = 0; i < pos.count; ++i) {
      const cand = weights(pos.getX(i), pos.getY(i), pos.getZ(i))
        .filter((e) => e[1] > 1e-4)
        .sort((a, b) => b[1] - a[1])
        .slice(0, 2);
      const base = i * 4;
      if (cand.length === 0) {
        skinIndex[base] = 0;
        skinWeight[base] = 1;
        continue;
      }
      let sum = 0;
      for (const e of cand) sum += e[1];
      for (let k = 0; k < cand.length; ++k) {
        const e = cand[k]!;
        skinIndex[base + k] = e[0];
        skinWeight[base + k] = e[1] / sum;
      }
    }
    geometry.setAttribute("skinIndex", new THREE.Uint16BufferAttribute(skinIndex, 4));
    geometry.setAttribute("skinWeight", new THREE.Float32BufferAttribute(skinWeight, 4));
    const skinned = new THREE.SkinnedMesh(geometry, model.material);
    skinned.name = model.name;
    skinned.frustumCulled = false;
    skinned.add(this.bones[0]!);
    skinned.updateMatrixWorld(true);
    this.skinned = skinned;
    skinned.bind(new THREE.Skeleton(this.bones));
    return skinned;
  }

  /** Bake a seamless loop: `steps` keys, last key identical to the first. */
  clip(name: string, seconds: number, steps: number, pose: (p: number, t: number) => Pose) {
    const times: number[] = [];
    const positions: number[][] = this.bones.map(() => []);
    const rotations: number[][] = this.bones.map(() => []);
    const euler = new THREE.Euler(0, 0, 0, "YXZ");
    const quat = new THREE.Quaternion();
    for (let i = 0; i <= steps; ++i) {
      const p = (i % steps) / steps;
      times.push((seconds * i) / steps);
      const frame = pose(p, seconds * p);
      for (let b = 0; b < this.bones.length; ++b) {
        const bone = this.bones[b]!;
        const key = frame[bone.name];
        const d = key?.pos ?? [0, 0, 0];
        positions[b]!.push(bone.position.x + d[0], bone.position.y + d[1], bone.position.z + d[2]);
        const r = key?.rot ?? [0, 0, 0];
        quat.setFromEuler(euler.set(r[0], r[1], r[2], "YXZ"));
        rotations[b]!.push(quat.x, quat.y, quat.z, quat.w);
      }
    }
    const tracks: THREE.KeyframeTrack[] = [];
    for (let b = 0; b < this.bones.length; ++b) {
      const id = this.bones[b]!.name;
      tracks.push(new THREE.VectorKeyframeTrack(id + ".position", times, positions[b]!));
      tracks.push(new THREE.QuaternionKeyframeTrack(id + ".quaternion", times, rotations[b]!));
    }
    return new THREE.AnimationClip(name, seconds, tracks);
  }
}
