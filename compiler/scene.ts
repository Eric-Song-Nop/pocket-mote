import * as THREE from "three";
import { bindMesh, sampleAnimation } from "./animations.ts";
import { appendGeometry } from "./geometry.ts";
import { emitActor } from "./format.ts";

function background(scene: THREE.Scene) {
  const color = scene.background as THREE.Color | null;
  if (color && !color.isColor) throw new Error("Expected a solid scene background");
  const c = color?.getHex(THREE.SRGBColorSpace) ?? 0;
  const rgb565 = ((c >> 8) & 0xf800) | ((c >> 5) & 0x07e0) | ((c >> 3) & 31);
  return Array.from({ length: 480 }, () => [480, rgb565]).flat();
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
  const array = (values: number[]) => {
    if (!values.every((v) => Number.isFinite(Math.fround(v)))) throw new Error("Non-finite view parameter");
    return "{" + values.join(",") + "}";
  };
  const rows = [0, 1, 2].map((i) => array([view[i], view[i + 4], view[i + 8], view[i + 12]]));
  return (
    "static const scene_view app_view = {{" +
    rows.join(",") +
    "}," +
    array([focal / camera.aspect, focal, camera.near, camera.far]) +
    "," +
    [ambient.toArray(), key.toArray(), direction.toArray()].map(array).join(",") +
    "};\n"
  );
}

/** Compile a Three.js scene into the C declarations consumed by the Mote player. */
export function compileScene(
  scene: THREE.Scene,
  camera?: THREE.PerspectiveCamera,
  clip?: THREE.AnimationClip,
): string {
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
  const { frames, pivots } = sampleAnimation(scene, parts, clip, sun ? [camera, sun, sun.target] : [camera]);
  const vertices: string[] = [],
    cells: number[][] = [];
  for (const part of parts) appendGeometry(part, vertices, cells);
  return (
    view +
    emitActor("app", vertices, cells, pivots, frames, clip?.duration ?? 1, background(scene), "&app_view")
  );
}
