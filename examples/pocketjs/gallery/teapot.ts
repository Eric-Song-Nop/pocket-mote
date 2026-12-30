// Teapot: a cheerful pour - the pot leans toward its spout (-X), the lid
// trembles and breathes open, the spout nods and the handle swings.
// 3.2 s, 48 keys. Weights are smooth geometric fields only.
import * as THREE from "three";
import { loadPiece, stage, Rig, smooth, bump, type Pose } from "./studio.ts";

const model = await loadPiece("teapot", 1.0);
const scene = new THREE.Scene();
stage(scene, 1.05, 1.05);

const SX = -1; // spout side along x, handle on +x

const rig = new Rig();
rig.bone("root", null, 0, 0, 0);
rig.bone("lid", "root", 0, 0.24, 0);
rig.bone("spout", "root", SX * 0.5, -0.06, 0);
rig.bone("handle", "root", -SX * 0.5, 0.03, 0);

rig.bind(model, (x, y, z) => {
  // Spout / handle territory from |x| with a long blend back into the pot.
  const spout = smooth(0.5, 0.8, SX * x);
  const handle = smooth(0.5, 0.8, -SX * x);
  const side = spout + handle;
  // Lid: everything above the pot shoulder, away from the spout/handle sides.
  const up = smooth(0.15, 0.31, y);
  const lid = up * (1 - side);
  const root = 1 - spout - handle - lid;
  return [
    [0, root],
    [1, lid],
    [2, spout],
    [3, handle],
  ];
});
scene.add(rig.skinned);

const TAU = Math.PI * 2;
const clip = rig.clip("teapot-pour", 3.2, 48, (p): Pose => {
  const pour = bump(p, 0.3, 0.3);
  const flick = bump(p, 0.66, 0.2);
  const wobble = Math.sin(TAU * p);
  const bouncy = Math.sin(TAU * 2 * p);

  return {
    root: {
      pos: [-SX * 0.055 * pour, 0.05 * (0.5 - 0.5 * Math.cos(TAU * 2 * p)), 0.02 * wobble],
      rot: [0.04 * wobble, 0.12 * wobble, -SX * 0.28 * pour + 0.05 * wobble],
    },
    lid: {
      // stays seated, just breathes and trembles; tiny lift at the pour peak
      pos: [0, 0.045 * pour + 0.012 * Math.abs(bouncy), 0],
      rot: [
        -0.14 * pour + 0.05 * Math.sin(TAU * 4 * p),
        0.16 * Math.sin(TAU * p + 0.5),
        -SX * 0.08 * pour + 0.07 * Math.sin(TAU * 2 * p + 0.4),
      ],
    },
    spout: {
      rot: [0.15 * Math.sin(TAU * 2 * p), 0, -SX * (0.2 * pour - 0.16 * flick)],
    },
    handle: {
      rot: [0.24 * Math.sin(TAU * 2 * p + 1.0), 0.16 * Math.sin(TAU * p + 0.8), SX * 0.18 * Math.sin(TAU * 2 * p)],
    },
  };
});
scene.animations.push(clip);

export default scene;
