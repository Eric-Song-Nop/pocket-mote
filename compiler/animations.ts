import * as THREE from "three";
import { fixed } from "./format.ts";

export function bindMesh(mesh: THREE.Mesh) {
  const base = mesh.matrixWorld.clone();
  if (base.determinant() <= 0) throw new Error("Mesh transform must have positive determinant");
  const inverse = base.clone().invert();
  const skin = mesh as THREE.SkinnedMesh;
  if (skin.isSkinnedMesh && !skin.skeleton) throw new Error("SkinnedMesh needs a bound skeleton");

  // The stored points are in rest-world space. Fold Three's bind matrices and
  // the animated hierarchy into a rigid delta for each bone, once per key.
  const transforms = skin.isSkinnedMesh
    ? skin.skeleton.bones.map(
        (bone, i) => () =>
          new THREE.Matrix4()
            .copy(skin.matrixWorld)
            .multiply(skin.bindMatrixInverse)
            .multiply(bone.matrixWorld)
            .multiply(skin.skeleton.boneInverses[i])
            .multiply(skin.bindMatrix)
            .multiply(inverse),
      )
    : [() => new THREE.Matrix4().multiplyMatrices(mesh.matrixWorld, inverse)];
  return { mesh, base, transforms, slots: [] as number[] };
}

function encode(matrix: THREE.Matrix4) {
  const position = new THREE.Vector3(),
    rotation = new THREE.Quaternion(),
    scale = new THREE.Vector3();
  matrix.decompose(position, rotation, scale);
  const rigid = new THREE.Matrix4().makeRotationFromQuaternion(rotation).setPosition(position);
  if (matrix.elements.some((v, i) => Math.abs(v - rigid.elements[i]) > 1e-5)) {
    throw new Error("Animated scale and shear are unsupported");
  }
  return "{{" + fixed(rotation.toArray(), 32767) + "},{" + fixed(position.toArray(), 4096) + "}}";
}

export function sampleAnimation(
  scene: THREE.Scene,
  meshes: ReturnType<typeof bindMesh>[],
  clip: THREE.AnimationClip | undefined,
  fixedNodes: THREE.Object3D[],
) {
  const count = clip ? 48 : 1;
  const tracks = meshes.flatMap((m) => m.transforms).map((read) => ({ read, keys: [] as string[] }));
  const mixer = new THREE.AnimationMixer(scene);
  if (clip) {
    if (!Number.isFinite(clip.duration) || clip.duration <= 0) throw new Error("Invalid clip duration");
    for (const track of clip.tracks) {
      const path = THREE.PropertyBinding.parseTrackName(track.name);
      const node = THREE.PropertyBinding.findNode(scene, path.nodeName);
      if (
        !node ||
        !["position", "rotation", "quaternion"].includes(path.propertyName) ||
        (path.objectName && path.objectName !== "bones")
      ) {
        throw new Error("Unsupported animation track: " + track.name);
      }
      for (const fixed of fixedNodes) {
        for (let p: THREE.Object3D | null = fixed; p; p = p.parent) {
          if (p === node) throw new Error("Camera and lights must be static");
        }
      }
    }
    mixer.clipAction(clip).play();
  }
  try {
    for (let i = 0; i < count; ++i) {
      if (clip) mixer.setTime((i * clip.duration) / count);
      scene.updateMatrixWorld(true);
      for (const track of tracks) track.keys.push(encode(track.read()));
    }
  } finally {
    mixer.stopAllAction();
    scene.updateMatrixWorld(true);
  }

  // Slot zero is identity in the C skinning fast path. Static meshes and
  // parts moving as one group share slots regardless of their vertex count.
  const slots = [Array<string>(count).fill(encode(new THREE.Matrix4()))];
  const ids = new Map([[slots[0].join("|"), 0]]);
  let next = 0;
  for (const part of meshes) {
    for (let i = 0; i < part.transforms.length; i++) {
      const { keys } = tracks[next++];
      const key = keys.join("|");
      if (!ids.has(key)) {
        ids.set(key, slots.length);
        slots.push(keys);
      }
      part.slots.push(ids.get(key)!);
    }
  }
  const frames = slots[0].flatMap((_, i) => slots.map((track) => track[i]));
  return { frames, pivots: slots.map(() => "{{0,0,0},-1}") };
}
