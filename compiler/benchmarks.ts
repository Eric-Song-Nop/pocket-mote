import { Vector3 } from "three";
import { keys, type Actor } from "../examples/rig.ts";
import { emitActor, fixed } from "./format.ts";

// Keep local rotations, translations and bind pivots. No per-frame vertex buffers.
export function pack(name: string, actor: Actor, backdrop: number[]) {
  const { mesh, mixer, joints, clip, colors, faces } = actor;
  const { position, normal, skinIndex, skinWeight } = mesh.geometry.attributes;
  const vertices: string[] = [],
    frames: string[] = [];
  for (let i = 0; i < position.count; ++i) {
    const p = fixed(new Vector3().fromBufferAttribute(position, i).toArray(), 4096);
    const n = fixed(new Vector3().fromBufferAttribute(normal, i).toArray(), 127);
    const rgb = colors.slice(i * 3, i * 3 + 3);
    const a = skinIndex.getX(i),
      b = skinIndex.getY(i),
      w = Math.round(skinWeight.getY(i) * 255);
    vertices.push(`{{{${p}},{${n}},{${rgb}}},${a},${b},${w},0}`);
  }
  for (let i = 0; i < keys; i++) {
    mixer.setTime((i * clip.duration) / keys);
    for (const { bone } of joints)
      frames.push(`{{${fixed(bone.quaternion.toArray(), 32767)}},{${fixed(bone.position.toArray(), 4096)}}}`);
  }
  const pivots = joints.map((j) => `{{${fixed(j.pivot.toArray(), 4096)}},${j.parent}}`);
  return emitActor(name, vertices, faces, pivots, frames, clip.duration, backdrop);
}
