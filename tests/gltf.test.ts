import { expect, test } from "bun:test";
import { dirname, join } from "node:path";
import { writeFileSync } from "node:fs";
import { PNG } from "pngjs";
import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { loadGlb } from "../compiler/gltf.ts";
import { compileAsset, compileScene } from "../compiler/scene.ts";
import { armGlb, triangleGlb } from "./fixtures/glb.ts";

function sceneFor({ mesh, clip }: Awaited<ReturnType<typeof loadGlb>>) {
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(40, 1, 0.1, 12);
  camera.position.set(0, 1, 5);
  scene.add(camera, mesh);
  if (clip) scene.animations.push(clip);
  return { scene, camera };
}

test.skipIf(!Bun.which("cc"))(
  "GLB -> C matches Three's GLTFLoader at every key, including the loop boundary",
  async () => {
    const g = armGlb();
    const path = g.save();
    const source = await new GLTFLoader().parseAsync(await Bun.file(path).arrayBuffer(), "");
    const original = source.scene.children.find((n) => n instanceof THREE.SkinnedMesh) as THREE.SkinnedMesh;
    const mixer = new THREE.AnimationMixer(source.scene);
    mixer.clipAction(source.animations[0]).play();

    const result = await loadGlb(path, { size: 2 });
    expect(result.clip?.name).toBe("Bend");
    expect(result.stats.clips).toEqual(["Bend", "Step"]);
    const { scene, camera } = sceneFor(result);
    const out = dirname(path);
    writeFileSync(join(out, "actors.inc"), compileScene(scene));
    const exe = join(out, "skin");
    const cc = Bun.spawnSync([
      "cc",
      "-std=c11",
      "-Iruntime",
      "-I",
      out,
      "tests/fixtures/scene.c",
      "runtime/actors.c",
      "runtime/scene.c",
      "-lm",
      "-o",
      exe,
    ]);
    if (!cc.success) throw new Error(cc.stderr.toString());
    const output = Bun.spawnSync([exe]);
    expect(output.success).toBe(true);
    const frames = output.stdout;
    expect(frames.length).toBe(49 * 3 * 16);
    const p = new THREE.Vector3();
    let error = 0;
    for (let k = 0; k <= 48; ++k) {
      mixer.setTime((k / 48) * source.animations[0].duration);
      source.scene.updateMatrixWorld(true);
      for (let i = 0; i < 3; i++) {
        original.getVertexPosition(i, p).applyMatrix4(original.matrixWorld);
        // Convert the reference's one-unit bounds at (2,3,0) into size 2.
        p.sub(new THREE.Vector3(2, 3, 0)).multiplyScalar(2).project(camera);
        const at = (k * 3 + i) * 16;
        error = Math.max(
          error,
          Math.abs(frames.readFloatLE(at) - (1 + p.x) * 240),
          Math.abs(frames.readFloatLE(at + 4) - (1 - p.y) * 240),
        );
      }
    }
    expect(error).toBeLessThan(0.15);
    expect(frames.subarray(0, 48)).toEqual(frames.subarray(-48));
    const bytes = compileAsset(scene);
    expect(new DataView(bytes.buffer).getUint16(18, true)).toBe(48);
    expect(new DataView(bytes.buffer).getFloat32(20, true)).toBe(2);
  },
);

test("clip selection, STEP, bind pose and static fallback", async () => {
  const g = armGlb();
  const path = g.save();
  for (const clip of ["Step", 1]) {
    const model = await loadGlb(path, { clip, size: 2 });
    expect(model.clip?.name).toBe("Step");
    const { mesh } = model;
    const mixer = new THREE.AnimationMixer(mesh);
    mixer.clipAction(model.clip!).play();
    const x = (t: number) => {
      mixer.setTime(t);
      mesh.updateMatrixWorld(true);
      return mesh.getVertexPosition(0, new THREE.Vector3()).x;
    };
    expect(x(0.99)).toBeCloseTo(-1);
    expect(x(1)).toBeCloseTo(-0.7);
  }
  await expect(loadGlb(path, { clip: "Run" })).rejects.toThrow("0=Bend, 1=Step");
  await expect(loadGlb(path, { clip: 2 })).rejects.toThrow("GLB clip");
  expect((await loadGlb(path, { clip: false })).clip).toBeUndefined();
  g.json.animations = [];
  const rig = await loadGlb(g.save());
  expect(rig.mesh).toBeInstanceOf(THREE.SkinnedMesh);
  expect((rig.mesh as THREE.SkinnedMesh).skeleton.getBoneByName("elbow")).toBeDefined();
  expect(rig.mesh.animations).toHaveLength(0);
  const rest = compileAsset(sceneFor(rig).scene);
  expect(new DataView(rest.buffer).getUint16(18, true)).toBe(1);
  const plain = await loadGlb(triangleGlb().save());
  expect(plain.mesh).not.toBeInstanceOf(THREE.SkinnedMesh);
  expect(plain.stats.joints).toBe(0);
});

