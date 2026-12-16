import { expect, test } from "bun:test";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

const pocket = process.env.POCKETJS_ROOT;

test.skipIf(!pocket)("PocketJS packs the reef clip and tracks its source geometry", async () => {
  const compiler = (file: string) =>
    import(pathToFileURL(resolve(pocket!, "framework/compiler", file)).href);
  const { BuildInputs } = await compiler("build-inputs.ts");
  const { bakeMoteScenes } = await compiler("mote.ts");
  const previous = process.env.POCKET_MOTE_ROOT;
  const root = resolve(import.meta.dir, "..");
  try {
    process.env.POCKET_MOTE_ROOT = root;
    const inputs = new BuildInputs();
    const entries = await bakeMoteScenes(resolve(root, "examples/pocketjs/app"), inputs);
    expect(entries).toHaveLength(1);
    expect(entries[0].key).toBe("mote:reef");
    const bytes = entries[0].data;
    const header = new DataView(bytes.buffer, bytes.byteOffset, bytes.length);
    expect(header.getUint32(0, true)).toBe(0x45544f4d);
    expect(header.getUint32(8, true)).toBe(bytes.length);
    expect(header.getUint16(18, true)).toBe(48);
    expect(header.getFloat32(20, true)).toBeCloseTo(3.2);
    expect(inputs.paths()).toContain(resolve(root, "examples/orca.ts"));
  } finally {
    if (previous === undefined) delete process.env.POCKET_MOTE_ROOT;
    else process.env.POCKET_MOTE_ROOT = previous;
  }
});

test.skipIf(!pocket)("PocketJS packs all four Mote Dial scenes within the 128 KiB asset budget", async () => {
  const compiler = (file: string) =>
    import(pathToFileURL(resolve(pocket!, "framework/compiler", file)).href);
  const { BuildInputs } = await compiler("build-inputs.ts");
  const { bakeMoteScenes } = await compiler("mote.ts");
  const previous = process.env.POCKET_MOTE_ROOT;
  const root = resolve(import.meta.dir, "..");
  try {
    process.env.POCKET_MOTE_ROOT = root;
    const inputs = new BuildInputs();
    const entries = await bakeMoteScenes(resolve(root, "examples/pocketjs/dial"), inputs);
    expect(entries.map((e: { key: string }) => e.key)).toEqual([
      "mote:tourbillon",
      "mote:dice",
      "mote:orrery",
      "mote:fox",
    ]);
    for (const entry of entries) {
      const bytes: Uint8Array = entry.data;
      const header = new DataView(bytes.buffer, bytes.byteOffset, bytes.length);
      expect(header.getUint32(0, true)).toBe(0x45544f4d);
      expect(header.getUint32(8, true)).toBe(bytes.length);
      expect(bytes.length).toBeLessThanOrEqual(128 * 1024);
      expect(header.getUint16(18, true)).toBe(48);
    }
    expect(inputs.paths()).toContain(resolve(root, "examples/fox.ts"));
  } finally {
    if (previous === undefined) delete process.env.POCKET_MOTE_ROOT;
    else process.env.POCKET_MOTE_ROOT = previous;
  }
});
