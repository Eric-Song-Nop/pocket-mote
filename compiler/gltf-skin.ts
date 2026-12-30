import * as THREE from "three";
import { type Gltf, readAccessor } from "./gltf-data.ts";

/** Keep non-joint parents, too. They can carry the armature's transform or root motion. */
export function sceneGraph(gltf: Gltf) {
  const nodes = new Map<number, THREE.Bone>();
  const root = new THREE.Group();
  const visit = (index: number, parent: THREE.Object3D) => {
    const data = gltf.nodes?.[index];
    if (!data || nodes.has(index)) throw new Error(`Missing or repeated GLB scene node ${index}`);
    const node = new THREE.Bone();
    node.name = data.name || "node_" + index;
    if (data.matrix) {
      node.matrix.fromArray(data.matrix).decompose(node.position, node.quaternion, node.scale);
      node.matrixAutoUpdate = false; // matrix nodes are static in glTF
    } else {
      if (data.translation) node.position.fromArray(data.translation);
      if (data.rotation) node.quaternion.fromArray(data.rotation);
      if (data.scale) node.scale.fromArray(data.scale);
    }
    nodes.set(index, node);
    parent.add(node);
    for (const child of data.children ?? []) visit(child, node);
  };
  let roots = gltf.scenes?.[gltf.scene ?? 0]?.nodes;
  if (!roots) {
    const children = new Set(gltf.nodes?.flatMap((n) => n.children ?? []));
    roots = gltf.nodes?.map((_, i) => i).filter((i) => !children.has(i)) ?? [];
  }
  for (const index of roots) visit(index, root);
  root.updateMatrixWorld(true);
  return { root, nodes };
}

// Keep all contributions until after midpoint subdivision. Joint numbers
// are global across skins, even when two skins have overlapping local IDs.
export type Weights = Map<number, number>;
export type Blend = readonly [a: number, b: number, weightB: number];

export function midpointWeights(a: Weights, b: Weights) {
  if (a === b) return a;
  const mid = new Map<number, number>();
  for (const [i, w] of a) mid.set(i, w / 2);
  for (const [i, w] of b) mid.set(i, (mid.get(i) ?? 0) + w / 2);
  return mid;
}

export function strongestPair(weights: Weights): Blend {
  const [[a, wa], [b, wb] = [a, 0]] = [...weights].sort(([i, x], [j, y]) => y - x || i - j);
  return [a, b, wb / (wa + wb)];
}

interface Binding {
  first: number;
  count: number;
  basis: THREE.Matrix4;
}

export class GlbRig {
  private readonly bindings = new Map<number, Binding>();
  private readonly bones: THREE.Bone[] = [];
  private readonly inverses: THREE.Matrix4[] = [];

  constructor(
    private readonly gltf: Gltf,
    private readonly bin: Uint8Array,
    private readonly graph: ReturnType<typeof sceneGraph>,
  ) {}

  private binding(nodeIndex: number, skinIndex?: number): Binding {
    // A rigid accessory gets a single transform that follows its own node.
    const id = skinIndex ?? -(nodeIndex + 1);
    const cached = this.bindings.get(id);
    if (cached) return cached;
    const first = this.bones.length;
    let basis: THREE.Matrix4;
    if (skinIndex === undefined) {
      const node = this.graph.nodes.get(nodeIndex)!;
      basis = node.matrixWorld;
      this.bones.push(node);
      this.inverses.push(basis.clone().invert());
    } else {
      const skin = this.gltf.skins?.[skinIndex];
      if (!skin?.joints.length) throw new Error(`Missing or empty GLB skin ${skinIndex}`);
      const ibm = skin.inverseBindMatrices;
      if (ibm !== undefined) {
        const a = this.gltf.accessors?.[ibm];
        if (!a || a.type !== "MAT4" || a.componentType !== 5126 || a.count < skin.joints.length)
          throw new Error(`Invalid inverse bind matrices for GLB skin ${skinIndex}`);
      }
      const matrices = ibm === undefined ? undefined : readAccessor(this.gltf, this.bin, ibm);
      skin.joints.forEach((index, i) => {
        const bone = this.graph.nodes.get(index);
        if (!bone) throw new Error(`Skin ${skinIndex} joint ${index} is outside the active scene`);
        this.bones.push(bone);
        this.inverses.push(matrices ? new THREE.Matrix4().fromArray(matrices, i * 16) : new THREE.Matrix4());
      });
      // glTF skins use jointWorld * inverseBind * position, regardless of
      // the mesh node transform. Factor out a common rest basis (including
      // exported units) so only rigid deltas reach Mote's sampled palette.
      basis = this.bones[first].matrixWorld.clone().multiply(this.inverses[first]);
      const undo = basis.clone().invert();
      for (let i = first; i < this.inverses.length; i++) this.inverses[i].multiply(undo);
    }
    if (!basis.determinant()) throw new Error(`Singular GLB bind transform on node ${nodeIndex}`);
    const binding = { first, count: this.bones.length - first, basis };
    this.bindings.set(id, binding);
    return binding;
  }

