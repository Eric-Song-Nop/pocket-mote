const duration = 2.4;
// 几何范围：X ±0.948（左右钳），Y ±0.528（上壳~+0.4，脚~-0.4），Z ±0.661（眼睛+Z）
// 螃蟹：身体居中，两侧大钳（x约±0.70），两侧腿在 x约±0.35..0.55，下部 y<0
const bones = [
  { name: "root", pivot: [0, 0, 0] },
  { name: "body", parent: "root", pivot: [0, 0.05, 0] },
  { name: "clawL", parent: "body", pivot: [-0.52, -0.08, 0.18] },
  { name: "tipL", parent: "clawL", pivot: [-0.72, 0.10, 0.42] },
  { name: "clawR", parent: "body", pivot: [0.52, -0.08, 0.18] },
  { name: "tipR", parent: "clawR", pivot: [0.72, 0.10, 0.42] },
  { name: "head", parent: "body", pivot: [0, 0.10, 0.38] },
  { name: "legL", parent: "body", pivot: [-0.40, -0.22, -0.05] },
  { name: "legR", parent: "body", pivot: [0.40, -0.22, -0.05] },
  { name: "legLB", parent: "body", pivot: [-0.45, -0.22, -0.38] },
  { name: "legRB", parent: "body", pivot: [0.45, -0.22, -0.38] }
];

function clamp01(v){ return v < 0 ? 0 : (v > 1 ? 1 : v); }
function smooth(a, b, v){ const t = clamp01((v - a) / (b - a)); return t * t * (3 - 2 * t); }

function weights(x, y, z, r, g, b) {
  const w = {};
  const ax = Math.abs(x);
  // 身体基础
  let bodyW = 1;
  // 头部（眼睛/嘴）前上方：z>0.25 且 y>-0.05 且 |x|<0.25
  const headW = (1 - smooth(0.05, 0.30, y)) * smooth(0.15, 0.42, z) * (1 - smooth(0.18, 0.38, ax));
  // 钳子：|x|>0.45 且 y>-0.30，主要外上区
  const clawMask = smooth(0.42, 0.62, ax) * smooth(-0.34, -0.08, y) + smooth(0.62, 0.85, ax) * 0.4;
  const clawW = clamp01(clawMask - headW);
  // 钳尖：外侧前端（高 |x|、高 z、高 y）
  const tipW = smooth(0.62, 0.85, ax) * smooth(0.15, 0.42, z) * smooth(-0.10, 0.18, y);
  // 腿：低 y 且中等 ax
  const legW = smooth(-0.10, -0.30, y) * smooth(0.12, 0.35, ax);
  const legBackW = legW * (1 - smooth(-0.25, 0.05, z)); // 后方腿
  // 左右选择
  const side = smooth(-0.15, 0.15, x); // 0左 1右

  let bW = 1 - headW - clawW - legW;
  if (bW < 0) bW = 0;
  const cW = clawW * (1 - tipW);
  const tW = clawW * tipW;
  const lW = legW * (1 - legBackW / Math.max(legW, 1e-6));
  const lbW = legW * (legBackW / Math.max(legW, 1e-6));

  const add = (name, v) => { if (v > 1e-5) w[name] = (w[name] || 0) + v; };
  add("body", bW);
  add("head", headW);
  add("clawL", cW * (1 - side));
  add("clawR", cW * side);
  add("tipL", tW * (1 - side));
  add("tipR", tW * side);
  add("legL", lW * (1 - side));
  add("legR", lW * side);
  add("legLB", lbW * (1 - side));
  add("legRB", lbW * side);
  const tot = Object.keys(w).reduce((s, k) => s + w[k], 0) || 1;
  for (const k in w) w[k] /= tot;
  return w;
}

function pose(t) {
  const w = 2 * Math.PI;
  const s = Math.sin(w * t);
  const c = Math.cos(w * t);
  // 身体上下弹跳 + 微侧倾
  const bodyY = 0.03 * s;
  const bodyRoll = 0.06 * Math.sin(w * t + 0.6);
  const bodyPitch = 0.04 * Math.sin(w * 2 * t);
  const bodyR = [bodyPitch, 0, bodyRoll];
  // 钳子张开：交替挥动
  const clawL = [0.10 * Math.sin(w * t), 0, 0.16 * Math.sin(w * t)];
  const clawR = [0.10 * Math.sin(w * t + Math.PI), 0, -0.16 * Math.sin(w * t + Math.PI)];
  // 钳尖夹合
  const tipL = [0.16 * Math.sin(w * t) * Math.sin(w * t), 0, 0];
  const tipR = [0.16 * Math.sin(w * t + Math.PI) * Math.sin(w * t + Math.PI), 0, 0];
  // 头部点头
  const head = [0.10 * Math.sin(w * t + 1.2), 0, 0.05 * s];
  // 腿交替
  const legL = [0.11 * Math.sin(w * t), 0, 0];
  const legR = [0.11 * Math.sin(w * t + Math.PI), 0, 0];
  const legLB = [0.09 * Math.sin(w * t + 0.8), 0, 0];
  const legRB = [0.09 * Math.sin(w * t + 0.8 + Math.PI), 0, 0];

  return {
    root: { p: [0, 0, 0], r: [0,0,0] },
    body: { p: [0, bodyY, 0], r: bodyR },
    clawL: { p: [0, 0, 0], r: clawL },
    tipL: { p: [0, 0, 0], r: tipL },
    clawR: { p: [0, 0, 0], r: clawR },
    tipR: { p: [0, 0, 0], r: tipR },
    head: { p: [0, 0, 0], r: head },
    legL: { p: [0, 0, 0], r: legL },
    legR: { p: [0, 0, 0], r: legR },
    legLB: { p: [0, 0, 0], r: legLB },
    legRB: { p: [0, 0, 0], r: legRB }
  };
}
