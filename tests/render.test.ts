import { expect, test } from "bun:test";
import { mkdirSync } from "node:fs";
import { resolve } from "node:path";
import { heart, knot } from "../compiler/bake.ts";
import { mount } from "../ports/sifli/device.ts";
import { Vector3 } from "three";
import { foxScene } from "../examples/fox.ts";
import { orcaScene } from "../examples/orca.ts";
import { backdrop } from "../examples/backdrop.ts";

const root = resolve(import.meta.dir, "..");

test("the packed tubes have outward faces and no boundary along either UV seam", () => {
  for (const { vertices, quads } of [knot(48, 8), knot(96, 16), heart()]) {
    expect(quads.length).toBe(vertices.length);
    const edges = new Set<number>();
    for (const q of quads) {
      const [a, b, c, d] = q.map((i) => vertices[i]);
      const u = c.map((v, i) => v - a[i]),
        v = d.map((x, i) => x - b[i]);
      const normal = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
      expect(
        normal.reduce((sum, x, i) => sum + x * (a[i + 3] + b[i + 3] + c[i + 3] + d[i + 3]), 0),
      ).toBeGreaterThan(0);
      for (let i = 0; i < 4; ++i) edges.add(q[i] * 65536 + q[(i + 1) % 4]);
    }
    expect(edges.size).toBe(4 * quads.length);
    for (const e of edges) expect(edges.has((e % 65536) * 65536 + Math.floor(e / 65536))).toBe(true);
  }
  expect(() => knot(0, 8)).toThrow();
  expect(() => knot(97, 16)).toThrow();
});

function compileFixture(fixture: "project" | "skin" | "preview") {
  const out = resolve(root, ".pocket-build/validation/renderer", `test-${Date.now()}-${process.pid}`);
  mkdirSync(out, { recursive: true });
  function run(cmd: string[]) {
    const result = Bun.spawnSync(cmd, { cwd: root, stdout: "pipe", stderr: "pipe" });
    if (!result.success) throw new Error(result.stderr.toString());
    return result.stdout;
  }
  run(["bun", resolve(root, "compiler/bake.ts"), "examples/scene.ts", out, "--demo", "--native"]);
  const executable = resolve(out, fixture);
  const sources =
    fixture === "preview"
      ? [
          "-DMOTE_HOST",
          resolve(root, "tools/preview.c"),
          resolve(root, "runtime/actors.c"),
          resolve(root, "runtime/raster.c"),
        ]
      : [`tests/fixtures/${fixture}.c`];
  run([
    "cc",
    "-std=c11",
    "-DMOTE_DEMO",
    "-Wall",
    "-Wextra",
    "-Werror",
    "-I",
    resolve(root, "runtime"),
    "-I",
    out,
    ...sources,
    resolve(root, "runtime/scene.c"),
    "-lm",
    "-o",
    executable,
  ]);
  return (...args: string[]) => run([executable, ...args]);
}

test.skipIf(!Bun.which("cc"))("both Three.js transform paths match the board's C projection", () => {
  const bytes = compileFixture("project")();
  let offset = 0;
  function floats(n: number) {
    const values = new Float32Array(bytes.buffer, bytes.byteOffset + offset, n);
    offset += n * 4;
    return values;
  }
  const vertices = new ArrayBuffer(1536 * 12);
  const matrix = new Float32Array(16),
    screen = new Float32Array(1536 * 6);
  const tick = mount(vertices, matrix.buffer, screen.buffer, 240, Math.fround(3.2));
  for (const n of [384, 1536, 768]) {
    new Uint8Array(vertices).set(bytes.subarray(offset, offset + n * 12));
    offset += n * 12;
    for (let i = 0; i < 4; i++) {
      const [x, y, z, focal] = floats(4);
      const expectedMatrix = floats(16),
        expected = floats(n * 6);
      tick(x, y, z, 0, focal);
      for (let j = 0; j < 16; j++) expect(Math.abs(matrix[j] - expectedMatrix[j])).toBeLessThan(1e-6);
      tick(x, y, z, n, focal);
      let positionError = 0,
        otherError = 0;
      for (let j = 0; j < expected.length; j++) {
        const error = Math.abs(screen[j] - expected[j]);
        if (j % 6 < 2) positionError = Math.max(positionError, error);
        else otherError = Math.max(otherError, error);
      }
      expect(positionError).toBeLessThan(0.001);
      expect(otherError).toBeLessThan(1e-6);
    }
  }
  expect(offset).toBe(bytes.length);
});

