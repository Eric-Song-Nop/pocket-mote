import { expect, test } from "bun:test";
import { mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { referenceArgs, referenceFiles } from "../tools/gallery/views.mjs";
import { timing, rates } from "../tools/gallery/metrics.mjs";

test("Pi passes through just the requested images, in order, even with six attachments", () => {
  const files = ["front.png", "left.png", "back.png", "top.png", "bottom.png", "side 2.jpg"];
  expect(referenceArgs(files, { views: ["side 2.jpg"] })).toEqual(["--views", "refs/side 2.jpg"]);
  const args = referenceArgs(files, { views: ["left", "refs/Front.png", "left"], textureViews: ["@refs/top.png"] });
  expect(args).toEqual(["--views", "refs/left.png", "refs/front.png", "refs/left.png", "--texture-views", "refs/top.png"]);
});

test("Pi accepts arbitrary image names but cannot upload files outside the supplied references", () => {
  const dir = mkdtempSync(join(tmpdir(), "mote-refs-"));
  try {
    for (const f of ["01.PNG", "水 母.jpeg", "paint.webp", "notes.txt", ".hidden.png"]) writeFileSync(join(dir, f), "");
    symlinkSync("notes.txt", join(dir, "link.jpg"));
    const files = referenceFiles(dir);
    expect(files).toEqual(["01.PNG", "paint.webp", "水 母.jpeg"]);
    expect(referenceArgs(files, { views: ["水 母.jpeg"] })).toEqual(["--views", "refs/水 母.jpeg"]);
    for (const name of ["../01.PNG", "/tmp/01.PNG", "link.jpg", "notes.txt", "refs/../../.dev.vars"]) {
      expect(() => referenceArgs(files, { views: [name] })).toThrow("attached image");
      expect(() => referenceArgs(files, { views: ["01.PNG"], textureViews: [name] })).toThrow("attached image");
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("per-task timing counts failures, the cache and overlapping tool time exactly once", () => {
  const row = (time, event, fields) => ({ time: new Date(time).toISOString(), event, ...fields });
  const tool = (time, event, call, fields = {}) => row(time, event, { tool: "preview_gallery", call, ...fields });
  const res = timing(
    [
      row(1000, "start"),
      row(1010, "user", { images: 6 }),
      row(1110, "assistant", {
        provider: "deepseek",
        model: "deepseek-flash",
        usage: { input: 100, output: 30, cacheRead: 120, reasoning: 12, totalTokens: 250 },
      }),
      tool(1130, "tool", "bad"),
      tool(1135, "result", "bad", { failed: true }),
      tool(1200, "tool", "a"),
      tool(1400, "tool", "b"),
      tool(1600, "result", "a", { details: { version: 1 } }),
      tool(1900, "result", "b", { details: { version: 2 } }),
      row(1940, "tool", { call: "ok", tool: "select_result" }),
      row(1950, "result", { call: "ok", tool: "select_result", details: { version: 2 } }),
      row(2000, "finish", { wallMs: 1000 }),
    ],
    rates["off-peak"]
  );
  expect(res.images).toBe(6);
  expect(res.failedCalls).toBe(1);
  expect(res.leadingUsage.totalTokens).toBe(250);
  expect(res.leadingErrorMs).toBe(135);
  expect(res.toolMs).toBe(715);
  expect(res.previewMs).toBe(705);
  expect(res.firstPreviewMs).toBe(600);
  expect(res.chosenPreviewMs).toBe(900);
  expect(res.outsideToolsMs).toBe(285);
  expect(res.totalTokens).toBe(250);
  expect(res.estUSD).toBeCloseTo(0.00003336, 10);
});

test.skipIf(!Bun.which("python3"))("Meshy dry run, receipt and uncertain submission guards work offline", () => {
  const p = Bun.spawnSync(["python3", "-B", "tests/fixtures/gallery-offline.py"]);
  if (!p.success) throw Error(p.stderr.toString());
  expect(p.stderr.toString()).toContain("OK");
});
