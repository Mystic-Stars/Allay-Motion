import * as THREE from 'three';
import { isNative, type Device, type Image } from './device';
import type { Pack, Program } from './programs';
import { Storage } from './storage';
import { uploadTexture, type TextureSources } from './textures';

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
/** 包里写的 `vec4(0.0, 0.0, 0.0, 1.0)`；只写一个数时四个分量都用它 */
export function clearColor(source: string | undefined): [number, number, number, number] | undefined {
  const [, x, y = x, z = x, w = x] = source?.match(/[-+]?\d*\.?\d+(?:e[-+]?\d+)?/gi)?.map(Number) ?? [];
  return x === undefined ? undefined : [x, y!, z!, w!];
}
const sourceOf = (p: Program) => [p.vertex, p.fragment, p.geometry, p.tessControl, p.tessEval, ...(p.compute ?? []).map((c) => c.source)].join('\n');
export function outputs(pass: Program) { return pass.computeOnly ? [] : pass.targets.length ? pass.targets : [0]; }

/**
 * 一遍后处理之后要翻转的缓冲，照 Iris 的规则：写过的缓冲默认翻一次，flip.<程序>.<缓冲>=false 时不翻；
 * =true 时无论写没写都再翻一次。stage 可以是 `deferred_pre` 这样的名字，指整组开始之前，那里没有写过的缓冲。
 */
export function flips(pack: Pack, stage: string, drawn: readonly number[] = []): number[] {
  const shadow = stage.startsWith('shadow');
  const explicit = new Map<number, boolean>();
  for (const [key, value] of Object.entries(pack.config.properties)) {
    if (!key.startsWith(`flip.${stage}.`)) continue;
    const name = key.slice(stage.length + 6);
    const i = shadow && /^shadowcolor\d$/.test(name) ? Number(name.slice(11)) : colorIndex(name);
    if (i >= 0) explicit.set(i, value === 'true');
  }
  return [...drawn.filter((i) => explicit.get(i) !== false), ...[...explicit].filter(([, on]) => on).map(([i]) => i)];
}

