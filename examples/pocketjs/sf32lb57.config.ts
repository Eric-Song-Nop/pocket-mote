import { defineHostConfig } from "@pocketjs/framework/host-config";
import { sifliSf32lb57MosaicoX } from "@pocketjs/targets/sifli-sf32lb57-mosaicox";
import { mote3dModule } from "./native/mote.ts";

export default defineHostConfig({
  host: sifliSf32lb57MosaicoX.compose({
    modules: [mote3dModule],
  }),
  app: {
    id: "dev.pocket-nexus.mote",
    title: "Ocean Atlas",
    version: "0.1.0",
    entry: "app/main.tsx",
    output: "ocean-atlas",
    framework: "solid",
    viewport: { fixed: { logical: [480, 480], presentation: "native" } },
    features: ["ui.mote", "text.glyphs.baked", "input.touch", "input.buttons"],
    tickHz: 60,
  },
});
