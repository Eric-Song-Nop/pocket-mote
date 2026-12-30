// Native animation / bounce / turntable viewer for a .glb model (for example a Meshy export),
// converted by compiler/gltf.ts into vertex colors within Mote's budget.
//
//   MOTE_GLB=path/to/model.glb bun run preview examples/glb.ts --gif
//
// Native playback is automatic. MOTE_GLB_CLIP selects a name or zero-based
// index. Static models without a rig keep the original procedural bounce.
import * as THREE from "three";
import { loadGlb } from "../compiler/gltf.ts";

const path = process.env.MOTE_GLB;
if (!path) throw new Error("Set MOTE_GLB to the .glb file to convert");

const mode = process.env.MOTE_GLB_ANIM ?? "auto";
if (!["auto", "native", "static", "turntable", "bounce"].includes(mode))
  throw new Error("Expected MOTE_GLB_ANIM=auto, native, static, turntable or bounce");
const selection = process.env.MOTE_GLB_CLIP;
const native = mode === "auto" || mode === "native";
if (!native && selection !== undefined) throw new Error("MOTE_GLB_CLIP needs auto or native playback");
const { mesh, stats, clip } = await loadGlb(path, {
  clip: !native ? false : selection && /^\d+$/.test(selection) ? Number(selection) : selection,
  jointBudget: process.env.MOTE_GLB_JOINTS ? Number(process.env.MOTE_GLB_JOINTS) : undefined,
  size: 1.85,
  triangles: Number(process.env.MOTE_GLB_TRIANGLES ?? 5400),
  vertices: Number(process.env.MOTE_GLB_VERTICES ?? 2680),
  colorWeight: Number(process.env.MOTE_GLB_COLOR_WEIGHT ?? 4.0),
});
if (mode === "native" && !clip) throw new Error("MOTE_GLB_ANIM=native requires an animation clip in the GLB");
console.error(
  `glb: ${stats.sourceTriangles} -> ${stats.triangles} triangles (${stats.cells} cells), ` +
    `${stats.sourceVertices} (${stats.weldedVertices} welded) -> ${stats.vertices} vertices, ` +
    `${stats.textured ? "texture baked to vertex colors" : "no texture"}` +
    (stats.joints ? `, ${stats.joints} joints, ${stats.reducedWeights} vertices reduced to two influences` : "") +
    (stats.foldedJoints ? `, folded ${stats.foldedJoints} joints onto ancestors` : "") +
    (clip ? `, playing "${clip.name}" (${clip.duration.toFixed(3)}s) from ${JSON.stringify(stats.clips)}` : ""),
);

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x141820);
const box = new THREE.Box3().setFromObject(mesh);
const height = box.max.y;
const bouncy = mode === "bounce" || (mode === "auto" && !(mesh instanceof THREE.SkinnedMesh));

const camera = new THREE.PerspectiveCamera(34, 1, 1, 12);
camera.position.set(0, height * 0.65 + (bouncy ? 0.48 : 0.38), bouncy ? 4.65 : 4.25);
camera.lookAt(0, height * (bouncy ? 0.52 : 0.46), 0);
const sun = new THREE.DirectionalLight(0xfff1dc, 3.2);
sun.position.set(-3, 5, 3);
scene.add(camera, sun, new THREE.AmbientLight(0xfff0e0, 1));