/** 一个子帧内读写分离。下一子帧重置全部槽位和交换方向，包含 Clear=false 的历史目标。 */
export class Targets {
  readonly coverage: Image;
  readonly result: Image;
  /** 几个样本的平均 */
  readonly average: Image;
  /** 独立进程交回的成品：直通颜色，每通道 10 位 */
  readonly encoded?: Image;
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
  /** 可读写的图像和存储缓冲，只在独立进程的 OpenGL 里有 */
  readonly storage?: Storage;
  private material = new WeakMap<THREE.Texture, { image: Image; version: number }>();
  private readonly colors = new Map<number, Image[]>();
  private readonly flipped = new Set<number>();
  private foreground?: Image;
  constructor(private readonly dev: Device, readonly pack: Pack, readonly width: number, readonly height: number, images: TextureSources) {
    const { gl } = dev;
    const constants = pack.constants;
    this.coverage = dev.image(width, height, 'RGBA16F');
    this.result = dev.image(width, height, 'RGBA16F');
    this.average = dev.image(width, height, 'RGBA16F');
    const sources = [...pack.programs.values()].map(sourceOf).join('\n');
    this.depth = [dev.image(width, height, 'DEPTH')];
    // 几何程序采样 depthtex0 时正在写它，要给一份副本，否则形成反馈环
    const inGeometry = [...pack.programs.values()].some((p) => p.name.startsWith('gbuffers_') && /\bdepthtex0\b/.test(sourceOf(p)));
    if (inGeometry || /\bdepthtex[12]\b/.test(sources)) this.depth.push(dev.image(width, height, 'DEPTH'));
    if (/\bdepthtex2\b/.test(sources)) this.depth.push(dev.image(width, height, 'DEPTH'));
    // Iris 的 HIGHER_SHADOWCOLOR：八个阴影颜色缓冲
    const shadowLimit = isNative(gl) ? 8 : 2;
    const shadowSize = pack.programs.has('shadow') ? Number(constants.shadowMapResolution ?? 1024) : 1;
    this.shadow = [dev.image(shadowSize, shadowSize, 'DEPTH')];
    if (/\b(?:shadowtex1(?:HW)?|watershadow)\b/.test(sources)) this.shadow.push(dev.image(shadowSize, shadowSize, 'DEPTH'));
    const shadowPost = new Set([...pack.shadowcomp.flatMap(outputs), ...['shadowcomp_pre', ...pack.shadowcomp.map((p) => p.name)].flatMap((stage) => flips(pack, stage))]);
    const shadowTargets = new Set([0, ...shadowPost, ...[...pack.programs.values()].filter((p) => /^shadow(?:_|$)/.test(p.name)).flatMap((p) => p.targets)]);
    for (let i = 1; i < shadowLimit; i++) if (new RegExp(`\\bshadowcolor(?:img)?${i}\\b`).test(sources)) shadowTargets.add(i);
    for (const i of shadowTargets) {
      if (i >= shadowLimit) throw new Error(`Unsupported shadowcolor${i}`);
      const makeShadow = () => dev.image(shadowSize, shadowSize, constants[`shadowcolor${i}Format`]);
      this.shadowColors.set(i, shadowPost.has(i) ? [makeShadow(), makeShadow()] : [makeShadow()]);
    }
    const targets = new Set([0]);
    const doubled = new Set<number>();
    for (const pass of pack.programs.values()) {
      if (pass.name === 'final' || pass.name.startsWith('shadow')) continue;
      for (const i of outputs(pass)) { targets.add(i); if (pass.fullscreen) doubled.add(i); }
    }
    for (const stage of ['begin_pre', 'prepare_pre', 'deferred_pre', 'composite_pre', ...[...pack.programs.keys()].filter((name) => !name.startsWith('shadow'))]) for (const i of flips(pack, stage)) { targets.add(i); doubled.add(i); }
    if (isNative(gl)) for (let i = 0; i < 16; i++) if (new RegExp(`\\b(?:colorimg${i}|${targetNames(i).join('|')})\\b`).test(sources)) targets.add(i);
    for (const i of targets) {
      const names = targetNames(i);
      const [w, h] = bufferSize(pack.config.properties[`size.buffer.colortex${i}`], width, height);
      const format = this.formatOf(i);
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
    for (const [key, source] of images) this.custom.set(key, source === 'lightmap' ? this.lightmap : uploadTexture(dev, source));
    if (isNative(gl)) this.encoded = dev.image(width, height, 'RGB10_A2');
    if (isNative(gl)) this.storage = new Storage(dev, gl, pack, width, height);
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
  private litImage?: Image;
  /** 高质量时留一份最后一个样本，和没有物体的那一遍相减 */
  lit() { return this.litImage ??= this.dev.image(this.width, this.height, 'RGBA16F'); }
  private saved?: { copies: Map<Image[], Image[]>; flipped: number[]; shadowFlipped: number[] };
  /**
   * 记下跨帧的内容（Clear=false 的缓冲、图像和存储缓冲）。没有物体的那一遍会改它们，画完用 restore 换回来。
   * 画一遍的过程中一对缓冲会对调、换成别的图像，所以按位置记，不按图像记。
   */
  save() {
    const copies = this.saved?.copies ?? new Map<Image[], Image[]>();
    const keep = (pair: Image[], format: string | undefined) => {
      let own = copies.get(pair);
      if (!own) copies.set(pair, own = pair.map((image) => this.dev.image(image.width, image.height, format)));
      pair.forEach((image, i) => this.copy(image, own[i]!));
    };
    for (const [i, pair] of this.colors) if (this.keeps(i)) keep(pair, this.formatOf(i));
    for (const [i, pair] of this.shadowColors) if (this.keeps(i, true)) keep(pair, this.pack.constants[`shadowcolor${i}Format`]);
    this.saved = { copies, flipped: [...this.flipped], shadowFlipped: [...this.shadowFlipped] };
    this.storage?.save();
  }
  restore() {
    const { saved } = this;
    if (!saved) return;
    for (const [pair, own] of saved.copies) pair.forEach((image, i) => { this.copy(own[i]!, image); this.mip(image); });
    for (const [now, then] of [[this.flipped, saved.flipped], [this.shadowFlipped, saved.shadowFlipped]] as const) {
      now.clear();
      for (const i of then) now.add(i);
    }
    this.storage?.restore();
  }
  private copy(from: Image, to: Image) {
    const { gl } = this.dev;
    const source = gl.createFramebuffer();
    try {
      this.dev.target([to]);
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, source);
      gl.framebufferTexture2D(gl.READ_FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, from.handle, 0);
      gl.readBuffer(gl.COLOR_ATTACHMENT0);
      gl.blitFramebuffer(0, 0, from.width, from.height, 0, 0, to.width, to.height, gl.COLOR_BUFFER_BIT, gl.NEAREST);
    } finally {
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.deleteFramebuffer(source);
    }
  }
  private formatOf(i: number) {
    const { constants } = this.pack, names = targetNames(i);
    return constants[`${names[0]}Format`] ?? constants[`${names[1]}Format`] ?? 'RGBA8';
  }
  private keeps(i: number, shadow = false) { return (shadow ? [`shadowcolor${i}`] : targetNames(i)).some((name) => this.pack.constants[`${name}Clear`] === 'false'); }
  mip(image: Image) {
    if (image.mip) {
      const gl = this.dev.gl;
      gl.bindTexture(gl.TEXTURE_2D, image.handle);
      gl.generateMipmap(gl.TEXTURE_2D);
    }
  }
  /**
   * 开始一遍绘制。fresh 时清掉全部缓冲，历史从零开始；否则照 Iris 的做法把上一遍最后写的那一侧换成当前，
   * 只清没有声明 Clear=false 的缓冲。background：画天空时 colortex0 的底色，游戏用雾的颜色。keepShadow：阴影遍沿用上一遍的，不清。
   */
  reset(daylight: number, color: number[], fresh: boolean, background?: readonly number[], keepShadow = false) {
    const gl = this.dev.gl;
    for (const [pairs, flipped] of [[this.colors, this.flipped], [this.shadowColors, this.shadowFlipped]] as const) {
      for (const i of flipped) pairs.get(i)?.reverse();
      flipped.clear();
    }
    gl.depthMask(true);
    gl.clearDepth(1);
    gl.clearColor(0, 0, 0, 0);
    for (const image of keepShadow ? this.depth : [...this.depth, ...this.shadow]) { this.dev.target([], image); gl.clear(gl.DEPTH_BUFFER_BIT); }
    this.dev.target([this.result]);
    gl.clear(gl.COLOR_BUFFER_BIT);
    if (!keepShadow) for (const [i, pair] of this.shadowColors) {
      if (!fresh && this.keeps(i, true)) continue;
      const color = clearColor(this.pack.constants[`shadowcolor${i}ClearColor`]) ?? [1, 1, 1, 1];
      for (const image of pair) { this.dev.target([image]); this.dev.clear(image, color); }
    }
    for (const [i, pair] of this.colors) {
      if (!fresh && this.keeps(i)) continue;
      const color = clearColor(this.pack.constants[`colortex${i}ClearColor`]) ?? (i === 1 ? [1, 1, 1, 1] : !i && background ? [background[0]!, background[1]!, background[2]!, 1] : [0, 0, 0, 0]);
      for (const image of pair) { this.dev.target([image]); this.dev.clear(image, color); this.mip(image); }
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
