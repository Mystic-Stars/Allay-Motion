// 引擎里的资源缓存（docs/02-engine.md 2.3、2.8）：经宿主的 resolveResource 取资源，做成 Three 的贴图。
// 缓存按 resourceStamp 分代：stamp 变了就整个清空。动画贴图（.mcmeta）在每个子帧按 t 更新 UV（2.8）。
import {
  animationFrameAt,
  BakedBlocksSchema,
  type BakedBlock,
  animationStateAt,
  frameRect,
  layoutAnimation,
  parseAnimationMeta,
  parseGuiNineSlice,
  type AnimationLayout,
  type AnimationState,
  type NineSlice,
} from '@allay/assets';
import {
  BitmapFontPayloadSchema,
  LAYER_ASSET_PREFIX,
  DEFAULT_FONT_ID,
  EMBEDDED_COVER_CJK_RESOURCE_ID,
  EMBEDDED_SANS_FONT_ID,
  EMBEDDED_UNIFONT_RESOURCE_ID,
  FontPayloadSchema,
  isCoverFontFamily,
  SoundMetaPayloadSchema,
  TexturePayloadSchema,
  USER_FONT_RE,
  TextureSwapsSchema,
  VectorFontPayloadSchema,
  VectorFontSetPayloadSchema,
  type SoundMetaVariant,
  type BitmapFontPayload,
  type FontPayload,
  type HeldItem,
  type ResourceKind,
  type ResourcePayload,
  type TextureAnimation,
  type VectorFontSetPayload,
} from '@allay/template-sdk';
import * as THREE from 'three';
import { cleanTexture, MAX_CLEAN_SIZE } from './clean-texture';
import { loadWithOlderNames } from './entity-textures';
import { glintOffsetAt } from './glint';
import { normalizeResourceId, ResolvedItemModelSchema, type ResolvedItemModel } from '@allay/assets';
import { parseModelPayload, type LoadedModel } from './model-payload';
import { parseStructurePayload, type LoadedStructure, type PlanCache, type PlannedStructure } from './structure-payload';

export type ResolveResource = (kind: ResourceKind, id: string) => Promise<ResourcePayload | null>;
export type Warn = (message: string) => void;

/** 取素材时出错（读文件失败、解码的线程坏了）。和“没有这个素材”是两回事：没有时用占位或不画，出错时这一帧不能画 */
export class AssetError extends Error {}

/** 贴图上挂的 CPU 侧信息（物品挤出、文字、九宫格要用） */
export interface TextureInfo {
  id: string;
  /** 整张图，RGBA8 直通 alpha，第一行是顶部 */
  pixels: Uint8Array;
  width: number;
  height: number;
  /** 一帧的尺寸（没有动画时就是整张图） */
  frameWidth: number;
  frameHeight: number;
  animation: AnimationLayout | null;
  /** 界面贴图的九宫格（.mcmeta 的 gui.scaling） */
  nineSlice: NineSlice | null;
  missing: boolean;
}

export function textureInfo(texture: THREE.Texture): TextureInfo | null {
  const info = (texture.userData as { allay?: TextureInfo }).allay;
  return info ?? null;
}

/** 贴图：放大用 Nearest，缩小用 LinearMipmapLinear 并生成 mipmap（2.8）；sRGB 编码 */
export function makeDataTexture(width: number, height: number, topFirst: Uint8Array): THREE.DataTexture {
  const data = new Uint8Array(topFirst.length);
  flipRowsInto(data, topFirst, width, height);
  const tex = new THREE.DataTexture(data, width, height, THREE.RGBAFormat, THREE.UnsignedByteType);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.magFilter = THREE.NearestFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.flipY = false;
  tex.needsUpdate = true;
  return tex;
}

/** 贴图放大时的过滤（ctx.resources.texture 的 filter 选项） */
export type TextureFilter = 'nearest' | 'linear';

/** 载荷第一行是顶部；DataTexture 不翻转，第一行对应 v = 0（底部），所以在 CPU 上翻一次 */
export function flipRowsInto(data: Uint8Array, topFirst: Uint8Array, width: number, height: number): void {
  const row = width * 4;
  for (let y = 0; y < height; y++) data.set(topFirst.subarray((height - 1 - y) * row, (height - y) * row), y * row);
}

