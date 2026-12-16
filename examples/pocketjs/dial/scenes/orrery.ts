import * as THREE from "three";

// Banded exoplanet & clockwise front-plane orbiting moon for the Orbit Lock game.
// Moon starts at 12 o'clock (0, +1.56, 0) and orbits clockwise by 360 deg per loop
// so Mote animation phase * 360 matches PocketJS arcStart/arcSweep degrees exactly.
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x080c20);

const camera = new THREE.PerspectiveCamera(35, 1, 1, 14);
camera.position.set(0, 0, 6.15);
camera.lookAt(0, 0, 0);

const sun = new THREE.DirectionalLight(0xfff1d6, 3.8);
sun.position.set(-4, 5, 3.5);
scene.add(camera, sun, new THREE.AmbientLight(0x98bcff, 1.05));

// Tilted ringed exoplanet at center.
const planetSystem = new THREE.Group();
planetSystem.rotation.z = 0.42;
scene.add(planetSystem);

const globe = new THREE.SphereGeometry(0.84, 28, 20);
const globeColors: number[] = [];
for (let i = 0; i < globe.attributes.position.count; i++) {
  const p = new THREE.Vector3().fromBufferAttribute(globe.attributes.position, i);
  const h = p.y + 0.045 * Math.sin(5 * p.x + 2 * p.z) + 0.025 * Math.cos(7 * p.z);
  const band = 0.48 + 0.34 * Math.sin(13 * h) + 0.18 * Math.sin(29 * h);
  const tint = new THREE.Color(0x1656c4).lerp(new THREE.Color(0x52ffde), Math.max(0, Math.min(1, band)));
  globeColors.push(tint.r, tint.g, tint.b);
}
globe.setAttribute("color", new THREE.Float32BufferAttribute(globeColors, 3));
const planet = new THREE.Mesh(globe, new THREE.MeshStandardMaterial({ vertexColors: true }));
planet.name = "planet";
planetSystem.add(planet);

// Multi-band luminous planetary rings tilted across the gas giant.
const ringPlane = new THREE.Group();
ringPlane.rotation.x = -1.18;
planetSystem.add(ringPlane);
for (const [inner, outer, color] of [
  [0.98, 1.04, 0x9b547c],
  [1.07, 1.24, 0xff9f58],
  [1.24, 1.3, 0xffdf92],
  [1.35, 1.39, 0xffb376],
]) {
  ringPlane.add(
    new THREE.Mesh(
      new THREE.RingGeometry(inner, outer, 48),
      new THREE.MeshBasicMaterial({ color, side: THREE.DoubleSide }),
    ),
  );
}

// Clockwise front-plane orbit carrier: phase 0 => 12 o'clock, phase 0.25 => 3 o'clock.
const orbit = new THREE.Group();
orbit.name = "orbit";
scene.add(orbit);

const orbitR = 1.56;
const moon = new THREE.Mesh(
  new THREE.IcosahedronGeometry(0.17, 1),
  new THREE.MeshStandardMaterial({ color: 0xffe49e }),
);
moon.position.set(0, orbitR, 0.15);
orbit.add(moon);

// Two glowing comet trail pearls behind the moon (counter-clockwise offset).
for (const [deg, rad, col] of [
  [12, 0.085, 0x68f5d1],
  [23, 0.052, 0x3ba4ff],
]) {
  const a = (deg * Math.PI) / 180;
  const pearl = new THREE.Mesh(new THREE.OctahedronGeometry(rad, 1), new THREE.MeshBasicMaterial({ color: col }));
  pearl.position.set(-Math.sin(a) * orbitR, Math.cos(a) * orbitR, 0.15);
  orbit.add(pearl);
}

// Faint orbital track ring in the XY plane so the player reads the circular trajectory.
const track = new THREE.Mesh(
  new THREE.RingGeometry(orbitR - 0.014, orbitR + 0.014, 56),
  new THREE.MeshBasicMaterial({ color: 0x263f66, side: THREE.DoubleSide }),
);
track.position.z = -0.05;
scene.add(track);

// Background starfield diamonds.
const stars = new THREE.BufferGeometry();
const pts: number[] = [];
for (let i = 1; i <= 60; i++) {
  const angle = i * 2.4;
  const radius = 1.55 + (i % 10) * 0.13;
  const x = Math.cos(angle) * radius;
  const y = Math.sin(angle) * radius;
  const r = i % 7 ? 0.012 : 0.032;
  pts.push(
    x - r, y, -2, x, y - r * 1.4, -2, x, y + r * 1.4, -2,
    x, y - r * 1.4, -2, x + r, y, -2, x, y + r * 1.4, -2,
  );
}
stars.setAttribute("position", new THREE.Float32BufferAttribute(pts, 3));
scene.add(new THREE.Mesh(stars, new THREE.MeshBasicMaterial({ color: 0xd6e4ff })));

const duration = 4.0;
scene.animations.push(
  new THREE.AnimationClip("orrery", duration, [
    new THREE.NumberKeyframeTrack("planet.rotation[y]", [0, duration], [0, Math.PI * 2]),
    new THREE.NumberKeyframeTrack("orbit.rotation[z]", [0, duration], [0, -Math.PI * 2]),
  ]),
);

export default scene;
