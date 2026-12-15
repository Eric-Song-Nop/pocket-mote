import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

// The host serializer and the firmware interpreter must use the same revision.
const revision = "3c051980ab7e783dfbfb1c70c014ce5e05ecf24c";
const root = resolve(import.meta.dir, "..");
const cache = join(root, ".pocket-build", "quickjs", revision);

function run(cmd: string[]) {
  const result = Bun.spawnSync(cmd, { stdout: "pipe", stderr: "inherit" });
  if (!result.success) throw new Error("Command failed: " + cmd.join(" "));
  return result.stdout.toString().trim();
}

function sourceTree() {
  mkdirSync(cache, { recursive: true });
  const source = resolve(process.env.MOTE_QUICKJS_SOURCE || join(cache, "source"));
  if (!process.env.MOTE_QUICKJS_SOURCE && !existsSync(source)) {
    const tmp = source + ".tmp-" + process.pid;
    run(["git", "init", "-q", tmp]);
    run(["git", "-C", tmp, "fetch", "--depth=1", "https://github.com/quickjs-ng/quickjs.git", revision]);
    run(["git", "-C", tmp, "checkout", "-q", "--detach", "FETCH_HEAD"]);
    renameSync(tmp, source);
  }
  if (
    run(["git", "-C", source, "rev-parse", "HEAD"]) !== revision ||
    run(["git", "-C", source, "status", "--porcelain", "--untracked-files=no"])
  ) {
    throw new Error("Expected clean QuickJS-NG checkout at " + revision);
  }
  return source;
}

export async function buildScript(out: string) {
  const result = await Bun.build({
    entrypoints: [join(root, "ports/sifli/device.ts")],
    target: "browser",
    format: "iife",
    minify: true,
  });
  if (!result.success) throw new AggregateError(result.logs);
  const source = sourceTree();
  const driver = join(import.meta.dir, "quickjs-bytecode-compiler.c");
  const binary = join(cache, "mote-qjsc-" + Bun.hash(readFileSync(driver)).toString(16));
  if (!existsSync(binary)) {
    const tmp = binary + "." + process.pid;
    run([
      process.env.HOST_CC || "cc",
      "-std=gnu11",
      "-O2",
      "-DQUICKJS_NG_BUILD",
      "-D_GNU_SOURCE",
      "-fno-strict-aliasing",
      "-I",
      source,
      driver,
      ...["quickjs", "dtoa", "libregexp", "libunicode"].map((file) => join(source, file + ".c")),
      "-lm",
      "-pthread",
      ...(process.platform === "linux" ? ["-ldl"] : []),
      "-o",
      tmp,
    ]);
    renameSync(tmp, binary);
  }
  const input = join(out, "device.js"),
    output = join(out, "device.qjbc");
  writeFileSync(input, new Uint8Array(await result.outputs[0].arrayBuffer()));
  run([binary, input, output, "sloppy", "strip-source"]);
  const bytes = readFileSync(output);
  const rows = [];
  for (let i = 0; i < bytes.length; i += 32) rows.push(bytes.subarray(i, i + 32).join(","));
  writeFileSync(
    join(out, "bytecode.inc"),
    "static const uint8_t bytecode[] = {\n" + rows.join(",\n") + "};\n",
  );
  writeFileSync(join(out, "quickjs.path"), source);
  console.log("Mote: QuickJS-NG bytecode", bytes.length, "bytes");
}