/** 品红与黑的棋盘（8 像素一格），16×16。贴图缺失时的占位（3.2） */
export function placeholderPixels(): Uint8Array {
  const data = new Uint8Array(16 * 16 * 4);
  for (let y = 0; y < 16; y++)
    for (let x = 0; x < 16; x++) {
      const on = ((x >> 3) + (y >> 3)) % 2 === 0;
      data.set(on ? [248, 0, 248, 255] : [0, 0, 0, 255], (y * 16 + x) * 4);
    }
  return data;
}

/** 生成贴图本身不进入资源缓存，即时结构可把生命周期限定在本次 setup。 */
export function generatedTexture(id: string, pixels: Uint8Array, width: number, height: number): THREE.Texture {
  const tex = makeDataTexture(width, height, pixels);
  attachInfo(tex, { id, pixels, width, height, frameWidth: width, frameHeight: height, animation: null, nineSlice: null, missing: false });
  return tex;
}

function attachInfo(tex: THREE.Texture, info: TextureInfo): void {
  (tex.userData as { allay?: TextureInfo }).allay = info;
}

/** 第 index 帧左下角的 UV。CPU 上翻过行：图里从顶部数第 y 行，在贴图里是 v = 1 - y / H */
function frameOffset(info: TextureInfo, layout: AnimationLayout, index: number): [number, number] {
  const r = frameRect(layout, info.width, index);
  return [r.x / info.width, 1 - (r.y + r.height) / info.height];
}

/** 把动画贴图的 UV 变换设到第 index 帧 */
function showFrame(tex: THREE.Texture, info: TextureInfo, index: number): void {
  const layout = info.animation;
  if (!layout) return;
  const [u, v] = frameOffset(info, layout, index);
  tex.offset.set(u, v);
}

/**
 * 照游戏混合两帧（.mcmeta 的 interpolate）：d = 1 − mix，RGB 各自取 trunc(d × 当前帧 + (1 − d) × 下一帧)，
 * alpha 取当前帧（游戏的做法，凭记忆，见 docs/decisions.md“模板接口补能力”第 2 项）。返回一帧大小、第一行是顶部的 RGBA。
 */
export function mixAnimationFrames(info: TextureInfo, layout: AnimationLayout, state: AnimationState): Uint8Array {
  const fw = layout.frameWidth;
  const fh = layout.frameHeight;
  const a = frameRect(layout, info.width, state.index);
  const b = frameRect(layout, info.width, state.next);
  const out = new Uint8Array(fw * fh * 4);
  const d = 1 - state.mix;
  const p = info.pixels;
  for (let y = 0; y < fh; y++)
    for (let x = 0; x < fw; x++) {
      const o = (y * fw + x) * 4;
      const ia = ((a.y + y) * info.width + a.x + x) * 4;
      const ib = ((b.y + y) * info.width + b.x + x) * 4;
      for (let c = 0; c < 3; c++) out[o + c] = Math.trunc(d * p[ia + c]! + (1 - d) * p[ib + c]!);
      out[o + 3] = p[ia + 3]!;
    }
  return out;
}

/**
 * interpolate 的动画贴图在引擎自己的材质（精灵、方块、物品）里显示用的“当前帧”：一帧大小，每个游戏刻在 CPU 上
 * 混好当前帧和下一帧再上传（状态没变就不重传）。模板拿到的贴图仍是整张图、各帧原样，offset / repeat 照旧指向当前帧。
 */
interface InterpolatedDisplay {
  texture: THREE.DataTexture;
  /** 上一次写进去的状态，没变就不重传 */
  key: string;
}
const interpolatedDisplays = new WeakMap<THREE.Texture, InterpolatedDisplay>();

/** 混好的当前帧 → 原来的整张图（画贴图时要改的是整张） */
const displayOf = new WeakMap<THREE.Texture, THREE.Texture>();

/** 引擎自己的材质用哪张贴图显示：interpolate 的动画贴图换成混好的当前帧，其余原样 */
export function displayTexture(texture: THREE.Texture): THREE.Texture {
  return interpolatedDisplays.get(texture)?.texture ?? texture;
}

/** displayTexture 的反向：材质上的贴图是从哪一张整图来的 */
export function wholeTexture(texture: THREE.Texture): THREE.Texture {
  return displayOf.get(texture) ?? texture;
}

function updateInterpolated(tex: THREE.Texture, info: TextureInfo, layout: AnimationLayout, t: number): void {
  const display = interpolatedDisplays.get(tex);
  if (!display) return;
  const state = animationStateAt(layout, t);
  const key = `${state.index},${state.next},${state.mix}`;
  if (key === display.key) return;
  display.key = key;
  flipRowsInto((display.texture.image as { data: Uint8Array }).data, mixAnimationFrames(info, layout, state), layout.frameWidth, layout.frameHeight);
  display.texture.needsUpdate = true;
}