test("GLB viewer bakes the selected native clip, rest pose and procedural fallback", async () => {
  const bake = async (path: string, mode = "auto", selector?: string) => {
    const out = dirname(path);
    const env = { ...process.env, MOTE_GLB: path, MOTE_GLB_ANIM: mode, MOTE_GLB_CLIP: selector };
    const result = Bun.spawnSync([process.execPath, "compiler/bake.ts", "examples/glb.ts", out, "--binary"], {
      env,
    });
    if (!result.success) throw new Error(result.stderr.toString());
    const asset = await Bun.file(join(out, "scene.mote")).arrayBuffer();
    const view = new DataView(asset);
    // Both fixtures contain one triangle. No extra platform, even when rotating.
    expect(view.getUint16(12, true)).toBe(3);
    expect(view.getUint16(14, true)).toBe(1);
    return {
      slots: view.getUint16(16, true),
      keys: view.getUint16(18, true),
      seconds: view.getFloat32(20, true),
    };
  };
  const g = armGlb();
  const path = g.save();
  expect(await bake(path)).toEqual({ slots: 3, keys: 48, seconds: 2 });
  expect(await bake(path, "native", "Step")).toEqual({ slots: 2, keys: 48, seconds: 2 });
  expect(await bake(path, "auto", "1")).toEqual({ slots: 2, keys: 48, seconds: 2 });
  expect((await bake(path, "static")).keys).toBe(1);
  g.json.animations = [];
  expect((await bake(g.save())).keys).toBe(1);
  const plain = triangleGlb().save();
  await expect(bake(plain, "native")).rejects.toThrow("requires an animation clip");
  expect((await bake(plain)).seconds).toBeCloseTo(2.4);
  expect((await bake(plain, "turntable")).seconds).toBe(8);
});

test("CUBICSPLINE translation tangents use seconds and quaternion samples stay normalized", async () => {
  const g = triangleGlb();
  const input = g.data("SCALAR", [0, 2]);
  const zero = [0, 0, 0, 0];
  g.json.animations = [
    {
      channels: [
        { sampler: 0, target: { node: 0, path: "translation" } },
        { sampler: 1, target: { node: 0, path: "rotation" } },
      ],
      samplers: [
        {
          input,
          interpolation: "CUBICSPLINE",
          output: g.data("VEC3", [0, 0, 0, 0, 0, 0, 1, 0, 0, -1, 0, 0, 0, 0, 0, 0, 0, 0]),
        },
        {
          input,
          interpolation: "CUBICSPLINE",
          output: g.data("VEC4", [...zero, 0, 0, 0, 1, ...zero, ...zero, 0, 0, 1, 0, ...zero]),
        },
      ],
    },
  ];
  const result = await loadGlb(g.save(), { size: 2 });
  const { mesh, clip } = result;
  expect(clip?.name).toBe("animation_0");
  const mixer = new THREE.AnimationMixer(mesh);
  mixer.clipAction(clip!).play();
  mixer.setTime(1);
  mesh.updateMatrixWorld(true);
  const point = mesh.getVertexPosition(1, new THREE.Vector3());
  expect(point.x).toBeCloseTo(0.5);
  expect(point.y).toBeCloseTo(1);
  mixer.stopAllAction();
  expect(compileAsset(sceneFor(result).scene).length).toBeGreaterThan(128);
});

