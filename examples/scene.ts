import * as THREE from "three";

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x090d27);
const camera = new THREE.PerspectiveCamera(35, 1, 1, 12);
camera.position.z = 6;
const sun = new THREE.DirectionalLight(0xfff2d8, 3.8);
sun.position.set(-4, 5, 2);
scene.add(camera, sun, new THREE.AmbientLight(0x9ebcff, 0.95));

const system = new THREE.Group();
system.rotation.z = 0.39;
scene.add(system);

// Wind streaks on a gas giant, in linear vertex colors.
const globe = new THREE.SphereGeometry(0.91, 32, 24);
const colors = [];
for (let i = 0; i < globe.attributes.position.count; ++i) {
  const p = new THREE.Vector3().fromBufferAttribute(globe.attributes.position, i);
  const h = p.y + 0.04 * Math.sin(5 * p.x + 2 * p.z) + 0.025 * Math.cos(7 * p.z);
  const band = 0.49 + 0.33 * Math.sin(14 * h) + 0.17 * Math.sin(32 * h);
  const tint = new THREE.Color(0x1557ba).lerp(new THREE.Color(0x55ffdd), band);
  colors.push(...tint.toArray());
}
globe.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
const planet = new THREE.Mesh(globe, new THREE.MeshStandardMaterial({ vertexColors: true }));
planet.name = "planet";
system.add(planet);

const plane = new THREE.Group();
plane.rotation.x = -1.23;
system.add(plane);
for (const [inner, outer, color] of [
  [1.04, 1.1, 0x915475],
  [1.14, 1.34, 0xffa35c],
  [1.34, 1.4, 0xffdb8d],
  [1.45, 1.48, 0xffb075],
  [1.54, 1.55, 0xffcf7e],
]) {
  plane.add(
    new THREE.Mesh(
      new THREE.RingGeometry(inner, outer, 64),
      new THREE.MeshBasicMaterial({ color, side: THREE.DoubleSide }),
    ),
  );
}

const orbit = new THREE.Group();
orbit.name = "orbit";
plane.add(orbit);
const moon = new THREE.Mesh(
  new THREE.IcosahedronGeometry(0.135, 1),
  new THREE.MeshStandardMaterial({ color: 0xffb594 }),
);
moon.position.x = 1.66;
orbit.add(moon);

const stars = new THREE.BufferGeometry();
const points = [];
for (let i = 1; i <= 76; ++i) {
  const angle = i * 2.4,
    radius = 1.45 + (i % 11) * 0.14;
  const x = Math.cos(angle) * radius,
    y = Math.sin(angle) * radius;
  const r = i % 7 ? 0.012 : 0.034;
  points.push(
    x - r,
    y,
    -2,
    x,
    y - r * 1.4,
    -2,
    x,
    y + r * 1.4,
    -2,
    x,
    y - r * 1.4,
    -2,
    x + r,
    y,
    -2,
    x,
    y + r * 1.4,
    -2,
  );
}
stars.setAttribute("position", new THREE.Float32BufferAttribute(points, 3));
scene.add(new THREE.Mesh(stars, new THREE.MeshBasicMaterial({ color: 0xd6e4ff })));

scene.animations.push(
  new THREE.AnimationClip("orbit", 6, [
    new THREE.NumberKeyframeTrack("planet.rotation[y]", [0, 6], [0, Math.PI * 2]),
    new THREE.NumberKeyframeTrack("orbit.rotation[z]", [0, 6], [-0.32, Math.PI * 2 - 0.32]),
  ]),
);

export default scene;
