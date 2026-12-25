// glTF binary (.glb) to a Mote-ready Three.js mesh, on the build host.
//
// Mote draws opaque triangles with vertex colors and has no textures, so a
// textured model (for example a Meshy export: dense mesh, PBR base color
// texture) is converted in four steps:
//   1. read every triangle primitive of the default scene in world space;
//   2. bake the base color (factor x texture at TEXCOORD_0 x COLOR_0) into a
//      linear vertex color on the full-resolution mesh;
//   3. weld vertices that share a position (texture seams split them), so
//      simplification does not open cracks along seams;
//   4. simplify with meshoptimizer, weighting the colors so color borders
//      survive, until the mesh fits the vertex and triangle budget.
// The result is centred on X/Z, rests on Y = 0 and is scaled to `size`.
import { readFileSync } from "node:fs";
import * as THREE from "three";
import { MeshoptSimplifier } from "meshoptimizer";
import { PNG } from "pngjs";
import jpeg from "jpeg-js";

export interface GlbOptions {
  /** Largest extent of the result in scene units (default 1.6). */
  readonly size?: number;
  /** Triangle budget after simplification (default 2400). */
  readonly triangles?: number;
  /** Vertex budget after simplification (default 2200). */
  readonly vertices?: number;
  /** Weight of color against position error during simplification (default 1). */
  readonly colorWeight?: number;
  /** Name of the resulting mesh (default "model"). */
  readonly name?: string;
}

export interface GlbStats {
  readonly sourceTriangles: number;
  readonly sourceVertices: number;
  readonly weldedVertices: number;
  readonly triangles: number;
  readonly vertices: number;
  readonly textured: boolean;
}

interface Gltf {
  asset: { version: string };
  scene?: number;
  scenes?: { nodes?: number[] }[];
  nodes?: { children?: number[]; mesh?: number; matrix?: number[]; translation?: number[]; rotation?: number[]; scale?: number[] }[];
  meshes?: { primitives: { attributes: Record<string, number>; indices?: number; material?: number; mode?: number }[] }[];
  accessors?: { bufferView?: number; byteOffset?: number; componentType: number; normalized?: boolean; count: number; type: string; sparse?: unknown }[];
  bufferViews?: { buffer: number; byteOffset?: number; byteLength: number; byteStride?: number }[];
  materials?: { pbrMetallicRoughness?: { baseColorFactor?: number[]; baseColorTexture?: { index: number; texCoord?: number } } }[];
  textures?: { source?: number }[];
  images?: { bufferView?: number; mimeType?: string; uri?: string }[];
  extensionsRequired?: string[];
}

interface Image {
  readonly width: number;
  readonly height: number;
  readonly data: Uint8Array; // RGBA8, sRGB
}

const COMPONENTS: Record<string, number> = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 };
const SUPPORTED_REQUIRED = new Set(["KHR_materials_unlit", "KHR_texture_transform"]);

function parseGlb(bytes: Uint8Array): { json: Gltf; bin: Uint8Array } {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (bytes.byteLength < 20 || view.getUint32(0, true) !== 0x46546c67) throw new Error("not a glTF binary (.glb) file");
  if (view.getUint32(4, true) !== 2) throw new Error("only glTF 2.0 binaries are supported");
  let json: Gltf | undefined;
  let bin: Uint8Array = new Uint8Array(0);
  for (let at = 12; at + 8 <= bytes.byteLength; ) {
    const length = view.getUint32(at, true);
    const type = view.getUint32(at + 4, true);
    const chunk = bytes.subarray(at + 8, at + 8 + length);
    if (type === 0x4e4f534a) json = JSON.parse(new TextDecoder().decode(chunk));
    else if (type === 0x004e4942) bin = chunk;
    at += 8 + length;
  }
  if (!json) throw new Error("glTF binary has no JSON chunk");
  for (const ext of json.extensionsRequired ?? []) {
    if (!SUPPORTED_REQUIRED.has(ext)) {
      throw new Error(`glTF requires extension ${ext}; export the model without mesh or texture compression`);
    }
  }
  return { json, bin };
}

