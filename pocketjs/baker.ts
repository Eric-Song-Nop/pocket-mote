import { existsSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { compileAsset } from "../compiler/scene.ts";

export const MOTE_ROOT = resolve(import.meta.dir, "..");
const COMPILER_PATH = resolve(MOTE_ROOT, "compiler/scene.ts");

export interface MotePakAssetInput {
  readonly key: string;
  readonly data: Uint8Array;
}

export interface MotePakAssetContext {
  readonly appDirectory: string;
  readonly configDirectory: string;
  readonly projectRoot: string;
  readonly target?: string;
  readonly rasterDensity: number;
  addInput(path: string): void;
  addOptionalInput(path: string): void;
  addModuleInputs(files: readonly string[], root?: string): Promise<void>;
}

/**
 * PocketJS `.pak` asset baker that reads `<appDirectory>/mote.json`, compiles
 * each Three.js scene module on the build host, and emits `mote:<name>` blobs.
 */
export async function bakeMoteScenes(
  context: MotePakAssetContext,
): Promise<readonly MotePakAssetInput[]> {
  const manifest = resolve(context.appDirectory, "mote.json");
  context.addOptionalInput(manifest);
  if (!existsSync(manifest)) return [];
  const entries = await Bun.file(manifest).json();
  if (!entries || Array.isArray(entries) || typeof entries !== "object") {
    throw new Error("mote.json must map scene names to Three.js modules");
  }
  const result: MotePakAssetInput[] = [];
  const files: string[] = [COMPILER_PATH];
  for (const [name, path] of Object.entries(entries as Record<string, unknown>)) {
    if (!/^[A-Za-z0-9_-]+$/.test(name) || typeof path !== "string" || !path) {
      throw new Error("Invalid scene entry in mote.json: " + name);
    }
    const entry = path.startsWith("mote:")
      ? resolve(MOTE_ROOT, path.slice(5))
      : resolve(dirname(manifest), path);
    const source = await import(pathToFileURL(entry).href);
    const data = compileAsset(source.default ?? source.scene, source.camera, source.clip);
    if (!(data instanceof Uint8Array)) {
      throw new Error("Expected a binary Mote scene");
    }
    files.push(entry);
    result.push({ key: "mote:" + name, data });
    console.log("  mote: " + name + " " + data.length + " bytes");
  }
  await context.addModuleInputs(files, MOTE_ROOT);
  return result;
}