/** ctx.resources.animation(texture)（04-templates.md 4.5）：没有 .mcmeta 动画、或不是引擎给的贴图时为 null */
export function textureAnimation(texture: THREE.Texture): TextureAnimation | null {
  const info = texture instanceof THREE.Texture ? textureInfo(texture) : null;
  const layout = info?.animation;
  if (!info || !layout) return null;
  return Object.freeze({
    frameWidth: layout.frameWidth,
    frameHeight: layout.frameHeight,
    frameCount: layout.frameCount,
    interpolate: layout.interpolate,
    repeat: Object.freeze([layout.frameWidth / info.width, layout.frameHeight / info.height] as const),
    offset(index: number): [number, number] {
      if (!Number.isInteger(index) || index < 0 || index >= layout.frameCount) throw new RangeError(`frame index out of range: ${index}`);
      return frameOffset(info, layout, index);
    },
    frameAt(t: number) {
      if (typeof t !== 'number') throw new TypeError('frameAt(t) expects a number');
      const s = animationStateAt(layout, t);
      return { index: s.index, next: s.next, mix: s.mix };
    },
  });
}

/**
 * 一个字体族载入后的样子：资源栈字体（提供器列表）、定长字形表（用户导入的 BDF）、
 * 矢量字体（内嵌或用户导入，已经用 FontFace 注册进 Worker；css 是 CSS 的 font-family 值，名字已带引号）。取不到时为 null。
 */
export type FontAsset = { kind: 'stack'; payload: FontPayload } | { kind: 'table'; payload: BitmapFontPayload } | { kind: 'vector'; css: string };

/** Worker 里注册过的矢量字体（按内容哈希，不随资源栈变，整个 Worker 只注册一次） */
const vectorFaces = new Map<string, Promise<string | null>>();

/** embedded:sans 注册后的两个族名（拉丁在前：同一个字两组都有时用 IBM Plex Sans 的字形） */
export const EMBEDDED_SANS_CSS = ['allay-embedded-sans-latin', 'allay-embedded-sans-cjk'] as const;
const COVER_CJK_CSS = 'allay-cover-cjk';

/**
 * 注册 embedded:sans 的全部文件：每个文件一个 FontFace，带 unicode-range；500 档声明成 normal（400）、600 档声明成 bold（700），
 * 这样矢量文字的常规体和粗体各取一档。标题独立注册 Noto Sans SC 900，常规和粗体都用这一档，不再额外加粗。
 */
async function registerEmbeddedSet(payload: VectorFontSetPayload, cover: boolean): Promise<string | null> {
  const fonts = (globalThis as { fonts?: FontFaceSet }).fonts;
  if (!fonts || typeof FontFace !== 'function') return null;
  const faces = payload.faces.map((f) => {
    if (cover !== (f.weight === 900)) throw new Error('unexpected embedded font face');
    const name = cover ? COVER_CJK_CSS : f.group === 'latin' ? EMBEDDED_SANS_CSS[0] : EMBEDDED_SANS_CSS[1];
    const weight = cover ? '400 700' : f.weight === 500 ? '400' : '700';
    return new FontFace(name, f.data.slice().buffer, { weight, unicodeRange: f.unicodeRange });
  });
  await Promise.all(faces.map((f) => f.load()));
  for (const f of faces) fonts.add(f);
  return (cover ? [COVER_CJK_CSS] : EMBEDDED_SANS_CSS).map((n) => `"${n}"`).join(', ');
}

async function registerVectorFont(family: string, data: Uint8Array): Promise<string | null> {
  const fonts = (globalThis as { fonts?: FontFaceSet }).fonts;
  if (!fonts || typeof FontFace !== 'function') return null;
  const css = isCoverFontFamily(family) ? `allay-cover-${family.slice('embedded:'.length)}` : `allay-${family.slice('user:'.length)}`;
  const face = new FontFace(css, data.slice().buffer);
  await face.load();
  fonts.add(face);
  return css;
}

/** 一段栅格化过的文字：贴图像素（已翻成 DataTexture 的行序）、过滤方式、几何（用时复制）、设计单位的宽高，和画它时的警告 */
export interface CachedText {
  data: Uint8Array;
  width: number;
  height: number;
  nearest: boolean;
  geometry: THREE.BufferGeometry;
  textWidth: number;
  textHeight: number;
  warnings: string[];
}

