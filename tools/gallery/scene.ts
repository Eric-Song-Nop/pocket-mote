import * as THREE from "three";
import { loadGlb } from "../../compiler/gltf.ts";
import { bindRig } from "./rig.ts";

export type Framing = { yaw: number; zoom: number; pitch: number; lift: number };
export const defaults: Framing = { yaw: 0, zoom: 1, pitch: 8, lift: 1 };
const round = (x: number) => +x.toFixed(3);

// Deterministic spatial/color summaries in exactly the same coordinate frame
// and color space passed to the rig. No object labels or preset skin masks.
function summarize(points: number[][]) {
  const features = points.map((p) => p.map((v, k) => (k < 3 ? v * 125 : v)));
  let centers = Array.from(
    { length: Math.min(16, points.length) },
    (_, i) => features[Math.floor((i * points.length) / 16)]
  );
  let groups: number[][] = [];
  for (let iteration = 0; iteration < 10; iteration++) {
    groups = centers.map(() => []);
    features.forEach((f, i) => {
      let best = Infinity,
        index = 0;
      for (const [j, c] of centers.entries()) {
        let d = 0;
        for (let k = 0; k < 6; k++) d += (f[k] - c[k]) ** 2;
        if (d < best) {
          index = j;
          best = d;
        }
      }
      groups[index].push(i);
    });
    centers = centers.map((c, j) =>
      groups[j].length ? c.map((_, k) => groups[j].reduce((n, i) => n + features[i][k], 0) / groups[j].length) : c
    );
  }
  const bounds = (rows: number[][]) =>
    [0, 1, 2].map((k) => {
      const a = rows.map((row) => row[k]);
      return [round(Math.min(...a)), round(Math.max(...a))];
    });
  return {
    boundsXYZ: bounds(points),
    clusters: groups.flatMap((ids, i) => {
      if (!ids.length) return [];
      const c = centers[i];
      return [
        {
          count: ids.length,
          rgb:
            "#" +
            c
              .slice(3)
              .map((v) => Math.round(v).toString(16).padStart(2, "0"))
              .join(""),
          center: c.slice(0, 3).map((v) => round(v / 125)),
          size: bounds(ids.map((j) => points[j])).map(([a, b]) => round(b - a)),
        },
      ];
    }),
  };
}

export async function galleryScene(path: string, framing: Partial<Framing> = {}, script?: string) {
  const frame = { ...defaults, ...framing };
  if (
    ![frame.yaw, frame.pitch, frame.zoom, frame.lift].every(Number.isFinite) ||
    Math.abs(frame.pitch) > 89 ||
    frame.zoom < 0.2 ||
    frame.zoom > 2 ||
    frame.lift < 0 ||
    frame.lift > 1.5
  )
    throw new Error("Expected finite yaw, pitch ±89 degrees, zoom 0.2–2, lift 0–1.5");
  const { mesh, stats } = await loadGlb(path, { clip: false, size: 1.9, vertices: 2780, triangles: 5000 });
  if (mesh instanceof THREE.SkinnedMesh)
    throw new Error("Expected an unrigged mesh. Preview native skin and clip via examples/glb.ts.");
  const g = mesh.geometry;
  g.rotateY(THREE.MathUtils.degToRad(frame.yaw)).center();
  const colors = g.getAttribute("color"),
    pos = g.getAttribute("position");
  const c = new THREE.Color();
  const points = Array.from({ length: pos.count }, (_, i) => {
    c.fromBufferAttribute(colors, i);
    const peak = Math.max(c.r, c.g, c.b);
    if (peak > 0) c.multiplyScalar(Math.pow(peak, -0.5 * frame.lift));
    colors.setXYZ(i, c.r, c.g, c.b);
    c.convertLinearToSRGB();
    return [
      pos.getX(i),
      pos.getY(i),
      pos.getZ(i),
      ...c.toArray().map((v) => Math.round(Math.max(0, Math.min(1, v)) * 255)),
    ];
  });
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x141820);
  const camera = new THREE.PerspectiveCamera(34, 1, 0.5, 12);
  const tilt = THREE.MathUtils.degToRad(frame.pitch);
  camera.position.set(0, 4.1 * Math.sin(tilt), 4.1 * Math.cos(tilt));
  camera.lookAt(0, 0, 0);
  camera.zoom = frame.zoom;
  camera.updateProjectionMatrix();
  const key = new THREE.DirectionalLight(0xfff3e5, 2.3);
  key.position.set(-3, 5, 4);
  scene.add(camera, key, new THREE.AmbientLight(0xfffaff, 1.05));
  const rig = script == null ? null : await bindRig(mesh, script, points);
  scene.add(rig?.mesh ?? mesh);
  if (rig) scene.animations.push(rig.clip);
  return { scene, frame, stats, geometry: summarize(points), bones: rig?.bones, reduced: rig?.reduced };
}
