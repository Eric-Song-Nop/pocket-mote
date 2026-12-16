import { resolve } from "node:path";
import { defineNativeModule } from "@pocketjs/targets/core";
import { bakeMoteScenes, MOTE_ROOT } from "../../../pocketjs/baker.ts";

export { MOTE_ROOT };

/**
 * Cross-platform Mote 3D scene renderer, QuickJS bindings, and `.pak` scene baker.
 * Composes into both ESP-IDF (CMake) and SiFli SDK (SCons) board targets via `.compose()`.
 */
export const mote3dModule = defineNativeModule({
  id: "pocket-mote-3d",
  root: import.meta.dir,
  description: "Mote 3D binary scene renderer, QuickJS bindings, and Three.js .pak baker",
  capabilities: ["ui.mote"],
  assets: [bakeMoteScenes],
  hooks: {
    headers: ["mote_plugin.h"],
    onGuestReady: "mote_plugin_on_guest_ready",
    beforePresent: "mote_plugin_before_present",
  },
  espIdf: {
    components: ["esp-idf/mote_plugin"],
    requires: ["mote_plugin"],
  },
  sifli: {
    sources: [
      "sifli/mote_plugin.c",
      resolve(MOTE_ROOT, "runtime/pocketjs/bridge.c"),
      resolve(MOTE_ROOT, "runtime/scene.c"),
      resolve(MOTE_ROOT, "runtime/actors.c"),
      resolve(MOTE_ROOT, "runtime/raster.c"),
      resolve(MOTE_ROOT, "runtime/asset.c"),
    ],
    includeDirs: [
      "sifli",
      resolve(MOTE_ROOT, "runtime"),
      resolve(MOTE_ROOT, "runtime/pocketjs"),
    ],
    ccflags: ["-DMOTE_LIBRARY", "-DMOTE_SIZE=256", "-O3", "-fno-math-errno", "-fno-trapping-math"],
    projConf: ["CONFIG_POCKETJS_EPIC_BGR565=y"],
    linkerOrderFile: "sifli/sram.ld",
  },
});
