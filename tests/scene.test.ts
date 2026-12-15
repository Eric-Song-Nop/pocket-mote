import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import * as THREE from "three";
import { compileScene } from "../compiler/scene.ts";
import { scene as reef, camera as reefCamera, clip as swim } from "../examples/swim.ts";

const root = resolve(import.meta.dir, "..");

function render(source: string) {
  const base = resolve(root, ".pocket-build/validation/compiler");
  mkdirSync(base, { recursive: true });
  const out = mkdtempSync(base + "/test-");
  writeFileSync(resolve(out, "actors.inc"), source);
  function run(cmd: string[]) {
    const r = Bun.spawnSync(cmd, { cwd: root, stdout: "pipe", stderr: "pipe" });
    if (!r.success) throw new Error(r.stderr.toString());
    return r.stdout;
  }
  const file = resolve(out, "test");
  run([
    "cc",
    "-std=c11",
    "-Wall",
    "-Wextra",
    "-Werror",
    "-I",
    "runtime",
    "-I",
    out,
    "tests/fixtures/scene.c",
    "runtime/actors.c",
    "runtime/scene.c",
    "-lm",
    "-o",
    file,
  ]);
  const bytes = run([file]);
  return (key: number, vertex: number) => {
    const offset = key * (bytes.length / 49) + vertex * 16;
    return {
      x: bytes.readFloatLE(offset),
      y: bytes.readFloatLE(offset + 4),
      w: bytes.readFloatLE(offset + 8),
      color: bytes.readUInt32LE(offset + 12),
    };
  };
}

function triangle() {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute(
    "position",
    new THREE.Float32BufferAttribute([-0.6, -0.4, 0, 0.6, -0.4, 0, 0, 0.7, 0], 3),
  );
  return geometry;
}

function compare(
  scene: THREE.Scene,
  camera: THREE.PerspectiveCamera,
  clip: THREE.AnimationClip,
  mesh: THREE.Mesh,
  color: number,
) {
  const original = mesh.matrixWorld.clone();
  const frame = render(compileScene(scene, camera, clip));
  expect(mesh.matrixWorld.equals(original)).toBe(true);
  const mixer = new THREE.AnimationMixer(scene);
  mixer.clipAction(clip).play();
  let maxError = 0;
  for (let key = 0; key <= 48; ++key) {
    mixer.setTime((key * clip.duration) / 48);
    scene.updateMatrixWorld(true);
    for (let i = 0; i < 3; ++i) {
      const p = mesh.getVertexPosition(i, new THREE.Vector3()).applyMatrix4(mesh.matrixWorld).project(camera);
      const actual = frame(key, i);
      maxError = Math.max(
        maxError,
        Math.abs((1 + p.x) * 240 - actual.x),
        Math.abs((1 - p.y) * 240 - actual.y),
      );
      expect(actual.color).toBe(color);
      expect(actual.w).toBeGreaterThan(0);
    }
  }
  expect(maxError).toBeLessThan(0.15);
  expect(frame(48, 0)).toEqual(frame(0, 0));
  expect(Math.abs(frame(24, 0).x - frame(0, 0).x)).toBeGreaterThan(10);
}

test("standard Three.js group animation, static scale and off-axis camera match C at every key", () => {
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(43, 1, 0.1, 20);
  camera.position.set(1.2, 0.7, 5);
  camera.lookAt(0, 0.1, 0);
  const group = new THREE.Group();
  group.name = "rotor";
  const mesh = new THREE.Mesh(triangle(), new THREE.MeshBasicMaterial({ color: 0xee6752 }));
  mesh.scale.set(1.3, 0.7, 1);
  mesh.position.set(-0.2, 0.4, 0.1);
  group.add(mesh);
  scene.add(group, camera);
  const clip = new THREE.AnimationClip("spin", 2, [
    new THREE.NumberKeyframeTrack("rotor.rotation[y]", [0, 2], [0, 2 * Math.PI]),
  ]);
  scene.animations.push(clip);
  scene.updateMatrixWorld(true);
  expect(compileScene(scene)).toBe(compileScene(scene, camera, clip));
  compare(scene, camera, clip, mesh, 0xee6752);
});

