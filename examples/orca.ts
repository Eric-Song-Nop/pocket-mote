import { Rig, tau, type XYZ } from "./rig.ts";

const back = 0x15264b,
  belly = 0xdffaff,
  blue = 0x204267;
const up: XYZ = [0, 1, 0],
  right: XYZ = [1, 0, 0];

function whale(r: Rig) {
  const root = r.joint("chest", 0, [-0.47, 0, 0], (t) => ({
    offset: [0.09 * Math.cos(tau * t), 0.105 * Math.sin(tau * t), 0.045 * Math.cos(tau * t)],
    rotation: [0.266 * Math.cos(tau * t + 0.25), 0.13 * Math.sin(tau * t), 0.108 * Math.sin(tau * t - 1.35)],
  }));
  const spine: number[] = [];
  for (const [i, x] of [0.0, 0.34, 0.65, 0.92, 1.128].entries()) {
    spine.push(
      r.joint("spine" + i, spine.at(-1) ?? root, [x, 0, 0], (t) => ({
        rotation: [
          0.124 * Math.sin(t * tau - i + 1.6),
          0.056 * Math.sin(t * tau - i * 0.51),
          (0.153 + 0.029 * i) * Math.sin(2 * tau * t - 0.85 * i) + (i === 4 ? -0.17 : 0),
        ],
      })),
    );
  }
  const [a, b, c, d, e] = spine;
  const flank = (t: number) => (Math.cos(t) < -0.39 ? belly : back);
  const pale = (t: number) => (Math.cos(t) < -0.16 ? belly : back);
  const stripe = (t: number) => (Math.cos(t) < -0.62 ? belly : back);
  r.loft(right, 20, [
    [[-1.245, 0.01, 0], 0, 0, back, root],
    [[-1.209, 0.023, 0], 0.112, 0.159, pale, root],
    [[-1.104, 0.035, 0], 0.204, 0.236, flank, root],
    [[-0.963, 0.063, 0], 0.304, 0.302, flank, root],
    [[-0.79, 0.075, 0], 0.362, 0.357, flank, root],
    [[-0.535, 0.068, 0], 0.402, 0.397, stripe, root],
    [[-0.27, 0.059, 0], 0.412, 0.414, stripe, [root, a, 0.1]],
    [[-0.01, 0.042, 0], 0.396, 0.376, stripe, [root, a, 0.5]],
    [[0.213, 0.021, 0], 0.339, 0.315, stripe, [a, b, 0.2]],
    [[0.391, 0.013, 0], 0.28, 0.251, flank, [a, b, 0.66]],
    [[0.558, 0.003, 0], 0.221, 0.193, pale, [b, c, 0.24]],
    [[0.697, 0, 0], 0.173, 0.142, stripe, [b, c, 0.68]],
    [[0.77, 0, 0], 0.161, 0.118, back, c],
    [[0.91, 0, 0], 0.131, 0.098, back, [c, d, 0.45]],
    [[1.06, 0, 0], 0.087, 0.098, back, [d, e, 0.23]],
    [[1.177, 0, 0], 0.055, 0.146, back, [d, e, 0.81]],
    [[1.273, 0, 0], 0, 0, blue, e],
  ]);
  r.loft(up, 10, [
    [[0.018, 0.353, 0], 0.245, 0.102, back, [root, a, 0.57]],
    [[0.046, 0.484, 0], 0.143, 0.071, back, a],
    [[0.075, 0.643, 0], 0.093, 0.05, back, a],
    [[0.148, 0.809, 0], 0.047, 0.026, blue, a],
    [[0.213, 0.896, 0], 0, 0, blue, a],
  ]);
  for (const s of [-1, 1]) {
    const out: XYZ = [0, 0, s];
    // Rounded eye patches and a raised lower jaw define the silhouette.
    r.loft(right, 10, [
      [[-0.762, 0.128, 0.343 * s], 0, 0, belly, root],
      [[-0.71, 0.143, 0.352 * s], 0.073, 0.034, belly, root],
      [[-0.566, 0.176, 0.372 * s], 0.099, 0.032, belly, root],
      [[-0.446, 0.204, 0.378 * s], 0.065, 0.028, belly, root],
      [[-0.347, 0.21, 0.375 * s], 0, 0, belly, root],
    ]);
    r.ball([-0.878, 0.05, 0.326 * s], [0.084, 0.082, 0.042], 0x0a1028, root, 10, 5);
    r.ball([-0.893, 0.037, 0.356 * s], [0.057, 0.051, 0.02], 0x198fb3, root, 8, 4);
    r.ball([-0.894, 0.055, 0.36 * s], [0.051, 0.057, 0.023], 0x070c21, root, 8, 4);
    r.ball([-0.915, 0.085, 0.375 * s], [0.021, 0.023, 0.015], 0xffffff, root, 6, 4);
    r.ball([-0.876, 0.031, 0.381 * s], [0.01, 0.01, 0.008], belly, root, 5, 3);
    const fin = r.joint(s > 0 ? "flipperL" : "flipperR", root, [-0.36, -0.144, 0.288 * s], (t) => ({
      rotation: [
        s * (0.24 + 0.34 * Math.sin(tau * t * 2 + 0.48 * s)),
        s * 0.09 * Math.cos(tau * t),
        -0.14 + 0.13 * Math.sin(tau * t),
      ],
    }));
    r.loft(out, 10, [
      [[-0.352, -0.139, 0.24 * s], 0.057, 0.144, back, root],
      [[-0.329, -0.167, 0.368 * s], 0.082, 0.156, back, [root, fin, 0.72]],
      [[-0.275, -0.242, 0.513 * s], 0.078, 0.184, back, fin],
      [[-0.163, -0.298, 0.688 * s], 0.067, 0.155, back, fin],
      [[-0.057, -0.31, 0.801 * s], 0.038, 0.087, blue, fin],
      [[-0.01, -0.316, 0.839 * s], 0, 0, blue, fin],
    ]);
    const fluke = r.joint(s > 0 ? "flukeL" : "flukeR", e, [1.138, 0, 0.09 * s], (t) => ({
      rotation: [s * 0.24 * Math.cos(2 * tau * t - 3.6), 0, 0],
    }));
    r.loft(out, 10, [
      [[1.13, 0, 0], 0.055, 0.139, back, e],
      [[1.165, 0.009, 0.135 * s], 0.061, 0.175, back, [e, fluke, 0.55]],
      [[1.215, 0.021, 0.273 * s], 0.054, 0.166, blue, fluke],
      [[1.28, 0.046, 0.377 * s], 0.043, 0.116, back, fluke],
      [[1.354, 0.09, 0.484 * s], 0.023, 0.056, blue, fluke],
      [[1.41, 0.131, 0.53 * s], 0, 0, blue, fluke],
    ]);
  }
}