  primitive(nodeIndex: number, attributes: Record<string, number>, count: number) {
    const skin = this.gltf.nodes![nodeIndex].skin;
    const binding = this.binding(nodeIndex, skin);
    if (skin === undefined) {
      const rigid = new Map([[binding.first, 1]]);
      return { basis: binding.basis, weights: Array<Weights>(count).fill(rigid) };
    }
    const weights = Array.from({ length: count }, () => new Map<number, number>());
    const sets = new Set(
      Object.keys(attributes)
        .filter((s) => /^(JOINTS|WEIGHTS)_\d+$/.test(s))
        .map((s) => s.split("_")[1]),
    );
    if (!sets.has("0")) throw new Error(`Skin ${skin} needs JOINTS_0 and WEIGHTS_0`);
    for (const set of sets) {
      const ji = attributes["JOINTS_" + set],
        wi = attributes["WEIGHTS_" + set];
      const j = this.gltf.accessors?.[ji],
        w = this.gltf.accessors?.[wi];
      if (
        !j ||
        !w ||
        j.type !== "VEC4" ||
        w.type !== "VEC4" ||
        j.count !== count ||
        w.count !== count ||
        j.normalized ||
        ![5121, 5123].includes(j.componentType) ||
        !(w.componentType === 5126 || (w.normalized && [5121, 5123].includes(w.componentType)))
      ) {
        throw new Error(`Invalid JOINTS_${set} / WEIGHTS_${set} for GLB skin ${skin}`);
      }
      const indices = readAccessor(this.gltf, this.bin, ji);
      const values = readAccessor(this.gltf, this.bin, wi);
      for (let i = 0; i < values.length; i++) {
        const value = values[i];
        if (value === 0) continue;
        if (!Number.isFinite(value) || value < 0 || indices[i] >= binding.count)
          throw new Error(`Invalid joint index or weight on GLB skin ${skin} vertex ${i >> 2}`);
        const joint = binding.first + indices[i];
        const row = weights[i >> 2];
        row.set(joint, (row.get(joint) ?? 0) + value);
      }
    }
    for (const row of weights) {
      let sum = 0;
      for (const value of row.values()) sum += value;
      if (!sum) throw new Error(`Zero total weight on GLB skin ${skin}`);
      for (const [id, value] of row) row.set(id, value / sum);
    }
    return { basis: binding.basis, weights };
  }

  private pose(positions: number[], blends: Blend[], visit: (p: THREE.Vector3, i: number) => void) {
    const pose = this.bones.map((bone, i) => bone.matrixWorld.clone().multiply(this.inverses[i]));
    const p = new THREE.Vector3(),
      q = new THREE.Vector3();
    blends.forEach(([a, b, w], i) => {
      p.fromArray(positions, i * 3);
      if (w) q.copy(p).applyMatrix4(pose[b]);
      p.applyMatrix4(pose[a]);
      if (w) p.lerp(q, w);
      visit(p, i);
    });
  }

  // In a posed file (or one with implicit identity inverse binds), the
  // visible rest bounds need not match the raw bind-space positions.
  restBounds(positions: number[], blends: Blend[]) {
    const box = new THREE.Box3();
    this.pose(positions, blends, (p) => box.expandByPoint(p));
    return box;
  }

