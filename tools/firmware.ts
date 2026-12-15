import { resolve } from "node:path";

const port = resolve(import.meta.dir, "../ports/sifli");
if (!process.env.SIFLI_SDK) throw new Error("Source the SiFli SDK export.sh first");
const args = process.argv.slice(2);
const scene = args.find((arg) => !arg.startsWith("-"));
const result = Bun.spawnSync(["scons", "--board=sf32lb57ey_mosaicox_n16r8-qspi", "-j8"], {
  cwd: resolve(port, "project"),
  stdout: "inherit",
  stderr: "inherit",
  env: {
    ...process.env,
    SIFLI_SDK_BOARD_SEARCH_PATH: resolve(port, "boards"),
    MOTE_DEMO: args.includes("--demo") ? "1" : "0",
    MOTE_NATIVE_ONLY: args.includes("--native") ? "1" : "0",
    MOTE_SCENE: scene ? resolve(scene) : process.env.MOTE_SCENE,
  },
});
process.exit(result.exitCode);
