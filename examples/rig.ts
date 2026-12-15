// A right-handed rest pose, +Y up, +Z toward the camera. All pivots below
// are in mesh space. Bind-pose bone axes are parallel to the mesh axes.
import {
  AnimationClip,
  AnimationMixer,
  Bone,
  Color,
  MeshLambertMaterial,
  BufferGeometry,
  Euler,
  Float32BufferAttribute,
  Quaternion,
  QuaternionKeyframeTrack,
  Skeleton,
  SkinnedMesh,
  Uint16BufferAttribute,
  Vector3,
  VectorKeyframeTrack,
} from "three";

export type XYZ = [number, number, number];
type Skin = number | [number, number, number]; // first bone, second bone, share of second
type Motion = (t: number) => { rotation?: XYZ; offset?: XYZ };
export const keys = 48;
export const tau = 2 * Math.PI;

export class Rig {
  private joints: { bone: Bone; pivot: Vector3; parent: number; motion?: Motion }[] = [];
  private positions: number[] = [];
  private indices: number[] = [];
  private weights: number[] = [];
  private colors: number[] = [];
  private faces: number[][] = [];

  constructor() {
    this.joint("world", -1, [0, 0, 0]);
  }

  joint(name: string, parent: number, at: XYZ, motion?: Motion) {
    const pivot = new Vector3(...at),
      bone = new Bone();
    bone.name = name;
    if (parent >= 0) {
      this.joints[parent].bone.add(bone);
      bone.position.subVectors(pivot, this.joints[parent].pivot);
    }
    return this.joints.push({ bone, pivot, parent, motion }) - 1;
  }

  private point(p: Vector3, color: number, skin: Skin) {
    const [a, b, w] = typeof skin === "number" ? [skin, skin, 0] : skin;
    if (!this.joints[a] || !this.joints[b] || !(w >= 0 && w <= 1)) throw new Error("Invalid skin");
    this.indices.push(a, b, 0, 0);
    this.weights.push(1 - w, w, 0, 0);
    this.colors.push(color >> 16, (color >> 8) & 255, color & 255);
    return this.positions.push(...p.toArray()) / 3 - 1;
  }

  // Consecutive ellipses in a plane perpendicular to the sweep axis. A pole
  // uses one vertex, and a repeated index suppresses the second triangle.
  loft(axis: XYZ, sides: number, rings: [XYZ, number, number, number | ((angle: number) => number), Skin?][]) {
    const dir = new Vector3(...axis).normalize();
    const u = new Vector3(0, 1, 0);
    if (Math.abs(dir.y) > 0.9) u.set(1, 0, 0);
    const v = new Vector3().crossVectors(dir, u).normalize();
    u.crossVectors(v, dir);
    let prev: number[] = [];
    for (const [center, r, s, color, skin = 0] of rings) {
      const row: number[] = [];
      for (let i = 0; i < sides; i++) {
        const angle = (tau * i) / sides;
        const p = new Vector3(...center)
          .addScaledVector(u, r * Math.cos(angle))
          .addScaledVector(v, s * Math.sin(angle));
        row.push(this.point(p, typeof color === "number" ? color : color(angle), skin));
        if (!r && !s) break;
      }
      if (prev.length) {
        for (let i = 0; i < sides; i++) {
          const j = (i + 1) % sides;
          const a = prev[i % prev.length],
            b = prev[j % prev.length],
            c = row[j % row.length],
            d = row[i % row.length];
          // Triangles are (a,b,d), (b,c,d).
          this.faces.push([a, b, c, d]);
        }
      }
      prev = row;
    }
  }

  ball(center: XYZ, radii: XYZ, color: number, skin: Skin = 0, n = 8, m = 4) {
    const [x, y, z] = center,
      [rx, ry, rz] = radii;
    this.loft(
      [0, 1, 0],
      n,
      Array.from({ length: m + 1 }, (_, i) => {
        const a = (Math.PI * i) / m;
        const r = i === 0 || i === m ? 0 : Math.sin(a);
        return [[x, y - ry * Math.cos(a), z], rx * r, rz * r, color, skin];
      }),
    );
  }

  stem(a: XYZ, b: XYZ, r: number, s: number, color: number, skin: Skin = 0, n = 6) {
    this.loft([b[0] - a[0], b[1] - a[1], b[2] - a[2]], n, [
      [a, r, r, color, skin],
      [b, s, s, color, skin],
    ]);
  }

  finish(seconds: number) {
    const geometry = new BufferGeometry();
    geometry.setAttribute("position", new Float32BufferAttribute(this.positions, 3));
    geometry.setAttribute("skinIndex", new Uint16BufferAttribute(this.indices, 4));
    geometry.setAttribute("skinWeight", new Float32BufferAttribute(this.weights, 4));
    geometry.setIndex(this.faces.flatMap(([a, b, c, d]) => [a, b, d, b, c, d]));
    geometry.computeVertexNormals();
    const tint = [];
    for (let i = 0; i < this.colors.length; i += 3) {
      const hex = (this.colors[i] << 16) | (this.colors[i + 1] << 8) | this.colors[i + 2];
      tint.push(...new Color(hex).toArray());
    }
    geometry.setAttribute("color", new Float32BufferAttribute(tint, 3));
    const mesh = new SkinnedMesh(geometry, new MeshLambertMaterial({ vertexColors: true }));
    mesh.add(this.joints[0].bone);
    mesh.updateMatrixWorld(true);
    mesh.bind(new Skeleton(this.joints.map((j) => j.bone)));
    const times = Array.from({ length: keys + 1 }, (_, i) => (i * seconds) / keys);
    const tracks = [];
    for (const { bone, motion } of this.joints) {
      if (!motion) continue;
      const quats = [],
        positions = [];
      for (let i = 0; i <= keys; i++) {
        const { rotation = [0, 0, 0], offset = [0, 0, 0] } = motion((i % keys) / keys);
        quats.push(...new Quaternion().setFromEuler(new Euler(...rotation)).toArray());
        positions.push(...new Vector3(...offset).add(bone.position).toArray());
      }
      tracks.push(new QuaternionKeyframeTrack(bone.name + ".quaternion", times, quats));
      tracks.push(new VectorKeyframeTrack(bone.name + ".position", times, positions));
    }
    const clip = new AnimationClip("loop", seconds, tracks);
    mesh.animations.push(clip);
    const mixer = new AnimationMixer(mesh);
    mixer.clipAction(clip).play();
    return { mesh, mixer, clip, joints: this.joints, faces: this.faces, colors: this.colors };
  }
}

export type Actor = ReturnType<Rig["finish"]>;