  // Preserve bends in otherwise flat, single-color regions. Measure actual
  // displacement instead of treating arbitrary joint IDs as numeric distances.
  motionAttributes(
    clip: THREE.AnimationClip,
    positions: number[],
    blends: Blend[],
    colors: Float32Array,
    extent: number,
  ) {
    const attributes = new Float32Array(blends.length * 12);
    for (let i = 0; i < blends.length; i++) attributes.set(colors.subarray(3 * i, 3 * i + 3), 12 * i);
    const mixer = new THREE.AnimationMixer(this.graph.root);
    mixer.clipAction(clip).play();
    try {
      for (let key = 1; key <= 3; key++) {
        mixer.setTime((clip.duration * key) / 4);
        this.graph.root.updateMatrixWorld(true);
        this.pose(positions, blends, (p, i) => {
          for (let c = 0; c < 3; c++)
            attributes[12 * i + 3 * key + c] = (p.getComponent(c) - positions[3 * i + c]) / extent;
        });
      }
    } finally {
      mixer.stopAllAction();
      this.graph.root.updateMatrixWorld(true);
    }
    return attributes;
  }

  // Optional, lossy fallback for detailed rigs (e.g. finger joints). Keep
  // independent roots separate, and never redirect across skin boundaries.
  fold(blends: Blend[], budget: number) {
    if (!Number.isInteger(budget) || budget < 1 || budget > 31)
      throw new Error("GLB joint budget must be an integer from 1 to 31");
    const mass = new Map<number, number>();
    for (const [a, b, w] of blends) {
      mass.set(a, (mass.get(a) ?? 0) + 1 - w);
      if (w) mass.set(b, (mass.get(b) ?? 0) + w);
    }
    const excess = mass.size - budget;
    if (excess <= 0) return 0;
    const parents = new Map<number, number>();
    for (const { first, count } of this.bindings.values()) {
      const ids = new Map<THREE.Object3D, number>();
      for (let i = first; i < first + count; i++) {
        if (mass.has(i)) ids.set(this.bones[i], i);
      }
      for (const [bone, id] of ids) {
        let parent = bone.parent;
        while (parent && !ids.has(parent)) parent = parent.parent;
        if (parent) parents.set(id, ids.get(parent)!);
      }
    }
    if (parents.size < excess) throw new Error(`Cannot fit independent GLB roots in ${budget} joints`);
    const kept = (id: number) => {
      while (!mass.has(id)) id = parents.get(id)!;
      return id;
    };
    while (mass.size > budget) {
      let drop = -1,
        least = Infinity;
      for (const [id, weight] of mass) {
        if (weight < least && parents.has(id)) {
          least = weight;
          drop = id;
        }
      }
      mass.delete(drop);
      const parent = kept(drop);
      mass.set(parent, mass.get(parent)! + least);
    }
    blends.forEach(([a, b, w], i) => {
      const x = kept(a),
        y = kept(b);
      blends[i] = [x, y, x === y ? 0 : w];
    });
    return excess;
  }

  bind(geometry: THREE.BufferGeometry, material: THREE.Material, blends: Blend[], normalize: THREE.Matrix4) {
    const ids = new Uint16Array(blends.length * 4);
    const weights = new Float32Array(blends.length * 4);
    if (this.bones.length > 65536) throw new Error("Too many GLB skin joints");
    blends.forEach(([a, b, w], i) => {
      ids[i * 4] = a;
      ids[i * 4 + 1] = b;
      weights[i * 4] = 1 - w;
      weights[i * 4 + 1] = w;
    });
    geometry.setAttribute("skinIndex", new THREE.BufferAttribute(ids, 4));
    geometry.setAttribute("skinWeight", new THREE.BufferAttribute(weights, 4));
    const mesh = new THREE.SkinnedMesh(geometry, material);
    // The converter already normalized positions. Conjugate the joint
    // transforms by the same matrix, leaving local animation tracks intact.
    this.graph.root.applyMatrix4(normalize);
    mesh.add(this.graph.root);
    const undo = normalize.clone().invert();
    const inverses = this.inverses.map((m) => m.clone().multiply(undo));
    mesh.bind(new THREE.Skeleton(this.bones, inverses), new THREE.Matrix4());
    mesh.updateMatrixWorld(true);
    return mesh;
  }
}
