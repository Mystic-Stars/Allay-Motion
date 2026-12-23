// 光影包自带的贴图：shaders.properties 里的 texture.<阶段>.<采样器>、customTexture.<采样器>、texture.noise。
// PNG 之外还有按格式直接存放的原始数据（1D、2D、3D），写法是“路径 目标 内部格式 宽 [高 [深]] 像素格式 像素类型”。
import type { ShaderPackData } from '@allay/template-sdk';
import type { Device, Image } from './device';
import type { Pack } from './programs';

export interface RawTexture {
  target: number;
  /** colortex 格式名，交给 Device 换算 */
  internal: string;
  width: number;
  height: number;
  depth: number;
  format: number;
  type: number;
  data: Uint8Array;
}
export interface TextureSource {
  /** RGBA 字节也可以，独立进程里没有 ImageBitmap */
  pixels: ImageBitmap | { width: number; height: number; data: Uint8Array } | RawTexture;
  /** 双线性过滤 */
  blur: boolean;
  /** 不重复 */
  clamp: boolean;
}
export type TextureSources = Map<string, TextureSource | 'lightmap'>;

export const TARGETS: Record<string, number> = { TEXTURE_1D: 0x0de0, TEXTURE_2D: 0x0de1, TEXTURE_3D: 0x806f, TEXTURE_RECTANGLE: 0x84f5 };
/** 像素格式 → [四通道内的通道数, 传给 GL 的格式]，三通道的一律补成四通道 */
const FORMATS: Record<string, [number, number]> = {
  RED: [1, 0x1903], RG: [2, 0x8227], RGB: [3, 0x1908], BGR: [3, 0x1908], RGBA: [4, 0x1908], BGRA: [4, 0x1908],
  RED_INTEGER: [1, 0x8d94], RG_INTEGER: [2, 0x8228], RGB_INTEGER: [3, 0x8d99], BGR_INTEGER: [3, 0x8d99], RGBA_INTEGER: [4, 0x8d99], BGRA_INTEGER: [4, 0x8d99],
};
/** 像素类型 → [GL 值, 字节数, 不透明的 1] */
const TYPES: Record<string, [number, number, number[]]> = {
  BYTE: [0x1400, 1, [127]], UNSIGNED_BYTE: [0x1401, 1, [255]], SHORT: [0x1402, 2, [255, 127]], UNSIGNED_SHORT: [0x1403, 2, [255, 255]],
  INT: [0x1404, 4, [255, 255, 255, 127]], UNSIGNED_INT: [0x1405, 4, [255, 255, 255, 255]], FLOAT: [0x1406, 4, [0, 0, 128, 63]], HALF_FLOAT: [0x140b, 2, [0, 60]],
};
const MAX_TEXELS = 64 * 1024 * 1024;
const PNG = [137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 13, 73, 72, 68, 82];

function raw(key: string, parts: string[], bytes: Uint8Array): RawTexture {
  const [, targetName, internal, ...rest] = parts as [string, string, string, ...string[]];
  const target = TARGETS[targetName.toUpperCase()];
  const [format, type] = rest.splice(-2).map((v) => v.toUpperCase()) as [string, string];
  const [width = 0, height = 1, depth = 1] = rest.map(Number);
  const pixel = FORMATS[format], unit = TYPES[type];
  if (!target || !pixel || !unit || ![width, height, depth].every((n) => Number.isInteger(n) && n > 0 && n <= 8192) || width * height * depth > MAX_TEXELS) throw new Error(`Invalid custom texture ${key}`);
  const [channels, code] = pixel;
  const texels = width * height * depth;
  if (bytes.length < texels * channels * unit[1]) throw new Error(`Custom texture ${key} is too short`);
  let data = new Uint8Array(texels * channels * unit[1]);
  data.set(bytes.subarray(0, data.length));
  const swap = format.startsWith('BGR');
  if (channels === 3 || swap) {
    const size = unit[1], wide = new Uint8Array(texels * 4 * size);
    for (let i = 0; i < texels; i++) for (let c = 0; c < 4; c++) {
      const from = swap && c < 3 ? 2 - c : c;
      for (let b = 0; b < size; b++) wide[(i * 4 + c) * size + b] = from < channels ? data[(i * channels + from) * size + b]! : unit[2][b]!;
    }
    data = wide;
  }
  return { target, internal, width, height, depth, format: code, type: unit[0], data };
}