export class EngineResources {
  private stamp: string | null = null;
  private readonly textures = new Map<string, Promise<THREE.Texture>>();
  private readonly animated = new Set<THREE.Texture>();
  /** 每张原贴图做出来的净面贴图（按强度），跟着原贴图一起释放 */
  private readonly cleanTextures = new WeakMap<THREE.Texture, Map<number, THREE.Texture>>();
  private placeholder: THREE.Texture | null = null;
  /** 资源栈字体，随 stamp 清空 */
  private readonly stackFonts = new Map<string, Promise<FontAsset | null>>();
  /** 用户导入的字体（按内容哈希命名）和内嵌 Unifont 的字形表：不随资源栈变，整个 Worker 只要一次 */
  private readonly fixedFonts = new Map<string, Promise<FontAsset | null>>();
  /**
   * 栅格化过的文字（fonts.ts 的 TextCache）：每次 setup（改参数）都要重画所有文字，同样的输入画出同样的像素，
   * 所以按输入缓存像素和几何，随资源栈清空。只是省时间，画面不变
   */
  readonly textCache = new Map<string, CachedText>();
  /** 附魔光效的滚动偏移（glint.ts），所有光效材质共用，applyAnimations 按 t 更新 */
  readonly glintOffset = { value: new THREE.Vector2() };

  constructor(
    private readonly resolve: ResolveResource,
    private readonly log: (level: 'debug' | 'warn' | 'error', message: string) => void,
  ) {}

  /** 同一份模板同时放在几个时刻时，不能共用会变的贴图。父模板打包进去的参数图片仍在父包里找。 */
  forTemplateLayer(key: string): EngineResources {
    return new EngineResources((kind, id) => {
      if (kind === 'texture' && id.startsWith('asset:') && !id.startsWith('asset:layer-image-')) {
        return this.resolve(kind, `${LAYER_ASSET_PREFIX}${key}:${id.slice(6)}`);
      }
      return this.resolve(kind, id);
    }, this.log);
  }