function readAccessor(gltf: Gltf, bin: Uint8Array, index: number): Float32Array | Uint32Array {
  const accessor = gltf.accessors?.[index];
  if (!accessor) throw new Error(`missing accessor ${index}`);
  if (accessor.sparse) throw new Error("sparse accessors are not supported");
  const components = COMPONENTS[accessor.type];
  if (!components) throw new Error(`unsupported accessor type ${accessor.type}`);
  const isIndex = accessor.type === "SCALAR" && !accessor.normalized && accessor.componentType !== 5126;
  const out = isIndex ? new Uint32Array(accessor.count) : new Float32Array(accessor.count * components);
  if (accessor.bufferView === undefined) return out;
  const bufferView = gltf.bufferViews![accessor.bufferView]!;
  const size = { 5120: 1, 5121: 1, 5122: 2, 5123: 2, 5125: 4, 5126: 4 }[accessor.componentType];
  if (!size) throw new Error(`unsupported component type ${accessor.componentType}`);
  const stride = bufferView.byteStride ?? size * components;
  const base = (bufferView.byteOffset ?? 0) + (accessor.byteOffset ?? 0);
  const view = new DataView(bin.buffer, bin.byteOffset, bin.byteLength);
  for (let i = 0; i < accessor.count; ++i) {
    for (let c = 0; c < components; ++c) {
      const at = base + i * stride + c * size;
      let value: number;
      switch (accessor.componentType) {
        case 5120: value = view.getInt8(at); if (accessor.normalized) value = Math.max(value / 127, -1); break;
        case 5121: value = view.getUint8(at); if (accessor.normalized) value /= 255; break;
        case 5122: value = view.getInt16(at, true); if (accessor.normalized) value = Math.max(value / 32767, -1); break;
        case 5123: value = view.getUint16(at, true); if (accessor.normalized) value /= 65535; break;
        case 5125: value = view.getUint32(at, true); break;
        default: value = view.getFloat32(at, true);
      }
      out[i * components + c] = value;
    }
  }
  return out;
}

function decodeImage(gltf: Gltf, bin: Uint8Array, index: number): Image {
  const image = gltf.images?.[index];
  if (!image || image.bufferView === undefined) throw new Error(`image ${index} is not embedded in the .glb`);
  const view = gltf.bufferViews![image.bufferView]!;
  const bytes = bin.subarray(view.byteOffset ?? 0, (view.byteOffset ?? 0) + view.byteLength);
  const png = bytes[0] === 0x89 && bytes[1] === 0x50;
  if (png || image.mimeType === "image/png") {
    const decoded = PNG.sync.read(Buffer.from(bytes));
    return { width: decoded.width, height: decoded.height, data: new Uint8Array(decoded.data) };
  }
  if (image.mimeType === "image/jpeg" || (bytes[0] === 0xff && bytes[1] === 0xd8)) {
    const decoded = jpeg.decode(bytes, { useTArray: true, formatAsRGBA: true, maxMemoryUsageInMB: 1024 });
    return { width: decoded.width, height: decoded.height, data: decoded.data };
  }
  throw new Error(`image ${index} has unsupported type ${image.mimeType ?? "unknown"} (PNG and JPEG are supported)`);
}

const srgbToLinear = new Float32Array(256).map((_, i) => {
  const c = i / 255;
  return c < 0.04045 ? c * 0.0773993808 : Math.pow(c * 0.9478672986 + 0.0521327014, 2.4);
});

/** Bilinear, repeat-wrapped sample of an sRGB texture, returned in linear RGB. */
function sample(image: Image, u: number, v: number, out: number[]) {
  const x = (u - Math.floor(u)) * image.width - 0.5;
  const y = (v - Math.floor(v)) * image.height - 0.5;
  const x0 = Math.floor(x), y0 = Math.floor(y);
  const fx = x - x0, fy = y - y0;
  out[0] = out[1] = out[2] = 0;
  for (const [dx, dy, w] of [[0, 0, (1 - fx) * (1 - fy)], [1, 0, fx * (1 - fy)], [0, 1, (1 - fx) * fy], [1, 1, fx * fy]] as const) {
    const px = (((x0 + dx) % image.width) + image.width) % image.width;
    const py = (((y0 + dy) % image.height) + image.height) % image.height;
    const at = (py * image.width + px) * 4;
    for (let c = 0; c < 3; ++c) out[c]! += w * srgbToLinear[image.data[at + c]!]!;
  }
}

