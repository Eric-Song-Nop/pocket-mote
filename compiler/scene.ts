import * as THREE from "three";
import { bindMesh, sampleAnimation } from "./animations.ts";
import { appendGeometry } from "./geometry.ts";
import { checkCapacity, emitActor } from "./format.ts";

function background(scene: THREE.Scene) {
  const color = scene.background as THREE.Color | null;
  if (color && !color.isColor) throw new Error("Expected a solid scene background");
  const c = color?.getHex(THREE.SRGBColorSpace) ?? 0;
  const rgb565 = ((c >> 8) & 0xf800) | ((c >> 5) & 0x07e0) | ((c >> 3) & 31);
  return rgb565;
}

function emitView(camera: THREE.PerspectiveCamera, ambient: THREE.Color, sun?: THREE.DirectionalLight) {
  if (
    !camera.isPerspectiveCamera ||
    camera.view?.enabled ||
    camera.filmOffset !== 0 ||
    !(
      camera.near > 0 &&
      camera.far > camera.near &&
      camera.aspect > 0 &&
      camera.zoom > 0 &&
      camera.fov > 0 &&
      camera.fov < 180
    )
  ) {
    throw new Error("Expected a centered PerspectiveCamera with positive clipping distances");
  }
  camera.updateWorldMatrix(true, false);
  const view = camera.matrixWorldInverse.elements;
  const direction = new THREE.Vector3(),
    key = new THREE.Color(0);
  if (sun) {
    direction
      .subVectors(sun.getWorldPosition(new THREE.Vector3()), sun.target.getWorldPosition(new THREE.Vector3()))
      .normalize();
    key.copy(sun.color).multiplyScalar(sun.intensity);
  }
  const focal = (240 * camera.zoom) / Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
  const values = [
    ...[0, 1, 2].flatMap((i) => [view[i], view[i + 4], view[i + 8], view[i + 12]]),
    focal / camera.aspect,
    focal,
    camera.near,
    camera.far,
    ...ambient.toArray(),
    ...key.toArray(),
    ...direction.toArray(),
  ];
  if (!values.every((v) => Number.isFinite(Math.fround(v)))) throw new Error("Non-finite view parameter");
  return values;
}

function bake(scene: THREE.Scene, camera?: THREE.PerspectiveCamera, clip?: THREE.AnimationClip) {
  if (!scene?.isScene) throw new Error("Export a THREE.Scene as default or as 'scene'");
  if (scene.fog || scene.environment || scene.overrideMaterial) throw new Error("Unsupported scene effects");
  scene.updateMatrixWorld(true);
  const cameras: THREE.PerspectiveCamera[] = [];
  const parts: ReturnType<typeof bindMesh>[] = [];
  const ambient = new THREE.Color(0);
  let sun: THREE.DirectionalLight | undefined;
  scene.traverseVisible((node) => {
    if ((node as THREE.PerspectiveCamera).isPerspectiveCamera) cameras.push(node as THREE.PerspectiveCamera);
    else if (node.type === "AmbientLight") {
      const light = node as THREE.AmbientLight;
      ambient.add(light.color.clone().multiplyScalar(light.intensity));
    } else if (node.type === "DirectionalLight" && !sun) {
      sun = node as THREE.DirectionalLight;
    } else if ((node as THREE.InstancedMesh).isInstancedMesh || (node as THREE.BatchedMesh).isBatchedMesh) {
      throw new Error("Instanced and batched meshes are unsupported");
    } else if (node.type === "Mesh" || node.type === "SkinnedMesh") {
      parts.push(bindMesh(node as THREE.Mesh));
    } else if (!["Scene", "Group", "Object3D", "Bone"].includes(node.type)) {
      throw new Error("Unsupported object or extra directional light: " + node.type);
    }
  });
  if (!camera && cameras.length !== 1) throw new Error("Provide one PerspectiveCamera or export 'camera'");
  camera ??= cameras[0];
  if (!clip && scene.animations.length > 1) throw new Error("Export one AnimationClip as 'clip'");
  clip ??= scene.animations[0];
  const view = emitView(camera, ambient, sun);
  const { frames, slots } = sampleAnimation(scene, parts, clip, sun ? [camera, sun, sun.target] : [camera]);
  const vertices: number[][] = [],
    cells: number[][] = [];
  for (const part of parts) appendGeometry(part, vertices, cells);
  checkCapacity(vertices.length, cells.length, slots);
  return { vertices, cells, slots, frames, view, seconds: clip?.duration ?? 1, sky: background(scene) };
}

// The standalone player may still link its arrays as C constants.
export function compileScene(...args: Parameters<typeof bake>): string {
  const { vertices, cells, slots, frames, view, seconds, sky } = bake(...args);
  const row = (start: number, n: number) => "{" + view.slice(start, start + n) + "}";
  const camera =
    "static const scene_view app_view = {{" +
    [0, 4, 8].map((i) => row(i, 4)).join(",") +
    "}," +
    row(12, 4) +
    "," +
    [16, 19, 22].map((i) => row(i, 3)).join(",") +
    "};\n";
  return (
    camera +
    emitActor(
      "app",
      vertices.map(
        (v) =>
          "{{{" + v.slice(0, 3) + "},{" + v.slice(3, 6) + "},{" + v.slice(6, 9) + "}}," + v.slice(9) + "}",
      ),
      cells,
      Array(slots).fill("{{0,0,0},-1}"),
      frames.map((v) => "{{" + v.slice(0, 4) + "},{" + v.slice(4) + "}}"),
      seconds,
      Array.from({ length: 480 }, () => [480, sky]).flat(),
      "&app_view",
    )
  );
}

/** Flat little-endian .mote v1. See runtime/asset.c for the checked reader. */
export function compileAsset(...args: Parameters<typeof bake>): Uint8Array {
  const { vertices, cells, slots, frames, view, seconds, sky } = bake(...args);
  if (!Number.isFinite(Math.fround(seconds)) || seconds < 0.001)
    throw new Error("Binary scene duration must fit float32 and be at least 1 ms");
  if (
    view[14] < 1e-6 ||
    Math.fround(view[15]) <= Math.fround(view[14]) ||
    Math.fround(view[12]) <= 0 ||
    Math.fround(view[13]) <= 0 ||
    view.some((x) => Math.abs(x) > 1e8)
  )
    throw new Error("Camera or light parameters exceed the binary scene range");
  const data = new Uint8Array(128 + 16 * vertices.length + 8 * cells.length + 14 * frames.length);
  const buf = new DataView(data.buffer);
  data.set([77, 79, 84, 69]);
  buf.setUint16(4, 1, true);
  buf.setUint16(6, 128, true);
  buf.setUint32(8, data.length, true);
  [vertices.length, cells.length, slots, frames.length / slots].forEach((n, i) =>
    buf.setUint16(12 + 2 * i, n, true),
  );
  buf.setFloat32(20, seconds, true);
  buf.setUint16(24, sky, true);
  view.forEach((v, i) => buf.setFloat32(28 + 4 * i, v, true));
  let at = 128;
  function words(values: number[]) {
    for (const x of values) {
      buf.setUint16(at, x, true);
      at += 2;
    }
  }
  for (const v of vertices) {
    words(v.slice(0, 3));
    data.set(v.slice(3), at);
    at += 10;
  }
  cells.forEach(words);
  frames.forEach(words);
  if (at !== data.length) throw new Error("Mote scene layout mismatch");
  return data;
}
