import * as THREE from "three";
import { orcaScene } from "./orca.ts";

// Reuse the benchmark's procedural model as an ordinary Three.js object.
// Only the scene, camera and clip cross the compiler boundary.
const { mesh, clip } = orcaScene();

export const scene = new THREE.Scene();
scene.background = new THREE.Color(0x115485);
const sun = new THREE.DirectionalLight(0xc8ffff, 3.4);
sun.position.set(-3, 5, 4);
scene.add(mesh, sun, new THREE.AmbientLight(0xb3d2ff, 2.4));
export const camera = new THREE.PerspectiveCamera(34, 1, 1, 10);
camera.position.set(-2.1, 1, 5.25);
camera.lookAt(0, -0.05, 0);
export { clip };
