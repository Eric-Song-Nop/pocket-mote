import { Rig, tau, type XYZ } from "./rig.ts";

const rust = 0xef5116,
  amber = 0xff8726,
  bib = 0xfff1ce,
  ink = 0x241c32,
  boot = 0x472336;
const xAxis: XYZ = [1, 0, 0],
  up: XYZ = [0, 1, 0],
  down: XYZ = [0, -1, 0];

// Smooth arrival at the crouch and landing, ballistic arc between them.
function jump(t: number) {
  const u = Math.max(0, Math.min(1, (t - 0.3) / 0.32));
  const air = 4 * u * (1 - u);
  const dip = (at: number, width: number) =>
    0.5 + 0.5 * Math.cos(Math.PI * Math.min(1, Math.abs(t - at) / width));
  const crouch = dip(0.236, 0.064) + dip(0.68, 0.06);
  const pitch = -0.24 * Math.sin(tau * u) + crouch * 0.09;
  return { air, pitch, y: 0.345 * air - 0.145 * crouch + 0.015 * Math.sin(tau * t * 2), x: -0.095 * air };
}

function legs(r: Rig, body: number, side: number, front: boolean) {
  const x = front ? -0.345 : 0.365,
    y = -0.05,
    z = side * 0.145,
    length = 0.345;
  const id = (front ? "front" : "hind") + (side > 0 ? "L" : "R");
  // Two-link IK. Keep the ankle at a fixed world point until takeoff.
  function bend(t: number) {
    const p = jump(t),
      c = Math.cos(p.pitch),
      s = Math.sin(p.pitch);
    const dx =
      x +
      (front ? -0.025 : 0.03) +
      side * 0.035 -
      (x * c - y * s + p.x) +
      p.air * (front ? -0.498 - side * 0.05 : 0.255);
    const dy = -0.688 - (x * s + y * c + p.y) + p.air * (front ? 0.7 : 0.46);
    const a = Math.atan2(dx, -dy);
    const b = (front ? 1 : -1) * Math.acos(Math.min(1, Math.hypot(dx, dy) / (2 * length)));
    return [a + b - p.pitch, -2 * b, b - a + p.air * (front ? -0.18 : 0.57)];
  }
  const upper = r.joint(id + "Thigh", body, [x, y, z], (t) => ({ rotation: [0, 0, bend(t)[0]] }));
  const lower = r.joint(id + "Shin", upper, [x, y - length, z], (t) => ({ rotation: [0, 0, bend(t)[1]] }));
  const foot = r.joint(id + "Paw", lower, [x, y - 2 * length, z], (t) => ({ rotation: [0, 0, bend(t)[2]] }));
  const radius = front ? 0.117 : 0.166;
  r.loft(down, 8, [
    [[x, y + 0.105, z], 0, 0, rust, upper],
    [[x, y, z], radius, 0.109, amber, upper],
    [[x, y - 0.18, z], radius * 0.82, 0.091, rust, upper],
    [[x, y - 0.305, z], 0.077, 0.07, rust, [upper, lower, 0.22]],
    [[x, y - 0.35, z], 0.081, 0.071, boot, [upper, lower, 0.55]],
    [[x, y - 0.414, z], 0.067, 0.063, boot, lower],
    [[x, y - 0.63, z], 0.054, 0.055, ink, lower],
    [[x, y - 0.696, z], 0.057, 0.057, ink, [lower, foot, 0.6]],
  ]);
  r.ball([x - 0.035, y - 2 * length, z], [0.117, 0.07, 0.077], ink, foot);
}

