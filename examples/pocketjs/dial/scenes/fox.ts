import * as THREE from "three";
import { foxScene } from "../../../fox.ts";

// Leaping meadow fox with scarf and butterfly framed for the round AMOLED dial.
// Background #102438 is RGB565-exact so the 3D scene blends seamlessly with the screen.
const { mesh, clip } = foxScene();

export const scene = new THREE.Scene();
scene.background = new THREE.Color(0x102438);

const sun = new THREE.DirectionalLight(0xffe9c6, 3.3);
sun.position.set(-3.2, 4.8, 4.2);
scene.add(mesh, sun, new THREE.AmbientLight(0x98c8ff, 1.9));

export const camera = new THREE.PerspectiveCamera(35, 1, 1, 12);
camera.position.set(-1.78, 0.78, 5.35);
camera.lookAt(-0.08, -0.06, 0);

export { clip };