function nodeMatrix(node: NonNullable<Gltf["nodes"]>[number]): THREE.Matrix4 {
  const m = new THREE.Matrix4();
  if (node.matrix) return m.fromArray(node.matrix);
  return m.compose(
    new THREE.Vector3(...((node.translation ?? [0, 0, 0]) as [number, number, number])),
    new THREE.Quaternion(...((node.rotation ?? [0, 0, 0, 1]) as [number, number, number, number])),
    new THREE.Vector3(...((node.scale ?? [1, 1, 1]) as [number, number, number])),
  );
}

/** Convert a .glb file into one vertex-colored mesh within Mote's budget. */
export async function loadGlb(path: string, options: GlbOptions = {}): Promise<{ mesh: THREE.Mesh; stats: GlbStats }> {
  const { json: gltf, bin } = parseGlb(new Uint8Array(readFileSync(path)));
  const images = new Map<number, Image>();
  const positions: number[] = [];
  const colors: number[] = [];
  const indices: number[] = [];
  let textured = false;
  const rgb = [0, 0, 0];
  const p = new THREE.Vector3();

  const visit = (index: number, parent: THREE.Matrix4) => {
    const node = gltf.nodes![index]!;
    const world = parent.clone().multiply(nodeMatrix(node));
    if (node.mesh !== undefined) {
      for (const primitive of gltf.meshes![node.mesh]!.primitives) {
        if ((primitive.mode ?? 4) !== 4) continue;
        const position = readAccessor(gltf, bin, primitive.attributes.POSITION!) as Float32Array;
        const count = position.length / 3;
        const material = primitive.material !== undefined ? gltf.materials?.[primitive.material] : undefined;
        const pbr = material?.pbrMetallicRoughness;
        const factor = pbr?.baseColorFactor ?? [1, 1, 1, 1];
        const texInfo = pbr?.baseColorTexture;
        let image: Image | undefined;
        let uv: Float32Array | undefined;
        if (texInfo && (texInfo.texCoord ?? 0) === 0 && primitive.attributes.TEXCOORD_0 !== undefined) {
          const source = gltf.textures?.[texInfo.index]?.source;
          if (source !== undefined) {
            if (!images.has(source)) images.set(source, decodeImage(gltf, bin, source));
            image = images.get(source);
            uv = readAccessor(gltf, bin, primitive.attributes.TEXCOORD_0) as Float32Array;
            textured = true;
          }
        }
        const vertexColor = primitive.attributes.COLOR_0 !== undefined ? (readAccessor(gltf, bin, primitive.attributes.COLOR_0) as Float32Array) : undefined;
        const colorStride = vertexColor ? vertexColor.length / count : 0;
        const first = positions.length / 3;
        for (let i = 0; i < count; ++i) {
          p.fromArray(position, i * 3).applyMatrix4(world);
          positions.push(p.x, p.y, p.z);
          if (image && uv) sample(image, uv[i * 2]!, uv[i * 2 + 1]!, rgb);
          else rgb[0] = rgb[1] = rgb[2] = 1;
          for (let c = 0; c < 3; ++c) {
            colors.push(rgb[c]! * factor[c]! * (vertexColor ? vertexColor[i * colorStride + c]! : 1));
          }
        }
        const local = primitive.indices !== undefined ? readAccessor(gltf, bin, primitive.indices) : Uint32Array.from({ length: count }, (_, i) => i);
        // A mirrored node transform flips the winding.
        const flip = world.determinant() < 0;
        for (let i = 0; i + 2 < local.length; i += 3) {
          const a = first + local[i]!, b = first + local[i + 1]!, c = first + local[i + 2]!;
          if (flip) indices.push(a, c, b);
          else indices.push(a, b, c);
        }
      }
    }
    for (const child of node.children ?? []) visit(child, world);
  };
  const roots = gltf.scenes?.[gltf.scene ?? 0]?.nodes ?? gltf.nodes?.map((_, i) => i) ?? [];
  for (const root of roots) visit(root, new THREE.Matrix4());
  if (!indices.length) throw new Error(`${path} contains no triangle primitives`);

  // Weld: one vertex per position (1e-5 of the model's extent), colors averaged.
  const box = new THREE.Box3().setFromArray(positions);
  const extent = box.getSize(new THREE.Vector3());
  const quantum = Math.max(extent.x, extent.y, extent.z) * 1e-5 || 1e-6;
  const byKey = new Map<string, number>();
  const remap = new Uint32Array(positions.length / 3);
  const weldedPositions: number[] = [];
  const colorSums: number[] = [];
  const colorCounts: number[] = [];
  for (let i = 0; i < remap.length; ++i) {
    const key = [0, 1, 2].map((c) => Math.round(positions[i * 3 + c]! / quantum)).join(",");
    let target = byKey.get(key);
    if (target === undefined) {
      target = weldedPositions.length / 3;
      byKey.set(key, target);
      weldedPositions.push(positions[i * 3]!, positions[i * 3 + 1]!, positions[i * 3 + 2]!);
      colorSums.push(0, 0, 0);
      colorCounts.push(0);
    }
    remap[i] = target;
    for (let c = 0; c < 3; ++c) colorSums[target * 3 + c]! += colors[i * 3 + c]!;
    colorCounts[target]! += 1;
  }
  const weldedColors = Float32Array.from(colorSums, (v, i) => v / colorCounts[Math.floor(i / 3)]!);
  const weldedIndices = new Uint32Array(indices.length).map((_, i) => remap[indices[i]!]!);

  // Simplify until both budgets hold.
  await MeshoptSimplifier.ready;
  const vertexBudget = options.vertices ?? 2200;
  let target = Math.min(options.triangles ?? 2400, weldedIndices.length / 3);
  const weight = options.colorWeight ?? 1;
  const positionArray = new Float32Array(weldedPositions);
  let out: Uint32Array = weldedIndices;
  let used: number[] = [];
  for (;;) {
    [out] = MeshoptSimplifier.simplifyWithAttributes(
      weldedIndices, positionArray, 3, weldedColors, 3, [weight, weight, weight], null, target * 3, 1, [],
    );
    used = [...new Set(out)];
    if (used.length <= vertexBudget || target < 64) break;
    target = Math.floor(target * 0.85);
  }

  // Compact, normalize and build the geometry.
  const compact = new Map(used.map((v, i) => [v, i]));
  const scale = (options.size ?? 1.6) / Math.max(extent.x, extent.y, extent.z);
  const center = box.getCenter(new THREE.Vector3());
  const finalPositions = new Float32Array(used.length * 3);
  const finalColors = new Float32Array(used.length * 3);
  used.forEach((v, i) => {
    finalPositions[i * 3] = (weldedPositions[v * 3]! - center.x) * scale;
    finalPositions[i * 3 + 1] = (weldedPositions[v * 3 + 1]! - box.min.y) * scale;
    finalPositions[i * 3 + 2] = (weldedPositions[v * 3 + 2]! - center.z) * scale;
    for (let c = 0; c < 3; ++c) finalColors[i * 3 + c] = Math.min(1, weldedColors[v * 3 + c]!);
  });
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.BufferAttribute(finalPositions, 3));
  geometry.setAttribute("color", new THREE.BufferAttribute(finalColors, 3));
  geometry.setIndex(Array.from(out, (v) => compact.get(v)!));
  geometry.computeVertexNormals();
  const mesh = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({ vertexColors: true }));
  mesh.name = options.name ?? "model";
  return {
    mesh,
    stats: {
      sourceTriangles: indices.length / 3,
      sourceVertices: positions.length / 3,
      weldedVertices: weldedPositions.length / 3,
      triangles: out.length / 3,
      vertices: used.length,
      textured,
    },
  };
}
