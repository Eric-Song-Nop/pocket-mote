import { expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { compileAsset, compileScene } from "../compiler/scene.ts";
import { scene, camera, clip } from "../examples/swim.ts";

test.skipIf(!Bun.which("cc"))("binary orca matches the linked renderer and rejects broken data", () => {
  const out = resolve(".pocket-build/validation/asset", `${Date.now()}-${process.pid}`);
  mkdirSync(out, { recursive: true });
  const bytes = compileAsset(scene, camera, clip);
  writeFileSync(resolve(out, "actors.inc"), compileScene(scene, camera, clip));
  function run(cmd: string[], stdin?: Uint8Array) {
    const p = Bun.spawnSync(cmd, { stdin, stdout: "pipe", stderr: "pipe" });
    if (!p.success) throw new Error(`${cmd.join(" ")}: ${p.exitCode} ${p.stderr}`);
    return p.stdout;
  }
  const cc = [
    "cc",
    "-std=c11",
    "-Wall",
    "-Wextra",
    "-Werror",
    "-DMOTE_HOST",
    "-Iruntime",
    "runtime/actors.c",
    "runtime/raster.c",
    "runtime/scene.c",
    "-lm",
  ];
  const preview = resolve(out, "preview");
  const player = resolve(out, "player");
  run([...cc, "-I", out, "tools/preview.c", "-o", preview]);
  run([...cc, "-DMOTE_LIBRARY", "runtime/asset.c", "tests/fixtures/asset.c", "-o", player]);
  const pixels = run([player], bytes);
  const reference = run([preview, "app", "4"]);
  expect(pixels.length).toBe(480 * 480 * 2 * 4);
  expect(pixels.equals(reference)).toBe(true);
  expect(
    pixels.subarray(0, pixels.length / 4).equals(pixels.subarray(pixels.length / 4, pixels.length / 2)),
  ).toBe(false);
});
