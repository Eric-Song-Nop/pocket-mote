import { join } from "node:path";
import * as THREE from "three";
import { loadGlb } from "../../../compiler/gltf.ts";

// Translation in 256px canvas pixels, followed by pitch, yaw and roll in degrees.
type Pose = [number, number, number, number, number];
interface Motion {
  seconds: number;
  zoom: number;
  ambient: number;
  shadows: number;
  poses: Pose[];
}

// Interpolate through each control pose and across the wrap, with matched
// incoming/outgoing velocities. No repeated endpoint in the input.
function sample(poses: Pose[], phase: number, axis: number) {
  const u = phase * poses.length;
  const i = Math.floor(u);
  const t = u - i;
  const at = (offset: number) => poses[(i + offset + poses.length) % poses.length]![axis]!;
  const a = at(-1), b = at(0), c = at(1), d = at(2);
  return b + 0.5 * t * ((c - a) + t * ((2 * a - 5 * b + 4 * c - d) + t * (3 * b - a - 3 * c + d)));
}

export async function piece(name: string, motion: Motion) {
  const { mesh } = await loadGlb(join(import.meta.dir, "models", name + ".glb"), {
    clip: false, size: 1.9, vertices: 2780, triangles: 5600,
  });
  // Put the origin inside the object for both the animation and the touch orbit.
  mesh.geometry.center();
  mesh.name = name;
  const colors = mesh.geometry.getAttribute("color");
  const color = new THREE.Color();
  for (let i = 0; i < colors.count; ++i) {
    color.fromBufferAttribute(colors, i);
    // Lift the value of dark paint without shifting the hue or clipping whites.
    const value = Math.max(color.r, color.g, color.b);
    if (value > 0) color.multiplyScalar(Math.pow(value, -0.5 * motion.shadows));
    colors.setXYZ(i, color.r, color.g, color.b);
  }

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x141820);
  const camera = new THREE.PerspectiveCamera(34, 1, 0.5, 12);
  camera.position.set(0, 0.6, 4.05);
  camera.lookAt(0, 0, 0);
  camera.zoom = motion.zoom;
  camera.updateProjectionMatrix();
  const key = new THREE.DirectionalLight(0xfff3e5, 2.3);
  key.position.set(-3, 5, 4);
  scene.add(camera, mesh, key, new THREE.AmbientLight(0xfffaff, motion.ambient));

  const px = (2 * camera.position.length() * Math.tan(THREE.MathUtils.degToRad(17))) / (256 * motion.zoom);
  const times: number[] = [], positions: number[] = [], rotations: number[] = [];
  const euler = new THREE.Euler(0, 0, 0, "YXZ");
  const orientation = new THREE.Quaternion();
  for (let i = 0; i <= 48; i++) {
    const read = (axis: number) => sample(motion.poses, (i % 48) / 48, axis);
    const angle = (axis: number) => THREE.MathUtils.degToRad(read(axis));
    times.push((motion.seconds * i) / 48);
    const offset = new THREE.Vector3(read(0) * px, read(1) * px, 0).applyQuaternion(camera.quaternion);
    positions.push(...offset.toArray());
    orientation.setFromEuler(euler.set(angle(2), angle(3), angle(4)));
    rotations.push(...orientation.toArray());
  }
  scene.animations.push(new THREE.AnimationClip(name, motion.seconds, [
    new THREE.VectorKeyframeTrack(name + ".position", times, positions),
    new THREE.QuaternionKeyframeTrack(name + ".quaternion", times, rotations),
  ]));
  return scene;
}
