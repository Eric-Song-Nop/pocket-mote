import * as THREE from "three";

// Mechanical tourbillon escapement for the Chrono 3D stopwatch.
// Background #081020 is RGB565-exact so it blends seamlessly with the round dial.
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x081020);

const camera = new THREE.PerspectiveCamera(34, 1, 1, 14);
camera.position.set(0, 1.15, 5.9);
camera.lookAt(0, -0.02, 0);

const keyLight = new THREE.DirectionalLight(0xfff4dc, 3.6);
keyLight.position.set(-3, 5, 4.5);
const ambient = new THREE.AmbientLight(0x88b4ff, 1.3);
scene.add(camera, keyLight, ambient);

function lit(color: number) {
  return new THREE.MeshStandardMaterial({ color });
}

function unlit(color: number) {
  return new THREE.MeshBasicMaterial({ color });
}

// Build a clean spoked gear with crisp triangular-faceted teeth (low vertex cost, sharp glints).
function buildGear(
  parent: THREE.Object3D,
  outerR: number,
  innerR: number,
  depth: number,
  teeth: number,
  toothLen: number,
  spokes: number,
  color: number,
  hubColor: number,
) {
  const mat = lit(color);
  const rim = new THREE.Mesh(
    new THREE.TorusGeometry((outerR + innerR) * 0.5, (outerR - innerR) * 0.5, 5, 22),
    mat,
  );
  rim.scale.set(1, 1, depth / Math.max(0.04, outerR - innerR));
  parent.add(rim);

  const toothW = (Math.PI * outerR) / (teeth * 1.35);
  const toothGeo = new THREE.CylinderGeometry(toothW * 0.42, toothW * 0.65, toothLen, 4);
  for (let i = 0; i < teeth; i++) {
    const a = (i * Math.PI * 2) / teeth;
    const t = new THREE.Mesh(toothGeo, mat);
    t.position.set(Math.cos(a) * (outerR + toothLen * 0.34), Math.sin(a) * (outerR + toothLen * 0.34), 0);
    t.rotation.z = a - Math.PI / 2;
    t.scale.set(1, 1, depth / (toothW * 1.1));
    parent.add(t);
  }

  const spokeGeo = new THREE.BoxGeometry(innerR * 1.92, 0.068, depth * 0.72);
  for (let i = 0; i < spokes; i++) {
    const s = new THREE.Mesh(spokeGeo, mat);
    s.rotation.z = (i * Math.PI) / spokes;
    parent.add(s);
  }

  const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.18, depth * 1.25, 10), lit(hubColor));
  hub.rotation.x = Math.PI / 2;
  parent.add(hub);
}

const watch = new THREE.Group();
scene.add(watch);

// Outer titanium chapter bezel & 12 golden/cyan hour indices.
const bezel = new THREE.Mesh(new THREE.TorusGeometry(1.58, 0.085, 6, 28), lit(0x2d415c));
watch.add(bezel);
const innerBezel = new THREE.Mesh(new THREE.TorusGeometry(1.44, 0.024, 5, 24), lit(0xdca84a));
innerBezel.position.z = 0.06;
watch.add(innerBezel);

const batonMajor = new THREE.BoxGeometry(0.065, 0.19, 0.07);
const batonMinor = new THREE.OctahedronGeometry(0.062, 0);
for (let i = 0; i < 12; i++) {
  const a = (i * Math.PI * 2) / 12;
  const major = i % 3 === 0;
  const baton = new THREE.Mesh(major ? batonMajor : batonMinor, major ? lit(0x63e4d9) : lit(0xe9be63));
  baton.position.set(Math.sin(a) * 1.32, Math.cos(a) * 1.32, 0.07);
  baton.rotation.z = -a;
  watch.add(baton);
}

// Back skeleton bridge bar with twin ruby pivot jewels.
const bridge = new THREE.Mesh(new THREE.BoxGeometry(2.72, 0.17, 0.07), lit(0x4b6484));
bridge.position.z = -0.34;
bridge.rotation.z = 0.35;
watch.add(bridge);
for (const side of [-1, 1]) {
  const jewel = new THREE.Mesh(new THREE.OctahedronGeometry(0.1, 0), lit(0xff2e58));
  jewel.position.set(Math.cos(0.35) * side * 1.05, Math.sin(0.35) * side * 1.05, -0.27);
  watch.add(jewel);
}

// Layer 1 (back): Large champagne-gold main gear (rotates CCW).
const mainGear = new THREE.Group();
mainGear.name = "mainGear";
mainGear.position.z = -0.18;
buildGear(mainGear, 1.04, 0.85, 0.08, 16, 0.14, 3, 0xd8a33e, 0x9a6d20);
watch.add(mainGear);