function face(r: Rig, neck: number) {
  const head = r.joint("head", neck, [-0.53, 0.21, 0], (t) => ({
    rotation: [
      0.09 * Math.sin(tau * t),
      0.18 + 0.14 * Math.sin(tau * t + 0.6),
      -0.13 - 0.16 * Math.cos(tau * t) + 0.23 * jump(t).air,
    ],
  }));
  const coat = (a: number) => (Math.cos(a) < -0.19 ? bib : amber);
  r.loft(xAxis, 16, [
    [[-1.035, 0.185, 0], 0, 0, bib, head],
    [[-0.976, 0.19, 0], 0.091, 0.127, bib, head],
    [[-0.855, 0.235, 0], 0.166, 0.237, coat, head],
    [[-0.76, 0.268, 0], 0.255, 0.333, coat, head],
    [[-0.635, 0.276, 0], 0.293, 0.368, coat, head],
    [[-0.49, 0.27, 0], 0.267, 0.328, (a) => (Math.cos(a) < -0.2 ? bib : rust), head],
    [[-0.394, 0.26, 0], 0.177, 0.215, rust, head],
    [[-0.35, 0.25, 0], 0, 0, rust, head],
  ]);
  r.ball([-1.02, 0.212, 0], [0.062, 0.046, 0.081], ink, head);
  r.ball([-1.052, 0.239, 0.022], [0.024, 0.014, 0.026], 0xc9dcff, head, 6, 3);
  for (const sign of [-1, 1]) {
    const ear = r.joint(sign > 0 ? "earL" : "earR", head, [-0.57, 0.448, sign * 0.205], (t) => ({
      rotation: [
        sign * (0.1 + 0.17 * Math.cos(tau * t * 2 + sign)),
        0,
        0.3 * jump(t).air + 0.06 * Math.sin(tau * t * 3),
      ],
    }));
    r.loft(up, 9, [
      [[-0.57, 0.395, sign * 0.2], 0.145, 0.147, rust, [head, ear, 0.42]],
      [[-0.566, 0.53, sign * 0.227], 0.119, 0.124, amber, ear],
      [[-0.54, 0.686, sign * 0.267], 0.068, 0.073, boot, ear],
      [[-0.51, 0.814, sign * 0.29], 0, 0, ink, ear],
    ]);
    r.loft(up, 6, [
      [[-0.687, 0.495, sign * 0.222], 0.022, 0.087, 0xffac80, ear],
      [[-0.648, 0.606, sign * 0.242], 0.026, 0.066, 0xf36b64, ear],
      [[-0.565, 0.744, sign * 0.273], 0, 0, 0x8d3846, ear],
    ]);
    r.ball([-0.785, 0.185, sign * 0.193], [0.17, 0.114, 0.143], bib, head);
    r.stem([-0.65, 0.178, sign * 0.26], [-0.46, 0.164, sign * 0.413], 0.105, 0, bib, head);
    r.ball([-0.823, 0.311, sign * 0.266], [0.057, 0.079, 0.052], ink, head, 10, 6);
    r.ball([-0.854, 0.338, sign * 0.301], [0.022, 0.025, 0.021], 0xffffff, head, 6, 4);
    r.ball([-0.838, 0.276, sign * 0.305], [0.012, 0.013, 0.012], 0xffba66, head, 5, 3);
    r.ball([-0.793, 0.409, sign * 0.23], [0.044, 0.021, 0.047], bib, head, 6, 3);
  }
}

function scarf(r: Rig, neck: number) {
  const teal = 0x008586,
    seam = 0x39ebce;
  r.loft([-0.57, 0.79, 0], 14, [
    [[-0.392, 0.021, 0], 0.202, 0.186, teal, neck],
    [[-0.396, 0.024, 0], 0.287, 0.269, teal, neck],
    [[-0.415, 0.05, 0], 0.322, 0.284, teal, neck],
    [[-0.449, 0.097, 0], 0.327, 0.282, seam, neck],
    [[-0.468, 0.124, 0], 0.282, 0.258, teal, neck],
    [[-0.472, 0.129, 0], 0.191, 0.166, teal, neck],
  ]);
  r.stem([-0.507, -0.031, 0.239], [-0.511, -0.084, 0.247], 0.018, 0.017, 0x6c371c, neck);
  r.ball([-0.512, -0.099, 0.246], [0.054, 0.062, 0.045], 0xffb115, neck, 10, 5);
  r.ball([-0.539, -0.084, 0.281], [0.016, 0.018, 0.012], 0xfff7bb, neck, 5, 3);
  const tie = r.joint("tie", neck, [-0.344, 0.19, 0.257], (t) => ({
    rotation: [0, 0.114 * Math.sin(tau * t * 2), 0.131 * Math.sin(tau * t * 3) - 0.198 * jump(t).air],
  }));
  const tip = r.joint("tip", tie, [-0.019, 0.289, 0.236], (t) => ({
    rotation: [0, 0.085 * Math.cos(tau * t * 2), 0.234 * Math.sin(tau * t * 3 - 1.6)],
  }));
  r.ball([-0.344, 0.19, 0.257], [0.074, 0.073, 0.061], teal, neck);
  r.loft(xAxis, 6, [
    [[-0.346, 0.19, 0.257], 0.039, 0.024, teal, neck],
    [[-0.195, 0.25, 0.271], 0.058, 0.02, teal, tie],
    [[-0.051, 0.285, 0.248], 0.064, 0.014, seam, [tie, tip, 0.34]],
    [[0.126, 0.26, 0.221], 0.068, 0.014, teal, tip],
    [[0.251, 0.273, 0.233], 0.044, 0.011, seam, tip],
    [[0.309, 0.333, 0.251], 0, 0, teal, tip],
  ]);
}

