// A low-poly toadstool diorama: red cap with white spots, cream stem, gills,
// a smaller companion and a grass disc. Colors are vertex colors; the cap
// sways on its stem while the diorama turns once per loop.
import * as THREE from "three";

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x14202e);
const camera = new THREE.PerspectiveCamera(34, 1, 1, 12);
camera.position.set(0, 1.2, 4.5);
camera.lookAt(0, 0.62, 0);
const sun = new THREE.DirectionalLight(0xfff1dc, 3.4);
sun.position.set(-3, 5, 3);
scene.add(camera, sun, new THREE.AmbientLight(0xfff0e0, 0.9));

const material = new THREE.MeshStandardMaterial({ vertexColors: true });

/** Paint a geometry's vertices with `paint(position) -> Color`. */
function paint(geometry: THREE.BufferGeometry, color: (p: THREE.Vector3) => THREE.Color) {
  const out: number[] = [];
  const p = new THREE.Vector3();
  for (let i = 0; i < geometry.attributes.position.count; ++i) {
    p.fromBufferAttribute(geometry.attributes.position, i);
    out.push(...color(p).toArray());
  }
  geometry.setAttribute("color", new THREE.Float32BufferAttribute(out, 3));
  return geometry;
}

/** Points on a profile curve from `(x0, y0)` with `n` samples of `f(t) -> [radius, height]`. */
function profile(n: number, f: (t: number) => [number, number]) {
  return Array.from({ length: n + 1 }, (_, i) => new THREE.Vector2(...f(i / n)));
}

// Spot centres on the cap's unit dome, as directions.
const spots = [
  [0, 1, 0, 0.2],
  [0.62, 0.62, 0.2, 0.17],
  [-0.55, 0.7, 0.3, 0.15],
  [0.1, 0.6, 0.72, 0.16],
  [-0.3, 0.55, -0.72, 0.17],
  [0.6, 0.45, -0.55, 0.14],
  [-0.8, 0.4, -0.15, 0.13],
  [0.78, 0.3, 0.42, 0.12],
  [-0.45, 0.32, 0.8, 0.12],
  [0.15, 0.35, -0.9, 0.12],
].map(([x, y, z, r]) => ({ dir: new THREE.Vector3(x, y, z).normalize(), r: r! * 1.45 }));

function toadstool(name: string, scale: number, segments: number, rings: number) {
  const group = new THREE.Group();
  group.name = name;

  const stemHeight = 0.62 * scale;
  const stem = new THREE.LatheGeometry(
    profile(7, (t) => [scale * (0.13 + 0.07 * (1 - t) ** 2 - 0.015 * t), stemHeight * t]),
    Math.max(10, segments >> 1),
  );
  paint(stem, (p) => new THREE.Color(0xf3e6cf).lerp(new THREE.Color(0xc9b08a), Math.max(0, 0.35 - p.y / stemHeight)));
  group.add(new THREE.Mesh(stem, material));

  // The cap pivots at the top of the stem so its sway rotates it in place.
  const cap = new THREE.Group();
  cap.name = name + "Cap";
  cap.position.y = stemHeight * 0.96;
  group.add(cap);

  const radius = 0.7 * scale;
  const lift = 0.95;
  const dome = new THREE.LatheGeometry(
    profile(rings, (t) => {
      const a = (t * Math.PI) / 2; // rim (t = 0) to crown (t = 1)
      return [radius * Math.cos(a) * (1 + 0.05 * Math.sin(2 * a)) + 1e-4, radius * lift * Math.sin(a) ** 0.85 - 0.03 * scale];
    }).reverse(),
    segments,
  );
  const dir = new THREE.Vector3();
  paint(dome, (p) => {
    dir.set(p.x / radius, p.y / (radius * lift), p.z / radius).normalize();
    let spot = 0;
    for (const s of spots) spot = Math.max(spot, 1 - dir.distanceTo(s.dir) / s.r);
    const rim = Math.max(0, 1 - p.y / (0.2 * scale));
    const red = new THREE.Color(0xff3b2e).lerp(new THREE.Color(0xb3161c), 0.6 * rim);
    return red.lerp(new THREE.Color(0xffffff), Math.min(1, Math.max(0, spot * 3)));
  });
  cap.add(new THREE.Mesh(dome, material));

  // Gills: a shallow cone under the cap, pale with darker radial streaks.
  const gills = new THREE.LatheGeometry(
    profile(3, (t) => [0.21 * scale + t * (radius - 0.21 * scale), -0.05 * scale - 0.04 * scale * t]),
    segments,
  );
  paint(gills, (p) => {
    const streak = 0.5 + 0.5 * Math.cos(Math.atan2(p.z, p.x) * segments);
    return new THREE.Color(0xe8d2b0).lerp(new THREE.Color(0x9c7a58), 0.55 * streak);
  });
  cap.add(new THREE.Mesh(gills, material));
  return group;
}

const diorama = new THREE.Group();
diorama.name = "diorama";
scene.add(diorama);

const grass = new THREE.LatheGeometry(
  profile(5, (t) => [1.45 * t + 1e-4, 0.08 * (1 - t * t)]).reverse(),
  36,
);
paint(grass, (p) => {
  const n = 0.5 + 0.25 * Math.sin(9 * p.x + 3 * p.z) + 0.25 * Math.cos(7 * p.z - 2 * p.x);
  return new THREE.Color(0x2f7d3a).lerp(new THREE.Color(0x6fbf4a), n);
});
diorama.add(new THREE.Mesh(grass, material));

const hero = toadstool("hero", 1, 40, 15);
hero.position.set(-0.15, 0.06, 0.05);
diorama.add(hero);

const sprout = toadstool("sprout", 0.55, 24, 7);
sprout.position.set(0.8, 0.03, 0.45);
sprout.rotation.y = 0.8;
diorama.add(sprout);

// One turn of the diorama per loop; the caps sway on smooth closed curves.
const seconds = 6;
const keys = 24;
const times = Array.from({ length: keys + 1 }, (_, i) => (i * seconds) / keys);
const wave = (amplitude: number, phase: number, cycles: number) =>
  times.map((t) => amplitude * Math.sin(phase + (2 * Math.PI * cycles * t) / seconds));
scene.animations.push(
  new THREE.AnimationClip("turntable", seconds, [
    new THREE.NumberKeyframeTrack("diorama.rotation[y]", [0, seconds], [0, Math.PI * 2]),
    new THREE.NumberKeyframeTrack("heroCap.rotation[z]", times, wave(0.07, 0, 2)),
    new THREE.NumberKeyframeTrack("heroCap.rotation[x]", times, wave(0.05, 1.3, 2)),
    new THREE.NumberKeyframeTrack("sproutCap.rotation[z]", times, wave(0.1, 2, 3)),
  ]),
);

export default scene;
export { camera };
