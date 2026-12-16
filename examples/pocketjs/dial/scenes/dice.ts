import * as THREE from "three";

// Mystic jewel-faceted D20 crystal core inside counter-rotating runic gimbals.
// Background #100c20 is RGB565-exact for a seamless round AMOLED blend.
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x100c20);

const camera = new THREE.PerspectiveCamera(34, 1, 1, 14);
camera.position.set(0, 0.48, 6.05);
camera.lookAt(0, 0, 0);

const keyLight = new THREE.DirectionalLight(0xfff0ff, 3.6);
keyLight.position.set(-2.5, 4.5, 4.2);
const ambient = new THREE.AmbientLight(0x9a8eff, 1.2);
scene.add(camera, keyLight, ambient);

function lit(color: number) {
  return new THREE.MeshStandardMaterial({ color });
}

// Jewel-cut flat-shaded icosahedron with distinct facet colors.
const rawIco = new THREE.IcosahedronGeometry(0.96, 0);
rawIco.computeVertexNormals();
const palette = [
  0x7c3aed, 0x9b51ff, 0x3b82f6, 0x06b6d4, 0xd946ef,
  0x6366f1, 0x22d3ee, 0xc026d3, 0x4f46e5, 0x38bdf8,
];
const pos = rawIco.attributes.position;
const faceColors: number[] = [];
const colorTmp = new THREE.Color();
for (let f = 0; f < pos.count; f += 3) {
  colorTmp.setHex(palette[(f / 3) % palette.length]);
  for (let k = 0; k < 3; k++) {
    faceColors.push(colorTmp.r, colorTmp.g, colorTmp.b);
  }
}
rawIco.setAttribute("color", new THREE.Float32BufferAttribute(faceColors, 3));

const die = new THREE.Group();
die.name = "die";
const gem = new THREE.Mesh(rawIco, new THREE.MeshStandardMaterial({ vertexColors: true }));
die.add(gem);

// Twelve golden vertex studs along the icosahedron vertices for crisp D20 silhouette.
const phi = (1 + Math.sqrt(5)) / 2;
const rawVerts: [number, number, number][] = [
  [-1, phi, 0], [1, phi, 0], [-1, -phi, 0], [1, -phi, 0],
  [0, -1, phi], [0, 1, phi], [0, -1, -phi], [0, 1, -phi],
  [phi, 0, -1], [phi, 0, 1], [-phi, 0, -1], [-phi, 0, 1],
];
const studGeo = new THREE.OctahedronGeometry(0.115, 0);
const goldMat = lit(0xffcf5c);
for (const [x, y, z] of rawVerts) {
  const v = new THREE.Vector3(x, y, z).normalize().multiplyScalar(0.98);
  const stud = new THREE.Mesh(studGeo, goldMat);
  stud.position.copy(v);
  die.add(stud);
}
scene.add(die);

// Inner gold runic gimbal ring with 4 emerald/cyan diamond nodes.
const ringA = new THREE.Group();
ringA.name = "ringA";
ringA.rotation.x = 0.55;
const ringATorus = new THREE.Mesh(new THREE.TorusGeometry(1.36, 0.042, 6, 32), lit(0xf4bf4f));
ringA.add(ringATorus);
const markerGeo = new THREE.OctahedronGeometry(0.11, 0);
for (let i = 0; i < 4; i++) {
  const a = (i * Math.PI * 2) / 4;
  const m = new THREE.Mesh(markerGeo, lit(0x38f9d7));
  m.position.set(Math.cos(a) * 1.36, Math.sin(a) * 1.36, 0);
  ringA.add(m);
}
scene.add(ringA);

// Outer cyan arcane ring with 6 orbiting rose-gold crystal shards.
const ringB = new THREE.Group();
ringB.name = "ringB";
ringB.rotation.y = 0.65;
const ringBTorus = new THREE.Mesh(new THREE.TorusGeometry(1.62, 0.028, 6, 36), lit(0x4de6ff));
ringB.add(ringBTorus);
const shardGeo = new THREE.ConeGeometry(0.075, 0.24, 5);
for (let i = 0; i < 6; i++) {
  const a = (i * Math.PI * 2) / 6;
  const s = new THREE.Mesh(shardGeo, lit(i % 2 ? 0xff62b0 : 0xffd76a));
  s.position.set(Math.cos(a) * 1.62, Math.sin(a) * 1.62, 0);
  s.rotation.z = a - Math.PI / 2;
  ringB.add(s);
}
scene.add(ringB);

// Twinkling background star diamonds.
const stars = new THREE.BufferGeometry();
const starPts: number[] = [];
for (let i = 1; i <= 48; i++) {
  const a = i * 2.39996;
  const rad = 1.55 + (i % 9) * 0.14;
  const x = Math.cos(a) * rad;
  const y = Math.sin(a) * rad;
  const r = i % 5 === 0 ? 0.032 : 0.015;
  starPts.push(
    x - r, y, -2.2, x, y - r * 1.35, -2.2, x, y + r * 1.35, -2.2,
    x, y - r * 1.35, -2.2, x + r, y, -2.2, x, y + r * 1.35, -2.2,
  );
}
stars.setAttribute("position", new THREE.Float32BufferAttribute(starPts, 3));
scene.add(new THREE.Mesh(stars, new THREE.MeshBasicMaterial({ color: 0xc8b8ff })));

const duration = 2.4;
const steps = 48;
const times = Array.from({ length: steps + 1 }, (_, i) => (i * duration) / steps);
const diePos = times.flatMap((t) => [0, 0.09 * Math.sin((t / duration) * Math.PI * 2), 0]);
const dieQuat = times.flatMap((t) => {
  const u = (t / duration) * Math.PI * 2;
  return new THREE.Quaternion().setFromEuler(new THREE.Euler(0.32 * Math.sin(u), u, 0.22 * Math.cos(u))).toArray();
});
const ringAQuat = times.flatMap((t) => {
  const u = (t / duration) * Math.PI * 2;
  return new THREE.Quaternion().setFromEuler(new THREE.Euler(0.55 + 0.25 * Math.sin(u), -u, u)).toArray();
});
const ringBQuat = times.flatMap((t) => {
  const u = (t / duration) * Math.PI * 2;
  return new THREE.Quaternion().setFromEuler(new THREE.Euler(-0.48, u, -u)).toArray();
});

scene.animations.push(
  new THREE.AnimationClip("fate", duration, [
    new THREE.VectorKeyframeTrack("die.position", times, diePos),
    new THREE.QuaternionKeyframeTrack("die.quaternion", times, dieQuat),
    new THREE.QuaternionKeyframeTrack("ringA.quaternion", times, ringAQuat),
    new THREE.QuaternionKeyframeTrack("ringB.quaternion", times, ringBQuat),
  ]),
);

export default scene;