function school(r: Rig) {
  for (const [i, x, y, z, h] of [
    [0, -0.64, -0.66, 0.042, 0.95],
    [1, -0.27, -0.802, 0.08, 0.73],
    [2, 0.07, -0.71, 0.22, 0.59],
  ]) {
    const body = r.joint("fish" + i, 0, [x, y, z], (t) => ({
      offset: [0.076 * Math.sin(tau * t + i), 0.063 * Math.sin(2 * tau * t + i), 0.099 * Math.cos(tau * t + i)],
      rotation: [0, 0.25 * Math.sin(tau * t * 3 + i), 0.157 * Math.cos(2 * tau * t + i)],
    }));
    const tail = r.joint("fin" + i, body, [x + 0.115 * h, y, z], (t) => ({
      rotation: [0, 0.75 * Math.sin(6 * tau * t - i), 0],
    }));
    r.loft(right, 8, [
      [[x - 0.152 * h, y, z], 0, 0, 0xffab00, body],
      [[x - 0.075 * h, y, z], 0.079 * h, 0.049 * h, 0xff9311, body],
      [[x - 0.026 * h, y, z], 0.093 * h, 0.05 * h, 0xfff5ba, body],
      [[x + 0.011 * h, y, z], 0.091 * h, 0.047 * h, 0xfffed7, body],
      [[x + 0.054 * h, y, z], 0.069 * h, 0.043 * h, 0xff7f00, body],
      [[x + 0.119 * h, y, z], 0.015 * h, 0.014 * h, 0xff6b16, [body, tail, 0.6]],
      [[x + 0.207 * h, y, z], 0.069 * h, 0.014 * h, 0xffaf1a, tail],
      [[x + 0.192 * h, y, z], 0, 0, 0xff6306, tail],
    ]);
    r.ball([x - 0.092 * h, y + 0.017 * h, z + 0.041 * h], [0.02 * h, 0.022 * h, 0.016 * h], 0x28162b, body, 5, 3);
  }
}

