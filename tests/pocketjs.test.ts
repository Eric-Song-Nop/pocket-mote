import { expect, test } from "bun:test";
import { resolve } from "node:path";
import { bakeMoteScenes, type MotePakAssetContext } from "../pocketjs/baker.ts";

const root = resolve(import.meta.dir, "..");

function createTestContext(appDirectory: string) {
  const inputs: string[] = [];
  const optionalInputs: string[] = [];
  const moduleInputs: string[] = [];
  const context: MotePakAssetContext = {
    appDirectory,
    configDirectory: resolve(root, "examples/pocketjs"),
    projectRoot: resolve(root, "examples/pocketjs"),
    target: "test",
    rasterDensity: 1,
    addInput(path: string) {
      inputs.push(path);
    },
    addOptionalInput(path: string) {
      optionalInputs.push(path);
    },
    async addModuleInputs(files: readonly string[]) {
      moduleInputs.push(...files);
    },
  };
  return { context, inputs, optionalInputs, moduleInputs };
}

test("bakeMoteScenes packs the reef clip and tracks its manifest and scene module", async () => {
  const appDir = resolve(root, "examples/pocketjs/app");
  const { context, optionalInputs, moduleInputs } = createTestContext(appDir);
  const entries = await bakeMoteScenes(context);
  expect(entries).toHaveLength(1);
  expect(entries[0]!.key).toBe("mote:reef");
  const bytes = entries[0]!.data;
  const header = new DataView(bytes.buffer, bytes.byteOffset, bytes.length);
  expect(header.getUint32(0, true)).toBe(0x45544f4d);
  expect(header.getUint32(8, true)).toBe(bytes.length);
  expect(header.getUint16(18, true)).toBe(48);
  expect(header.getFloat32(20, true)).toBeCloseTo(3.2);
  expect(optionalInputs).toContain(resolve(appDir, "mote.json"));
  expect(moduleInputs).toContain(resolve(root, "examples/swim.ts"));
});

test("bakeMoteScenes packs all four Mote Dial scenes within the 128 KiB asset budget", async () => {
  const dialDir = resolve(root, "examples/pocketjs/dial");
  const { context, optionalInputs, moduleInputs } = createTestContext(dialDir);
  const entries = await bakeMoteScenes(context);
  expect(entries.map((e) => e.key)).toEqual([
    "mote:tourbillon",
    "mote:dice",
    "mote:orrery",
    "mote:fox",
  ]);
  for (const entry of entries) {
    const bytes = entry.data;
    const header = new DataView(bytes.buffer, bytes.byteOffset, bytes.length);
    expect(header.getUint32(0, true)).toBe(0x45544f4d);
    expect(header.getUint32(8, true)).toBe(bytes.length);
    expect(bytes.length).toBeLessThanOrEqual(128 * 1024);
    expect(header.getUint16(18, true)).toBe(48);
  }
  expect(optionalInputs).toContain(resolve(dialDir, "mote.json"));
  expect(moduleInputs).toContain(resolve(dialDir, "scenes/fox.ts"));
});

test("Sugarat gallery packs three locally articulated models without a separate base", async () => {
  const { context } = createTestContext(resolve(root, "examples/pocketjs/gallery"));
  const entries = await bakeMoteScenes(context);
  expect(entries.map((entry) => entry.key)).toEqual(["mote:crab", "mote:teapot", "mote:submarine"]);
  for (const { data } of entries) {
    const header = new DataView(data.buffer, data.byteOffset, data.byteLength);
    expect(data.length).toBeLessThanOrEqual(128 * 1024);
    const vertices = header.getUint16(12, true);
    expect(vertices).toBeGreaterThan(0);
    expect(vertices).toBeLessThanOrEqual(2816);
    const cells = header.getUint16(14, true);
    const slots = header.getUint16(16, true);
    const keys = header.getUint16(18, true);
    expect(cells).toBeLessThanOrEqual(3072);
    expect(slots).toBeLessThanOrEqual(32);
    expect(keys).toBe(48);

    // Slot 0 is the static identity. The compiler merges identical tracks, so
    // multiple animated slots with real vertex coverage rule out a rigid prop.
    const coverage = new Array<number>(slots).fill(0);
    for (let i = 0; i < vertices; ++i) {
      const at = 128 + 16 * i;
      const blend = data[at + 14]!;
      coverage[data[at + 12]!] += 255 - blend;
      coverage[data[at + 13]!] += blend;
    }
    expect(coverage[0]).toBe(0);
    expect(coverage.reduce((a, b) => a + b)).toBe(vertices * 255);
    const start = 128 + 16 * vertices + 8 * cells;
    const moving = coverage.filter((weight, joint) => {
      if (weight < 5 * 255) return false;
      const first = start + 14 * joint;
      for (let frame = 1; frame < keys; ++frame) {
        const next = first + 14 * frame * slots;
        for (let j = 0; j < 14; ++j) {
          if (data[first + j] !== data[next + j]) return true;
        }
      }
      return false;
    });
    expect(moving.length).toBeGreaterThanOrEqual(2);
  }
}, 20000);