function meadow(r: Rig) {
  r.loft(up, 24, [
    [[0, -0.91, 0], 2.8, 2.8, 0x208775],
    [[0, -0.762, 0], 1.85, 1.67, 0x72bc4e],
    [[0, -0.755, 0], 1.14, 1.04, 0x9ccd53],
    [[0, -0.75, 0], 0.89, 0.63, 0xb3da65],
    [[0, -0.75, 0], 0.66, 0.355, 0x65ad45],
    [[0, -0.75, 0], 0.47, 0.27, 0x357957],
    [[0, -0.75, 0], 0, 0, 0x2f7457],
  ]);
  for (const [x, z, h] of [
    [-1.42, -0.63, 1.38],
    [-1.05, -1.52, 1.72],
    [1.64, -0.32, 1.6],
    [1.3, -1.08, 1.23],
  ]) {
    const y = -0.81;
    r.stem([x, y, z], [x, y + 0.75 * h, z], 0.086, 0.054, 0x6c3b42);
    for (let j = 0; j < 3; ++j) {
      const a = y + (0.25 + 0.2 * j) * h,
        w = (0.235 - 0.04 * j) * h;
      r.loft(up, 8, [
        [[x, a - 0.065, z], 0, 0, 0x184a53],
        [[x, a, z], w, w, 0x166b61 + j * 0x091400],
        [[x, a + h * 0.36, z], 0, 0, 0x60c477 + j * 0x151000],
      ]);
    }
  }
  for (const [x, z, h] of [
    [-1.22, 0.35, 0.44],
    [-0.96, 0.55, 0.28],
    [0.58, 1.23, 0.35],
    [0.39, 1.4, 0.21],
  ]) {
    const y = -0.8;
    r.stem([x, y, z], [x, y + h * 0.76, z], h * 0.142, h * 0.105, bib);
    r.loft(up, 9, [
      [[x, y + h * 0.52, z], 0, 0, bib],
      [[x, y + h * 0.56, z], h * 0.465, h * 0.465, 0xffbb78],
      [[x, y + h * 0.62, z], h * 0.48, h * 0.48, 0xe41f38],
      [[x, y + h * 0.9, z], h * 0.255, h * 0.255, 0xff4734],
      [[x, y + h, z], 0, 0, 0xff753d],
    ]);
    for (const a of [0.3, 2.22, 4.2]) {
      r.ball(
        [x + h * 0.32 * Math.cos(a), y + h * 0.814, z + h * 0.32 * Math.sin(a)],
        [h * 0.088, h * 0.079, h * 0.09],
        bib,
        0,
        5,
        3,
      );
    }
  }
  for (let i = 0; i < 28; i++) {
    const a = i * 2.4,
      d = 0.94 + (i % 5) * 0.195;
    const x = d * Math.cos(a),
      z = d * Math.sin(a);
    const h = 0.135 + (i % 4) * 0.041;
    for (const k of [-1, 0, 1]) {
      r.stem(
        [x, -0.79, z],
        [x + 0.121 * k, -0.79 + h * (k ? 0.75 : 1), z + 0.07],
        0.05,
        0,
        k ? 0x299655 : 0x7ebf2a,
        0,
        4,
      );
    }
    if (i % 3 === 0) r.ball([x, -0.79 + h, z], [0.048, 0.052, 0.048], i % 2 ? 0xffc71c : 0xffffbe, 0, 5, 3);
  }
}

