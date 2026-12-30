import { mkdirSync, readFileSync, existsSync, writeFileSync, renameSync, unlinkSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { join, resolve, extname } from "node:path";
import { parseArgs } from "node:util";
import { pathToFileURL } from "node:url";
import { compileAsset } from "../../compiler/scene.ts";
import { galleryScene, defaults } from "./scene.ts";
import { measure, contactSheet, digest } from "./inspect.ts";

const root = resolve(import.meta.dir, "../..");
const usage = `preview_gallery asset.glb [--rig rig.js] [--yaw 0] [--pitch 8] [--lift 1] [--zoom auto] [--out DIR] [--gif]
preview_gallery trusted-scene.ts|asset.mote [--out DIR] [--gif]
Writes scene.mote, preview.png, report.json, optional loop.gif. GLB yaw and pitch are degrees.
The static sheet shows +45° yaw steps. An animation sheet shows 8 phases of a 48-key cycle.
Only use trusted .ts scenes. Rig functions are evaluated in an isolated QuickJS VM.`;

function run(args: string[], data?: Uint8Array) {
  const p = Bun.spawnSync(args, { stdin: data ?? "ignore", stdout: "pipe", stderr: "pipe", maxBuffer: 48 << 20 });
  if (!p.success) throw new Error(args[0] + " exited " + p.exitCode + " " + p.stderr.toString().slice(-1500));
  return p.stdout;
}

function renderer() {
  const sources = [
    "tools/gallery/render.c",
    ...["scene", "actors", "raster", "asset"].map((n) => "runtime/" + n + ".c"),
  ];
  const inputs = [...sources, "runtime/scene.h", "runtime/actors.h", "runtime/mote_asset.h"];
  const hash = digest(Buffer.concat(inputs.map((f) => readFileSync(join(root, f))))).slice(0, 16);
  const path = join(root, ".pocket-build/gallery");
  mkdirSync(path, { recursive: true });
  const bin = join(path, `render-${process.platform}-${process.arch}-${hash}`);
  if (!existsSync(bin)) {
    const temp = bin + "." + randomUUID();
    run([
      process.env.HOST_CC || "cc",
      "-std=c11",
      "-O3",
      "-DMOTE_HOST",
      "-DMOTE_LIBRARY",
      "-DMOTE_SIZE=256",
      "-I" + join(root, "runtime"),
      ...sources.map((f) => join(root, f)),
      "-lm",
      "-o",
      temp,
    ]);
    renameSync(temp, bin);
  }
  return bin;
}

export async function preview(argv: string[]) {
  const start = performance.now();
  const { values: v, positionals } = parseArgs({
    args: argv,
    allowPositionals: true,
    options: {
      out: { type: "string" },
      rig: { type: "string" },
      yaw: { type: "string" },
      pitch: { type: "string" },
      zoom: { type: "string" },
      lift: { type: "string" },
      gif: { type: "boolean" },
      help: { type: "boolean" },
    },
  });
  if (v.help) {
    console.log(usage);
    return;
  }
  if (positionals.length !== 1) throw new Error(usage);
  const src = resolve(positionals[0]),
    ext = extname(src).toLowerCase();
  const out = resolve(v.out ?? ".pocket-build/gallery/preview");
  mkdirSync(out, { recursive: true });
  const path = (name: string) => join(out, name);
  if (ext !== ".glb" && [v.rig, v.lift, v.yaw, v.pitch, v.zoom].some((x) => x !== undefined))
    throw new Error("Only a GLB accepts --rig and framing settings");
  const cmd = renderer();
  let b: Buffer;
  let sceneData: Omit<Awaited<ReturnType<typeof galleryScene>>, "scene"> | undefined;
  if (ext === ".glb") {
    const { scene, ...info } = await galleryScene(
      src,
      {
        yaw: Number(v.yaw ?? defaults.yaw),
        pitch: Number(v.pitch ?? defaults.pitch),
        lift: Number(v.lift ?? defaults.lift),
        zoom: !v.zoom || v.zoom === "auto" ? 1 : Number(v.zoom),
      },
      v.rig ? readFileSync(v.rig, "utf8") : undefined
    );
    b = Buffer.from(compileAsset(scene));
    sceneData = info;
  } else if (ext === ".mote") {
    b = readFileSync(src);
  } else if (ext === ".ts") {
    const entry = await import(pathToFileURL(src).href);
    b = Buffer.from(compileAsset(entry.default ?? entry.scene, entry.camera, entry.clip));
  } else throw new Error(usage);
  const temp = path(".preview-" + randomUUID() + ".mote");
  try {
    const probe = () => {
      writeFileSync(temp, b);
      const [peak, outside, poses, clipped] = run([cmd, temp, "sweep"]).toString().trim().split(/\s+/).map(Number);
      if (!Number.isFinite(peak) || !peak || !poses || clipped)
        throw new Error("Invalid or clipped projection, check the rig and camera");
      return { peak, outside, poses };
    };
    let sweep = probe();
    if (sceneData && (!v.zoom || v.zoom === "auto")) {
      // Change only the two focal lengths of the centered Mote v1 camera.
      const zoom = Math.min(1.15, Math.floor(121000 / sweep.peak) / 1000);
      if (zoom < 0.2) throw new Error("Excessive movement, reduce the motion range");
      sceneData.frame.zoom = zoom;
      for (const offset of [76, 80]) b.writeFloatLE(b.readFloatLE(offset) * zoom, offset);
      sweep = probe();
    }
    const motion = measure(b);
    const animated = motion.keys > 1;
    const raw = run([cmd, temp, animated ? "48" : "orbit"]);
    const { png, stats: render } = contactSheet(raw, animated ? 48 : 8, b.readUInt16LE(24));
    const warnings: string[] = [];
    if (sweep.outside || Math.min(...render.marginLTRB) < 3)
      warnings.push("May clip during orbit. Use auto zoom.");
    if (animated) {
      if (motion.moving < 10 || motion.slots < 3) warnings.push("Very little independent part movement.");
      if (motion.p99Stretch > 2 || motion.worstStretch > 5)
        warnings.push("Stretching. Soften weights near worstEdge.");
      if (render.seamChangedPixels > 2.5 * render.meanChangedPixels) warnings.push("Check loop seam.");
    }
    if (v.gif) {
      const count = animated ? Math.max(12, Math.min(240, Math.round(motion.seconds * 20))) : 8;
      const frames = animated ? run([cmd, temp, String(count)]) : raw;
      run(
        [
          "ffmpeg",
          "-v",
          "error",
          "-y",
          "-f",
          "rawvideo",
          "-pixel_format",
          "rgb565le",
          "-video_size",
          "256x256",
          "-framerate",
          String(animated ? count / motion.seconds : 3),
          "-i",
          "-",
          "-filter_complex",
          "split[a][b];[a]palettegen[p];[b][p]paletteuse=dither=bayer:bayer_scale=4",
          "-loop",
          "0",
          temp + ".gif",
        ],
        frames
      );
      renameSync(temp + ".gif", path("loop.gif"));
    }
    const info = {
      ...sceneData,
      motion,
      sweep,
      render,
      warnings,
      sourceSha256: digest(readFileSync(src)),
      rigSha256: v.rig ? digest(readFileSync(v.rig)) : undefined,
      elapsedMs: Math.round(performance.now() - start),
    };
    writeFileSync(path("preview.png"), png);
    renameSync(temp, path("scene.mote"));
    writeFileSync(path("report.json"), JSON.stringify(info, null, 2) + "\n");
    return info;
  } finally {
    for (const file of [temp, temp + ".gif"]) if (existsSync(file)) unlinkSync(file);
  }
}

if (import.meta.main) {
  try {
    const info = await preview(process.argv.slice(2));
    if (info) console.log(JSON.stringify(info));
  } catch (err) {
    console.error((err instanceof Error ? err.message : String(err)).slice(0, 2000));
    process.exitCode = 1;
  }
}
