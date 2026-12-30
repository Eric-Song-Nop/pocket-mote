// Turntable for an .stl model (for example a Meshy STL export), loaded by
// compiler/stl.ts within Mote's vertex/triangle budget.
//
//   MOTE_STL=path/to/model.stl bun run preview examples/stl.ts --gif
import * as THREE from "three";
import { loadStl } from "../compiler/stl.ts";

const path = process.env.MOTE_STL;
if (!path) throw new Error("Set MOTE_STL to the .stl file to convert");

const { mesh, stats } = await loadStl(path, {
  size: 1.95,
  triangles: Number(process.env.MOTE_STL_TRIANGLES ?? 2980),
  vertices: Number(process.env.MOTE_STL_VERTICES ?? 2600),
  zUp: process.env.MOTE_STL_YUP !== "1",
  yaw: Number(process.env.MOTE_STL_YAW ?? 0),
  paint: (p, n, ext) => {
    // Subtle studio clay gradient (Meshy lime highlight to cool slate-green bounce).
    const h = Math.max(0, Math.min(1, p.y / Math.max(ext.y, 1e-4)));
    const up = 0.5 + 0.5 * n.y;
    const base = new THREE.Color(0x88b862).lerp(new THREE.Color(0xd6ff70), 0.35 + 0.45 * up + 0.2 * h);
    return base;
  },
});
console.error(
  `stl: ${stats.sourceTriangles} -> ${stats.triangles} triangles, ` +
    `${stats.weldedVertices} welded -> ${stats.vertices} vertices`,
);

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x141820);
const box = new THREE.Box3().setFromObject(mesh);
const height = box.max.y;
const camera = new THREE.PerspectiveCamera(34, 1, 1, 12);
camera.position.set(0, height * 0.56 + 0.3, 4.15);
camera.lookAt(0, height * 0.49, 0);
const sun = new THREE.DirectionalLight(0xfff5e4, 3.2);
sun.position.set(-2.6, 4.8, 3.6);
scene.add(camera, sun, new THREE.AmbientLight(0x8fb8ff, 0.72));

const turntable = new THREE.Group();
turntable.name = "turntable";
turntable.add(mesh);
scene.add(turntable);

scene.animations.push(
  new THREE.AnimationClip("turntable", 8, [
    new THREE.NumberKeyframeTrack("turntable.rotation[y]", [0, 8], [0, Math.PI * 2]),
  ]),
);

export default scene;
export { camera };