function reef(r: Rig) {
  r.loft(up, 24, [
    [[0, -1.39, 0], 2.72, 2.74, 0x18366c],
    [[0, -1.134, 0], 2.23, 2.13, 0x0b7198],
    [[0, -1.104, 0], 1.74, 1.64, 0x2281aa],
    [[0, -1.105, 0], 0.96, 1.18, 0x32b3bd],
    [[0, -1.104, 0], 0.85, 0.64, 0x76cec3],
    [[0, -1.104, 0], 0.59, 0.35, 0x29aab4],
    [[0, -1.104, 0], 0, 0, 0x208a9d],
  ]);
  for (const [x, y, z, h] of [
    [-1.41, -1.17, 0.32, 0.66],
    [0.972, -1.16, 0.616, 0.82],
    [0.36, -1.16, 1.32, 0.43],
  ]) {
    r.ball([x, -1.115, z], [0.24, 0.077, 0.196], 0x1e5482, 0, 8, 3);
    const coral = (a: XYZ, b: XYZ, w: number, s: number, tip = false) => {
      const color = z > 1 ? 0xff973a : 0xff4562;
      const pt = ([dx, dy, dz]: XYZ): XYZ => [x + h * dx, y + h * dy, z + h * dz];
      r.stem(pt(a), pt(b), h * w, h * s, color, 0, 5);
      r.ball(pt(b), [s * h * 1.13, s * h * 1.35, s * h * 1.13], tip ? 0xff9c73 : color, 0, 5, 3);
    };
    coral([0, 0, 0], [0.062, 0.46, 0], 0.102, 0.07);
    coral([0.062, 0.46, 0], [-0.033, 0.72, 0], 0.078, 0.057);
    coral([-0.033, 0.72, 0], [0.022, 0.94, 0.084], 0.056, 0.04, true);
    coral([-0.033, 0.72, 0], [-0.165, 0.864, 0.056], 0.056, 0.03, true);
    coral([0.062, 0.46, 0], [0.29, 0.532, 0], 0.067, 0.047);
    coral([0.29, 0.532, 0], [0.331, 0.78, 0], 0.047, 0.033, true);
    coral([0, 0.28, 0], [-0.213, 0.44, 0.02], 0.08, 0.052);
    coral([-0.213, 0.44, 0.02], [-0.293, 0.645, 0.045], 0.052, 0.035, true);
  }
  for (const [i, x, z, h] of [
    [0, -1.3, -0.43, 0.91],
    [1, 1.56, -0.36, 1.23],
    [2, -1.07, 0.98, 0.47],
    [3, 0.7, -0.9, 0.65],
  ]) {
    r.ball([x, -1.117, z], [0.246, 0.091, 0.214], 0x235e86, 0, 8, 3);
    const sway = r.joint("kelp" + i, 0, [x, -1.05, z], (t) => ({
      rotation: [0, 0, 0.169 * Math.cos(tau * t + i)],
    }));
    for (const s of [-1, 0, 1]) {
      const color = i % 2 ? 0x16cfad : 0x815cdd;
      r.loft(up, 5, [
        [[x, -1.15, z], 0.035, 0.025, color, 0],
        [[x + 0.17 * s, -1.12 + 0.26 * h, z], 0.084 * h, 0.042, color, [0, sway, 0.23]],
        [[x + 0.28 * s - 0.067, -1.12 + h * (s ? 0.48 : 0.66), z], 0.074 * h, 0.027, color, sway],
        [[x + 0.35 * s, -1.12 + h * (s ? 0.74 : 1.01), z], 0, 0, 0x69f9dd, sway],
      ]);
    }
  }
  for (let i = 0; i < 11; i++) {
    const x = Math.cos(i * 2.4) * 1.25,
      z = Math.sin(i * 2.4) * 1.36;
    r.ball(
      [x, -1.117, z],
      [0.136 + 0.05 * (i % 4), 0.093 + 0.024 * (i % 5), 0.176],
      i % 2 ? 0x335694 : 0x4566a8,
      0,
      7,
      3,
    );
  }
  // A five-armed sea star on the bank below the school.
  const center: XYZ = [-0.34, -1.06, 0.72];
  for (let i = 0; i < 5; i++) {
    const a = (i * tau) / 5;
    r.stem(center, [-0.34 + 0.198 * Math.cos(a), -1.088, 0.72 + 0.198 * Math.sin(a)], 0.062, 0.012, 0xff702e);
    r.ball(
      [-0.34 + 0.086 * Math.cos(a), -1.019, 0.72 + 0.086 * Math.sin(a)],
      [0.015, 0.014, 0.015],
      0xffcf35,
      0,
      5,
      3,
    );
  }
  r.ball(center, [0.094, 0.056, 0.094], 0xff8c15, 0, 8, 3);
  for (const s of [-1, 1]) {
    const bubbles = r.joint(s > 0 ? "bubblesL" : "bubblesR", 0, [0, 0, 0], (t) => ({
      offset: [0.043 * Math.cos(tau * t * 3), 0.124 * s * Math.sin(t * tau), 0],
    }));
    for (const [i, h] of [0.052, 0.029, 0.072, 0.033].entries()) {
      const x = 0.98 * s + 0.078 * Math.cos(i * 4),
        y = 0.42 + i * 0.195 + 0.1 * s;
      r.ball([x, y, -0.24], [h, h, h], 0x47cce3, bubbles, 7, 4);
      r.ball(
        [x - 0.34 * h, y + 0.47 * h, -0.24 + 0.78 * h],
        [h * 0.28, h * 0.26, h * 0.17],
        0xffffff,
        bubbles,
        5,
        3,
      );
    }
  }
}

export function orcaScene() {
  const r = new Rig();
  whale(r);
  school(r);
  reef(r);
  return r.finish(3.2);
}
