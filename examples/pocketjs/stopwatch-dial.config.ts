import { defineHostConfig } from "@pocketjs/framework/host-config";
import { m5stackStopwatch } from "@pocketjs/targets/m5stack-stopwatch";
import { mote3dModule } from "./native/mote.ts";
import { stopwatchDialModule } from "./native/stopwatch_dial.ts";

export default defineHostConfig({
  host: m5stackStopwatch.compose({
    mode: "js",
    modules: [mote3dModule, stopwatchDialModule],
  }),
  app: {
    id: "dev.pocket-nexus.mote.dial",
    title: "Mote Dial",
    version: "0.1.0",
    entry: "dial/main.tsx",
    output: "mote-dial",
    framework: "solid",
    viewport: { fixed: { logical: [466, 466], presentation: "native" } },
    features: ["ui.mote", "text.glyphs.baked", "input.touch", "input.buttons"],
    tickHz: 60,
  },
});
