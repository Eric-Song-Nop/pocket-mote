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
