import { defineHostConfig } from "@pocketjs/framework/host-config";

export default defineHostConfig({
  hosts: ["./stopwatch/pocket.host.json"],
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