// Layer 2 (mid): Fast silver-cyan escapement star wheel (2x CW).
const escapeWheel = new THREE.Group();
escapeWheel.name = "escapeWheel";
escapeWheel.position.set(0.35, 0.25, 0.01);
buildGear(escapeWheel, 0.44, 0.32, 0.06, 9, 0.12, 2, 0x72e6e8, 0x3b869e);
watch.add(escapeWheel);

// Layer 3 (front-mid): Oscillating balance wheel + blued-steel hairspring core.
const balance = new THREE.Group();
balance.name = "balance";
balance.position.z = 0.06;
const balRim = new THREE.Mesh(new THREE.TorusGeometry(0.68, 0.045, 5, 20), lit(0xffd06e));
balance.add(balRim);
const balBar = new THREE.Mesh(new THREE.BoxGeometry(1.32, 0.048, 0.05), lit(0xffe19c));
balance.add(balBar);
const screwGeo = new THREE.OctahedronGeometry(0.052, 0);
for (let i = 0; i < 8; i++) {
  const a = (i * Math.PI * 2) / 8;
  const screw = new THREE.Mesh(screwGeo, lit(0x63e4d9));
  screw.position.set(Math.cos(a) * 0.74, Math.sin(a) * 0.74, 0);
  balance.add(screw);
}
const spring = new THREE.Mesh(new THREE.TorusGeometry(0.32, 0.026, 4, 16), lit(0x3a8fff));
spring.position.z = 0.05;
balance.add(spring);
watch.add(balance);

// Layer 4 (front): 3-arm gold tourbillon cage rotating CW once per cycle.
const cage = new THREE.Group();
cage.name = "cage";
cage.position.z = 0.24;
const cageRing = new THREE.Mesh(new THREE.TorusGeometry(0.95, 0.042, 5, 22), lit(0xf4c55b));
cage.add(cageRing);
const armGeo = new THREE.BoxGeometry(0.075, 0.92, 0.055);
for (let i = 0; i < 3; i++) {
  const a = (i * Math.PI * 2) / 3;
  const arm = new THREE.Mesh(armGeo, lit(0xf0be54));
  arm.position.set(Math.sin(a) * 0.46, Math.cos(a) * 0.46, 0.02);
  arm.rotation.z = -a;
  cage.add(arm);
  const ruby = new THREE.Mesh(new THREE.OctahedronGeometry(0.09, 0), lit(0xff2a5a));
  ruby.position.set(Math.sin(a) * 0.95, Math.cos(a) * 0.95, 0.06);
  cage.add(ruby);
}
watch.add(cage);

// Layer 5 (top): Sweeping luminous chronograph needle + center ruby cap.
const sweepHand = new THREE.Group();
sweepHand.name = "sweepHand";
sweepHand.position.z = 0.35;
const needle = new THREE.Mesh(new THREE.BoxGeometry(0.058, 1.32, 0.03), unlit(0x70f8e4));
needle.position.y = 0.52;
sweepHand.add(needle);
const counterWeight = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.28, 0.035), lit(0xff5277));
counterWeight.position.y = -0.22;
sweepHand.add(counterWeight);
const centerJewel = new THREE.Mesh(new THREE.OctahedronGeometry(0.145, 1), lit(0xff2e58));
centerJewel.position.z = 0.05;
sweepHand.add(centerJewel);
watch.add(sweepHand);

// 1.0-second cycle: seek(elapsedSec) locks all mechanical motion to real stopwatch time.
const duration = 1.0;
const steps = 48;
const times = Array.from({ length: steps + 1 }, (_, i) => (i * duration) / steps);
const balZ = times.map((t) => 0.78 * Math.sin(t * Math.PI * 4));

scene.animations.push(
  new THREE.AnimationClip("chrono", duration, [
    new THREE.NumberKeyframeTrack("cage.rotation[z]", [0, duration], [0, -Math.PI * 2]),
    new THREE.NumberKeyframeTrack("mainGear.rotation[z]", [0, duration], [0, Math.PI * 2]),
    new THREE.NumberKeyframeTrack("escapeWheel.rotation[z]", [0, duration], [0, -Math.PI * 4]),
    new THREE.NumberKeyframeTrack("sweepHand.rotation[z]", [0, duration], [0, -Math.PI * 2]),
    new THREE.NumberKeyframeTrack("balance.rotation[z]", times, balZ),
  ]),
);

export default scene;