test("each backdrop decodes into 480 complete scanlines", () => {
  for (const land of [true, false]) {
    const runs = backdrop(land);
    let x = 0,
      rows = 0;
    for (let i = 0; i < runs.length; i += 2) {
      if (runs[i] <= 0 || (x += runs[i]) > 480) throw new Error("Invalid scanline run");
      if (x === 480) {
        rows++;
        x = 0;
      }
    }
    expect([rows, x]).toEqual([480, 0]);
  }
});

test.skipIf(!Bun.which("cc"))("device skinning follows the Three.js skeleton through the loop", () => {
  const bytes = compileFixture("skin")();
  const data = new Float32Array(bytes.buffer, bytes.byteOffset, bytes.length / 4);
  let at = 0;
  for (const { mesh, mixer, clip, faces, joints } of [foxScene(), orcaScene()]) {
    const { position, skinWeight } = mesh.geometry.attributes;
    expect(faces.every((q) => q.every((i) => i >= 0 && i < position.count))).toBe(true);
    expect(joints.every(({ parent }, i) => parent < i)).toBe(true);
    let pairs = 0,
      error = 0,
      motion = 0;
    const start = at + 1;
    const v = new Vector3(),
      actual = new Vector3();
    for (let k = 0; k < 9; ++k) {
      const t = data[at++];
      mixer.setTime(t * clip.duration);
      mesh.updateMatrixWorld(true);
      for (let i = 0; i < position.count; ++i) {
        if (!k && skinWeight.getY(i) > 0 && skinWeight.getY(i) < 1) pairs++;
        mesh.applyBoneTransform(i, v.fromBufferAttribute(position, i));
        actual.fromArray(data, at);
        error = Math.max(error, actual.distanceTo(v));
        motion = Math.max(motion, actual.distanceTo(v.fromArray(data, start + 3 * i)));
        at += 3;
      }
    }
    const n = position.count * 3;
    expect(data.subarray(at - n, at)).toEqual(data.subarray(start, start + n));
    expect(pairs).toBeGreaterThan(100);
    expect(motion).toBeGreaterThan(0.4);
    expect(error).toBeLessThan(0.001);
  }
  expect(at * 4).toBe(bytes.length);
});

test.skipIf(!Bun.which("cc"))("the device rasterizer draws moving geometry over both backdrops", () => {
  const show = compileFixture("preview");
  const n = 480 * 480;
  const planet = show("app", "4");
  expect(planet.length).toBe(4 * n * 2);
  expect(planet.subarray(0, n * 2).equals(planet.subarray(n * 2, n * 4))).toBe(false);
  expect(planet.readUInt16LE((240 * 480 + 240) * 2)).not.toBe(planet.readUInt16LE(0));
  for (const name of ["fox", "orca"]) {
    const bytes = show(name, "2");
    expect(bytes.length).toBe(2 * n * 2);
    const pixels = new Uint16Array(bytes.buffer, bytes.byteOffset, 2 * n);
    const runs = backdrop(name === "fox");
    let at = 0,
      foreground = 0,
      changed = 0;
    for (let i = 0; i < runs.length; i += 2) {
      for (let j = 0; j < runs[i]; ++j, ++at) {
        if (pixels[at] !== runs[i + 1]) foreground++;
        if (pixels[at] !== pixels[at + n]) changed++;
      }
    }
    expect(foreground).toBeGreaterThan(n * 0.2);
    expect(foreground).toBeLessThan(n * 0.9);
    expect(changed).toBeGreaterThan(n * 0.05);
  }
});
