import { expect, test } from "bun:test";
import { dirname, join } from "node:path";
import { readFileSync, writeFileSync } from "node:fs";
import { BoxGeometry, Mesh } from "three";
import { Glb } from "./fixtures/glb.ts";
import { preview } from "../tools/gallery/cli.ts";
import { evaluateRig, bindRig } from "../tools/gallery/rig.ts";
import { digest } from "../tools/gallery/inspect.ts";

const code = `
const duration=2;
const bones=[{name:'root',pivot:[0,0,0]},{name:'top',parent:'root',pivot:[0,.1,0]}];
function weights(x,y) {
  const top = Math.min(1,Math.max(0,y+.5));
  return {root:1-top,top};
}
function pose(t) {
  return {root:{p:[0,.05*Math.sin(t*2*Math.PI),0]},top:{r:[0,0,.14*Math.cos(t*2*Math.PI)]}};
}`;

test("rig has no access to the host file, network or process APIs", async () => {
  const checks = ["process", "require", "fetch", "Bun", "Deno", "os", "std", "WebAssembly"].map(
    (n) => "typeof " + n + " !== 'undefined'"
  );
  const data = await evaluateRig("if (" + checks.join(" || ") + ") throw Error('leaked');" + code, [
    [0, 0, 0, 120, 10, 50],
  ]);
  expect(data.poses.length).toBe(49);
  expect(data.weights[0]).toEqual({ root: 0.5, top: 0.5 });
});

test("reject discontinuities, bad parent order, unknown bones and missing weights", async () => {
  const apply = (src: string) => bindRig(new Mesh(new BoxGeometry()), src, [[0, 0, 0, 0, 0, 0]]);
  await expect(apply(code.replace(".05*Math.sin(t*2*Math.PI)", "t"))).rejects.toThrow("Discontinuous");
  await expect(apply(code.replace("parent:'root'", "parent:'top'"))).rejects.toThrow("earlier");
  await expect(apply(code.replace("root:1-top", "bad:1-top"))).rejects.toThrow("Invalid weight");
  await expect(apply(code.replace("root:1-top,top", "root:0"))).rejects.toThrow("No nonzero");
  await expect(apply(code.replace("top:{r:", "ghost:{r:"))).rejects.toThrow("Unknown pose");
});

function cube() {
  const g = new Glb(),
    box = new BoxGeometry(1.4, 1.6, 0.8, 3, 3, 3);
  g.attributes.POSITION = g.data("VEC3", Float32Array.from(box.getAttribute("position").array));
  g.json.meshes[0].primitives[0].indices = g.data("SCALAR", Uint16Array.from(box.index!.array));
  return g.save();
}

test.skipIf(!Bun.which("cc"))(
  "preview_gallery GLB, rig, and packed file use identical C rendering",
  async () => {
    const path = cube(),
      out = dirname(path);
    const rig = join(out, "rig.js");
    writeFileSync(rig, code);
    const still = (await preview([path, "--out", join(out, "still")]))!;
    expect(still.motion.keys).toBe(1);
    expect(still.motion.triangles).toBe(108);
    expect(still.sweep.poses).toBe(216);
    expect(still.sweep.outside).toBe(0);
    const dir = join(out, "animated");
    const animated = (await preview([path, "--out", dir, "--rig", rig]))!;
    expect(animated.sourceSha256).toEqual(still.sourceSha256);
    expect(animated.motion.distinctKeys).toBe(48);
    expect(animated.motion.moving).toBeGreaterThan(9);
    expect(animated.render.distinctFrames).toBe(48);
    expect(animated.sweep.poses).toBe(48 * 216);
    expect(animated.sweep.outside).toBe(0);
    expect(animated.rigSha256).toBe(digest(readFileSync(rig)));
    const other = join(out, "readback");
    const replay = (await preview([join(dir, "scene.mote"), "--out", other]))!;
    expect(replay.motion).toEqual(animated.motion);
    expect(replay.render).toEqual(animated.render);
    expect(readFileSync(join(other, "preview.png"))).toEqual(readFileSync(join(dir, "preview.png")));
    await expect(preview([join(dir, "scene.mote"), "--out", other, "--rig", rig])).rejects.toThrow(
      "Only a GLB"
    );
  },
  15000
);
