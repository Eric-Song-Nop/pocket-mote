// Generate the distant, fixed layers in scanline order. Only the foreground
// meshes need projection, skinning and depth tests on the microcontroller.
const size = 480;
function mix(a: number, b: number, t: number) {
  t = Math.min(1, Math.max(0, t));
  const blend = (i: number) => Math.round(((a >> i) & 255) * (1 - t) + ((b >> i) & 255) * t);
  return (blend(16) << 16) | (blend(8) << 8) | blend(0);
}

export function backdrop(land: boolean) {
  const pixels = new Uint32Array(size * size);
  function dot(x: number, y: number, color: number) {
    if (x >= 0 && x < size && y >= 0 && y < size) pixels[y * size + x] = color;
  }
  function ellipse(x: number, y: number, rx: number, ry: number, color: number) {
    for (let j = -ry; j <= ry; j++) {
      const dx = Math.floor(rx * Math.sqrt(1 - (j * j) / (ry * ry)));
      for (let i = -dx; i <= dx; i++) dot(x + i, y + j, color);
    }
  }
  let seed = 1306;
  function random() {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
    return seed / 4294967296;
  }
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      if (land) {
        const d = Math.hypot(x - 326, y - 84);
        const sky = mix(0x398aca, 0xffe3a1, y / 230);
        dot(x, y, d < 40 ? 0xfffbd3 : mix(sky, 0xffda83, 0.84 * Math.exp(-Math.max(0, d - 40) / 47)));
      } else {
        const u = x + 0.48 * y;
        const beams = Math.max(0, Math.cos(u * 0.053) + 0.55 * Math.cos(u * 0.104) + 0.58 * Math.cos(u * 0.163));
        const light = Math.exp(-Math.hypot(x - 248, y * 1.5) / 135);
        const sea = mix(0x059dbb, 0x091446, Math.pow(y / 413, 0.69));
        const shafts = mix(sea, 0x76ffef, light + beams * 0.135 * (1 - y / 480));
        const wave = y + 2 * Math.sin(0.075 * x) + 4 * Math.cos(0.044 * x + 0.1 * y);
        dot(x, y, wave < 13 ? mix(shafts, 0xb7fffa, 0.55) : shafts);
      }
    }
  }
  if (land) {
    for (const [x, y, d] of [
      [64, 56, 19],
      [410, 105, 14],
      [190, 109, 10],
      [286, 128, 6],
    ]) {
      ellipse(x - 18, y, d, d - 4, 0xfff3d7);
      ellipse(x, y - 4, d + 2, d, 0xfff3d7);
      ellipse(x + 21, y + 1, d, Math.max(2, d - 6), 0xfff3d7);
      ellipse(x + 7, y + 5, d * 3, 6, 0xfff3d7);
    }
    for (let j = 0; j < 3; j++) {
      const color = [0x7eacc0, 0x558fa0, 0x256578][j];
      for (let x = 0; x < size; x++) {
        const top = Math.round(
          169 +
            52 * j +
            28 * Math.sin(0.035 * x + j * 4) +
            14 * Math.sin(0.057 * x + j * 9) +
            3 * Math.sin(x * 0.3),
        );
        for (let y = top; y < 365; y++) dot(x, y, mix(color, 0xffde91, (y - 149 - j * 51) / 178));
        if (j && random() < 0.105) {
          const h = Math.round(13 + random() * 36);
          for (let k = 0; k < h; k++) {
            const w = Math.floor(k * 0.18 * (0.68 + 0.32 * Math.sin((15 * k) / h)));
            for (let i = -w; i <= w; i++) dot(x + i, top - h + k, color);
          }
        }
      }
    }
  } else {
    for (let k = 0; k < 42; k++) {
      const x = Math.floor(random() * size),
        y = Math.round(295 + random() * 60);
      const h = Math.floor(22 + random() * 128 * (Math.abs(x - 240) / 240));
      const color = mix(0x072152, 0x10487a, (345 - y) / 65);
      for (let j = 0; j < 160; j++) {
        const w = Math.floor(0.13 * j + 7 * Math.sin(0.066 * j));
        const center = x + Math.round(8 * Math.sin(0.08 * j));
        for (let i = -w; i <= w; i++) dot(center + i, y - h + j, color);
      }
    }
    for (let k = 0; k < 16; k++) {
      const x = Math.round(252 + random() * 225),
        y = Math.round(22 + random() * 100);
      const w = Math.round(4 + random() * 8);
      ellipse(x, y, w, Math.round(w / 3), 0x126e94);
      for (let i = 0; i < 0.6 * w; i++) for (let j = -i; j <= i; j++) dot(x + w - 1 + i, y + j, 0x126e94);
    }
  }
  for (let i = 0; i < (land ? 53 : 290); ++i) {
    const x = Math.floor(random() * size),
      y = Math.floor(random() * 360);
    const color = mix(pixels[y * size + x], land ? 0xffffaf : 0xafffff, 0.16 + 0.73 * random());
    const r = i % 10 === 0 ? 2 : 1;
    ellipse(x, y, r, r, color);
    if (i % 17 === 0) {
      ellipse(x, y, 4, 1, color);
      ellipse(x, y, 1, 5, color);
    }
  }
  const runs: number[] = [];
  for (let y = 0; y < size; y++) {
    let last = -1;
    for (const c of pixels.subarray(y * size, (y + 1) * size)) {
      const rgb = ((c >> 8) & 0xf800) | ((c >> 5) & 0x07e0) | ((c >> 3) & 31);
      if (rgb !== last) runs.push(1, rgb);
      else runs[runs.length - 2]++;
      last = rgb;
    }
  }
  return runs;
}
