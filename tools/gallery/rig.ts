import { QuickJS } from "quickjs-wasi";
import * as THREE from "three";

type XYZ = [number, number, number];
type Bone = { name: string; pivot: XYZ; parent?: string | null };
type Pose = Record<string, { p?: XYZ; r?: XYZ }>;
type Binding = { bones: Bone[]; duration: number; weights: Record<string, number>[]; poses: Pose[] };

function xyz(value: XYZ, label: string) {
  if (!Array.isArray(value) || value.length !== 3 || !value.every(Number.isFinite))
    throw new Error(label + " needs three finite numbers");
  return new THREE.Vector3(...value);
}

// Only plain data crosses this boundary. The author supplies all the pivots,
// influence fields and pose functions. There is no default motion.
export async function evaluateRig(code: string, points: number[][]): Promise<Binding> {
  if (code.length > 64000) throw new Error("Rig source exceeds 64000 characters");
  const wasm = await Bun.file(require.resolve("quickjs-wasi/quickjs.wasm")).arrayBuffer();
  const until = Date.now() + 3000;
  using vm = await QuickJS.create({ wasm, memoryLimit: 32 << 20, interruptHandler: () => Date.now() >= until });
  const body = `"use strict";
${code}
;JSON.stringify({bones,duration,
  weights:${JSON.stringify(points)}.map(v=>weights(...v)),
  poses:Array.from({length:49},(_,k)=>pose(k/48))
},(key,v)=>{if (typeof v==='number'&&!Number.isFinite(v)) throw Error('Non-finite '+key); return v;})`;
  using output = vm.evalCode(body);
  return JSON.parse(output.toString());
}

export async function bindRig(mesh: THREE.Mesh, code: string, points: number[][]) {
  const data = await evaluateRig(code, points);
  const { bones, duration, weights, poses } = data;
  if (!Array.isArray(bones) || bones.length < 1 || bones.length > 31)
    throw new Error("Declare 1–31 bones, parents before children");
  if (!Number.isFinite(duration) || duration < 0.05 || duration > 120)
    throw new Error("duration must be in seconds, between 0.05 and 120");
  if (weights?.length !== points.length || poses?.length !== 49) throw new Error("Missing weights or poses");

  const ids = new Map<string, number>();
  const joints: THREE.Bone[] = [];
  const skin = new THREE.SkinnedMesh(mesh.geometry, mesh.material);
  for (const [i, desc] of bones.entries()) {
    const { name, parent, pivot } = desc;
    if (typeof name !== "string" || !/^[a-zA-Z][a-zA-Z0-9_]*$/.test(name) || ids.has(name))
      throw new Error("Use unique alphanumeric bone names, got " + name);
    const bone = new THREE.Bone();
    bone.name = name;
    bone.position.copy(xyz(pivot, name + ".pivot"));
    if (parent != null) {
      const id = ids.get(parent);
      if (id === undefined) throw new Error(name + " needs parent declared earlier: " + parent);
      bone.position.sub(xyz(bones[id].pivot, parent));
      joints[id].add(bone);
    } else skin.add(bone);
    joints.push(bone);
    ids.set(name, i);
  }
  const indices = new Uint16Array(points.length * 4);
  const values = new Float32Array(points.length * 4);
  let reduced = 0;
  for (const [i, entry] of weights.entries()) {
    if (!entry || typeof entry !== "object") throw new Error("weights must return a map at vertex " + i);
    const ordered = Object.entries(entry)
      .map(([name, w]) => {
        const id = ids.get(name);
        if (id === undefined || !Number.isFinite(w) || w < -1e-8)
          throw new Error("Invalid weight " + name + "=" + w + " at " + points[i].slice(0, 3));
        return { id, w };
      })
      .filter((v) => v.w > 1e-8)
      .sort((a, b) => b.w - a.w);
    if (!ordered.length) throw new Error("No nonzero weights at " + points[i].slice(0, 3));
    if (ordered.length > 2) reduced++;
    const sum = ordered[0].w + (ordered[1]?.w ?? 0);
    ordered.slice(0, 2).forEach(({ id, w }, k) => {
      indices[4 * i + k] = id;
      values[4 * i + k] = w / sum;
    });
  }
  mesh.geometry.setAttribute("skinIndex", new THREE.BufferAttribute(indices, 4));
  mesh.geometry.setAttribute("skinWeight", new THREE.BufferAttribute(values, 4));
  skin.updateMatrixWorld(true);
  skin.bind(new THREE.Skeleton(joints));
  const times = poses.map((_, k) => (k * duration) / 48);
  const tracks: THREE.KeyframeTrack[] = [];
  for (const pose of poses) {
    if (!pose || typeof pose !== "object") throw new Error("pose must return a map of bone names");
    for (const [name, value] of Object.entries(pose)) {
      if (!ids.has(name)) throw new Error("Unknown pose bone " + name);
      if (!value || typeof value !== "object" || Object.keys(value).some((k) => !["p", "r"].includes(k)))
        throw new Error(name + " expects {p:[x,y,z],r:[rx,ry,rz]}, both optional");
    }
  }
  for (const joint of joints) {
    const pos: number[] = [],
      rot: number[] = [];
    for (const pose of poses) {
      const { p = [0, 0, 0], r = [0, 0, 0] } = pose[joint.name] ?? {};
      pos.push(
        ...xyz(p, joint.name + ".p")
          .add(joint.position)
          .toArray()
      );
      const angles = xyz(r, joint.name + ".r");
      rot.push(...new THREE.Quaternion().setFromEuler(new THREE.Euler().setFromVector3(angles, "XYZ")).toArray());
    }
    if (
      new THREE.Vector3().fromArray(pos).distanceTo(new THREE.Vector3().fromArray(pos, 144)) > 1e-4 ||
      new THREE.Quaternion().fromArray(rot).angleTo(new THREE.Quaternion().fromArray(rot, 192)) > 1e-4
    )
      throw new Error("Discontinuous loop on " + joint.name + ", check pose(0) vs pose(1)");
    tracks.push(new THREE.VectorKeyframeTrack(joint.uuid + ".position", times, pos));
    tracks.push(new THREE.QuaternionKeyframeTrack(joint.uuid + ".quaternion", times, rot));
  }
  return { mesh: skin, clip: new THREE.AnimationClip("cycle", duration, tracks), bones, reduced };
}
