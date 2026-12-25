import { defineHostConfig } from "@pocketjs/framework/host-config";
import { sugaratRound } from "@pocketjs/targets/sugarat-esp32s3-round";
import { mote3dModule } from "./native/mote.ts";

export default defineHostConfig({
  host: sugaratRound.compose({
    mode: "js",
    modules: [mote3dModule],
  }),
  app: {
    id: "dev.pocket-nexus.mote.toadstool",
    title: "Toadstool",
    version: "0.1.0",
    entry: "mushroom/main.tsx",
    output: "toadstool",
    framework: "solid",
    viewport: { fixed: { logical: [360, 360], presentation: "native" } },
    // driver.* ids: pocket check refuses a target without an IMU or a key driver.
    features: ["ui.mote", "text.glyphs.baked", "input.touch", "driver.imu", "driver.button"],
    tickHz: 60,
  },
});
