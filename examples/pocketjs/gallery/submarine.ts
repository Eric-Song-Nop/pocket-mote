// Submarine: cruises with a nose-up/down bob, flaps its two-blade tail,
// leans and sweeps a periscope, and paddles its skids. 3.0 s, 48 keys.
// Weights are smooth geometric fields so the one-piece hull never folds.
import * as THREE from "three";
import { loadPiece, stage, Rig, smooth, type Pose } from "./studio.ts";

const model = await loadPiece("submarine", 1.0);
const scene = new THREE.Scene();
stage(scene, 1.0, 1.05);

const rig = new Rig();
rig.bone("root", null, 0, 0, 0);
rig.bone("tail", "root", 0.66, -0.215, 0);
rig.bone("scope", "root", -0.22, 0.44, 0);
rig.bone("skidA", "root", -0.1, -0.46, 0.26);
rig.bone("skidB", "root", -0.1, -0.46, -0.26);

rig.bind(model, (x, y, z) => {
  // Tail blades: the rear section along +x, blended from the hull aft.
  const tail = smooth(0.60, 0.86, x);
  // Skids: two fore-aft pods hugging the bottom sides; the keel and the whole
  // lower shell stay with the hull.
  const skidW =
    (1 - smooth(-0.60, -0.44, y)) *
    smooth(0.02, 0.20, Math.abs(z)) *
    (1 - smooth(0.42, 0.62, x)) *
    (1 - smooth(0.6, 0.86, x));
  const zf = smooth(-0.06, 0.22, z);
  const skidA = skidW * zf;
  const skidB = skidW * (1 - zf);
  // Periscope: above the conning tower, centred on its own x station.
  const scope =
    smooth(0.30, 0.56, y) * (1 - smooth(0.26, 0.5, Math.abs(x + 0.22))) * (1 - smooth(0.6, 0.86, x));
  const rest = skidA + skidB + scope;
  const root = 1 - tail - rest;
  return [
    [0, root],
    [1, tail],
    [2, scope],
    [3, skidA],
    [4, skidB],
  ];
});
scene.add(rig.skinned);

const TAU = Math.PI * 2;
const clip = rig.clip("submarine-cruise", 3.0, 48, (p): Pose => {
  const sway = Math.sin(TAU * p);
  const bob = Math.sin(TAU * 2 * p);
  const pad = Math.sin(TAU * 2 * p);

  return {
    root: {
      pos: [0.045 * sway, 0.065 * bob, 0.02 * Math.sin(TAU * p + 1.0)],
      rot: [0.1 * Math.sin(TAU * p + 1.4), 0.14 * sway, 0.095 * Math.sin(TAU * 2 * p + 0.9)],
    },
    tail: {
      // lively fish-tail flap (up/down) with a little side flick
      rot: [0, 0.16 * Math.sin(TAU * 2 * p + 1.8), 0.34 * Math.sin(TAU * 2 * p + 0.5)],
    },
    scope: {
      pos: [0, 0.05 * (0.5 - 0.5 * Math.cos(TAU * 2 * p)), 0],
      rot: [0.2 * Math.sin(TAU * 2 * p), 0.45 * sway, 0.28 * sway],
    },
    skidA: {
      rot: [0.16 * pad, 0, 0.2 * pad],
    },
    skidB: {
      rot: [-0.16 * pad, 0, 0.2 * Math.sin(TAU * 2 * p + Math.PI)],
    },
  };
});
scene.animations.push(clip);

export default scene;
