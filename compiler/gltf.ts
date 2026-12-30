// glTF binary (.glb) to a Mote-ready Three.js mesh, on the build host.
//
// Mote draws opaque triangles with vertex colors and has no textures, so a
// textured model (for example a Meshy export: dense mesh, PBR base color
// texture) is converted in four steps:
//   1. read every triangle primitive of the default scene in world space;
//   2. bake the base color (factor x texture at TEXCOORD_0 x COLOR_0) into a
//      linear vertex color on the full-resolution mesh;
//   3. weld vertices that share a position and a skin binding;
//   4. simplify with meshoptimizer, weighting the colors so color borders
//      survive, until the mesh fits the vertex and triangle budget.
// The result is centred on X/Z, rests on Y = 0 and is scaled to `size`.
import { readFileSync } from "node:fs";
import * as THREE from "three";
import { MeshoptSimplifier } from "meshoptimizer";
import { PNG } from "pngjs";
import jpeg from "jpeg-js";
import { type Gltf, parseGlb, readAccessor } from "./gltf-data.ts";
import { type ClipSelector, readAnimation } from "./gltf-animation.ts";
import { type Blend, type Weights, GlbRig, midpointWeights, sceneGraph, strongestPair } from "./gltf-skin.ts";

export interface GlbOptions {
  /** Largest extent of the result in scene units (default 1.6). */
  readonly size?: number;
  /** Triangle budget after simplification (default 5400 when paired into quad cells). */
  readonly triangles?: number;
  /** Vertex budget after simplification (default 2680). */
  readonly vertices?: number;
  /** Packed triangle-pair budget (default 3072). */
  readonly cells?: number;
  /** Weight of color against position error during simplification (default 4). */
  readonly colorWeight?: number;
  /** Target triangle count before color-weighted simplification for textured low-poly meshes (default 200000). */
  readonly subdivideTarget?: number;
  /** Select a native animation by name or zero-based index (default first). false keeps the rest pose. */
  readonly clip?: ClipSelector;
  /** Opt in to folding lightly weighted joints onto ancestors to meet a smaller budget (1..31). */
  readonly jointBudget?: number;
  /** Name of the resulting mesh (default "model"). */
  readonly name?: string;
}

export interface GlbStats {
  readonly sourceTriangles: number;
  readonly sourceVertices: number;
  readonly weldedVertices: number;
  readonly triangles: number;
  readonly vertices: number;
  readonly cells: number;
  readonly textured: boolean;
  readonly clips: readonly string[];
  readonly joints: number;
  readonly foldedJoints: number;
  /** Number of retained vertices that needed more than two joint weights. */
  readonly reducedWeights: number;
}

