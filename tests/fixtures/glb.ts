import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { Matrix4 } from "three";
import type { Gltf } from "../../compiler/gltf-data.ts";

// Small self-contained glTF files. Exercise the actual binary reader, with
// no asset downloads, platform-specific paths or exporter dependencies.
type ArrayData = Float32Array | Uint8Array | Uint16Array;
export class Glb {
  readonly json = {
    asset: { version: "2.0" },
    scene: 0,
    scenes: [{ nodes: [0] }],
    nodes: [{ mesh: 0 }],
    skins: [],
    meshes: [{ primitives: [{ attributes: {} }] }],
    bufferViews: [],
    accessors: [],
    animations: [],
  } as Required<
    Pick<
      Gltf,
      "asset" | "scene" | "scenes" | "nodes" | "skins" | "meshes" | "bufferViews" | "accessors" | "animations"
    >
  > &
    Gltf;
  private chunks: Buffer[] = [];
  private length = 0;
  readonly attributes = this.json.meshes[0].primitives[0].attributes;

  view(bytes: Uint8Array) {
    const index =
      this.json.bufferViews.push({ buffer: 0, byteOffset: this.length, byteLength: bytes.byteLength }) - 1;
    const padded = Buffer.alloc((bytes.byteLength + 3) & ~3);
    padded.set(bytes);
    this.chunks.push(padded);
    this.length += padded.length;
    return index;
  }

  data(type: string, values: ArrayData | number[], normalized = false) {
    const array = Array.isArray(values) ? new Float32Array(values) : values;
    const components = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 }[type]!;
    const componentType = array instanceof Float32Array ? 5126 : array instanceof Uint16Array ? 5123 : 5121;
    return (
      this.json.accessors.push({
        type,
        componentType,
        normalized,
        count: array.length / components,
        bufferView: this.view(new Uint8Array(array.buffer, array.byteOffset, array.byteLength)),
      }) - 1
    );
  }

  bytes() {
    const json = Buffer.from(JSON.stringify({ ...this.json, buffers: [{ byteLength: this.length }] }));
    const padded = Buffer.alloc((json.length + 3) & ~3, 32);
    padded.set(json);
    const header = Buffer.alloc(20);
    header.write("glTF");
    header.writeUInt32LE(2, 4);
    header.writeUInt32LE(28 + padded.length + this.length, 8);
    header.writeUInt32LE(padded.length, 12);
    header.write("JSON", 16);
    const binary = Buffer.alloc(8);
    binary.writeUInt32LE(this.length);
    binary.write("BIN", 4);
    return Buffer.concat([header, padded, binary, ...this.chunks]);
  }

  save() {
    const base = resolve(".pocket-build/validation/glb");
    mkdirSync(base, { recursive: true });
    const path = resolve(mkdtempSync(base + "/case-"), "test.glb");
    writeFileSync(path, this.bytes());
    return path;
  }
}

export function triangleGlb() {
  const g = new Glb();
  g.attributes.POSITION = g.data("VEC3", [-1, 0, 0, 1, 0, 0, 0, 2, 0]);
  Object.assign(g.json.accessors[g.attributes.POSITION], { min: [-1, 0, 0], max: [1, 2, 0] });
  return g;
}

export function armGlb() {
  const g = triangleGlb();
  // The armature and the mesh node have different transforms. glTF uses
  // the joint hierarchy (including the non-joint ancestor) to pose the mesh.
  g.json.scenes[0].nodes = [0, 1];
  g.json.nodes = [
    { translation: [2, 3, 0], scale: [0.5, 0.5, 0.5], children: [2] },
    { mesh: 0, skin: 0, translation: [5, 0, 0] },
    { name: "arm", children: [3] },
    { name: "elbow", translation: [0, 1, 0] },
  ];
  g.json.skins = [
    {
      joints: [2, 3],
      inverseBindMatrices: g.data("MAT4", [
        ...new Matrix4().toArray(),
        ...new Matrix4().makeTranslation(0, -1, 0).toArray(),
      ]),
    },
  ];
  g.attributes.JOINTS_0 = g.data("VEC4", new Uint8Array([0, 0, 0, 0, 0, 1, 0, 0, 1, 0, 0, 0]));
  g.attributes.WEIGHTS_0 = g.data("VEC4", new Uint8Array([255, 0, 0, 0, 102, 153, 0, 0, 255, 0, 0, 0]), true);
  const input = g.data("SCALAR", [0, 1, 2]);
  const q = Math.SQRT1_2;
  g.json.animations = [
    {
      name: "Bend",
      channels: [
        { sampler: 0, target: { node: 3, path: "rotation" } },
        { sampler: 1, target: { node: 0, path: "translation" } },
        { sampler: 2, target: { node: 0, path: "scale" } },
      ],
      samplers: [
        { input, output: g.data("VEC4", [0, 0, 0, 1, 0, 0, q, q, 0, 0, 0, 1]) },
        { input, output: g.data("VEC3", [2, 3, 0, 2.2, 3, 0, 2, 3, 0]) },
        { input, output: g.data("VEC3", Array(9).fill(0.5)) },
      ],
    },
    {
      name: "Step",
      channels: [{ sampler: 0, target: { node: 2, path: "translation" } }],
      samplers: [
        {
          input,
          output: g.data("VEC3", [0, 0, 0, 0.3, 0, 0, 0, 0, 0]),
          interpolation: "STEP",
        },
      ],
    },
  ];
  return g;
}