export function foxScene() {
  const r = new Rig();
  const body = r.joint("body", 0, [0, 0, 0], (t) => {
    const p = jump(t);
    return { rotation: [0, 0, p.pitch], offset: [p.x, p.y, 0] };
  });
  const neck = r.joint("neck", body, [-0.35, 0.025, 0], (t) => ({
    rotation: [0, 0, 0.09 * Math.sin(tau * t * 2)],
  }));
  r.loft(xAxis, 12, [
    [[-0.626, 0.127, 0], 0, 0, bib, neck],
    [[-0.526, 0.06, 0], 0.262, 0.211, bib, neck],
    [[-0.406, 0.015, 0], 0.298, 0.259, (a) => (Math.cos(a) < 0.3 ? bib : rust), [body, neck, 0.5]],
    [[-0.268, -0.018, 0], 0.243, 0.234, (a) => (Math.cos(a) < -0.3 ? bib : amber), body],
    [[-0.023, -0.012, 0], 0.21, 0.195, rust, body],
    [[0.259, 0.012, 0], 0.222, 0.191, amber, body],
    [[0.412, 0.005, 0], 0.206, 0.18, rust, body],
    [[0.538, 0, 0], 0, 0, rust, body],
  ]);
  face(r, neck);
  scarf(r, neck);
  for (const side of [-1, 1]) for (const front of [true, false]) legs(r, body, side, front);
  const tail: number[] = [];
  for (const [i, x, y] of [
    [0, 0.429, 0.04],
    [1, 0.738, 0.102],
    [2, 0.983, 0.28],
    [3, 1.094, 0.54],
  ]) {
    tail.push(
      r.joint("tail" + i, tail.at(-1) ?? body, [x, y, 0], (t) => ({
        rotation: [0, 0.21 * Math.sin(2 * tau * t - 0.68 * i), 0.133 * Math.cos(tau * t * 2 - 0.58 * i) - 0.052],
      })),
    );
  }
  const [a, b, c, d] = tail;
  r.loft([0.85, 0.75, 0], 12, [
    [[0.363, 0.05, 0], 0, 0, rust, body],
    [[0.49, 0.061, 0], 0.105, 0.101, rust, [body, a, 0.72]],
    [[0.642, 0.073, 0], 0.164, 0.151, rust, a],
    [[0.765, 0.113, 0], 0.205, 0.196, amber, [a, b, 0.58]],
    [[0.9, 0.18, 0], 0.238, 0.229, amber, b],
    [[1.01, 0.307, 0], 0.241, 0.226, amber, [b, c, 0.6]],
    [[1.062, 0.411, 0], 0.21, 0.193, rust, c],
    [[1.084, 0.454, 0], 0.191, 0.184, bib, [c, d, 0.18]],
    [[1.122, 0.58, 0], 0.147, 0.128, bib, [c, d, 0.7]],
    [[1.11, 0.702, 0], 0.075, 0.063, bib, d],
    [[1.052, 0.819, 0], 0, 0, bib, d],
  ]);

  const fly = r.joint("butterfly", 0, [-1.055, 0.788, 0.04], (t) => ({
    offset: [-0.17 * jump(t).air, 0.094 * Math.cos(tau * t * 2) + 0.24 * jump(t).air, 0.24 * Math.sin(tau * t)],
    rotation: [0, 0.18, -0.38 + 0.32 * Math.sin(tau * t)],
  }));
  r.ball([-1.055, 0.788, 0.04], [0.015, 0.059, 0.014], ink, fly, 6, 3);
  for (const s of [-1, 1]) {
    const wing = r.joint(s > 0 ? "wingL" : "wingR", fly, [-1.055, 0.788, 0.04], (t) => ({
      rotation: [0, s * (0.32 + 0.96 * Math.sin(tau * t * 7)), 0],
    }));
    r.ball([-1.055 + s * 0.067, 0.842, 0.04], [0.075, 0.074, 0.023], 0x12adff, wing, 7, 4);
    r.ball([-1.055 + s * 0.05, 0.759, 0.04], [0.049, 0.045, 0.018], 0x4250ed, wing, 6, 3);
  }
  meadow(r);
  return r.finish(2.8);
}
