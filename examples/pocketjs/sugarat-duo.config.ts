import { join } from "node:path";
import { defineHostConfig } from "@pocketjs/framework/host-config";
import { sugaratRound } from "@pocketjs/targets/sugarat-esp32s3-round";
import { defineNativeModule } from "@pocketjs/targets/core";
import { mote3dModule } from "./native/mote.ts";
import { names } from "./sea-duo/names.ts";

// Pack the exact binary blobs selected by the agent without recompiling any rig.
const packed = defineNativeModule({
  ...mote3dModule,
  assets: [
    async (ctx) =>
      Promise.all(
        names.map(async (name) => {
          const file = join(ctx.appDirectory, name + ".mote");
          ctx.addInput(file);
          const data = new Uint8Array(await Bun.file(file).arrayBuffer());
          if (Buffer.from(data.slice(0, 4)).toString() !== "MOTE") throw Error("Invalid scene " + name);
          console.log("  mote: " + name + " " + data.length + " bytes");
          return { key: "mote:" + name, data };
        })
      ),
  ],
});

export default defineHostConfig({
  host: sugaratRound.compose({ mode: "js", modules: [packed] }),
  app: {
    id: "dev.pocket-nexus.mote.duo",
    title: "Mote Sea Duo",
    version: "0.1.0",
    entry: "sea-duo/main.tsx",
    output: "duo",
    framework: "solid",
    viewport: { fixed: { logical: [360, 360], presentation: "native" } },
    features: ["ui.mote", "text.glyphs.baked", "input.touch", "driver.imu", "driver.button"],
    tickHz: 60,
  },
});
