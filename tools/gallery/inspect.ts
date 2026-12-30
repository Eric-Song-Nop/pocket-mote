import { createHash } from "node:crypto";
import * as THREE from "three";
import { PNG } from "pngjs";

export const digest = (b: Uint8Array) => createHash("sha256").update(b).digest("hex");
const round = (v: number) => +v.toFixed(3);

// Use the *serialized* geometry and quantized transforms, so these measurements
// account for the 2-influence limit and joints which collapse to the same slot.
export function measure(b: Buffer) {
  const [vertices, cells, slots, keys] = [12, 14, 16, 18].map((off) => b.readUInt16LE(off));
  const cellBase = 128 + vertices * 16,
    frames = cellBase + cells * 8;
  const rest: THREE.Vector3[] = [],
    mass = Array<number>(slots).fill(0);
  const skin = Array.from({ length: vertices }, (_, i) => {
    const j = 128 + i * 16;
    rest.push(new THREE.Vector3().fromArray([0, 2, 4].map((k) => b.readInt16LE(j + k) / 4096)));
    const a = b[j + 12],
      c = b[j + 13],
      w = b[j + 14] / 255;
    mass[a] += 1 - w;
    mass[c] += w;
    return { a, c, w };
  });
  const seen = new Set<number>(),
    edges: { a: number; c: number; len: number; peak: number }[] = [];
  let triangles = 0;
  for (let i = 0; i < cells; ++i) {
    const [p, q, r, s] = [0, 2, 4, 6].map((k) => b.readUInt16LE(cellBase + 8 * i + k));
    triangles += r === s ? 1 : 2;
    for (const [a, c] of [
      [p, q],
      [q, r],
      [r, s],
      [s, p],
      [q, s],
    ]) {
      const id = Math.max(a, c) * vertices + Math.min(a, c);
      if (seen.has(id)) continue;
      seen.add(id);
      const len = rest[a].distanceTo(rest[c]);
      if (len > 0.018) edges.push({ a, c, len, peak: 0 });
    }
  }
  const main = mass.indexOf(Math.max(...mass));
  const ranges = rest.map(() => new THREE.Box3());
  const temp = new THREE.Vector3(),
    live = rest.map(() => new THREE.Vector3());
  const unique = new Set<string>();
  for (let k = 0; k < keys; ++k) {
    const base = frames + 14 * slots * k;
    unique.add(digest(b.subarray(base, base + 14 * slots)));
    const transforms = mass.map((_, id) => {
      const at = base + 14 * id;
      const q = new THREE.Quaternion()
        .fromArray([0, 2, 4, 6].map((i) => b.readInt16LE(at + i) / 32767))
        .normalize();
      const t = new THREE.Vector3().fromArray([8, 10, 12].map((i) => b.readInt16LE(at + i) / 4096));
      return new THREE.Matrix4().makeRotationFromQuaternion(q).setPosition(t);
    });
    const inv = transforms[main].clone().invert();
    for (const [i, { a, c, w }] of skin.entries()) {
      const p = live[i].copy(rest[i]).applyMatrix4(transforms[a]);
      if (w) p.lerp(temp.copy(rest[i]).applyMatrix4(transforms[c]), w);
      ranges[i].expandByPoint(p.applyMatrix4(inv));
    }
    for (const edge of edges) edge.peak = Math.max(edge.peak, live[edge.a].distanceTo(live[edge.c]) / edge.len);
  }
  edges.sort((a, c) => a.peak - c.peak);
  const worst = edges.at(-1);
  const movement = ranges.map((v) => v.min.distanceTo(v.max));
  return {
    bytes: b.length,
    sha256: digest(b),
    triangles,
    vertices,
    cells,
    slots,
    keys,
    distinctKeys: unique.size,
    seconds: round(b.readFloatLE(20)),
    mass: mass.map(Math.round),
    mainSlot: main,
    moving: movement.filter((x) => x > 0.03).length,
    maxRelative: round(Math.max(...movement)),
    p99Stretch: round(edges[Math.floor(0.99 * edges.length)]?.peak ?? 0),
    worstStretch: round(worst?.peak ?? 0),
    worstEdge: worst && [worst.a, worst.c].map((i) => rest[i].toArray().map(round)),
  };
}

export function contactSheet(raw: Buffer, count: number, bg: number) {
  const sheet = new PNG({ width: 1024, height: 512 });
  const hashes = new Set<string>(),
    area: number[] = [],
    delta: number[] = [];
  let left = 256,
    top = 256,
    right = 256,
    bottom = 256;
  if (raw.length !== 131072 * count || count % 8 !== 0) throw new Error("Unexpected frame count");
  for (let i = 0; i < count; ++i) {
    const at = 131072 * i,
      prev = 131072 * ((count + i - 1) % count);
    hashes.add(digest(raw.subarray(at, at + 131072)));
    let changed = 0,
      pixels = 0;
    const tile = (8 * i) / count;
    for (let j = 0; j < 65536; ++j) {
      const v = raw.readUInt16LE(at + 2 * j),
        x = j & 255,
        y = j >> 8;
      if (v !== bg) {
        ++pixels;
        left = Math.min(left, x);
        top = Math.min(top, y);
        right = Math.min(right, 255 - x);
        bottom = Math.min(bottom, 255 - y);
      }
      if (v !== raw.readUInt16LE(prev + 2 * j)) ++changed;
      if (Number.isInteger(tile)) {
        const off = 4 * (((tile >> 2) * 256 + y) * sheet.width + (tile % 4) * 256 + x);
        sheet.data[off] = Math.round(((v >> 11) * 255) / 31);
        sheet.data[off + 1] = Math.round((((v >> 5) & 63) * 255) / 63);
        sheet.data[off + 2] = Math.round(((v & 31) * 255) / 31);
        sheet.data[off + 3] = 255;
      }
    }
    delta.push(changed);
    area.push(pixels);
  }
  if (Math.min(...area) < 1) throw new Error("Empty frame");
  const mean = Math.round(delta.reduce((a, b) => a + b) / count);
  return {
    png: PNG.sync.write(sheet),
    stats: {
      distinctFrames: hashes.size,
      marginLTRB: [left, top, right, bottom],
      pixels: [Math.min(...area), Math.max(...area)],
      meanChangedPixels: mean,
      seamChangedPixels: delta[0],
    },
  };
}
