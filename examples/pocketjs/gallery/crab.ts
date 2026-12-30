// Hermit crab: alternating claw greeting with little hops, scuttling legs,
// a jiggling shell dome and a bobbing chimney. 3.0 s, 48 keys.
// All skin weights are pure smooth geometric fields (no hard colour cuts), so
// the smile, eyes and belly stay welded to the torso.
import * as THREE from "three";
import { loadPiece, stage, Rig, smooth, bump, type Pose } from "./studio.ts";

const model = await loadPiece("crab", 1.0);
const scene = new THREE.Scene();
stage(scene, 0.92, 1.05);

const rig = new Rig();
rig.bone("root", null, 0, 0, 0);
rig.bone("shell", "root", 0, 0.05, 0.0);
rig.bone("chimney", "shell", 0.18, 0.52, -0.30);
rig.bone("clawL", "root", -0.34, -0.20, 0.28);
rig.bone("clawR", "root", 0.34, -0.20, 0.28);
rig.bone("legL", "root", -0.30, -0.42, -0.30);
rig.bone("legR", "root", 0.30, -0.42, -0.30);

rig.bind(model, (x, y, z) => {
  // Limb territory: low, left/right of the belly and front/back split.
  const low = 1 - smooth(-0.30, 0.08, y);
  const right = smooth(0.12, 0.50, x);
  const left = smooth(0.12, 0.50, -x);
  const front = smooth(-0.14, 0.20, z);
  const back = 1 - front;
  const limbSum = (right + left) * low;
  const cR = right * front * low;
  const cL = left * front * low;
  const lR = right * back * low;
  const lL = left * back * low;

  const base = 1 - limbSum;
  // Shell dome flexes from the top down; the front face (eyes + smile) is damped.
  const faceFront = smooth(0.30, 0.62, z) * (1 - smooth(0.30, 0.58, y));
  const dome = base * smooth(0.12, 0.56, y) * (1 - 0.85 * faceFront);
  // Chimney (tube + cap) around its own vertical axis, picked by position.
  const rc = Math.hypot(x - 0.18, z + 0.30);
  const chim = base * smooth(0.48, 0.64, y) * (1 - smooth(0.10, 0.32, rc));
  const shellW = Math.max(0, dome - chim);
  const rootW = base - dome;

  return [
    [0, rootW],
    [1, shellW],
    [2, chim],
    [3, cL],
    [4, cR],
    [5, lL],
    [6, lR],
  ];
});
scene.add(rig.skinned);

const TAU = Math.PI * 2;
const clip = rig.clip("crab-greeting", 3.0, 48, (p): Pose => {
  const sway = Math.sin(TAU * p);
  const hop = 0.5 - 0.5 * Math.cos(TAU * 2 * p);
  const snap = Math.sin(TAU * 4 * p);
  const raiseL = bump(p, 0.25, 0.24);
  const raiseR = bump(p, 0.75, 0.24);

  return {
    root: {
      pos: [0.05 * sway, 0.06 * hop, 0.015 * Math.sin(TAU * 2 * p)],
      rot: [0.045 * Math.sin(TAU * 2 * p), 0.16 * sway, -0.085 * sway],
    },
    shell: {
      rot: [
        0.07 * Math.sin(TAU * 2 * p - 0.8),
        0.05 * Math.sin(TAU * p - 0.5),
        -0.11 * Math.sin(TAU * p - 0.9) + 0.07 * Math.sin(TAU * 2 * p - 0.5),
      ],
    },
    chimney: {
      rot: [
        0.3 * Math.sin(TAU * 2 * p - 1.9),
        0.55 * Math.sin(TAU * p - 0.6),
        0.38 * Math.sin(TAU * 2 * p - 1.6) + 0.16 * Math.sin(TAU * p - 1.3),
      ],
    },
    clawL: {
      rot: [
        0.26 * raiseL * snap + 0.05 * Math.sin(TAU * p + 0.4),
        0.2 * raiseL * snap,
        -0.48 * raiseL - 0.05 * Math.sin(TAU * p),
      ],
    },
    clawR: {
      rot: [
        -0.26 * raiseR * snap + 0.05 * Math.sin(TAU * p - 0.4),
        0.2 * raiseR * snap,
        0.48 * raiseR + 0.05 * Math.sin(TAU * p),
      ],
    },
    legL: {
      rot: [0.24 * snap, 0, 0.09 * Math.sin(TAU * 4 * p + 1.0)],
    },
    legR: {
      rot: [-0.24 * snap, 0, 0.09 * Math.sin(TAU * 4 * p + 1.0)],
    },
  };
});
scene.animations.push(clip);

export default scene;
