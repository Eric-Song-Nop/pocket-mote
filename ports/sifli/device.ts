// QuickJS-NG on the M33. No DOM, WebGL or renderer imports.
import { Object3D } from "three/src/core/Object3D.js";
import { Vector3 } from "three/src/math/Vector3.js";

export function mount(vertices: ArrayBuffer, matrix: ArrayBuffer, projected: ArrayBuffer,
                      center: number, distance: number) {
  const object = new Object3D();
  const v = new Vector3();
  const words = new Int16Array(vertices), bytes = new Int8Array(vertices);
  const transform = new Float32Array(matrix), screen = new Float32Array(projected);
  // Count zero hands a single column-major matrix to C. Both paths reuse
  // the same buffers for every frame, including after a change of mesh.
  return (pitch: number, yaw: number, roll: number, count: number, focal: number) => {
    object.rotation.set(pitch, yaw, roll, "XYZ");
    object.updateMatrixWorld();
    const m = object.matrixWorld;
    if (!count) {
      m.toArray(transform);
      return;
    }
    for (let i = 0; i < count; i++) {
      const j = i * 6;
      v.fromArray(words, j).multiplyScalar(1 / 32767).applyMatrix4(m);
      const w = 1 / (distance - v.z);
      screen[j] = center + focal * w * v.x;
      screen[j + 1] = center - focal * w * v.y;
      screen[j + 2] = w;
      v.fromArray(bytes, i * 12 + 6).multiplyScalar(1 / 127).applyMatrix4(m);
      v.toArray(screen, j + 3);
    }
  };
}

Object.assign(globalThis, { mountThree: mount });
