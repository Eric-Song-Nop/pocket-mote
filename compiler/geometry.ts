import * as THREE from "three";
import type { bindMesh } from "./animations.ts";
import { fixed } from "./format.ts";

function influences(part: ReturnType<typeof bindMesh>, i: number) {
  if (!(part.mesh as THREE.SkinnedMesh).isSkinnedMesh) return [part.slots[0], 0, 0];
  const { skinIndex, skinWeight } = part.mesh.geometry.attributes;
  if (!skinIndex || !skinWeight || skinWeight.itemSize !== 4 || skinIndex.itemSize !== 4) {
    throw new Error("SkinnedMesh requires skinIndex and skinWeight with four components");
  }
  const weights = new Map<number, number>();
  let total = 0;
  for (let j = 0; j < 4; ++j) {
    const weight = skinWeight.getComponent(i, j);
    if (weight === 0) continue;
    const slot = part.slots[skinIndex.getComponent(i, j)];
    if (slot === undefined || !Number.isFinite(weight) || weight < 0)
      throw new Error("Invalid bone weight or index");
    weights.set(slot, (weights.get(slot) ?? 0) + weight);
    total += weight;
  }
  if (weights.size > 2 || Math.abs(total - 1) > 0.001) {
    throw new Error("Expected at most two bone influences with weights summing to one");
  }
  const [[a], [b, blend] = [0, 0]] = weights;
  return [a, b, Math.round((255 * blend) / total)];
}

export function appendGeometry(part: ReturnType<typeof bindMesh>, vertices: string[], cells: number[][]) {
  const { mesh, base } = part;
  const geometry = mesh.geometry;
  if (Object.keys(geometry.morphAttributes).length) throw new Error("Morph targets are unsupported");
  const { position, color } = geometry.attributes;
  if (!position || position.itemSize !== 3) throw new Error("Expected vec3 positions");
  let normals = geometry.attributes.normal;
  if (!normals) {
    const copy = geometry.clone();
    copy.computeVertexNormals();
    normals = copy.attributes.normal;
  }
  const index = geometry.getIndex();
  const length = index ? index.count : position.count;
  const { start, count } = geometry.drawRange;
  const groups = Array.isArray(mesh.material)
    ? geometry.groups
    : [{ start: 0, count: length, materialIndex: 0 }];
  const normalMatrix = new THREE.Matrix3().getNormalMatrix(base);
  const cache = new Map<string, number>();
  for (const group of groups) {
    const material = Array.isArray(mesh.material) ? mesh.material[group.materialIndex ?? 0] : mesh.material;
    if (!material) throw new Error("Missing geometry group material");
    if (!material.visible) continue;
    const mat = material as THREE.MeshBasicMaterial | THREE.MeshLambertMaterial | THREE.MeshStandardMaterial;
    const basic = mat.type === "MeshBasicMaterial";
    if (!basic && mat.type !== "MeshLambertMaterial" && mat.type !== "MeshStandardMaterial") {
      throw new Error("Unsupported material: " + mat.type);
    }
    if (
      mat.transparent ||
      mat.opacity !== 1 ||
      mat.wireframe ||
      mat.alphaTest ||
      !mat.depthTest ||
      !mat.depthWrite ||
      Object.values(mat).some((value) => value?.isTexture)
    ) {
      throw new Error("Only opaque, untextured, solid materials with depth testing are supported");
    }
    if (mat.vertexColors && (!color || color.itemSize !== 3)) throw new Error("Expected RGB vertex colors");
    const vertex = (offset: number) => {
      const i = index ? index.getX(offset) : offset;
      if (!Number.isInteger(i) || i < 0 || i >= position.count) throw new Error("Invalid triangle index");
      const id = mat.uuid + "/" + i;
      const cached = cache.get(id);
      if (cached !== undefined) return cached;
      const p = new THREE.Vector3().fromBufferAttribute(position, i).applyMatrix4(base);
      const n = new THREE.Vector3().fromBufferAttribute(normals, i).applyNormalMatrix(normalMatrix);
      const tint = mat.color.clone();
      if (mat.vertexColors) tint.multiply(new THREE.Color().fromBufferAttribute(color, i));
      const rgb = tint.getHex(THREE.SRGBColorSpace);
      const channels = [rgb >> 16, (rgb >> 8) & 255, rgb & 255];
      const skin = influences(part, i);
      cache.set(id, vertices.length);
      vertices.push(
        "{{{" +
          fixed(p.toArray(), 4096) +
          "},{" +
          fixed(n.toArray(), 127) +
          "},{" +
          channels +
          "}}," +
          skin +
          "," +
          Number(basic) +
          "}",
      );
      return vertices.length - 1;
    };

    // A cell decodes to (a,b,d) and (b,c,d). Join adjacent matching triangles
    // without changing their winding. A repeated index suppresses triangle two.
    const first = Math.max(start, group.start),
      end = Math.min(length, start + count, group.start + group.count);
    if (end <= first) continue;
    if (first % 3 || end % 3) throw new Error("Draw ranges must contain complete triangles");
    for (let k = first; k < end; k += 3) {
      const a = vertex(k),
        b = vertex(k + 1),
        d = vertex(k + 2);
      let c = d;
      if (
        index &&
        k + 5 < end &&
        index.getX(k + 3) === index.getX(k + 1) &&
        index.getX(k + 5) === index.getX(k + 2)
      ) {
        c = vertex(k + 4);
        k += 3;
      }
      if (mat.side !== THREE.BackSide) cells.push([a, b, c, d]);
      if (mat.side !== THREE.FrontSide) cells.push([a, d, c, b]);
    }
  }
}