test("two-weight skinning preserves bind rotations and mesh transforms through the loop", () => {
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(35, 1, 0.5, 10);
  camera.position.z = 5;
  const geometry = triangle();
  geometry.setAttribute(
    "skinIndex",
    new THREE.Uint16BufferAttribute([0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0], 4),
  );
  geometry.setAttribute(
    "skinWeight",
    new THREE.Float32BufferAttribute([1, 0, 0, 0, 0.4, 0.6, 0, 0, 0, 1, 0, 0], 4),
  );
  const mesh = new THREE.SkinnedMesh(geometry, new THREE.MeshBasicMaterial({ color: 0x66aeff }));
  mesh.position.set(0.35, -0.3, 0);
  mesh.rotation.y = 0.27;
  const hip = new THREE.Bone(),
    tip = new THREE.Bone();
  hip.name = "hip";
  hip.rotation.z = 0.1;
  tip.name = "tip";
  tip.position.y = 0.2;
  hip.add(tip);
  mesh.add(hip);
  scene.add(mesh);
  scene.updateMatrixWorld(true);
  mesh.bind(new THREE.Skeleton([hip, tip]));
  const clip = new THREE.AnimationClip("bend", 2, [
    new THREE.NumberKeyframeTrack("tip.rotation[z]", [0, 1, 2], [0, 0.6, 0]),
    new THREE.NumberKeyframeTrack("hip.position[x]", [0, 1, 2], [0, 0.5, 0]),
  ]);
  compare(scene, camera, clip, mesh, 0x66aeff);
});

test("the full orca reef fits through the standard Three.js compiler", () => {
  const source = compileScene(reef, reefCamera, swim);
  expect(source).toContain("2634, 2835, 23, 48, 3.2");
  expect(source).not.toContain("orca_points");
});

test("material groups, depth limits and missing normals work on static geometry", () => {
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(45, 1, 1, 5);
  camera.position.z = 3;
  const geometry = triangle();
  geometry.setIndex([0, 1, 2, 0, 2, 1]);
  geometry.addGroup(0, 3, 0);
  geometry.addGroup(3, 3, 1);
  scene.add(
    new THREE.Mesh(geometry, [
      new THREE.MeshBasicMaterial({ color: 0xff3300 }),
      new THREE.MeshLambertMaterial({ color: 0x33ff00 }),
    ]),
    new THREE.AmbientLight(0xffffff, Math.PI),
  );
  const frame = render(compileScene(scene, camera));
  expect(frame(0, 0).color).toBe(0xff3300);
  expect(frame(0, 3).color).toBe(0x33ff00);
  expect(geometry.getAttribute("normal")).toBeUndefined();
  camera.position.z = 0.5;
  expect(render(compileScene(scene, camera))(0, 1).w).toBe(0);
});

test("fail at build time on unsupported inputs and memory overflow", () => {
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera();
  const mesh = new THREE.Mesh(triangle(), new THREE.MeshBasicMaterial());
  mesh.name = "test";
  scene.add(mesh);
  expect(() => compileScene(scene)).toThrow("PerspectiveCamera");
  scene.add(camera);
  mesh.material.transparent = true;
  expect(() => compileScene(scene)).toThrow("opaque");
  mesh.material.transparent = false;
  mesh.material.map = new THREE.Texture();
  expect(() => compileScene(scene)).toThrow("untextured");
  mesh.material.map = null;
  mesh.position.x = 10;
  expect(() => compileScene(scene)).toThrow("range");
  mesh.position.x = 0;
  const clip = new THREE.AnimationClip("grow", 1, [
    new THREE.NumberKeyframeTrack("test.scale[x]", [0, 1], [1, 2]),
  ]);
  expect(() => compileScene(scene, camera, clip)).toThrow("track");
  mesh.geometry = new THREE.SphereGeometry(1, 64, 64);
  expect(() => compileScene(scene)).toThrow("capacity");
});