/**
 * 包指名要的游戏贴图（`minecraft:textures/…`）。云是自己生成的格子云，256 × 256，和原版一样白色有云、透明没云；
 * 方块图集没有对应物（引擎每个材质一张贴图），给白色，包拿它给体素光上色时等于不上色；别的按缺失贴图的紫黑格。
 */
export function gameTexture(path: string): { width: number; height: number; data: Uint8Array } {
  if (path === 'minecraft:textures/environment/clouds.png') return { width: CLOUDS, height: CLOUDS, data: clouds() };
  if (/^minecraft:textures\/atlas\//.test(path)) return { width: 1, height: 1, data: Uint8Array.of(255, 255, 255, 255) };
  return { width: 2, height: 2, data: Uint8Array.of(0, 0, 0, 255, 248, 0, 248, 255, 248, 0, 248, 255, 0, 0, 0, 255) };
}

const CLOUDS = 256;
function clouds(): Uint8Array {
  const lattice = (x: number, y: number, seed: number) => {
    let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(seed, 1274126177);
    h = Math.imul(h ^ (h >>> 13), 1103515245);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  };
  // 首尾相接的值噪声
  const noise = (x: number, y: number, cell: number) => {
    const n = CLOUDS / cell, ix = Math.floor(x / cell), iy = Math.floor(y / cell);
    const ease = (t: number) => t * t * (3 - 2 * t), u = ease(x / cell - ix), v = ease(y / cell - iy);
    const at = (dx: number, dy: number) => lattice((ix + dx) % n, (iy + dy) % n, cell);
    return (at(0, 0) * (1 - u) + at(1, 0) * u) * (1 - v) + (at(0, 1) * (1 - u) + at(1, 1) * u) * v;
  };
  const data = new Uint8Array(CLOUDS * CLOUDS * 4);
  for (let y = 0; y < CLOUDS; y++) for (let x = 0; x < CLOUDS; x++) {
    const value = noise(x, y, 32) * 0.45 + noise(x, y, 16) * 0.3 + noise(x, y, 8) * 0.25;
    if (value > 0.54) data.fill(255, (y * CLOUDS + x) * 4, (y * CLOUDS + x) * 4 + 4);
  }
  return data;
}

function filtering(data: ShaderPackData, path: string, fallback: boolean) {
  const out = { blur: fallback, clamp: fallback };
  const text = data.files[`${path}.mcmeta`];
  if (!text) return out;
  try {
    const { texture } = JSON.parse(text) as { texture?: { blur?: unknown; clamp?: unknown } };
    if (typeof texture?.blur === 'boolean') out.blur = texture.blur;
    if (typeof texture?.clamp === 'boolean') out.clamp = texture.clamp;
  } catch { /* 写坏的 mcmeta 按没有处理 */ }
  return out;
}

export function closeTextures(images: TextureSources) {
  for (const image of images.values()) if (image !== 'lightmap' && 'close' in image.pixels) image.pixels.close();
  images.clear();
}

export async function decodeTextures(pack: Pack, data: ShaderPackData): Promise<TextureSources> {
  const images: TextureSources = new Map();
  let texels = 0;
  const sources = [...pack.programs.values()].flatMap((p) => [p.vertex, p.fragment, p.geometry, p.tessControl, p.tessEval, ...(p.compute ?? []).map((c) => c.source)]).join('\n');
  const spend = (count: number) => { texels += count; if (texels > MAX_TEXELS) throw new Error('Shader texture pixel budget exceeded'); };
  try {
    for (const [name, value] of Object.entries(pack.config.properties)) {
      if (!/^(?:texture|customTexture)\./.test(name)) continue;
      // texture.composite.colortex3.0 这样的写法，后面的编号没有意义
      const key = name.split('.').slice(0, 3).join('.');
      // 声明了但没有程序用到的不解码
      if (key.startsWith('customTexture.') && !sources.includes(key.slice(14))) continue;
      const parts = value.trim().split(/\s+/);
      const path = parts[0]!.replace(/^\//, '');
      if (/^minecraft:dynamic\/light_?map_1$/.test(path)) { images.set(key, 'lightmap'); continue; }
      if (/^[a-z0-9_.-]+:/.test(path)) {
        const pixels = gameTexture(path);
        images.set(key, { pixels, blur: false, clamp: false });
        spend(pixels.width * pixels.height);
        continue;
      }
      const bytes = data.textures[path];
      if (!bytes) throw new Error(`Missing custom texture ${key} (${path})`);
      if (parts.length > 1) {
        const pixels = raw(key, parts, bytes);
        spend(pixels.width * pixels.height * pixels.depth);
        images.set(key, { pixels, ...filtering(data, path, true) });
        continue;
      }
      if (bytes.length < 24 || !PNG.every((v, i) => bytes[i] === v)) throw new Error(`Unsupported custom texture ${key} (${path})`);
      const header = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
      const width = header.getUint32(16), height = header.getUint32(20);
      if (!width || !height || width > 8192 || height > 8192) throw new Error('Shader texture pixel budget exceeded');
      spend(width * height);
      const pixels = await createImageBitmap(new Blob([new Uint8Array(bytes)], { type: 'image/png' }), { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
      images.set(key, { pixels, ...filtering(data, path, key === 'texture.noise'), ...(key === 'texture.noise' && { blur: true, clamp: false }) });
      if (pixels.width !== width || pixels.height !== height) throw new Error('Invalid PNG dimensions');
    }
    return images;
  } catch (error) { closeTextures(images); throw error; }
}

export function uploadTexture(dev: Device, { pixels, blur, clamp }: TextureSource): Image {
  const { gl } = dev;
  let image: Image;
  if ('internal' in pixels) {
    const { target, width, height, depth, format, type } = pixels;
    // 下面按整个缓冲建视图，先保证它正好装着这张图
    const data = pixels.data.byteLength === pixels.data.buffer.byteLength ? pixels.data : pixels.data.slice();
    image = dev.volume(target, width, height, depth, pixels.internal);
    const view = type === 0x1406 ? new Float32Array(data.buffer) : type === 0x140b || type === 0x1403 ? new Uint16Array(data.buffer) : type === 0x1402 ? new Int16Array(data.buffer)
      : type === 0x1404 ? new Int32Array(data.buffer) : type === 0x1405 ? new Uint32Array(data.buffer) : type === 0x1400 ? new Int8Array(data.buffer) : data;
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    dev.upload(image, format, type, view);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
  } else {
    image = dev.image(pixels.width, pixels.height, 'RGBA8', false, true);
    if ('data' in pixels) gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, pixels.width, pixels.height, gl.RGBA, gl.UNSIGNED_BYTE, pixels.data);
    else gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
  }
  const target = image.target ?? gl.TEXTURE_2D;
  const filter = blur && !image.integer ? gl.LINEAR : gl.NEAREST, wrap = clamp || target === TARGETS.TEXTURE_RECTANGLE ? gl.CLAMP_TO_EDGE : gl.REPEAT;
  gl.texParameteri(target, gl.TEXTURE_MIN_FILTER, filter);
  gl.texParameteri(target, gl.TEXTURE_MAG_FILTER, filter);
  for (const name of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T, gl.TEXTURE_WRAP_R]) gl.texParameteri(target, name, wrap);
  return image;
}
