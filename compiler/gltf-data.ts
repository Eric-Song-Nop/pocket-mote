// Embedded glTF 2.0 data shared by the geometry, skin and animation readers.
export interface Gltf {
  asset: { version: string };
  scene?: number;
  scenes?: { nodes?: number[] }[];
  nodes?: {
    name?: string;
    skin?: number;
    children?: number[];
    mesh?: number;
    matrix?: number[];
    translation?: number[];
    rotation?: number[];
    scale?: number[];
  }[];
  skins?: { joints: number[]; inverseBindMatrices?: number }[];
  animations?: {
    name?: string;
    channels: { sampler: number; target: { node?: number; path: string } }[];
    samplers: { input: number; output: number; interpolation?: string }[];
  }[];
  meshes?: {
    primitives: { attributes: Record<string, number>; indices?: number; material?: number; mode?: number }[];
  }[];
  accessors?: {
    bufferView?: number;
    byteOffset?: number;
    componentType: number;
    normalized?: boolean;
    count: number;
    type: string;
    sparse?: unknown;
  }[];
  bufferViews?: { buffer: number; byteOffset?: number; byteLength: number; byteStride?: number }[];
  materials?: {
    pbrMetallicRoughness?: {
      baseColorFactor?: number[];
      baseColorTexture?: { index: number; texCoord?: number };
    };
  }[];
  textures?: { source?: number }[];
  images?: { bufferView?: number; mimeType?: string; uri?: string }[];
  extensionsRequired?: string[];
}

const COMPONENTS: Record<string, number> = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 };
const SUPPORTED_REQUIRED = new Set(["KHR_materials_unlit", "KHR_texture_transform"]);

export function parseGlb(bytes: Uint8Array): { json: Gltf; bin: Uint8Array } {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (bytes.byteLength < 20 || view.getUint32(0, true) !== 0x46546c67)
    throw new Error("not a glTF binary (.glb) file");
  if (view.getUint32(4, true) !== 2) throw new Error("only glTF 2.0 binaries are supported");
  let json: Gltf | undefined;
  let bin: Uint8Array = new Uint8Array(0);
  for (let at = 12; at + 8 <= bytes.byteLength; ) {
    const length = view.getUint32(at, true);
    const type = view.getUint32(at + 4, true);
    if (at + 8 + length > bytes.byteLength) throw new Error("Truncated GLB chunk");
    const chunk = bytes.subarray(at + 8, at + 8 + length);
    if (type === 0x4e4f534a) json = JSON.parse(new TextDecoder().decode(chunk));
    else if (type === 0x004e4942) bin = chunk;
    at += 8 + length;
  }
  if (!json) throw new Error("glTF binary has no JSON chunk");
  for (const ext of json.extensionsRequired ?? []) {
    if (!SUPPORTED_REQUIRED.has(ext)) {
      throw new Error(`glTF requires extension ${ext}; export the model without mesh or texture compression`);
    }
  }
  return { json, bin };
}

export function readAccessor(gltf: Gltf, bin: Uint8Array, index: number): Float32Array | Uint32Array {
  const accessor = gltf.accessors?.[index];
  if (!accessor) throw new Error(`missing accessor ${index}`);
  if (accessor.sparse) throw new Error("sparse accessors are not supported");
  const components = COMPONENTS[accessor.type];
  if (!components) throw new Error(`unsupported accessor type ${accessor.type}`);
  const isIndex = accessor.type === "SCALAR" && !accessor.normalized && accessor.componentType !== 5126;
  if (!Number.isSafeInteger(accessor.count) || accessor.count < 1)
    throw new Error(`Invalid accessor ${index} count`);
  const allocate = () =>
    isIndex ? new Uint32Array(accessor.count) : new Float32Array(accessor.count * components);
  if (accessor.bufferView === undefined) return allocate(); // implicit zero values
  const bufferView = gltf.bufferViews?.[accessor.bufferView];
  if (!bufferView || bufferView.buffer !== 0)
    throw new Error(`Accessor ${index} requires an embedded buffer view`);
  const size = { 5120: 1, 5121: 1, 5122: 2, 5123: 2, 5125: 4, 5126: 4 }[accessor.componentType];
  if (!size) throw new Error(`unsupported component type ${accessor.componentType}`);
  const stride = bufferView.byteStride ?? size * components;
  const offset = accessor.byteOffset ?? 0;
  const base = (bufferView.byteOffset ?? 0) + offset;
  const bytes = stride * (accessor.count - 1) + components * size;
  if (
    !Number.isSafeInteger(stride) ||
    stride < size * components ||
    !Number.isSafeInteger(base) ||
    offset < 0 ||
    base < offset ||
    offset + bytes > bufferView.byteLength ||
    base + bytes > bin.byteLength
  ) {
    throw new Error(`Accessor ${index} exceeds its buffer view`);
  }
  const out = allocate();
  const view = new DataView(bin.buffer, bin.byteOffset, bin.byteLength);
  for (let i = 0; i < accessor.count; ++i) {
    for (let c = 0; c < components; ++c) {
      const at = base + i * stride + c * size;
      let value: number;
      switch (accessor.componentType) {
        case 5120:
          value = view.getInt8(at);
          if (accessor.normalized) value = Math.max(value / 127, -1);
          break;
        case 5121:
          value = view.getUint8(at);
          if (accessor.normalized) value /= 255;
          break;
        case 5122:
          value = view.getInt16(at, true);
          if (accessor.normalized) value = Math.max(value / 32767, -1);
          break;
        case 5123:
          value = view.getUint16(at, true);
          if (accessor.normalized) value /= 65535;
          break;
        case 5125:
          value = view.getUint32(at, true);
          break;
        default:
          value = view.getFloat32(at, true);
      }
      out[i * components + c] = value;
    }
  }
  return out;
}