  /** 向宿主要素材。null 是没有；出错时抛 AssetError */
  private async ask(kind: ResourceKind, id: string): Promise<ResourcePayload | null> {
    try {
      return await this.resolve(kind, id);
    } catch (error) {
      throw new AssetError(`${kind} ${id}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  /** 取的时候出错的不留在缓存里，下次再取；错误照样往外抛 */
  private retryLater(cache: Map<string, unknown>, key: string, error: unknown): void {
    if (!(error instanceof AssetError)) return;
    cache.delete(key);
    throw error;
  }

  /** 资源栈变了：清空贴图和资源栈字体（兜底字体不随资源栈变） */
  setStamp(stamp: string): void {
    if (stamp === this.stamp) return;
    this.stamp = stamp;
    this.clear();
  }

  clear(): void {
    for (const p of this.textures.values())
      void p.then(
        (t) => {
          if (t !== this.placeholder) t.dispose();
          interpolatedDisplays.get(t)?.texture.dispose();
        },
        () => undefined,
      );
    this.textures.clear();
    this.animated.clear();
    this.stackFonts.clear();
    this.sounds.clear();
    this.textCache.clear();
    this.structures.clear();
    this.models.clear();
    this.itemModels.clear();
    this.blockModels.clear();
    this.plans.clear();
  }

  private readonly sounds = new Map<string, Promise<readonly SoundMetaVariant[]>>();
  /** 结构（docs/structures.md 6.2）：宿主给的数据和烘焙结果、网格规划，随 stamp 清空 */
  private readonly structures = new Map<string, Promise<LoadedStructure | null>>();
  private readonly plans: PlanCache = new Map();

  /** 用户的模型（docs/model-editor.md），随 stamp 清空；没有、载荷不合法时为 null（不合法的记日志） */
  private readonly models = new Map<string, Promise<LoadedModel | null>>();
  model(id: string): Promise<LoadedModel | null> {
    let p = this.models.get(id);
    if (!p) {
      p = this.ask('model', id)
        .then((raw) => {
          if (!raw) return null;
          if (raw.kind !== 'model') throw new TypeError('expected a model payload');
          return parseModelPayload(raw);
        })
        .catch((error: unknown) => {
          this.retryLater(this.models, id, error);
          this.log('warn', `model ${id} payload rejected: ${error instanceof Error ? error.message : String(error)}`);
          return null;
        });
      this.models.set(id, p);
    }
    return p;
  }

  /** 宿主给的结构（StructureData + 烘焙好的方块）；没有、读不了、载荷不合法时为 null（不合法的记日志） */
  structure(id: string): Promise<LoadedStructure | null> {
    let p = this.structures.get(id);
    if (!p) {
      p = this.ask('structure', id).then((raw) => {
        if (!raw) return null;
        if (raw.kind !== 'structure') throw new TypeError('expected a structure payload');
        return parseStructurePayload(raw);
      });
      p = p.catch((error: unknown) => {
        this.retryLater(this.structures, id, error);
        this.log('warn', `structure ${id} payload rejected: ${error instanceof Error ? error.message : String(error)}`);
        return null;
      });
      this.structures.set(id, p);
    }
    return p;
  }

  /** 一个方块状态烘焙好的样子（宿主按资源栈烘焙）：没有、载荷不合法时为 null（不合法的记日志） */
  private readonly blockModels = new Map<string, Promise<BakedBlock | null>>();

  blockModel(state: string): Promise<BakedBlock | null> {
    let p = this.blockModels.get(state);
    if (!p) {
      p = this.ask('block-model', state)
        .then((raw) => {
          if (!raw) return null;
          if (raw.kind !== 'block-model') throw new TypeError('expected a block-model payload');
          return (BakedBlocksSchema.parse([raw.data])[0] ?? null) as BakedBlock | null;
        })
        .catch((error: unknown) => {
          this.retryLater(this.blockModels, state, error);
          this.log('warn', `block model ${state} payload rejected: ${error instanceof Error ? error.message : String(error)}`);
          return null;
        });
      this.blockModels.set(state, p);
    }
    return p;
  }

  /** 物品模型（F4）：宿主解析好的样子；没有、只有 special 画法、载荷不合法时为 null（不合法的记日志） */
  private readonly itemModels = new Map<string, Promise<ResolvedItemModel | null>>();

  itemModel(id: string): Promise<ResolvedItemModel | null> {
    let p = this.itemModels.get(id);
    if (!p) {
      p = this.ask('item-model', id)
        .then((raw) => {
          if (!raw) return null;
          if (raw.kind !== 'item-model') throw new TypeError('expected an item-model payload');
          return ResolvedItemModelSchema.parse(raw.data) as ResolvedItemModel;
        })
        .catch((error: unknown) => {
          this.retryLater(this.itemModels, id, error);
          this.log('warn', `item model ${id} payload rejected: ${error instanceof Error ? error.message : String(error)}`);
          return null;
        });
      this.itemModels.set(id, p);
    }
    return p;
  }

  /**
   * 引擎自己生成的贴图（结构里告示牌的文字）：按 ID 放进贴图缓存，和资源栈的贴图一起随 stamp 释放。
   * 像素是 RGBA、第一行是顶部；同一个 ID 再放一次时换掉旧的
   */
  adoptTexture(id: string, pixels: Uint8Array, width: number, height: number): THREE.Texture {
    const tex = generatedTexture(id, pixels, width, height);
    const old = this.textures.get(id);
    if (old) void old.then((t) => t !== this.placeholder && t.dispose(), () => undefined);
    this.textures.set(id, Promise.resolve(tex));
    return tex;
  }

  /** 网格规划的缓存（改参数重新 setup 时不重算）；失败的不缓存 */
  structurePlan(key: string, compute: () => Promise<PlannedStructure>): Promise<PlannedStructure> {
    let p = this.plans.get(key);
    if (!p) {
      p = compute();
      this.plans.set(key, p);
      p.catch(() => this.plans.delete(key));
    }
    return p;
  }

  /**
   * 音效事件的全部变体（资源栈里合并后的 sounds.json，展开 event 引用之后），按 stamp 缓存。
   * 宿主没有这个事件时是空数组；取不到（宿主出错）也当作空数组，不让模板装载失败。
   */
  soundVariants(eventId: string): Promise<readonly SoundMetaVariant[]> {
    let p = this.sounds.get(eventId);
    if (!p) {
      p = this.resolve('sound-meta', eventId).then(
        (raw) => {
          if (!raw) return [];
          const parsed = SoundMetaPayloadSchema.safeParse(raw);
          if (parsed.success) return parsed.data.variants;
          this.log('warn', `invalid sound-meta payload for ${eventId}`);
          return [];
        },
        (error: unknown) => {
          this.log('warn', `sound-meta ${eventId} failed: ${error instanceof Error ? error.message : String(error)}`);
          return [];
        },
      );
      this.sounds.set(eventId, p);
    }
    return p;
  }

  dispose(): void {
    this.clear();
    this.placeholder?.dispose();
    this.placeholder = null;
  }

  /** 每个子帧调用：所有动画贴图切到 t 时刻的帧（2.8） */
  applyAnimations(t: number): void {
    glintOffsetAt(t, undefined, this.glintOffset.value);
    for (const tex of this.animated) {
      const info = textureInfo(tex);
      if (!info?.animation) continue;
      showFrame(tex, info, animationFrameAt(info.animation, t));
      if (info.animation.interpolate) updateInterpolated(tex, info, info.animation, t);
    }
  }

  /**
   * 设好过滤和色彩空间的贴图；缺失时返回占位图并经 warn 记一条警告（3.2、T-AST-3）。
   * optional 为真时缺失返回 null、不记警告：模板按“新路径 → 旧路径”依次试（docs/template-catalog.md P3）。
   * filter 是放大时的过滤：'nearest'（默认，像素画）或 'linear'（非像素画的贴图，docs/template-catalog-dungeons.md P-D1）。
   * 缩小时两种都是三线性的多级纹理。同一张贴图两种过滤是两份 THREE.Texture，各自缓存
   */
  texture(id: string, warn: Warn): Promise<THREE.Texture>;
  texture(id: string, warn: Warn, optional: boolean, filter?: TextureFilter): Promise<THREE.Texture | null>;
  texture(id: string, warn: Warn, optional = false, filter: TextureFilter = 'nearest'): Promise<THREE.Texture | null> {
    if (typeof id !== 'string' || id.length === 0 || id.length > 512) return Promise.reject(new TypeError('invalid texture id'));
    if (filter !== 'nearest' && filter !== 'linear') return Promise.reject(new RangeError(`texture filter must be 'nearest' or 'linear'`));
    // 缓存键：最近邻的就是 ID（和以前一样），线性的另起一份
    const key = filter === 'linear' ? `${id}\u0000linear` : id;
    let p = this.textures.get(key);
    if (!p) {
      const fetched = this.fetchTexture(id, filter).catch((error: unknown) => {
        this.retryLater(this.textures, key, error);
        this.log('warn', `texture ${id} failed: ${error instanceof Error ? error.message : String(error)}`);
        return null;
      });
      p = fetched.then((tex) => {
        if (tex) return tex;
        // 缺失的不缓存占位，下一次 setup 仍然报警告
        this.textures.delete(key);
        return this.placeholderTexture();
      });
      this.textures.set(key, p);
    }
    return p.then((tex) => {
      if (textureInfo(tex)?.missing) {
        if (optional) return null;
        warn(`texture ${id} is missing; a placeholder is used`);
      }
      return tex;
    });
  }

  /**
   * 换掉几张贴图的一份视图（ctx.resources.block / item 的 textures）：别的都和本体共用同一份缓存。
   * 换成的那张和原来尺寸一样时沿用原来的动画
   */
  withTextures(swaps: unknown): EngineResources {
    if (swaps === undefined) return this;
    const parsed = TextureSwapsSchema.safeParse(swaps);
    if (!parsed.success) throw new TypeError(`invalid textures: ${parsed.error.issues.map((i) => i.message).join('; ')}`);
    const to = new Map(Object.entries(parsed.data).map(([from, id]) => [normalizeResourceId(from) ?? from, id]));
    if (to.size === 0) return this;
    const view = Object.create(this) as EngineResources;
    const texture = async (id: string, warn: Warn, optional = false, filter: TextureFilter = 'nearest') => {
      const swap = to.get(normalizeResourceId(id) ?? id);
      const swapped = swap === undefined ? null : await this.swappedTexture(id, swap, warn);
      return swapped ?? this.texture(id, warn, optional, filter);
    };
    view.texture = texture as EngineResources['texture'];
    view.placeholderTexture = () => this.placeholderTexture();
    return view;
  }

  /**
   * 方块贴图换成“净面”的一份视图（ctx.resources.block / structure 的 clean，clean-texture.ts）：只动 block/ 下不带动画的贴图。
   * 接在 withTextures 后面用，换过的贴图一样处理
   */
  withClean(amount: unknown): EngineResources {
    if (amount === undefined || amount === 0) return this;
    if (typeof amount !== 'number' || !(amount > 0 && amount <= 1)) throw new TypeError('clean must be a number between 0 and 1');
    const view = Object.create(this) as EngineResources;
    const texture = async (id: string, warn: Warn, optional = false, filter: TextureFilter = 'nearest') => {
      const from = await this.texture(id, warn, optional, filter);
      return from && this.cleaned(from, amount);
    };
    view.texture = texture as EngineResources['texture'];
    view.placeholderTexture = () => this.placeholderTexture();
    return view;
  }

  private cleaned(from: THREE.Texture, amount: number): THREE.Texture {
    const info = textureInfo(from);
    if (!info || info.missing || info.animation || !/^[^:]+:block\//.test(normalizeResourceId(info.id) ?? '') || Math.max(info.width, info.height) > MAX_CLEAN_SIZE) return from;
    const made = this.cleanTextures.get(from) ?? new Map<number, THREE.Texture>();
    this.cleanTextures.set(from, made);
    let tex = made.get(amount);
    if (!tex) {
      const data = cleanTexture(info.pixels, info.width, info.height, amount, info.id.endsWith('_leaves'));
      tex = this.buildTexture(info.id, { width: info.width, height: info.height, data }, 'nearest', null, null);
      from.addEventListener('dispose', () => made.get(amount)?.dispose());
      made.set(amount, tex);
    }
    return tex;
  }

  private async swappedTexture(id: string, swap: string, warn: Warn): Promise<THREE.Texture | null> {
    const key = `${id}\u0000${swap}`;
    let p = this.textures.get(key);
    if (!p) {
      p = (async () => {
        const [raw, original] = await Promise.all([this.ask('texture', swap), this.texture(id, () => undefined)]);
        const payload = raw === null ? null : TexturePayloadSchema.parse(raw);
        if (!payload) return this.placeholderTexture();
        const info = textureInfo(original);
        const same = info !== null && !info.missing && info.width === payload.width && info.height === payload.height;
        return this.buildTexture(id, payload, 'nearest', same ? info.animation : null, null);
      })();
      this.textures.set(key, p);
    }
    const tex = await p.catch((error: unknown) => {
      this.retryLater(this.textures, key, error);
      throw error;
    });
    if (!textureInfo(tex)?.missing) return tex;
    this.textures.delete(key);
    warn(`texture ${swap} is missing; ${id} keeps its original texture`);
    return null;
  }

  placeholderTexture(): THREE.Texture {
    if (!this.placeholder) {
      const pixels = placeholderPixels();
      this.placeholder = makeDataTexture(16, 16, pixels);
      attachInfo(this.placeholder, { id: 'placeholder', pixels, width: 16, height: 16, frameWidth: 16, frameHeight: 16, animation: null, nineSlice: null, missing: true });
    }
    return this.placeholder;
  }

  private async fetchTexture(id: string, filter: TextureFilter): Promise<THREE.Texture | null> {
    // 实体贴图在各版本之间改过名、换过布局：按资源栈里实际有的取（entity-textures.ts）
    const payload = await loadWithOlderNames(id, async (name) => {
      const raw = await this.ask('texture', name);
      return raw === null ? null : TexturePayloadSchema.parse(raw);
    });
    if (payload === null) return null;
    let animation: AnimationLayout | null = null;
    let nineSlice: NineSlice | null = null;
    if (payload.mcmeta !== undefined) {
      const meta = parseAnimationMeta(payload.mcmeta);
      if (meta) {
        animation = layoutAnimation(meta, payload.width, payload.height);
        if (!animation) this.log('warn', `texture ${id}: animation metadata does not fit the image; shown as a still image`);
      }
      nineSlice = parseGuiNineSlice(payload.mcmeta);
    }
    return this.buildTexture(id, payload, filter, animation, nineSlice);
  }

  private buildTexture(id: string, payload: { width: number; height: number; data: Uint8Array }, filter: TextureFilter, animation: AnimationLayout | null, nineSlice: NineSlice | null): THREE.Texture {
    const tex = makeDataTexture(payload.width, payload.height, payload.data);
    if (filter === 'linear') tex.magFilter = THREE.LinearFilter;
    const info: TextureInfo = {
      id,
      pixels: payload.data,
      width: payload.width,
      height: payload.height,
      frameWidth: animation?.frameWidth ?? payload.width,
      frameHeight: animation?.frameHeight ?? payload.height,
      animation,
      nineSlice,
      missing: false,
    };
    attachInfo(tex, info);
    if (animation) {
      tex.repeat.set(animation.frameWidth / payload.width, animation.frameHeight / payload.height);
      showFrame(tex, info, animationFrameAt(animation, 0));
      if (animation.interpolate) {
        const state = animationStateAt(animation, 0);
        const display = makeDataTexture(animation.frameWidth, animation.frameHeight, mixAnimationFrames(info, animation, state));
        if (filter === 'linear') display.magFilter = THREE.LinearFilter;
        displayOf.set(display, tex);
        interpolatedDisplays.set(tex, { texture: display, key: `${state.index},${state.next},${state.mix}` });
      }
      this.animated.add(tex);
    }
    return tex;
  }

  /**
   * 文字用的字体（字体族见 template-sdk 的 isFontFamily），在每次 setup 之前载入（text.create 是同步的）。
   * 取不到（资源栈里没有、文件丢了、解析失败）时为 null，由调用方退回默认字体。
   */
  font(family: string): Promise<FontAsset | null> {
    const cover = isCoverFontFamily(family);
    const set = family === EMBEDDED_SANS_FONT_ID || family === EMBEDDED_COVER_CJK_RESOURCE_ID;
    const fixed = USER_FONT_RE.test(family) || family === EMBEDDED_UNIFONT_RESOURCE_ID || cover || set;
    const cache = fixed ? this.fixedFonts : this.stackFonts;
    let p = cache.get(family);
    if (!p) {
      p = this.resolve('font', family).then(
        async (raw): Promise<FontAsset | null> => {
          if (raw === null) return null;
          if (raw.kind === 'font') return { kind: 'stack', payload: FontPayloadSchema.parse(raw) };
          if (raw.kind === 'bdf') return { kind: 'table', payload: BitmapFontPayloadSchema.parse(raw) };
          if (raw.kind === 'vector' && (USER_FONT_RE.test(family) || cover)) {
            const data = VectorFontPayloadSchema.parse(raw).data;
            let face = vectorFaces.get(family);
            if (!face) {
              face = registerVectorFont(family, data).catch(() => null);
              vectorFaces.set(family, face);
            }
            const [css, cjk] = await Promise.all([face, cover ? this.font(EMBEDDED_COVER_CJK_RESOURCE_ID) : null]);
            if (!css) throw new Error('the font file could not be loaded');
            return { kind: 'vector', css: cjk?.kind === 'vector' ? `"${css}", ${cjk.css}` : `"${css}"` };
          }
          if (raw.kind === 'vector-set' && set) {
            const payload = VectorFontSetPayloadSchema.parse(raw);
            let faces = vectorFaces.get(family);
            if (!faces) {
              faces = registerEmbeddedSet(payload, family === EMBEDDED_COVER_CJK_RESOURCE_ID).catch(() => null);
              vectorFaces.set(family, faces);
            }
            const css = await faces;
            if (!css) {
              vectorFaces.delete(family);
              throw new Error('the embedded font files could not be loaded');
            }
            return { kind: 'vector', css };
          }
          throw new Error(`unexpected payload ${raw.kind}`);
        },
      );
      p = p.catch((error: unknown) => {
        this.log('warn', `font ${family} failed: ${error instanceof Error ? error.message : String(error)}`);
        return null;
      });
      cache.set(family, p);
    }
    return p;
  }

  /** 内嵌 Unifont 的字形表（第一次用到时向宿主要，之后一直留着）；宿主没有时为 null */
  async embeddedUnifont(): Promise<BitmapFontPayload | null> {
    const v = await this.font(EMBEDDED_UNIFONT_RESOURCE_ID);
    return v?.kind === 'table' ? v.payload : null;
  }

  /** 资源栈里的默认字体；没有时为 null */
  async defaultFont(): Promise<FontPayload | null> {
    const v = await this.font(DEFAULT_FONT_ID);
    return v?.kind === 'stack' ? v.payload : null;
  }

}

/** 角色换掉几张贴图的资源视图。物品自己写了 textures 的以它自己的为准，不叠着换 */
export function dressed(resources: EngineResources, swaps: unknown): { own: EngineResources; of(item: HeldItem): EngineResources } {
  const own = resources.withTextures(swaps);
  return { own, of: (item) => (typeof item === 'object' && item.textures !== undefined ? resources : own) };
}
