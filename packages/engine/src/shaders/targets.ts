import type { ShaderPackData } from '@allay/template-sdk';
import * as THREE from 'three';
import type { Device, Image } from './device';
import type { Pack, Program } from './programs';

export async function decodeTextures(pack: Pack, data: ShaderPackData) {
  const images = new Map<string, ImageBitmap>();
  let pixels = 0;
  try {
    for (const [key, value] of Object.entries(pack.config.properties)) {
      if (!key.startsWith('texture.')) continue;
      const path = value.replace(/^\//, '');
      const bytes = data.textures[path];
      if (!bytes || bytes.length < 24 || !path.endsWith('.png') || ![137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 13, 73, 72, 68, 82].every((v, i) => bytes[i] === v)) throw new Error(`Unsupported custom texture ${key} (${path})`);
      const header = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
      const width = header.getUint32(16), height = header.getUint32(20);
      pixels += width * height;
      if (!width || !height || width > 4096 || height > 4096 || pixels > 32 * 1024 * 1024) throw new Error('Shader texture pixel budget exceeded');
      const bitmap = await createImageBitmap(new Blob([new Uint8Array(bytes)], { type: 'image/png' }), { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
      images.set(key, bitmap);
      if (bitmap.width !== width || bitmap.height !== height) throw new Error('Invalid PNG dimensions');
    }
    return images;
  } catch (e) { for (const image of images.values()) image.close(); throw e; }
}

export function bufferSize(spec: string | undefined, w: number, h: number) {
  if (!spec) return [w, h] as const;
  const [x, y] = spec.split(/\s+/);
  const size = (s: string, n: number) => Math.round(Number(s) * (s.includes('.') ? n : 1));
  return [size(x!, w), size(y!, h)] as const;
}
const aliases = ['gcolor', 'gdepth', 'gnormal', 'composite', 'gaux1', 'gaux2', 'gaux3', 'gaux4'];
export const targetNames = (n: number) => [`colortex${n}`, aliases[n] ?? `colortex${n}`];
export function colorIndex(name: string) {
  return /^colortex(?:1[0-5]|\d)$/.test(name) ? Number(name.slice(8)) : aliases.indexOf(name);
}
export function outputs(pass: Program) { return pass.targets.length ? pass.targets : [0]; }

/** 一个子帧内读写分离。下一子帧重置全部槽位和交换方向，包含 Clear=false 的历史目标。 */
export class Targets {
  readonly coverage: Image;
  readonly result: Image;
  readonly depth: Image[];
  readonly shadow: Image[];
  private readonly shadowColors = new Map<number, Image[]>();
  private readonly shadowFlipped = new Set<number>();
  readonly white: Image;
  readonly black: Image;
  readonly normal: Image;
  readonly noise: Image;
  readonly lightmap: Image;
  readonly custom = new Map<string, Image>();
  private material = new WeakMap<THREE.Texture, { image: Image; version: number }>();
  private readonly colors = new Map<number, Image[]>();
  private readonly flipped = new Set<number>();
  private foreground?: Image;
  constructor(private readonly dev: Device, readonly pack: Pack, readonly width: number, readonly height: number, images: Map<string, ImageBitmap>) {
    const { gl } = dev;
    const constants = pack.constants;
    this.coverage = dev.image(width, height, 'RGBA16F');
    this.result = dev.image(width, height, 'RGBA16F');
    const sources = [...pack.programs.values()].map((p) => p.fragment + p.vertex).join('\n');
    this.depth = [dev.image(width, height, 'DEPTH')];
    // 几何程序采样 depthtex0 时正在写它，要给一份副本，否则形成反馈环
    const inGeometry = [...pack.programs.values()].some((p) => p.name.startsWith('gbuffers_') && /\bdepthtex0\b/.test(p.fragment + p.vertex));
    if (inGeometry || /\bdepthtex[12]\b/.test(sources)) this.depth.push(dev.image(width, height, 'DEPTH'));
    if (/\bdepthtex2\b/.test(sources)) this.depth.push(dev.image(width, height, 'DEPTH'));
    const shadowSize = pack.programs.has('shadow') ? Number(constants.shadowMapResolution ?? 1024) : 1;
    this.shadow = [dev.image(shadowSize, shadowSize, 'DEPTH')];
    if (/\b(?:shadowtex1(?:HW)?|watershadow)\b/.test(sources)) this.shadow.push(dev.image(shadowSize, shadowSize, 'DEPTH'));
    const shadowPost = new Set(pack.shadowcomp.flatMap(outputs));
    const shadowTargets = new Set([0, ...shadowPost, ...(pack.programs.get('shadow')?.targets ?? [])]);
    if (/\bshadowcolor1\b/.test(sources)) shadowTargets.add(1);
    for (const i of shadowTargets) {
      if (i > 1) throw new Error(`Unsupported shadowcolor${i}`);
      const makeShadow = () => dev.image(shadowSize, shadowSize, constants[`shadowcolor${i}Format`]);
      this.shadowColors.set(i, shadowPost.has(i) ? [makeShadow(), makeShadow()] : [makeShadow()]);
    }
    const targets = new Set([0]);
    const doubled = new Set<number>();
    for (const pass of pack.programs.values()) {
      if (pass.name === 'final' || pass.name.startsWith('shadow')) continue;
      for (const i of outputs(pass)) { targets.add(i); if (pass.fullscreen) doubled.add(i); }
    }
    for (const i of targets) {
      const names = targetNames(i);
      const [w, h] = bufferSize(pack.config.properties[`size.buffer.colortex${i}`], width, height);
      const format = constants[`${names[0]}Format`] ?? constants[`${names[1]}Format`] ?? 'RGBA8';
      const mip = names.some((name) => constants[`${name}MipmapEnabled`] === 'true' || pack.config.properties[`mipmap.${name}`] === 'true');
      const pair = [dev.image(w, h, format, mip)];
      if (doubled.has(i)) pair.push(dev.image(w, h, format, mip));
      this.colors.set(i, pair);
    }
    const make = (n: number, data: Uint8Array) => {
      const image = dev.image(n, n, 'RGBA8', false, true);
      gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, n, n, gl.RGBA, gl.UNSIGNED_BYTE, data);
      return image;
    };
    this.white = make(1, Uint8Array.of(255, 255, 255, 255));
    this.black = make(1, Uint8Array.of(0, 0, 0, 0));
    this.normal = make(1, Uint8Array.of(128, 128, 255, 255));
    const n = Number(constants.noiseTextureResolution ?? 256);
    if (!Number.isInteger(n) || n < 1 || n > 2048) throw new Error('Invalid noiseTextureResolution');
    const noise = new Uint8Array(n * n * 4);
    let seed = 1;
    for (let i = 0; i < noise.length; i++) { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; noise[i] = seed >>> 24; }
    this.noise = make(n, noise);
    this.lightmap = dev.image(16, 16);
    for (const [key, bitmap] of images) {
      this.custom.set(key, dev.image(bitmap.width, bitmap.height, 'RGBA8', false, true));
      gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, gl.RGBA, gl.UNSIGNED_BYTE, bitmap);
    }
  }
  /** 忘掉旧场景的材质贴图。GL 纹理在 Device 的 scene 组里，由调用方释放。 */
  resetScene() { this.material = new WeakMap(); }
  map(texture?: THREE.Texture | null) {
    if (!texture) return this.white;
    const source = texture.image as { width: number; height: number; data?: Uint8Array } | undefined;
    if (!source?.width || !source.height) return this.white;
    const gl = this.dev.gl;
    let entry = this.material.get(texture);
    if (!entry) {
      entry = { image: this.dev.image(source.width, source.height, 'RGBA8', texture.generateMipmaps, false, 'scene'), version: -1 };
      if (texture.magFilter === THREE.NearestFilter) gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
      const wrap = (mode: THREE.Wrapping) => mode === THREE.RepeatWrapping ? gl.REPEAT : mode === THREE.MirroredRepeatWrapping ? gl.MIRRORED_REPEAT : gl.CLAMP_TO_EDGE;
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrap(texture.wrapS));
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, wrap(texture.wrapT));
      this.material.set(texture, entry);
    }
    if (entry.version !== texture.version) {
      gl.bindTexture(gl.TEXTURE_2D, entry.image.handle);
      if (source.data) gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, source.width, source.height, gl.RGBA, gl.UNSIGNED_BYTE, source.data);
      else gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, gl.RGBA, gl.UNSIGNED_BYTE, source as TexImageSource);
      this.mip(entry.image);
      entry.version = texture.version;
    }
    return entry.image;
  }
  color(i: number, next = false, shadow = false) {
    const pair = (shadow ? this.shadowColors : this.colors).get(i);
    const flipped = shadow ? this.shadowFlipped : this.flipped;
    return pair?.[Number(flipped.has(i) !== next)] ?? this.black;
  }
  /** 只在后处理需要读取半透明几何时分配。替换当前颜色，不改包的 flip 状态或覆盖另一侧的内容。 */
  replaceForeground() {
    const pair = this.colors.get(0)!;
    const slot = Number(this.flipped.has(0));
    const src = pair[slot]!;
    const c = this.pack.constants;
    const dst = this.foreground ?? this.dev.image(src.width, src.height, c.colortex0Format ?? c.gcolorFormat, src.mip);
    this.foreground = src;
    pair[slot] = dst;
    return { src, dst };
  }
  flip(i: number, shadow = false) {
    const flipped = shadow ? this.shadowFlipped : this.flipped;
    if (!flipped.delete(i)) flipped.add(i);
  }
  private keeps(i: number) { return targetNames(i).some((name) => this.pack.constants[`${name}Clear`] === 'false'); }
  mip(image: Image) {
    if (image.mip) {
      const gl = this.dev.gl;
      gl.bindTexture(gl.TEXTURE_2D, image.handle);
      gl.generateMipmap(gl.TEXTURE_2D);
    }
  }
  /**
   * 开始一遍绘制。fresh 时清掉全部缓冲，历史从零开始；否则照 Iris 的做法把上一遍最后写的那一侧换成当前，
   * 只清没有声明 Clear=false 的缓冲。background：画天空时 colortex0 的底色，游戏用雾的颜色。
   */
  reset(daylight: number, color: number[], fresh: boolean, background?: readonly number[]) {
    const gl = this.dev.gl;
    for (const [pairs, flipped] of [[this.colors, this.flipped], [this.shadowColors, this.shadowFlipped]] as const) {
      for (const i of flipped) pairs.get(i)?.reverse();
      flipped.clear();
    }
    gl.depthMask(true);
    gl.clearDepth(1);
    gl.clearColor(0, 0, 0, 0);
    for (const image of [...this.depth, ...this.shadow]) { this.dev.target([], image); gl.clear(gl.DEPTH_BUFFER_BIT); }
    this.dev.target([this.result]);
    gl.clear(gl.COLOR_BUFFER_BIT);
    for (const pair of this.shadowColors.values()) for (const image of pair) { this.dev.target([image]); this.dev.clear(image, [1, 1, 1, 1]); }
    for (const [i, pair] of this.colors) {
      if (!fresh && this.keeps(i)) continue;
      const clear = this.pack.constants[`colortex${i}ClearColor`]?.match(/[-+]?\d*\.?\d+(?:e[-+]?\d+)?/gi)?.slice(1).map(Number);
      const c = clear?.length ? clear : i === 1 ? [1] : !i && background ? [...background, 1] : [0];
      for (const image of pair) { this.dev.target([image]); this.dev.clear(image, [c[0]!, c[1] ?? c[0]!, c[2] ?? c[0]!, c[3] ?? c[0]!]); this.mip(image); }
    }
    const light = new Uint8Array(16 * 16 * 4);
    for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
      const j = (y * 16 + x) * 4;
      for (let k = 0; k < 3; k++) light[j + k] = Math.round(Math.min(1, 0.04 + Math.max(y * daylight, x * color[k]!) / 15) * 255);
      light[j + 3] = 255;
    }
    gl.bindTexture(gl.TEXTURE_2D, this.lightmap.handle);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, 16, 16, gl.RGBA, gl.UNSIGNED_BYTE, light);
  }
}
