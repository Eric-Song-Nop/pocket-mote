export function fixed(values: number[], scale: number) {
  const result = values.map((v) => Math.round(v * scale));
  const limit = scale === 127 ? 127 : 32767;
  if (result.some((v) => !Number.isFinite(v) || Math.abs(v) > limit))
    throw new Error("Out of range skin data");
  return result;
}

// This is the flash layout shared by standard Three.js scenes and the board benchmarks.
export function emitActor(
  name: string,
  vertices: string[],
  faces: number[][],
  pivots: string[],
  frames: string[],
  seconds: number,
  backdrop: number[],
  view = "0",
) {
  const keys = frames.length / pivots.length;
  checkCapacity(vertices.length, faces.length, pivots.length);
  const bytes = vertices.length * 16 + faces.length * 8 + pivots.length * 8 + frames.length * 14;
  console.log(
    `Mote: ${name} ${vertices.length} vertices, ${faces.length} cells, ${pivots.length} transforms, ${bytes} bytes + ${backdrop.length * 2} backdrop`,
  );
  return `
_Static_assert(${vertices.length} <= MAX_POINTS && ${faces.length} <= MAX_CELLS && ${pivots.length} <= MAX_BONES, "scene capacity");
static const skinned_vertex ${name}_points[] = {
${vertices.join(",\n")}};
static const mesh_quad ${name}_cells[] = {
${faces.map((q) => `{{${q}}}`).join(",\n")}};
static const joint ${name}_joints[] = {
${pivots.join(",\n")}};
static const keyframe ${name}_keys[] = {
${frames.join(",\n")}};
static const uint16_t ${name}_sky[] = {
${backdrop.join(",").replace(/(.{100}[^,]*,)/g, "$1\n")}};
static const actor ${name} = {"${name}", ${name}_points, ${name}_cells, ${name}_joints, ${name}_keys, ${name}_sky,
    ${vertices.length}, ${faces.length}, ${pivots.length}, ${keys}, ${seconds}, ${view}};
`;
}

export function checkCapacity(points: number, cells: number, slots: number) {
  if (!points || !cells) throw new Error("Scene contains no visible triangles");
  if (points > 2816 || cells > 3072 || slots > 32) {
    throw new Error(
      "Scene exceeds capacity: " +
        points +
        "/2816 vertices, " +
        cells +
        "/3072 cells, " +
        slots +
        "/32 transforms",
    );
  }
}
