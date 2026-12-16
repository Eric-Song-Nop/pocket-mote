import { defineHostConfig } from "@pocketjs/framework/host-config";
import { m5stackStopwatch } from "@pocketjs/targets/m5stack-stopwatch";
import { mote3dModule } from "./native/mote.ts";

export default defineHostConfig({
  host: m5stackStopwatch.compose({
    mode: "js",
    modules: [mote3dModule],
  }),
  app: {
    id: "dev.pocket-nexus.mote",
    title: "Ocean Atlas",
    version: "0.1.0",
    entry: "app/main.tsx",
    output: "ocean-atlas",
    framework: "solid",
    viewport: { fixed: { logical: [466, 466], presentation: "native" } },
    features: ["ui.mote", "text.glyphs.baked", "input.touch"],
    tickHz: 60,
  },
});