test("strongest two distinct weights across sets survive normalized data and seam welding", async () => {
  const g = armGlb();
  g.json.nodes[2].children!.push(4, 5);
  g.json.nodes.push({}, {});
  g.json.skins[0] = { joints: [2, 3, 4, 5] };
  const a = g.attributes;
  a.JOINTS_0 = g.data("VEC4", new Uint16Array([0, 1, 2, 3, 1, 0, 0, 0, 2, 0, 0, 0]));
  a.WEIGHTS_0 = g.data("VEC4", [0.1, 0.25, 0.05, 0.2, 1, 0, 0, 0, 1, 0, 0, 0]);
  a.JOINTS_1 = g.data("VEC4", new Uint8Array([3, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]));
  a.WEIGHTS_1 = g.data("VEC4", [0.4, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
  const second = { ...a, JOINTS_0: g.data("VEC4", new Uint8Array(12)) };
  g.json.meshes[0].primitives.push({ attributes: second });
  const result = await loadGlb(g.save());
  const { skinIndex, skinWeight } = result.mesh.geometry.attributes;
  expect(result.stats.weldedVertices).toBe(6);
  expect(result.stats.reducedWeights).toBe(1);
  expect(skinIndex.getX(0)).toBe(3);
  expect(skinIndex.getY(0)).toBe(1);
  expect(skinWeight.getX(0)).toBeCloseTo(0.6 / 0.85);
  expect(skinWeight.getY(0)).toBeCloseTo(0.25 / 0.85);
  expect(skinWeight.getZ(0)).toBe(0);
  compileAsset(sceneFor(result).scene);
});

test("texture subdivision interpolates skin weights and compacts them with simplified vertices", async () => {
  const g = armGlb();
  const png = new PNG({ width: 1, height: 1 });
  png.data.set([255, 0, 0, 255]);
  g.json.images = [{ bufferView: g.view(PNG.sync.write(png)), mimeType: "image/png" }];
  g.json.textures = [{ source: 0 }];
  g.json.materials = [{ pbrMetallicRoughness: { baseColorTexture: { index: 0 } } }];
  g.json.meshes[0].primitives[0].material = 0;
  g.attributes.TEXCOORD_0 = g.data("VEC2", [0, 0, 1, 0, 0, 1]);
  const result = await loadGlb(g.save(), { triangles: 12, subdivideTarget: 64 });
  expect(result.stats.weldedVertices).toBe(45);
  expect(result.stats.triangles).toBeLessThanOrEqual(12);
  const { position, skinIndex, skinWeight, color } = result.mesh.geometry.attributes;
  expect(position.count).toBe(skinIndex.count);
  let mixed = 0;
  for (let i = 0; i < position.count; i++) {
    expect(color.getX(i)).toBeCloseTo(1);
    expect(color.getY(i)).toBeCloseTo(0);
    expect(skinWeight.getX(i) + skinWeight.getY(i)).toBeCloseTo(1);
    const tip = skinIndex.getX(i) === 1 ? skinWeight.getX(i) : skinWeight.getY(i);
    const x = position.getX(i) / 0.8,
      y = position.getY(i) / 0.8;
    expect(tip).toBeCloseTo(0.3 * (x + 1 - y / 2) + y / 2);
    if (tip > 0 && tip < 1) mixed++;
  }
  expect(mixed).toBeGreaterThan(0);
  compileAsset(sceneFor(result).scene);
});

test("unused moving joints cost no slots and reduction of weighted joints is explicit", async () => {
  const g = triangleGlb();
  const n = 36;
  g.json.nodes[0] = { mesh: 0, skin: 0, children: [1] };
  const joints = Array.from({ length: n }, (_, i) => i + 1);
  g.json.skins = [{ joints }];
  const input = g.data("SCALAR", [0, 1, 2]);
  const motion = {
    channels: joints.map((node, sampler) => ({ sampler, target: { node, path: "translation" } })),
    samplers: joints.map((node) => ({
      input,
      output: g.data("VEC3", [0, 0, 0, node * 0.01, 0, 0, 0, 0, 0]),
    })),
  };
  g.json.animations.push(motion);
  for (const joint of joints) g.json.nodes.push(joint === 1 ? { children: joints.slice(1) } : {});
  g.attributes.JOINTS_0 = g.data("VEC4", new Uint8Array([0, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0]));
  g.attributes.WEIGHTS_0 = g.data("VEC4", [1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0]);
  const sparse = await loadGlb(g.save());
  expect(sparse.stats.joints).toBe(n);
  const slots = (model: typeof sparse) =>
    new DataView(compileAsset(sceneFor(model).scene).buffer).getUint16(16, true);
  expect(slots(sparse)).toBe(3); // identity and two used joints

  g.attributes.POSITION = g.data(
    "VEC3",
    joints.flatMap((i) => [i, i % 3 === 1 ? 1 : 0, 0]),
  );
  g.attributes.JOINTS_0 = g.data("VEC4", new Uint8Array(joints.flatMap((i) => [i - 1, 0, 0, 0])));
  g.attributes.WEIGHTS_0 = g.data(
    "VEC4",
    joints.flatMap(() => [1, 0, 0, 0]),
  );
  const path = g.save();
  const full = await loadGlb(path);
  expect(() => slots(full)).toThrow("32 transforms");
  const limited = await loadGlb(path, { jointBudget: 31 });
  expect(limited.stats.foldedJoints).toBe(5);
  expect(slots(limited)).toBe(32);
  expect(slots(await loadGlb(path, { jointBudget: 1 }))).toBe(2);

  motion.channels.length = 1; // all children now follow an identical parent transform
  expect(slots(await loadGlb(g.save()))).toBe(2);
});

test("a rigid accessory follows its parent, multiple skins keep their own joint indices", async () => {
  const g = armGlb();
  g.json.nodes[3].children = [4];
  g.json.nodes.push({ mesh: 1 }, { mesh: 0, skin: 1 }, {}, {});
  g.json.scenes[0].nodes!.push(5, 6, 7);
  g.json.meshes.push({ primitives: [{ attributes: { POSITION: g.attributes.POSITION } }] });
  g.json.skins.push({ joints: [6, 7] });
  const result = await loadGlb(g.save());
  expect(result.stats.vertices).toBe(9);
  const { mesh } = result;
  const mixer = new THREE.AnimationMixer(mesh);
  mixer.clipAction(result.clip!).play();
  const positions = (t: number) => {
    mixer.setTime(t);
    mesh.updateMatrixWorld(true);
    return Array.from({ length: 9 }, (_, i) => mesh.getVertexPosition(i, new THREE.Vector3()));
  };
  const a = positions(0),
    b = positions(1);
  expect(a[0].distanceTo(b[0])).toBeGreaterThan(0.1); // accessory
  expect(a[3].distanceTo(b[3])).toBeGreaterThan(0.01); // first skin
  expect(a[6].distanceTo(b[6])).toBeLessThan(1e-6); // second skin
  mixer.stopAllAction();
  compileAsset(sceneFor(result).scene);
});

test("malformed skins and unsupported animation channels fail with actionable errors", async () => {
  const g = armGlb();
  const anim = g.json.animations[0];
  const rotation = anim.channels[0].target;
  rotation.path = "weights";
  const path = g.save();
  await expect(loadGlb(path)).rejects.toThrow("weights");
  expect((await loadGlb(path, { clip: "Step" })).clip?.name).toBe("Step");
  rotation.path = "rotation";
  anim.samplers[2].output = g.data("VEC3", [0.5, 0.5, 0.5, 1, 1, 1, 0.5, 0.5, 0.5]);
  await expect(loadGlb(g.save())).rejects.toThrow("Animated scale");
  anim.channels.pop();
  anim.samplers[0].input = g.data("SCALAR", [0, 0, 1]);
  await expect(loadGlb(g.save())).rejects.toThrow("sampler");
  g.json.animations = [];
  g.attributes.JOINTS_0 = g.data("VEC4", new Uint8Array(12).fill(9));
  await expect(loadGlb(g.save())).rejects.toThrow("Invalid joint");
  delete g.attributes.WEIGHTS_0;
  await expect(loadGlb(g.save())).rejects.toThrow("WEIGHTS_0");
  g.json.skins[0].inverseBindMatrices = g.attributes.POSITION;
  await expect(loadGlb(g.save())).rejects.toThrow("inverse bind");
});
