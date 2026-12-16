import { resolve } from "node:path";
import {
  SIFLI_SF32LB57_MOSAICOX_BOARD,
  SIFLI_SF32LB57_MOSAICOX_BOARD_SEARCH_PATH,
  SIFLI_SF32LB57_MOSAICOX_BSP_DIR,
} from "@pocketjs/targets/sifli-sf32lb57-mosaicox/board";

const port = resolve(import.meta.dir, "../ports/sifli");
if (!process.env.SIFLI_SDK) throw new Error("Source the SiFli SDK export.sh first");
const args = process.argv.slice(2);
const scene = args.find((arg) => !arg.startsWith("-"));
const result = Bun.spawnSync(["scons", `--board=${SIFLI_SF32LB57_MOSAICOX_BOARD}`, "-j8"], {
  cwd: resolve(port, "project"),
  stdout: "inherit",
  stderr: "inherit",
  env: {
    ...process.env,
    SIFLI_SDK_BOARD_SEARCH_PATH: SIFLI_SF32LB57_MOSAICOX_BOARD_SEARCH_PATH,
    POCKET_SIFLI_BOARD_BSP: SIFLI_SF32LB57_MOSAICOX_BSP_DIR,
    PYTHONDONTWRITEBYTECODE: "1",
    MOTE_DEMO: args.includes("--demo") ? "1" : "0",
    MOTE_NATIVE_ONLY: args.includes("--native") ? "1" : "0",
    MOTE_SCENE: scene ? resolve(scene) : process.env.MOTE_SCENE,
  },
});
process.exit(result.exitCode);
