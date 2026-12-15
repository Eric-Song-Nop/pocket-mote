import { resolve, join } from "node:path";
import { bakeModels } from "../compiler/bake.ts";

const args = process.argv.slice(2);
const [entry] = args.filter((arg) => !arg.startsWith("-"));
const root = resolve(import.meta.dir, "..");
const name = args.includes("--fox") ? "fox" : args.includes("--orca") ? "orca" : "app";
const out = resolve(root, ".pocket-build/validation/preview", Date.now() + "-" + process.pid);
const show = join(out, "show");
if (!Bun.which("ffmpeg")) throw new Error("Install FFmpeg to encode PNG and GIF previews");

const demo = name !== "app";
await bakeModels(out, entry, demo);
function run(command: string[], stdin?: Uint8Array) {
  const result = Bun.spawnSync(command, { cwd: root, stdin, stdout: "pipe", stderr: "inherit" });
  if (!result.success) throw new Error(command[0] + " failed");
  return result.stdout;
}
run([
  process.env.HOST_CC || "cc",
  "-std=c11",
  "-O3",
  "-DMOTE_HOST",
  ...(demo ? ["-DMOTE_DEMO"] : []),
  "-I",
  "runtime",
  "-I",
  out,
  "tools/preview.c",
  "runtime/scene.c",
  "runtime/actors.c",
  "runtime/raster.c",
  "-lm",
  "-o",
  show,
]);
const seconds = Number(run([show, name, "duration"]).toString());
const gif = args.includes("--gif");
const frames = gif ? Math.min(240, Math.max(2, Math.round(seconds * 20))) : 1;
const image = join(out, name + (gif ? ".gif" : ".png"));
const pixels = run([show, name, String(frames)]);
run(
  [
    "ffmpeg",
    "-v",
    "error",
    "-f",
    "rawvideo",
    "-pixel_format",
    "rgb565le",
    "-video_size",
    "480x480",
    "-framerate",
    String(frames / seconds),
    "-i",
    "-",
    ...(gif
      ? [
          "-filter_complex",
          "[0:v]split[a][b];[a]palettegen[p];[b][p]paletteuse=dither=bayer:bayer_scale=4",
          "-loop",
          "0",
        ]
      : ["-frames:v", "1"]),
    image,
  ],
  pixels,
);
console.log(image);
