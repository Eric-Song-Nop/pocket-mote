// Binary/ASCII STL (.stl) to a Mote-ready Three.js mesh, on the build host.
//
// Welds shared vertices, simplifies with meshoptimizer if the mesh exceeds
// Mote's vertex/triangle budgets, optionally converts Z-up to Y-up, centres
// on X/Z, rests on Y = 0 and scales to `size`.
import { readFileSync } from "node:fs";
import * as THREE from "three";
import { MeshoptSimplifier } from "meshoptimizer";

export interface StlOptions {
  /** Largest extent of the result in scene units (default 1.7). */
  readonly size?: number;
  /** Triangle budget after simplification (default 2950). */
  readonly triangles?: number;
  /** Vertex budget after simplification (default 2600). */
  readonly vertices?: number;
  /** Convert Z-up (common in 3D-print STL exports) to Y-up (default true). */
  readonly zUp?: boolean;
  /** Extra Y-axis rotation in radians after axis conversion (default 0). */
  readonly yaw?: number;
  /** Base RGB hex color when no `paint` callback is provided (default 0xc5f955). */
  readonly color?: number;
  /** Optional vertex colorizer receiving normalized (position, normal). */
  readonly paint?: (position: THREE.Vector3, normal: THREE.Vector3, extent: THREE.Vector3) => THREE.Color;
  /** Name of the resulting mesh (default "model"). */
  readonly name?: string;
}

export interface StlStats {
  readonly sourceTriangles: number;
  readonly weldedVertices: number;
  readonly triangles: number;
  readonly vertices: number;
}

function parseStl(bytes: Uint8Array): Float32Array {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (bytes.byteLength >= 84) {
    const triCount = view.getUint32(80, true);
    if (84 + triCount * 50 === bytes.byteLength) {
      const positions = new Float32Array(triCount * 9);
      for (let i = 0; i < triCount; ++i) {
        const base = 84 + i * 50 + 12;
        for (let j = 0; j < 9; ++j) {
          positions[i * 9 + j] = view.getFloat32(base + j * 4, true);
        }
      }
      return positions;
    }
  }
  // Fallback: ASCII STL
  const text = new TextDecoder().decode(bytes);
  const positions: number[] = [];
  const re = /vertex\s+([+-]?\d*\.?\d+(?:[eE][+-]?\d+)?)\s+([+-]?\d*\.?\d+(?:[eE][+-]?\d+)?)\s+([+-]?\d*\.?\d+(?:[eE][+-]?\d+)?)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text))) {
    positions.push(Number(m[1]), Number(m[2]), Number(m[3]));
  }
  if (!positions.length || positions.length % 9 !== 0) {
    throw new Error("not a valid binary or ASCII STL file");
  }
  return new Float32Array(positions);
}

