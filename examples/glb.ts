// Turntable for a .glb model (for example a Meshy export), converted by
// compiler/gltf.ts into vertex colors within Mote's budget.
//
//   MOTE_GLB=path/to/model.glb bun run preview examples/glb.ts --gif
//
// MOTE_GLB_TRIANGLES and MOTE_GLB_VERTICES override the budget left for the
// model after the ground disc.
import * as THREE from "three";
import { loadGlb } from "../compiler/gltf.ts";

const path = process.env.MOTE_GLB;
if (!path) throw new Error("Set MOTE_GLB to the .glb file to convert");

const { mesh, stats } = await loadGlb(path, {
  size: 1.7,
  triangles: Number(process.env.MOTE_GLB_TRIANGLES ?? 2400),
  vertices: Number(process.env.MOTE_GLB_VERTICES ?? 2400),
});
console.error(
  `glb: ${stats.sourceTriangles} -> ${stats.triangles} triangles, ` +
    `${stats.sourceVertices} (${stats.weldedVertices} welded) -> ${stats.vertices} vertices, ` +
    `${stats.textured ? "texture baked to vertex colors" : "no texture"}`,
);

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x14202e);
const box = new THREE.Box3().setFromObject(mesh);
const height = box.max.y;
const camera = new THREE.PerspectiveCamera(34, 1, 1, 12);
camera.position.set(0, height * 0.75 + 0.45, 4.4);
camera.lookAt(0, height * 0.45, 0);
const sun = new THREE.DirectionalLight(0xfff1dc, 3.2);
sun.position.set(-3, 5, 3);
scene.add(camera, sun, new THREE.AmbientLight(0xfff0e0, 1));

const turntable = new THREE.Group();
turntable.name = "turntable";
turntable.add(mesh);
const ground = new THREE.Mesh(
  new THREE.CylinderGeometry(1.25, 1.25, 0.06, 32, 1),
  new THREE.MeshStandardMaterial({ color: 0x2c3e50 }),
);
ground.position.y = -0.03;
turntable.add(ground);
scene.add(turntable);

scene.animations.push(
  new THREE.AnimationClip("turntable", 8, [
    new THREE.NumberKeyframeTrack("turntable.rotation[y]", [0, 8], [0, Math.PI * 2]),
  ]),
);

export default scene;
export { camera };
