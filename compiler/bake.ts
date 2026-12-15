// The three.js knot has a regular UV grid. Join each indexed triangle pair
// before welding the duplicate vertices on the two periodic seams.
import { mkdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { CatmullRomCurve3, TorusKnotGeometry, TubeGeometry, Vector3 } from "three";
import { buildScript } from "../tools/quickjs.ts";

import { pack } from "./benchmarks.ts";
import { compileAsset, compileScene } from "./scene.ts";
import { pathToFileURL } from "node:url";
import { foxScene } from "../examples/fox.ts";
import { orcaScene } from "../examples/orca.ts";
import { backdrop } from "../examples/backdrop.ts";

export function knot(rings: number, sides: number) {
  const count = rings * sides;
  if (![rings, sides].every(Number.isInteger) || rings < 24 || sides < 6 || count > 65535) {
    throw new Error("Invalid knot tessellation");
  }
  return bake(
    new TorusKnotGeometry(1, 0.32, rings, sides),
    [0x20e6cb, 0x3287ff, 0x8950ff, 0xff397c, 0xff9730, 0xffdf77, 0x20e6cb],
  );
}

export function heart() {
  const points = [
    [0, 0.4, -0.12],
    [-0.46, 0.77, 0.12],
    [-0.88, 0.62, 0.24],
    [-1, 0.22, 0.14],
    [-0.8, -0.22, -0.08],
    [-0.38, -0.64, -0.24],
    [0, -0.91, -0.12],
    [0.38, -0.64, 0.1],
    [0.8, -0.22, 0.24],
    [1, 0.22, 0.12],
    [0.88, 0.62, -0.16],
    [0.46, 0.77, -0.26],
  ].map(([x, y, z]) => new Vector3(x, y, z));
  return bake(
    new TubeGeometry(new CatmullRomCurve3(points, true), 64, 0.185, 12, true),
    [0xff4568, 0xff8c4a, 0xff2e60, 0xcb217b, 0xff4568],
  );
}

function bake(mesh: TorusKnotGeometry | TubeGeometry, palette: number[]) {
  const { tubularSegments: rings, radialSegments: sides } = mesh.parameters;
  const { position, normal, uv } = mesh.attributes;
  const index = mesh.getIndex()!;
  mesh.center();
  mesh.computeBoundingSphere();
  const radius = mesh.boundingSphere!.radius;
  const vertices: number[][] = [],
    quads: number[][] = [];
  const stride = sides + 1;
  // A continuous, periodic gradient along the tube. Store sRGB in the
  // vertex so EPIC only needs the four lit corner texels of a face.
  for (let i = 0; i < rings; i++) {
    for (let j = 0; j < sides; j++) {
      const at = i * stride + j;
      const u = uv.getX(at) * (palette.length - 1);
      const k = Math.floor(u),
        t = (1 - Math.cos(Math.PI * (u - k))) / 2;
      const color = [16, 8, 0].map((shift) =>
        Math.round(((palette[k] >> shift) & 255) * (1 - t) + ((palette[k + 1] >> shift) & 255) * t),
      );
      const p = [0, 1, 2].map((axis) => Math.round((position.getComponent(at, axis) / radius) * 32767));
      const n = [0, 1, 2].map((axis) => Math.round(normal.getComponent(at, axis) * 127));
      if (p.some((v) => !Number.isFinite(v) || Math.abs(v) > 32767)) throw new Error("Position overflow");
      vertices.push([...p, ...n, ...color]);

      const offset = quads.length * 6;
      const [a, b, d, b2, c, d2] = index.array.subarray(offset, offset + 6);
      if (a !== at || b !== at + stride || c !== b + 1 || d !== a + 1 || b !== b2 || d !== d2) {
        throw new Error("Unexpected tube triangle order");
      }
      quads.push([a, b, c, d].map((v) => (Math.floor(v / stride) % rings) * sides + ((v % stride) % sides)));
    }
  }
  if (vertices.length > 1536) throw new Error("Mesh exceeds the SRAM capacity");
  return { vertices, quads };
}

function emit(name: string, mesh: ReturnType<typeof knot>) {
  const rows = mesh.vertices.map((v) => `{{${v.slice(0, 3)}},{${v.slice(3, 6)}},{${v.slice(6)}}}`);
  return `static const vertex ${name}_vertices[] = {\n${rows.join(",\n")}\n};
static const mesh_quad ${name}_faces[] = {\n${mesh.quads.map((q) => `{{${q}}}`).join(",\n")}\n};
_Static_assert(${rows.length} <= MAX_FACES, "mesh exceeds SRAM capacity");
static const model ${name} = {${name}_vertices, ${name}_faces, ${rows.length}};
`;
}

export async function bakeModels(
  out: string,
  entry = process.env.MOTE_SCENE || "examples/scene.ts",
  demo = false,
  binary = false,
) {
  const app = await import(pathToFileURL(resolve(entry)).href);
  mkdirSync(out, { recursive: true });
  if (binary) {
    if (demo) throw new Error("--binary accepts one Three.js scene, remove --demo");
    const path = join(out, "scene.mote");
    const data = compileAsset(app.default ?? app.scene, app.camera, app.clip);
    writeFileSync(path, data);
    console.log(path, data.length, "bytes");
    return;
  }
  const scene = compileScene(app.default ?? app.scene, app.camera, app.clip);
  if (!demo) {
    writeFileSync(join(out, "actors.inc"), scene);
    return;
  }
  writeFileSync(
    join(out, "actors.inc"),
    pack("fox", foxScene(), backdrop(true)) + pack("orca", orcaScene(), backdrop(false)) + scene,
  );
  const coarse = knot(48, 8),
    fine = knot(96, 16),
    pulse = heart();
  writeFileSync(join(out, "models.inc"), emit("coarse", coarse) + emit("fine", fine) + emit("heart", pulse));
  console.log(
    "Mote: mesh bytes",
    coarse.vertices.length * 20,
    fine.vertices.length * 20,
    pulse.vertices.length * 20,
  );
}

if (import.meta.main) {
  const [entry, dir = ".pocket-build/bake"] = process.argv.slice(2).filter((arg) => !arg.startsWith("--"));
  const out = resolve(dir);
  const demo = process.argv.includes("--demo");
  await bakeModels(out, entry, demo, process.argv.includes("--binary"));
  if (demo && !process.argv.includes("--native")) await buildScript(out);
}