/** Convert an .stl file into one mesh within Mote's budget. */
export async function loadStl(path: string, options: StlOptions = {}): Promise<{ mesh: THREE.Mesh; stats: StlStats }> {
  const raw = parseStl(new Uint8Array(readFileSync(path)));
  const sourceVertices = raw.length / 3;
  const sourceTriangles = sourceVertices / 3;
  if (!sourceTriangles) throw new Error(`${path} contains no triangles`);

  const zUp = options.zUp ?? true;
  const yaw = options.yaw ?? 0;
  const cosY = Math.cos(yaw);
  const sinY = Math.sin(yaw);

  // Axis conversion + optional yaw rotation.
  const transformed = new Float32Array(raw.length);
  for (let i = 0; i < sourceVertices; ++i) {
    const rx = raw[i * 3]!;
    const ry = raw[i * 3 + 1]!;
    const rz = raw[i * 3 + 2]!;
    const x0 = rx;
    const y0 = zUp ? rz : ry;
    const z0 = zUp ? -ry : rz;
    transformed[i * 3] = x0 * cosY + z0 * sinY;
    transformed[i * 3 + 1] = y0;
    transformed[i * 3 + 2] = -x0 * sinY + z0 * cosY;
  }

  // Weld vertices sharing a position (1e-5 of extent).
  const box = new THREE.Box3().setFromArray(transformed);
  const extent = box.getSize(new THREE.Vector3());
  const quantum = Math.max(extent.x, extent.y, extent.z) * 1e-5 || 1e-6;
  const byKey = new Map<string, number>();
  const weldedPositions: number[] = [];
  const weldedIndices = new Uint32Array(sourceVertices);
  for (let i = 0; i < sourceVertices; ++i) {
    const x = transformed[i * 3]!;
    const y = transformed[i * 3 + 1]!;
    const z = transformed[i * 3 + 2]!;
    const key = `${Math.round(x / quantum)},${Math.round(y / quantum)},${Math.round(z / quantum)}`;
    let target = byKey.get(key);
    if (target === undefined) {
      target = weldedPositions.length / 3;
      byKey.set(key, target);
      weldedPositions.push(x, y, z);
    }
    weldedIndices[i] = target;
  }

  const weldedCount = weldedPositions.length / 3;
  const triBudget = options.triangles ?? 2950;
  const vertBudget = options.vertices ?? 2600;
  let out: Uint32Array = weldedIndices;
  let used: number[] = [];

  if (sourceTriangles > triBudget || weldedCount > vertBudget) {
    await MeshoptSimplifier.ready;
    let target = Math.min(triBudget, sourceTriangles);
    const positionArray = new Float32Array(weldedPositions);
    for (;;) {
      [out] = MeshoptSimplifier.simplify(weldedIndices, positionArray, 3, target * 3, 1, []);
      used = [...new Set(out)];
      if (used.length <= vertBudget || target < 64) break;
      target = Math.floor(target * 0.85);
    }
  } else {
    used = [...new Set(out)];
  }

  // Compact, normalize (center X/Z, rest on Y = 0, scale largest extent to size).
  const compact = new Map(used.map((v, i) => [v, i]));
  const scale = (options.size ?? 1.7) / Math.max(extent.x, extent.y, extent.z);
  const center = box.getCenter(new THREE.Vector3());
  const finalPositions = new Float32Array(used.length * 3);
  used.forEach((v, i) => {
    finalPositions[i * 3] = (weldedPositions[v * 3]! - center.x) * scale;
    finalPositions[i * 3 + 1] = (weldedPositions[v * 3 + 1]! - box.min.y) * scale;
    finalPositions[i * 3 + 2] = (weldedPositions[v * 3 + 2]! - center.z) * scale;
  });

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.BufferAttribute(finalPositions, 3));
  geometry.setIndex(Array.from(out, (v) => compact.get(v)!));
  geometry.computeVertexNormals();

  const scaledExtent = extent.clone().multiplyScalar(scale);
  let material: THREE.MeshStandardMaterial;
  if (options.paint) {
    const normals = geometry.attributes.normal!;
    const colors = new Float32Array(used.length * 3);
    const p = new THREE.Vector3();
    const n = new THREE.Vector3();
    for (let i = 0; i < used.length; ++i) {
      p.fromArray(finalPositions, i * 3);
      n.fromBufferAttribute(normals, i);
      const c = options.paint(p, n, scaledExtent);
      colors[i * 3] = c.r;
      colors[i * 3 + 1] = c.g;
      colors[i * 3 + 2] = c.b;
    }
    geometry.setAttribute("color", new THREE.BufferAttribute(colors, 3));
    material = new THREE.MeshStandardMaterial({ vertexColors: true });
  } else {
    material = new THREE.MeshStandardMaterial({ color: options.color ?? 0xc5f955 });
  }

  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = options.name ?? "model";
  return {
    mesh,
    stats: {
      sourceTriangles,
      weldedVertices: weldedCount,
      triangles: out.length / 3,
      vertices: used.length,
    },
  };
}