interface Image {
  readonly width: number;
  readonly height: number;
  readonly data: Uint8Array; // RGBA8, sRGB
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

/**
 * Greedily pair adjacent manifold triangles sharing an opposite half-edge
 * (b -> d in triangle 1, d -> b in triangle 2) so `appendGeometry` packs both
 * into a single 4-index Mote quad cell [a, b, c, d] without changing winding.
 */
function pairTriangles(indices: Uint32Array): { ordered: Uint32Array; cells: number } {
  const triCount = Math.floor(indices.length / 3);
  const edgeToTri = new Map<number, number[]>();
  const edgeKey = (u: number, v: number) => u * 0x10000 + v;
  const rot = (t: number, k: number) => indices[t * 3 + (k % 3)]!;

  for (let t = 0; t < triCount; ++t) {
    const v0 = indices[t * 3]!, v1 = indices[t * 3 + 1]!, v2 = indices[t * 3 + 2]!;
    if (v0 === v1 || v1 === v2 || v2 === v0) continue;
    for (const [u, v] of [[v0, v1], [v1, v2], [v2, v0]] as const) {
      const key = edgeKey(u, v);
      let list = edgeToTri.get(key);
      if (!list) {
        list = [];
        edgeToTri.set(key, list);
      }
      list.push(t);
    }
  }

  const used = new Uint8Array(triCount);
  const ordered = new Uint32Array(triCount * 3);
  let write = 0;
  let cells = 0;

  for (let t = 0; t < triCount; ++t) {
    if (used[t]) continue;
    const v0 = indices[t * 3]!, v1 = indices[t * 3 + 1]!, v2 = indices[t * 3 + 2]!;
    if (v0 === v1 || v1 === v2 || v2 === v0) {
      used[t] = 1;
      continue;
    }
    used[t] = 1;
    let paired = false;
    // Try each directed edge (b -> d) of triangle t for a neighbor with (d -> b).
    for (let e = 0; e < 3; ++e) {
      const a = rot(t, e);
      const b = rot(t, e + 1);
      const d = rot(t, e + 2);
      const candidates = edgeToTri.get(edgeKey(d, b));
      if (!candidates) continue;
      for (const n of candidates) {
        if (used[n]) continue;
        // Find vertex c in triangle n opposite to edge (d -> b).
        let c = -1;
        for (let ne = 0; ne < 3; ++ne) {
          if (rot(n, ne) === d && rot(n, ne + 1) === b) {
            c = rot(n, ne + 2);
            break;
          }
        }
        if (c < 0 || c === a || c === b || c === d) continue;
        used[n] = 1;
        // Emit (a, b, d) then (b, c, d): appendGeometry packs them into [a, b, c, d].
        ordered[write++] = a;
        ordered[write++] = b;
        ordered[write++] = d;
        ordered[write++] = b;
        ordered[write++] = c;
        ordered[write++] = d;
        cells++;
        paired = true;
        break;
      }
      if (paired) break;
    }
    if (!paired) {
      ordered[write++] = v0;
      ordered[write++] = v1;
      ordered[write++] = v2;
      cells++;
    }
  }
  return { ordered: ordered.subarray(0, write), cells };
}

/** Convert a .glb file into one vertex-colored mesh within Mote's budget. */
export async function loadGlb(path: string, options: GlbOptions = {}): Promise<{ mesh: THREE.Mesh; clip?: THREE.AnimationClip; stats: GlbStats }> {
  const { json: gltf, bin } = parseGlb(new Uint8Array(readFileSync(path)));
  const graph = sceneGraph(gltf);
  const { names, clip } = readAnimation(gltf, bin, graph.nodes, options.clip);
  const skinned = [...graph.nodes.keys()].some((i) => gltf.nodes![i].skin !== undefined);
  const rig = skinned || clip ? new GlbRig(gltf, bin, graph) : undefined;
  const blends: Blend[] = [];
  const reduced: boolean[] = [];
  const images = new Map<number, Image>();
  const positions: number[] = [];
  const colors: number[] = [];
  const indices: number[] = [];
  let textured = false;
  let sourceTriangles = 0;
  let sourceVertices = 0;
  const rgb = [0, 0, 0];
  const p = new THREE.Vector3();

  // First count total triangles across primitives so we know whether to subdivide
  // sparse textured meshes before color-weighted simplification.
  const primList: {
    position: Float32Array;
    local: Uint32Array;
    world: THREE.Matrix4;
    weights?: Weights[];
    factor: number[];
    image?: Image;
    uv?: Float32Array;
    vertexColor?: Float32Array;
    colorStride: number;
  }[] = [];

  for (const [index, object] of graph.nodes) {
    const node = gltf.nodes![index]!;
    if (node.mesh !== undefined) {
      for (const primitive of gltf.meshes![node.mesh]!.primitives) {
        if ((primitive.mode ?? 4) !== 4) continue;
        const position = readAccessor(gltf, bin, primitive.attributes.POSITION!) as Float32Array;
        if (gltf.accessors![primitive.attributes.POSITION].type !== "VEC3" || !position.every(Number.isFinite))
          throw new Error("Invalid GLB position accessor");
        const count = position.length / 3;
        const skin = rig?.primitive(index, primitive.attributes, count);
        const world = skin?.basis ?? object.matrixWorld;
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
        const local = primitive.indices !== undefined ? (readAccessor(gltf, bin, primitive.indices) as Uint32Array) : Uint32Array.from({ length: count }, (_, i) => i);
        if (local.length % 3 || local.some((i) => !Number.isInteger(i) || i < 0 || i >= count))
          throw new Error("Invalid GLB triangle indices");
        sourceTriangles += Math.floor(local.length / 3);
        sourceVertices += count;
        primList.push({ position, local, world, weights: skin?.weights, factor, image, uv, vertexColor, colorStride });
      }
    }
  }
  if (!sourceTriangles) throw new Error(`${path} contains no triangle primitives`);

  // For textured low-poly meshes, subdivide in 3D + UV space before sampling the
  // texture so color-weighted simplification can place vertices on texture edges.
  const subdivideTarget = options.subdivideTarget ?? 200000;
  let subdivLevels = 0;
  if (textured && subdivideTarget > 0) {
    let tris = sourceTriangles;
    while (tris * 4 <= subdivideTarget && subdivLevels < 3) {
      tris *= 4;
      subdivLevels++;
    }
  }

  for (const prim of primList) {
    const { position, local, world, weights, factor, image, uv, vertexColor, colorStride } = prim;
    const count = position.length / 3;
    const flip = world.determinant() < 0;

    // Build per-primitive world positions, UVs, and optional vertex colors.
    const posBuf: number[] = [];
    const uvBuf: number[] = [];
    const vcBuf: number[] = [];
    for (let i = 0; i < count; ++i) {
      p.fromArray(position, i * 3).applyMatrix4(world);
      posBuf.push(p.x, p.y, p.z);
      if (uv) uvBuf.push(uv[i * 2]!, uv[i * 2 + 1]!);
      if (vertexColor) {
        vcBuf.push(
          vertexColor[i * colorStride]!,
          vertexColor[i * colorStride + 1]!,
          vertexColor[i * colorStride + 2]!,
        );
      }
    }

    let triIdx: number[] = [];
    for (let i = 0; i + 2 < local.length; i += 3) {
      const a = local[i]!, b = local[i + 1]!, c = local[i + 2]!;
      if (flip) triIdx.push(a, c, b);
      else triIdx.push(a, b, c);
    }

    // Midpoint 1->4 subdivision per level (interpolating position, UV, and vertex color).
    for (let level = 0; level < subdivLevels; ++level) {
      const midpoints = new Map<string, number>();
      const midpoint = (i0: number, i1: number): number => {
        const key = i0 < i1 ? `${i0},${i1}` : `${i1},${i0}`;
        let mid = midpoints.get(key);
        if (mid !== undefined) return mid;
        mid = posBuf.length / 3;
        midpoints.set(key, mid);
        if (weights) weights.push(midpointWeights(weights[i0], weights[i1]));
        posBuf.push(
          0.5 * (posBuf[i0 * 3]! + posBuf[i1 * 3]!),
          0.5 * (posBuf[i0 * 3 + 1]! + posBuf[i1 * 3 + 1]!),
          0.5 * (posBuf[i0 * 3 + 2]! + posBuf[i1 * 3 + 2]!),
        );
        if (uv) {
          uvBuf.push(
            0.5 * (uvBuf[i0 * 2]! + uvBuf[i1 * 2]!),
            0.5 * (uvBuf[i0 * 2 + 1]! + uvBuf[i1 * 2 + 1]!),
          );
        }
        if (vertexColor) {
          vcBuf.push(
            0.5 * (vcBuf[i0 * 3]! + vcBuf[i1 * 3]!),
            0.5 * (vcBuf[i0 * 3 + 1]! + vcBuf[i1 * 3 + 1]!),
            0.5 * (vcBuf[i0 * 3 + 2]! + vcBuf[i1 * 3 + 2]!),
          );
        }
        return mid;
      };

      const next: number[] = [];
      for (let i = 0; i < triIdx.length; i += 3) {
        const a = triIdx[i]!, b = triIdx[i + 1]!, c = triIdx[i + 2]!;
        const ab = midpoint(a, b);
        const bc = midpoint(b, c);
        const ca = midpoint(c, a);
        next.push(a, ab, ca, ab, b, bc, ca, bc, c, ab, bc, ca);
      }
      triIdx = next;
    }

    const first = positions.length / 3;
    const vCount = posBuf.length / 3;
    for (let i = 0; i < vCount; ++i) {
      if (weights) {
        blends.push(strongestPair(weights[i]));
        reduced.push(weights[i].size > 2);
      }
      positions.push(posBuf[i * 3]!, posBuf[i * 3 + 1]!, posBuf[i * 3 + 2]!);
      if (image && uv) sample(image, uvBuf[i * 2]!, uvBuf[i * 2 + 1]!, rgb);
      else rgb[0] = rgb[1] = rgb[2] = 1;
      for (let c = 0; c < 3; ++c) {
        colors.push(rgb[c]! * factor[c]! * (vertexColor ? vcBuf[i * 3 + c]! : 1));
      }
    }
    for (let i = 0; i < triIdx.length; ++i) indices.push(first + triIdx[i]!);
  }

  // A texture seam can weld, but coincident vertices on independently
  // moving parts must retain their own joints and weights.
  const box = rig ? rig.restBounds(positions, blends) : new THREE.Box3().setFromArray(positions);
  const extent = box.getSize(new THREE.Vector3());
  const span = Math.max(extent.x, extent.y, extent.z);
  const scale = (options.size ?? 1.6) / span;
  if (!Number.isFinite(scale) || scale <= 0) throw new Error("GLB extent and size must be positive");
  const quantum = span * 1e-5;
  const weldedBlends: Blend[] = [];
  const weldedReduced: boolean[] = [];
  const byKey = new Map<string, number>();
  const remap = new Uint32Array(positions.length / 3);
  const weldedPositions: number[] = [];
  const colorSums: number[] = [];
  const colorCounts: number[] = [];
  for (let i = 0; i < remap.length; ++i) {
    let key = [0, 1, 2].map((c) => Math.round(positions[i * 3 + c]! / quantum)).join(",");
    if (rig) key += "/" + blends[i].join(",");
    let target = byKey.get(key);
    if (target === undefined) {
      target = weldedPositions.length / 3;
      byKey.set(key, target);
      if (rig) weldedBlends.push(blends[i]);
      weldedPositions.push(positions[i * 3]!, positions[i * 3 + 1]!, positions[i * 3 + 2]!);
      colorSums.push(0, 0, 0);
      colorCounts.push(0);
    }
    if (reduced[i]) weldedReduced[target] = true;
    remap[i] = target;
    for (let c = 0; c < 3; ++c) colorSums[target * 3 + c]! += colors[i * 3 + c]!;
    colorCounts[target]! += 1;
  }
  const weldedColors = Float32Array.from(colorSums, (v, i) => v / colorCounts[Math.floor(i / 3)]!);
  const weldedIndices = new Uint32Array(indices.length).map((_, i) => remap[indices[i]!]!);

  // Simplify until both vertex and triangle/cell budgets hold.
  await MeshoptSimplifier.ready;
  const vertexBudget = options.vertices ?? 2680;
  const cellBudget = options.cells ?? 3072;
  const triangleBudget = options.triangles ?? 5400;
  if (![vertexBudget, cellBudget, triangleBudget].every((n) => Number.isInteger(n) && n > 0))
    throw new Error("GLB geometry budgets must be positive integers");
  const weight = options.colorWeight ?? 4.0;
  const positionArray = new Float32Array(weldedPositions);
  let target = Math.min(triangleBudget, weldedIndices.length / 3);
  let attributes = weldedColors;
  const weights = [weight, weight, weight];
  let used: number[];
  let packed: ReturnType<typeof pairTriangles>;
  for (;;) {
    let out: Uint32Array = weldedIndices;
    if (target < weldedIndices.length / 3 || positionArray.length / 3 > vertexBudget) {
      if (clip && rig && attributes === weldedColors) {
        attributes = rig.motionAttributes(clip, weldedPositions, weldedBlends, weldedColors, span);
        weights.push(...Array(9).fill(1));
      }
      [out] = MeshoptSimplifier.simplifyWithAttributes(
        weldedIndices, positionArray, 3, attributes, weights.length, weights, null, target * 3, 1, [],
      );
    }
    used = [...new Set(out)];
    if (used.length <= vertexBudget && out.length / 3 <= triangleBudget) {
      const compact = new Map(used.map((v, i) => [v, i]));
      packed = pairTriangles(out.map((v) => compact.get(v)!));
      if (packed.cells && packed.cells <= cellBudget) break;
    }
    if (!out.length || target <= 1)
      throw new Error("GLB simplification could not fit visible geometry into the requested budgets");
    target = Math.floor(target * 0.95);
  }

  const { ordered, cells } = packed;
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
  geometry.setIndex(Array.from(ordered));
  geometry.computeVertexNormals();
  const material = new THREE.MeshStandardMaterial({ vertexColors: true });
  const normalize = new THREE.Matrix4().makeScale(scale, scale, scale)
    .setPosition(-center.x * scale, -box.min.y * scale, -center.z * scale);
  const finalBlends = rig ? used.map((i) => weldedBlends[i]) : [];
  const foldedJoints = rig && options.jointBudget !== undefined ? rig.fold(finalBlends, options.jointBudget) : 0;
  const mesh = rig
    ? rig.bind(geometry, material, finalBlends, normalize)
    : new THREE.Mesh(geometry, material);
  if (clip) mesh.animations.push(clip);
  mesh.name = options.name ?? "model";
  return {
    mesh,
    clip,
    stats: {
      sourceTriangles,
      sourceVertices,
      weldedVertices: weldedPositions.length / 3,
      triangles: ordered.length / 3,
      vertices: used.length,
      cells,
      textured,
      clips: names,
      joints: mesh instanceof THREE.SkinnedMesh ? mesh.skeleton.bones.length : 0,
      foldedJoints,
      reducedWeights: used.filter((i) => weldedReduced[i]).length,
    },
  };
}