if (!bouncy && mode !== "turntable") {
  scene.add(mesh);
  if (clip) scene.animations.push(clip);
} else if (mode === "turntable") {
  const turntable = new THREE.Group();
  turntable.name = "turntable";
  turntable.add(mesh);
  scene.add(turntable);
  scene.animations.push(
    new THREE.AnimationClip("turntable", 8, [
      new THREE.NumberKeyframeTrack("turntable.rotation[y]", [0, 8], [0, Math.PI * 2]),
    ]),
  );
} else {
  // Build a 4-bone elastic vertical spine (base -> mid -> cap -> crown) with
  // 2-bone smooth skinning along normalized height h in [0, 1].
  const cuts = [0, 0.34, 0.66, 1.0];
  const bones = ["base", "mid", "cap", "crown"].map((name) => {
    const b = new THREE.Bone();
    b.name = name;
    return b;
  });
  bones[0]!.position.set(0, 0, 0);
  for (let i = 1; i < bones.length; ++i) {
    bones[i]!.position.set(0, (cuts[i]! - cuts[i - 1]!) * height, 0);
    bones[i - 1]!.add(bones[i]!);
  }

  const geometry = mesh.geometry;
  const pos = geometry.attributes.position!;
  const skinIndices = new Uint16Array(pos.count * 4);
  const skinWeights = new Float32Array(pos.count * 4);
  const smooth = (t: number) => t * t * (3 - 2 * t);

  for (let i = 0; i < pos.count; ++i) {
    const h = Math.max(0, Math.min(1, pos.getY(i) / Math.max(height, 1e-4)));
    let seg = 0;
    if (h >= cuts[2]!) seg = 2;
    else if (h >= cuts[1]!) seg = 1;
    const t = smooth((h - cuts[seg]!) / (cuts[seg + 1]! - cuts[seg]!));
    skinIndices[i * 4] = seg;
    skinIndices[i * 4 + 1] = seg + 1;
    skinWeights[i * 4] = 1 - t;
    skinWeights[i * 4 + 1] = t;
  }
  geometry.setAttribute("skinIndex", new THREE.Uint16BufferAttribute(skinIndices, 4));
  geometry.setAttribute("skinWeight", new THREE.Float32BufferAttribute(skinWeights, 4));

  const skinned = new THREE.SkinnedMesh(geometry, mesh.material);
  skinned.name = "mascot";
  skinned.add(bones[0]!);
  scene.add(skinned);
  scene.updateMatrixWorld(true);
  skinned.bind(new THREE.Skeleton(bones));

  // Periodic smooth 2-hop bouncy loop (left hop + right hop, 2.4 s, 48 keys).
  // Pure bone translations + rotations create genuine squash, stretch, hop and
  // lagged jelly follow-through within Mote's rigid-bone ABI.
  const duration = 2.4;
  const steps = 48;
  const times = Array.from({ length: steps + 1 }, (_, i) => (i * duration) / steps);

  // Evaluate a single hop phase u in [0, 1) with smooth C1 squash/hop/rebound.
  function hopCurve(u: number) {
    // 0.00..0.18: anticipation squash
    // 0.18..0.54: airborne jump arc
    // 0.54..0.72: landing squash
    // 0.72..1.00: elastic rebound + settle
    let jump = 0;
    if (u > 0.18 && u < 0.54) {
      const a = (u - 0.18) / 0.36;
      jump = Math.sin(Math.PI * a) ** 1.15;
    }

    // Vertical squash (< 0) / stretch (> 0) for the body.
    let squash = 0;
    if (u < 0.18) {
      squash = -0.95 * Math.sin((Math.PI * u) / 0.18);
    } else if (u < 0.32) {
      squash = 0.72 * Math.sin((Math.PI * (u - 0.18)) / 0.14);
    } else if (u < 0.54) {
      squash = 0.18 * Math.sin((Math.PI * (u - 0.32)) / 0.22);
    } else if (u < 0.74) {
      squash = -1.15 * Math.sin((Math.PI * (u - 0.54)) / 0.20);
    } else {
      const r = (u - 0.74) / 0.26;
      squash = 0.52 * Math.sin(Math.PI * r) * (1 - 0.35 * r) - 0.12 * Math.sin(Math.PI * 2 * r) * (1 - r);
    }

    return { jump, squash };
  }

  const basePos: number[] = [];
  const baseQuat: number[] = [];
  const midPos: number[] = [];
  const midQuat: number[] = [];
  const capPos: number[] = [];
  const capQuat: number[] = [];
  const crownPos: number[] = [];
  const crownQuat: number[] = [];

  const q = new THREE.Quaternion();
  const e = new THREE.Euler(0, 0, 0, "YXZ");

  for (let i = 0; i <= steps; ++i) {
    const p = (i % steps) / steps; // 0..1 across 2 hops
    const dir = p < 0.5 ? 1 : -1;
    const u = (p * 2) % 1;
    // Phase-lagged curves for juicy jelly secondary motion in cap & crown.
    const uLag1 = ((p - 0.032 + 1) * 2) % 1;
    const uLag2 = ((p - 0.064 + 1) * 2) % 1;
    const dirLag1 = (p - 0.032 + 1) % 1 < 0.5 ? 1 : -1;
    const dirLag2 = (p - 0.064 + 1) % 1 < 0.5 ? 1 : -1;

    const c0 = hopCurve(u);
    const c1 = hopCurve(uLag1);
    const c2 = hopCurve(uLag2);
    const tau = Math.PI * 2;

    // Base: gentle cute hop, light side sway, keeping eyes facing viewer.
    const bx = 0.055 * Math.sin(tau * p);
    const by = 0.14 * height * c0.jump;
    const bz = 0.025 * Math.sin(tau * 2 * p);
    basePos.push(bx, by, bz);
    e.set(
      0.04 * Math.sin(tau * 2 * p),
      0.24 * Math.sin(tau * p),
      -dir * (0.06 * c0.jump - 0.035 * c0.squash),
    );
    q.setFromEuler(e);
    baseQuat.push(q.x, q.y, q.z, q.w);

    // Mid (stem & eyes): plush squash on crouch/impact, light stretch on takeoff.
    const midRest = bones[1]!.position.y;
    midPos.push(0, midRest + 0.065 * height * c0.squash, 0);
    e.set(
      -0.055 * c0.squash,
      0.045 * Math.sin(tau * p + 0.5),
      dir * 0.055 * c0.squash,
    );
    q.setFromEuler(e);
    midQuat.push(q.x, q.y, q.z, q.w);

    // Cap (layered mushroom hat): lagged vertical squish + soft jelly wobble.
    const capRest = bones[2]!.position.y;
    const jiggle = Math.sin(tau * 4 * p) * (0.035 + 0.04 * Math.max(0, -c1.squash));
    capPos.push(0, capRest + 0.085 * height * c1.squash, 0);
    e.set(
      -0.09 * c1.squash + 0.03 * Math.cos(tau * 2 * p),
      0.06 * Math.sin(tau * p - 0.6),
      -dirLag1 * 0.10 * c1.squash + jiggle,
    );
    q.setFromEuler(e);
    capQuat.push(q.x, q.y, q.z, q.w);

    // Crown (top cap layer): gentle delayed jelly overshoot.
    const crownRest = bones[3]!.position.y;
    crownPos.push(0, crownRest + 0.05 * height * c2.squash, 0);
    e.set(
      -0.065 * c2.squash,
      0,
      -dirLag2 * 0.08 * c2.squash - jiggle * 0.7,
    );
    q.setFromEuler(e);
    crownQuat.push(q.x, q.y, q.z, q.w);
  }

  scene.animations.push(
    new THREE.AnimationClip("bounce", duration, [
      new THREE.VectorKeyframeTrack("base.position", times, basePos),
      new THREE.QuaternionKeyframeTrack("base.quaternion", times, baseQuat),
      new THREE.VectorKeyframeTrack("mid.position", times, midPos),
      new THREE.QuaternionKeyframeTrack("mid.quaternion", times, midQuat),
      new THREE.VectorKeyframeTrack("cap.position", times, capPos),
      new THREE.QuaternionKeyframeTrack("cap.quaternion", times, capQuat),
      new THREE.VectorKeyframeTrack("crown.position", times, crownPos),
      new THREE.QuaternionKeyframeTrack("crown.quaternion", times, crownQuat),
    ]),
  );
}

export default scene;
export { camera };
