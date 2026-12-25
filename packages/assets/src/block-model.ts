// 通用方块模型（docs/structures.md 5.1–5.3、5.6、5.7）：方块状态 → 模型 → 烘焙好的面。纯逻辑，只依赖 zod。
// 读 JSON 由调用方给（宿主经主进程的 resources.readMany 批量读，范围 B：和贴图一样走整个资源栈）。
//
// 坐标和游戏一致：+x 东、+y 上、+z 南；模型坐标 0–16，烘焙后除以 16。UV 输出成 0–1、v 向上（引擎的贴图第一行在顶部，
// 翻过来上传，所以贴图顶边是 v = 1）。面的四个角的顺序、默认 UV、旋转方向按游戏的约定（凭记忆，T-STR-MDL-4/5 用手算的期望核对）。
import { z } from 'zod';
import { BLOCKS, FACES, resolveBlockFaces, TINTS, type Face, type TintKind } from './catalog';
import type { BlockIssue } from './block-report';
import { parseBlockState, type BlockState } from './structure';

// ---- 读 JSON ----

export type ReadJson = (path: string) => Promise<unknown>;

/**
 * 把同一轮里的多个读请求攒成一批交给 readMany（每批最多 512 个，同一路径只读一次）。
 * readMany 返回和 paths 同序的字节（没有的是 null）；解析不了的 JSON 当作没有。
 * env 由调用方给（这个包不依赖 DOM 和 Node）：decode 一般是 TextDecoder，schedule 一般是 setTimeout(fn, 0)
 */
export function createBatchedJsonReader(
  readMany: (paths: string[]) => Promise<(Uint8Array | null)[]>,
  env: { decode(bytes: Uint8Array): string; schedule(fn: () => void): void },
  maxBatch = 512,
): ReadJson {
  const cache = new Map<string, Promise<unknown>>();
  let pending: { path: string; resolve(v: unknown): void }[] = [];
  let scheduled = false;
  const flush = async () => {
    scheduled = false;
    const batch = pending;
    pending = [];
    for (let i = 0; i < batch.length; i += maxBatch) {
      const chunk = batch.slice(i, i + maxBatch);
      const bytes = await readMany(chunk.map((p) => p.path)).catch(() => chunk.map(() => null));
      chunk.forEach((p, k) => {
        const b = bytes[k];
        let value: unknown = null;
        if (b) {
          try {
            value = JSON.parse(env.decode(b));
          } catch {
            value = null;
          }
        }
        p.resolve(value);
      });
    }
  };
  return (path) => {
    let p = cache.get(path);
    if (!p) {
      p = new Promise((resolve) => pending.push({ path, resolve }));
      cache.set(path, p);
      if (!scheduled) {
        scheduled = true;
        // 等这一轮的同步代码和微任务都排进来再发
        env.schedule(() => void flush());
      }
    }
    return p;
  };
}

// ---- 资源位置 ----

const RL_RE = /^(?:([a-z0-9_.-]+):)?([a-z0-9_./-]+)$/;

/** minecraft:block/stone 或 block/stone → { ns, path }；不合法（含 ..）时为 null */
export function parseResourceLocation(id: string): { ns: string; path: string } | null {
  const m = RL_RE.exec(id);
  if (!m) return null;
  const path = m[2]!;
  if (path.split('/').some((s) => s === '' || s === '.' || s === '..')) return null;
  return { ns: m[1] ?? 'minecraft', path };
}

export function blockstatePath(blockName: string): string | null {
  const rl = parseResourceLocation(blockName);
  return rl ? `assets/${rl.ns}/blockstates/${rl.path}.json` : null;
}

export function modelPath(modelId: string): string | null {
  const rl = parseResourceLocation(modelId);
  return rl ? `assets/${rl.ns}/models/${rl.path}.json` : null;
}

function normalizeId(id: string): string | null {
  const rl = parseResourceLocation(id);
  return rl ? `${rl.ns}:${rl.path}` : null;
}

// ---- JSON 的形状（宽松：多余字段忽略，坏的部分跳过） ----

const MAX_ELEMENTS = 4096;
const MAX_PARENT_DEPTH = 32;
const MAX_TEXTURE_HOPS = 32;
/** 一个面的坐标、贴图坐标最远到哪里（格、贴图的倍数）：元素本身在 −1 到 2，斜着转的会再出去一些 */
const MAX_QUAD_POS = 8;
const MAX_QUAD_UV = 16;

const num = z.number().finite();
const vec3 = z.tuple([num, num, num]);
const ModelRefSchema = z.looseObject({
  model: z.string().max(256),
  x: num.optional(),
  y: num.optional(),
  uvlock: z.boolean().optional(),
  weight: z.int().min(1).max(1_000_000).optional(),
});
type ModelRef = z.infer<typeof ModelRefSchema>;
const ApplySchema = z.union([ModelRefSchema, z.array(ModelRefSchema).min(1).max(256)]);

const FaceSchema = z.looseObject({
  uv: z.tuple([num, num, num, num]).optional(),
  texture: z.string().max(256),
  cullface: z.string().optional(),
  rotation: num.optional(),
  tintindex: z.int().optional(),
});
const ElementSchema = z.looseObject({
  from: vec3,
  to: vec3,
  rotation: z.looseObject({ origin: vec3.optional(), axis: z.string().optional(), angle: num.optional(), rescale: z.boolean().optional() }).optional(),
  shade: z.boolean().optional(),
  light_emission: num.optional(),
  faces: z.record(z.string(), FaceSchema),
});
type ElementJson = z.infer<typeof ElementSchema>;
const ModelSchema = z.looseObject({
  parent: z.string().max(256).optional(),
  // 26.x 起贴图值也可以是 { sprite, force_translucent }（玻璃板等 163 处，26.1.2 的 jar 里核对过）
  textures: z.record(z.string(), z.union([z.string().max(256), z.looseObject({ sprite: z.string().max(256), force_translucent: z.boolean().optional() })])).optional(),
  elements: z.array(z.unknown()).max(MAX_ELEMENTS).optional(),
  // 模组自己的加载器：几何由模组代码生成（5.3）
  loader: z.string().max(256).optional(),
});
type ModelJson = z.infer<typeof ModelSchema>;

/**
 * 自定义加载器的模型没有 elements 时，从它自己的字段里找第一个普通模型（ID 或内嵌的），画出这一部分。字段名各个模组不同；
 * 这几个不是部件，液体默认是空的
 */
const NOT_LOADER_PARTS = new Set(['loader', 'parent', 'textures', 'elements', 'display', 'fluid', 'liquid']);

// ---- 方块状态的匹配（5.2） ----

/** variants 的键：逗号分隔的 属性=值；空串匹配所有状态 */
export function variantMatches(key: string, props: Readonly<Record<string, string>>): boolean {
  const k = key.trim();
  if (k === '' || k === 'normal') return true;
  for (const part of k.split(',')) {
    const eq = part.indexOf('=');
    if (eq < 0) return false;
    if (props[part.slice(0, eq).trim()] !== part.slice(eq + 1).trim()) return false;
  }
  return true;
}

/**
 * 结构文件里的方块状态可以缺属性（游戏放置时补成方块的默认状态；26.1.2 的原版结构里有 25 种这样的，核对过）。
 * 默认状态写在游戏代码里，我们用常见的默认值补（凭经验的表），再不行就忽略缺的属性取第一个能匹配的键
 */
export const COMMON_DEFAULT_PROPS: Readonly<Record<string, string>> = {
  axis: 'y', half: 'bottom', shape: 'straight', facing: 'north', type: 'bottom', face: 'floor', hinge: 'left', open: 'false',
  powered: 'false', lit: 'false', waterlogged: 'false', attached: 'false', disarmed: 'false', in_wall: 'false', part: 'foot',
  occupied: 'false', signal_fire: 'false', snowy: 'false', persistent: 'false', distance: '7', age: '0', level: '0', power: '0',
  north: 'false', south: 'false', east: 'false', west: 'false', up: 'false', down: 'false', rotation: '0',
};

/** 按 variantMatches 挑键；完全匹配不到时补默认值再挑，最后忽略缺的属性 */
export function pickVariantKey(keys: readonly string[], props: Readonly<Record<string, string>>): string | null {
  const exact = keys.find((k) => variantMatches(k, props));
  if (exact !== undefined) return exact;
  const filled = { ...COMMON_DEFAULT_PROPS, ...props };
  const withDefaults = keys.find((k) => variantMatches(k, filled));
  if (withDefaults !== undefined) return withDefaults;
  const loose = keys.find((k) =>
    k
      .split(',')
      .filter((part) => part.includes('='))
      .every((part) => {
        const [name, value] = part.split('=').map((x) => x.trim());
        return props[name!] === undefined || props[name!] === value;
      }),
  );
  return loose ?? null;
}

/** multipart 的 when：属性条件（值可以是 a|b、前缀 ! 取反）、OR、AND，可嵌套 */
export function whenMatches(when: unknown, props: Readonly<Record<string, string>>, depth = 0): boolean {
  if (when === undefined) return true;
  if (depth > 16 || typeof when !== 'object' || when === null || Array.isArray(when)) return false;
  const w = when as Record<string, unknown>;
  if (Array.isArray(w.OR)) return w.OR.some((c) => whenMatches(c, props, depth + 1));
  if (Array.isArray(w.AND)) return w.AND.every((c) => whenMatches(c, props, depth + 1));
  for (const [k, raw] of Object.entries(w)) {
    const v = typeof raw === 'string' ? raw : typeof raw === 'boolean' || typeof raw === 'number' ? String(raw) : null;
    if (v === null) return false;
    const neg = v.startsWith('!');
    const options = (neg ? v.slice(1) : v).split('|');
    const has = options.includes(props[k] ?? '');
    if (neg ? has : !has) return false;
  }
  return true;
}

/** 位置哈希（变体按权重挑选用，5.2）：固定的整数哈希，和游戏的位置随机数不同 */
export function positionHash(x: number, y: number, z: number, salt: number): number {
  let h = Math.imul(x | 0, 0x27d4eb2d) ^ Math.imul(y | 0, 0x165667b1) ^ Math.imul(z | 0, 0x9e3779b1) ^ Math.imul(salt | 0, 0x85ebca6b);
  h ^= h >>> 15;
  h = Math.imul(h, 0x2c1b3c6d);
  h ^= h >>> 12;
  h = Math.imul(h, 0x297a2d39);
  h ^= h >>> 15;
  return h >>> 0;
}

/** 按权重挑：weights 都 ≥ 1 */
export function pickWeighted(weights: readonly number[], hash: number): number {
  let total = 0;
  for (const w of weights) total += w;
  let r = hash % total;
  for (let i = 0; i < weights.length; i++) {
    r -= weights[i]!;
    if (r < 0) return i;
  }
  return weights.length - 1;
}

// ---- 烘焙结果 ----

export interface BakedQuad {
  /** 4 个角 × xyz，方块内坐标 0–1 */
  pos: number[];
  /** 4 个角 × uv，0–1，v 向上 */
  uv: number[];
  /** 贴图资源 ID：minecraft:block/stone */
  texture: string;
  /** 旋转后的 cullface */
  cull: Face | null;
  /** 旋转后的面方向（面明暗按它取） */
  dir: Face;
  /** 着色（sRGB 0–1）；不着色为 null */
  tint: [number, number, number] | null;
  shade: boolean;
  /** 模型里写了 force_translucent：按半透明画（不按贴图透明度推断） */
  translucent?: true;
  /** 模型的 light_emission（1–15）；只有模组方块带，带灯光的合成里这个面至少这么亮 */
  light?: number;
}

/** 一个 multipart 部件或整个 variants：多个带权重的选择，每个位置按哈希挑一个 */
export interface BakedPart {
  choices: { weight: number; quads: BakedQuad[] }[];
}

export type BakedFallback = null | 'catalog' | 'entity' | 'fluid' | 'particle' | 'placeholder' | 'hidden';

export interface BakedBlock {
  state: string;
  name: string;
  parts: BakedPart[];
  /** 6 位（按 FACES 的顺序）：哪些方向上是贴满边界的完整面（几何上；贴图是否全不透明由引擎再判断） */
  fullFaces: number;
  /** 流体（水、岩浆、含水方块里的水）：和同种流体相邻的面不画 */
  fluid: 'water' | 'lava' | null;
  fallback: BakedFallback;
  /** 方块目录里写的渲染类型（目录退路时）；null 由引擎按贴图透明度判断 */
  render: 'opaque' | 'cutout' | 'translucent' | null;
  /** 模型里写的粒子贴图（挖掉时的碎屑用） */
  particle?: string | undefined;
}

export const PLACEHOLDER_TEXTURE = 'allay:missing';

/** 宿主没有返回模型时也使用与资源栈相同的六面占位方块。 */
export function missingBlockModel(state: string): BakedBlock {
  const quads = placeholderQuads();
  return { state, name: state.split('[', 1)[0]!, parts: [{ choices: [{ weight: 1, quads }] }], fullFaces: computeFullFaces(quads), fluid: null, fallback: 'placeholder', render: 'opaque' };
}

function placeholderQuads(): BakedQuad[] {
  return cubeQuads(Object.fromEntries(FACES.map((f) => [f, PLACEHOLDER_TEXTURE])) as Record<Face, string>, {});
}

// ---- 几何 ----

/** 每个面的四个角（单位立方体上的 0/1 选择）：游戏的顺序，从面外看逆时针，角 0 是左上 */
const FACE_CORNERS: Record<Face, readonly (readonly [0 | 1, 0 | 1, 0 | 1])[]> = {
  down: [[0, 0, 1], [0, 0, 0], [1, 0, 0], [1, 0, 1]],
  up: [[0, 1, 0], [0, 1, 1], [1, 1, 1], [1, 1, 0]],
  north: [[1, 1, 0], [1, 0, 0], [0, 0, 0], [0, 1, 0]],
  south: [[0, 1, 1], [0, 0, 1], [1, 0, 1], [1, 1, 1]],
  west: [[0, 1, 0], [0, 0, 0], [0, 0, 1], [0, 1, 1]],
  east: [[1, 1, 1], [1, 0, 1], [1, 0, 0], [1, 1, 0]],
};

const DIR_VEC: Record<Face, readonly [number, number, number]> = { up: [0, 1, 0], down: [0, -1, 0], north: [0, 0, -1], south: [0, 0, 1], east: [1, 0, 0], west: [-1, 0, 0] };

function dirOf(v: readonly number[]): Face {
  const [x, y, z] = v.map((c) => Math.round(c)) as [number, number, number];
  for (const f of FACES) {
    const d = DIR_VEC[f];
    if (d[0] === x && d[1] === y && d[2] === z) return f;
  }
  return 'up';
}

/** 元素在某个面上的默认 UV（模型坐标，0–16；游戏的规则） */
export function defaultUv(face: Face, from: readonly number[], to: readonly number[]): [number, number, number, number] {
  const [x1, y1, z1] = from as [number, number, number];
  const [x2, y2, z2] = to as [number, number, number];
  switch (face) {
    case 'down':
      return [x1, 16 - z2, x2, 16 - z1];
    case 'up':
      return [x1, z1, x2, z2];
    case 'north':
      return [16 - x2, 16 - y2, 16 - x1, 16 - y1];
    case 'south':
      return [x1, 16 - y2, x2, 16 - y1];
    case 'west':
      return [z1, 16 - y2, z2, 16 - y1];
    case 'east':
      return [16 - z2, 16 - y2, 16 - z1, 16 - y1];
  }
}

type Vec = [number, number, number];

/** 这个面的长或宽是零（薄片的侧面） */
function flatFace(face: Face, from: readonly number[], to: readonly number[]): boolean {
  const normal = DIR_VEC[face].findIndex((v) => v !== 0);
  return [0, 1, 2].some((k) => k !== normal && from[k] === to[k]);
}

/** 绕轴旋转（右手，度），绕 origin */
function rotateAround(p: Vec, axis: 'x' | 'y' | 'z', deg: number, origin: Vec, rescale: number): Vec {
  const r = (deg * Math.PI) / 180;
  const c = Math.cos(r);
  const s = Math.sin(r);
  const [x, y, z] = [p[0] - origin[0], p[1] - origin[1], p[2] - origin[2]];
  let out: Vec;
  if (axis === 'x') out = [x, (y * c - z * s) * rescale, (y * s + z * c) * rescale];
  else if (axis === 'y') out = [(x * c + z * s) * rescale, y, (-x * s + z * c) * rescale];
  else out = [(x * c - y * s) * rescale, (x * s + y * c) * rescale, z];
  return [out[0] + origin[0], out[1] + origin[1], out[2] + origin[2]];
}

/** 方块状态里的整体旋转：先绕 X 再绕 Y，绕方块中心，角度取反（游戏的 rotationYXZ(-y, -x, 0)），只取 90 的倍数 */
function blockRotate(p: Vec, rx: number, ry: number): Vec {
  let q = p;
  if (rx) q = rotateAround(q, 'x', -rx, [8, 8, 8], 1);
  if (ry) q = rotateAround(q, 'y', -ry, [8, 8, 8], 1);
  return q;
}

function rotDir(d: Face, rx: number, ry: number): Face {
  let v: Vec = [...DIR_VEC[d]] as Vec;
  if (rx) v = rotateAround(v, 'x', -rx, [0, 0, 0], 1);
  if (ry) v = rotateAround(v, 'y', -ry, [0, 0, 0], 1);
  return dirOf(v);
}

const norm90 = (a: number) => ((Math.round(a / 90) * 90) % 360 + 360) % 360;

export interface ResolvedModel {
  textures: Map<string, string>;
  /** 写了 force_translucent 的贴图变量 */
  translucent?: Set<string>;
  elements: ElementJson[];
  /** 模型（或父模型）写了自定义加载器：画出来的只是它的一部分 */
  loader?: string;
}

/** 直接从贴图表和元素 JSON 拼一个模型（元素按 schema 校验，坏的丢掉）；测试和退路画法用 */
export function resolvedModel(textures: Readonly<Record<string, string>>, elements: readonly unknown[]): ResolvedModel {
  return { textures: new Map(Object.entries(textures)), elements: elements.flatMap((e) => {
    const r = ElementSchema.safeParse(e);
    return r.success ? [r.data] : [];
  }) };
}

export interface BakeWarnings {
  add(message: string): void;
}

/** 解析一个模型（parent 链、贴图变量）；读不到、成环、超深时为 null */
export class ModelLibrary {
  private readonly models = new Map<string, Promise<ResolvedModel | null>>();
  /** 读不到的模型 → 链上真正缺的那一个 */
  private readonly broken = new Map<string, string>();
  constructor(
    private readonly read: ReadJson,
    private readonly warn: BakeWarnings,
  ) {}

  resolve(modelId: string): Promise<ResolvedModel | null> {
    const id = normalizeId(modelId);
    if (!id) return Promise.resolve(null);
    let p = this.models.get(id);
    if (!p) {
      p = this.load(id, []);
      this.models.set(id, p);
    }
    return p;
  }

  /** resolve 返回 null 之后：缺的是哪个模型（可能是某一级父模型） */
  missingOf(modelId: string): string {
    const id = normalizeId(modelId);
    return (id && this.broken.get(id)) || modelId;
  }

  private async load(id: string, chain: string[]): Promise<ResolvedModel | null> {
    if (chain.includes(id)) {
      this.warn.add(`模型 parent 成环：${[...chain, id].join(' → ')}`);
      return null;
    }
    if (chain.length >= MAX_PARENT_DEPTH) {
      this.warn.add(`模型 parent 超过 ${MAX_PARENT_DEPTH} 层：${id}`);
      return null;
    }
    // 游戏内置的父模型没有文件、也没有元素
    if (id === 'minecraft:builtin/generated' || id === 'minecraft:builtin/entity' || id === 'minecraft:builtin/missing') return { textures: new Map(), elements: [] };
    const path = modelPath(id);
    const raw = path ? await this.read(path) : null;
    const parsed = ModelSchema.safeParse(raw);
    if (!parsed.success) {
      this.broken.set(chain[0] ?? id, id);
      return null;
    }
    return this.build(parsed.data, id, chain);
  }

  private async build(m: ModelJson, id: string, chain: string[]): Promise<ResolvedModel | null> {
    let base: ResolvedModel = { textures: new Map(), elements: [] };
    if (m.parent) {
      const pid = normalizeId(m.parent);
      const parent = pid ? await this.load(pid, [...chain, id]) : null;
      if (!parent) return null;
      base = parent;
    }
    const textures = new Map(base.textures);
    const translucent = new Set(base.translucent ?? []);
    for (const [k, v] of Object.entries(m.textures ?? {})) {
      if (typeof v === 'string') {
        textures.set(k, v);
        translucent.delete(k);
      } else {
        textures.set(k, v.sprite);
        if (v.force_translucent) translucent.add(k);
        else translucent.delete(k);
      }
    }
    let elements = base.elements;
    if (m.elements) {
      elements = [];
      for (const e of m.elements) {
        const r = ElementSchema.safeParse(e);
        if (r.success) elements.push(r.data);
      }
    }
    const loader = m.loader ?? base.loader;
    if (m.loader && !m.elements) {
      const part = await this.loaderPart(m, id, chain);
      // 内嵌模型没写的贴图变量用外层的
      if (part) return { ...part, textures: new Map([...textures, ...part.textures]), loader: m.loader };
    }
    return { textures, elements, translucent, ...(loader ? { loader } : {}) };
  }

  /** 自定义加载器的模型里第一个有元素的普通模型；都没有时为 null */
  private async loaderPart(m: ModelJson, id: string, chain: string[]): Promise<ResolvedModel | null> {
    if (chain.length >= MAX_PARENT_DEPTH) return null;
    for (const [key, v] of Object.entries(m).slice(0, 32)) {
      if (NOT_LOADER_PARTS.has(key)) continue;
      let part: ResolvedModel | null = null;
      if (typeof v === 'string') {
        const pid = normalizeId(v);
        if (pid && pid !== id && !chain.includes(pid)) part = await this.load(pid, [...chain, id]);
      } else {
        const inline = ModelSchema.safeParse(v);
        if (inline.success) part = await this.build(inline.data, id, [...chain, id]);
      }
      if (part && part.elements.length > 0) return part;
    }
    return null;
  }
}

/** #变量 → 贴图 ID；解析不到为 null。经过的变量里有 force_translucent 的，onTranslucent 被调用 */
export function resolveTexture(ref: string, textures: ReadonlyMap<string, string>, translucent?: ReadonlySet<string>, onTranslucent?: () => void): string | null {
  let cur = ref;
  for (let i = 0; i < MAX_TEXTURE_HOPS; i++) {
    if (!cur.startsWith('#')) return normalizeId(cur);
    if (translucent?.has(cur.slice(1))) onTranslucent?.();
    const next = textures.get(cur.slice(1));
    if (next === undefined) return null;
    cur = next;
  }
  return null;
}

function uvEquals(a: readonly number[], b: readonly number[]): boolean {
  return a.length === 4 && a.every((v, i) => Math.abs(v - b[i]!) < 1e-6);
}

/** 烘焙一个模型引用（带 x、y、uvlock）成面 */
export function bakeModel(model: ResolvedModel, ref: { x?: number; y?: number; uvlock?: boolean }, tintOf: (tintindex: number) => [number, number, number] | null, warn: BakeWarnings, opts: { light?: boolean } = {}): BakedQuad[] {
  const rx = norm90(ref.x ?? 0);
  const ry = norm90(ref.y ?? 0);
  const quads: BakedQuad[] = [];
  for (const el of model.elements) {
    const from = el.from;
    const to = el.to;
    if ([...from, ...to].some((v) => v < -16 || v > 32)) continue;
    const rot = el.rotation;
    const axis = rot?.axis === 'x' || rot?.axis === 'y' || rot?.axis === 'z' ? rot.axis : null;
    if (rot && rot.axis !== undefined && !axis) warn.add(`不认识的元素旋转写法：${JSON.stringify(rot).slice(0, 80)}`);
    const angle = axis ? (rot?.angle ?? 0) : 0;
    const rescale = axis && rot?.rescale && angle !== 0 ? 1 / Math.cos((angle * Math.PI) / 180) : 1;
    const origin = (rot?.origin ?? [8, 8, 8]) as Vec;
    const light = Math.min(15, Math.max(0, Math.round(el.light_emission ?? 0)));
    for (const [faceName, f] of Object.entries(el.faces)) {
      if (!(FACES as readonly string[]).includes(faceName)) continue;
      const face = faceName as Face;
      let forced = false;
      // 面上写的总是贴图变量，# 可以省（重质核心就是这么写的）。没有这个变量时当成贴图 ID
      const texture = resolveTexture(model.textures.has(f.texture) ? `#${f.texture}` : f.texture, model.textures, model.translucent, () => (forced = true));
      if (!texture) {
        // 薄片的侧面厚度是零，Blockbench 导出时写成 #missing：看不见，不算缺贴图
        if (flatFace(face, from, to)) continue;
        warn.add(`贴图变量解析不到：${f.texture}`);
      }
      // 角的位置
      const corners: Vec[] = FACE_CORNERS[face].map(([cx, cy, cz]) => {
        let p: Vec = [cx ? to[0] : from[0], cy ? to[1] : from[1], cz ? to[2] : from[2]];
        if (axis && angle !== 0) p = rotateAround(p, axis, angle, origin, 1);
        if (axis && rescale !== 1) {
          // rescale：在另两轴上相对 origin 放大（游戏的做法）
          const k = rescale;
          p = [axis === 'x' ? p[0] : origin[0] + (p[0] - origin[0]) * k, axis === 'y' ? p[1] : origin[1] + (p[1] - origin[1]) * k, axis === 'z' ? p[2] : origin[2] + (p[2] - origin[2]) * k];
        }
        return blockRotate(p, rx, ry);
      });
      const dir = rotDir(face, rx, ry);
      // UV（模型坐标 0–16，v 向下）
      const auto = defaultUv(face, from, to);
      let uv = f.uv ?? auto;
      let faceRot = norm90(f.rotation ?? 0);
      if (ref.uvlock && (rx || ry)) {
        if (uvEquals(uv, auto)) {
          // 自动 UV：按旋转后的元素在世界方向上重新投影（贴图不跟着转）
          const xs = corners.map((c) => c[0]);
          const ys = corners.map((c) => c[1]);
          const zs = corners.map((c) => c[2]);
          uv = defaultUv(dir, [Math.min(...xs), Math.min(...ys), Math.min(...zs)], [Math.max(...xs), Math.max(...ys), Math.max(...zs)]);
          faceRot = 0;
          // 重新按世界方向排角，让角 0 对上 uv 的左上
          const world = FACE_CORNERS[dir].map(([cx, cy, cz]) => [cx ? Math.max(...xs) : Math.min(...xs), cy ? Math.max(...ys) : Math.min(...ys), cz ? Math.max(...zs) : Math.min(...zs)] as Vec);
          corners.splice(0, 4, ...world);
        } else if (dir === 'up' || dir === 'down') {
          // 显式 UV 的顶面、底面：抵消 y 旋转（近似，docs/structures.md 5.3）
          faceRot = norm90(faceRot + (dir === 'up' ? ry : -ry));
        }
      }
      const [u1, v1, u2, v2] = uv as [number, number, number, number];
      const uvCorners: [number, number][] = [
        [u1, v1],
        [u1, v2],
        [u2, v2],
        [u2, v1],
      ];
      const shift = faceRot / 90;
      const pos: number[] = [];
      const uvs: number[] = [];
      for (let i = 0; i < 4; i++) {
        const c = corners[i]!;
        pos.push(c[0] / 16, c[1] / 16, c[2] / 16);
        const [u, v] = uvCorners[(i + shift) % 4]!;
        uvs.push(u / 16, 1 - v / 16);
      }
      const cullRaw = f.cullface === 'bottom' ? 'down' : f.cullface === 'top' ? 'up' : f.cullface;
      const cull = cullRaw && (FACES as readonly string[]).includes(cullRaw) ? rotDir(cullRaw as Face, rx, ry) : null;
      // 绕很远的轴转出去的、贴图坐标离谱的面不画（跨线程的边界不收，一个面不该连累整个结构）
      if (pos.some((v) => Math.abs(v) > MAX_QUAD_POS) || uvs.some((v) => Math.abs(v) > MAX_QUAD_UV)) continue;
      quads.push({ pos, uv: uvs, texture: texture ?? PLACEHOLDER_TEXTURE, cull, dir, tint: f.tintindex !== undefined && f.tintindex >= 0 ? tintOf(f.tintindex) : null, shade: el.shade !== false, ...(forced ? { translucent: true as const } : {}), ...(opts.light && light > 0 ? { light } : {}) });
    }
  }
  return quads;
}

// ---- 完整面（5.4） ----

/** 哪些方向上，cull 等于这个方向、贴在边界上的面合起来盖满整个 1 × 1（按 16 × 16 格判断） */
export function computeFullFaces(quads: readonly BakedQuad[]): number {
  let bits = 0;
  FACES.forEach((face, bit) => {
    const axis = face === 'east' || face === 'west' ? 0 : face === 'up' || face === 'down' ? 1 : 2;
    const plane = face === 'east' || face === 'up' || face === 'south' ? 1 : 0;
    const grid = new Uint8Array(256);
    for (const q of quads) {
      if (q.cull !== face || q.dir !== face) continue;
      const coords = [0, 1, 2, 3].map((i) => [q.pos[i * 3]!, q.pos[i * 3 + 1]!, q.pos[i * 3 + 2]!]);
      if (!coords.every((c) => Math.abs(c[axis]! - plane) < 1e-6)) continue;
      const [a, b] = axis === 0 ? [1, 2] : axis === 1 ? [0, 2] : [0, 1];
      const lo = (k: number) => Math.min(...coords.map((c) => c[k]!));
      const hi = (k: number) => Math.max(...coords.map((c) => c[k]!));
      // 不是 1/16 整数倍的保守处理：向内取整
      const a0 = Math.ceil(lo(a) * 16 - 1e-6);
      const a1 = Math.floor(hi(a) * 16 + 1e-6);
      const b0 = Math.ceil(lo(b) * 16 - 1e-6);
      const b1 = Math.floor(hi(b) * 16 + 1e-6);
      for (let i = Math.max(0, a0); i < Math.min(16, a1); i++) for (let j = Math.max(0, b0); j < Math.min(16, b1); j++) grid[i * 16 + j] = 1;
    }
    if (grid.every((v) => v === 1)) bits |= 1 << bit;
  });
  return bits;
}

// ---- 着色（5.6；表是自己写的） ----

const GRASS = new Set(['grass_block', 'short_grass', 'tall_grass', 'fern', 'large_fern', 'potted_fern', 'sugar_cane', 'bush']);
const FOLIAGE = new Set(['oak_leaves', 'jungle_leaves', 'acacia_leaves', 'dark_oak_leaves', 'mangrove_leaves', 'vine']);
const WATER = new Set(['water', 'water_cauldron', 'bubble_column']);

function hexRgb(hex: string): [number, number, number] {
  const n = parseInt(hex.slice(1), 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

/** 方块的着色（tintindex ≥ 0 的面乘它）；没有为 null。redstone、stem 的公式凭记忆（docs/decisions.md S2） */
export function blockTint(state: BlockState): [number, number, number] | null {
  const rl = parseResourceLocation(state.name);
  if (!rl || rl.ns !== 'minecraft') return null;
  const n = rl.path;
  const kind: TintKind | null = GRASS.has(n) ? 'grass' : FOLIAGE.has(n) ? 'foliage' : n === 'spruce_leaves' ? 'foliage_spruce' : n === 'birch_leaves' ? 'foliage_birch' : WATER.has(n) ? 'water' : null;
  if (kind) return hexRgb(TINTS[kind]);
  if (n === 'redstone_wire') {
    const power = Math.min(15, Math.max(0, Number(state.props.power ?? 0) || 0));
    const f = power / 15;
    const clamp = (v: number) => Math.min(1, Math.max(0, v));
    return [f * 0.6 + (f > 0 ? 0.4 : 0.3), clamp(f * f * 0.7 - 0.5), clamp(f * f * 0.6 - 0.7)];
  }
  if (n === 'melon_stem' || n === 'pumpkin_stem') {
    const age = Math.min(7, Math.max(0, Number(state.props.age ?? 0) || 0));
    return [(age * 32) / 255, (255 - age * 8) / 255, (age * 4) / 255];
  }
  if (n === 'attached_melon_stem' || n === 'attached_pumpkin_stem') return [224 / 255, 199 / 255, 28 / 255];
  if (n === 'lily_pad') return hexRgb('#208030');
  return null;
}

// ---- 退路（5.7） ----

function cubeQuads(tex: Record<Face, string>, tint: Partial<Record<Face, [number, number, number] | null>>, box: { from: Vec; to: Vec } = { from: [0, 0, 0], to: [16, 16, 16] }, cullAll = true): BakedQuad[] {
  const model: ResolvedModel = {
    textures: new Map(),
    elements: [
      {
        from: box.from,
        to: box.to,
        faces: Object.fromEntries(FACES.map((f) => [f, { texture: tex[f], ...(cullAll ? { cullface: f } : {}), ...(tint[f] ? { tintindex: FACES.indexOf(f) } : {}) }])),
      } as ElementJson,
    ],
  };
  return bakeModel(model, {}, (i) => tint[FACES[i]!] ?? null, { add: () => undefined });
}

/** 方块目录里的整方块（3.7）：贴图、侧面叠加层、着色 */
function catalogQuads(name: string): { quads: BakedQuad[]; render: 'opaque' | 'cutout' | 'translucent' } | null {
  const def = BLOCKS[name];
  if (!def) return null;
  const r = resolveBlockFaces(def);
  const tex = Object.fromEntries(FACES.map((f) => [f, r.faces[f].texture.includes(':') ? r.faces[f].texture : `minecraft:${r.faces[f].texture}`])) as Record<Face, string>;
  const tint = Object.fromEntries(FACES.map((f) => [f, r.faces[f].tint ? hexRgb(TINTS[r.faces[f].tint!]) : null]));
  const quads = cubeQuads(tex, tint);
  if (r.sideOverlay) {
    const o = r.sideOverlay;
    const otex = o.texture.includes(':') ? o.texture : `minecraft:${o.texture}`;
    const sides = cubeQuads(tex, {}).filter((q) => q.dir !== 'up' && q.dir !== 'down');
    for (const q of sides) quads.push({ ...q, texture: otex, tint: o.tint ? hexRgb(TINTS[o.tint]) : null });
  }
  return { quads, render: r.render };
}

/** 原版命名空间里游戏用代码画、我们不画的方块（只是空气，5.7）：十二种木头以外的告示牌 */
const HIDDEN_ENTITY_RE = /(?:^|_)(?:sign|hanging_sign|wall_sign|wall_hanging_sign)$/;

/**
 * 交给引擎按实体模型画的方块实体（5.7 第 2 项）：箱子、潜影盒、床、旗帜、头颅、潮涌核心、饰纹陶罐、钟、铜傀儡雕像、附魔台、讲台、告示牌（原版的十二种木头，立着、挂墙、悬挂）。
 * 钟、附魔台、讲台、刷怪笼、试炼刷怪笼的方块模型有面，照常烘焙，fallback 也标 entity，引擎把钟身、书加在后面（MODEL_AND_ENTITY）。
 * 宿主这边不知道实体模型，只给空的部件和 fallback 'entity'；引擎的 withBlockEntities 按方块状态换成模型摊成的面
 */
export const BLOCK_ENTITY_RE =
  /^(?:chest|trapped_chest|ender_chest|(?:waxed_)?(?:(?:exposed|weathered|oxidized)_)?copper_chest|(?:[a-z_]+_)?shulker_box|[a-z_]+_bed|[a-z_]+_(?:wall_)?banner|(?:skeleton|wither_skeleton|zombie|creeper|dragon|piglin|player)_(?:wall_)?(?:skull|head)|conduit|decorated_pot|bell|enchanting_table|lectern|(?:oak|spruce|birch|acacia|cherry|jungle|dark_oak|pale_oak|mangrove|bamboo|crimson|warped)_(?:wall_)?(?:hanging_)?sign|(?:waxed_)?(?:(?:exposed|weathered|oxidized)_)?copper_golem_statue)$/;

/** 方块模型有面、引擎再加实体模型的面的（钟身、附魔台和讲台上的书、刷怪笼里的生物）：部件照常烘焙，fallback 记 entity */
const MODEL_AND_ENTITY: ReadonlySet<string> = new Set(['minecraft:bell', 'minecraft:enchanting_table', 'minecraft:lectern', 'minecraft:spawner', 'minecraft:trial_spawner']);

/** 流体（5.7 第 3 项）：高度按 level，顶面 still、侧面 flow（取上半），水按 water 着色 */
function fluidQuads(kind: 'water' | 'lava', level: number): BakedQuad[] {
  const h = level >= 8 ? 16 : Math.max(2, ((8 - level) / 8) * 14);
  const still = `minecraft:block/${kind}_still`;
  const flow = `minecraft:block/${kind}_flow`;
  const tint = kind === 'water' ? hexRgb(TINTS.water) : null;
  const model: ResolvedModel = {
    textures: new Map(),
    elements: [
      {
        from: [0, 0, 0],
        to: [16, h, 16],
        faces: {
          up: { texture: still, ...(tint ? { tintindex: 0 } : {}), cullface: 'up' },
          down: { texture: still, ...(tint ? { tintindex: 0 } : {}), cullface: 'down' },
          ...Object.fromEntries((['north', 'south', 'east', 'west'] as const).map((f) => [f, { texture: flow, uv: [0, 0, 8, h / 2], cullface: f, ...(tint ? { tintindex: 0 } : {}) }])),
        },
      } as ElementJson,
    ],
  };
  // 顶面低于 1 时不该和上面的方块互相剔除：只有满高时 up 才是 cullface
  const quads = bakeModel(model, {}, () => tint, { add: () => undefined });
  if (h < 16) for (const q of quads) if (q.dir === 'up') q.cull = null;
  return quads;
}

// ---- 入口 ----

export interface BakeResult {
  blocks: (BakedBlock | null)[];
  /** 和 blocks 同序：这个状态哪里画不出来（贴图在不在这里不知道，见 block-report.ts） */
  issues: (BlockIssue | null)[];
  /** 和 blocks 同序：有要染色的面、但颜色写在模组代码里，按原贴图画 */
  untinted: boolean[];
  warnings: string[];
}

class WarnSet implements BakeWarnings {
  readonly list: string[] = [];
  private readonly seen = new Set<string>();
  add(message: string): void {
    if (this.seen.has(message) || this.list.length >= 100) return;
    this.seen.add(message);
    this.list.push(message);
  }
}

/** 方块改名（3.6，挪到这里：找不到模型时再试新名字；自己写的对照，按公开的更新日志） */
export const BLOCK_RENAMES: Readonly<Record<string, string>> = {
  'minecraft:grass': 'minecraft:short_grass',
  'minecraft:chain': 'minecraft:iron_chain',
  'minecraft:iron_chain': 'minecraft:chain',
};

async function readBlockstate(read: ReadJson, name: string): Promise<{ name: string; json: Record<string, unknown> } | null> {
  for (const candidate of [name, BLOCK_RENAMES[name]]) {
    if (!candidate) continue;
    const path = blockstatePath(candidate);
    const json = path ? await read(path) : null;
    if (json && typeof json === 'object' && !Array.isArray(json)) return { name: candidate, json: json as Record<string, unknown> };
  }
  return null;
}

/**
 * 把调色板里的方块状态烘焙成面（palette[0] 是空气，结果是 null）。
 * read 读资源栈里的 JSON（一般是 createBatchedJsonReader 包过的 readMany）
 */
export async function bakeBlockStates(palette: readonly string[], read: ReadJson): Promise<BakeResult> {
  const warn = new WarnSet();
  const lib = new ModelLibrary(read, warn);
  const fallbackCount = new Map<string, string[]>();
  const note = (kind: string, name: string) => {
    let l = fallbackCount.get(kind);
    if (!l) fallbackCount.set(kind, (l = []));
    if (!l.includes(name)) l.push(name);
  };

  const issues: (BlockIssue | null)[] = palette.map(() => null);
  const untinted: boolean[] = palette.map(() => false);

  const bakeOne = async (stateText: string, index: number): Promise<BakedBlock | null> => {
    const state = parseBlockState(stateText);
    if (!state || state.name === 'minecraft:air') return null;
    const base = { state: stateText, name: state.name };
    const vanilla = state.name.startsWith('minecraft:');
    const tint = blockTint(state);
    const waterlogged = state.props.waterlogged === 'true';
    const extra = waterlogged ? fluidQuads('water', 0) : [];
    let particle: string | null = null;
    const finish = (parts: BakedPart[], fallback: BakedFallback, render: BakedBlock['render'] = null, fluid: BakedBlock['fluid'] = null): BakedBlock => {
      if (extra.length) parts = [...parts, { choices: [{ weight: 1, quads: extra }] }];
      const first = parts.flatMap((p) => p.choices[0]?.quads ?? []);
      // 有多个带权重的变体时，只有每个变体换进去都完整的方向才算完整（保守）
      let full = computeFullFaces(first);
      parts.forEach((p, pi) => {
        for (const c of p.choices.slice(1)) full &= computeFullFaces(parts.flatMap((q, qi) => (qi === pi ? c.quads : (q.choices[0]?.quads ?? []))));
      });
      return { ...base, parts, fullFaces: fluid ? 0 : full, fluid: fluid ?? (waterlogged ? 'water' : null), fallback, render, ...(particle ? { particle } : {}) };
    };
    if (state.name === 'minecraft:water' || state.name === 'minecraft:lava') {
      const kind = state.name === 'minecraft:water' ? 'water' : 'lava';
      return finish([{ choices: [{ weight: 1, quads: fluidQuads(kind, Number(state.props.level ?? 0) || 0) }] }], 'fluid', kind === 'water' ? 'translucent' : 'opaque', kind);
    }
    const bs = await readBlockstate(read, state.name);
    let refs: ModelRef[][] = [];
    if (bs) {
      const variants = bs.json.variants;
      const multipart = bs.json.multipart;
      if (variants && typeof variants === 'object' && !Array.isArray(variants)) {
        const key = pickVariantKey(Object.keys(variants as Record<string, unknown>), state.props);
        if (key !== null) {
          const r = ApplySchema.safeParse((variants as Record<string, unknown>)[key]);
          if (r.success) refs = [Array.isArray(r.data) ? r.data : [r.data]];
        }
      } else if (Array.isArray(multipart)) {
        // 缺属性时（结构文件、编辑器方块面板里只有方块名）补常见默认值再判断条件；墙的默认是有柱子（up=true）
        const mpProps: Record<string, string> = { ...COMMON_DEFAULT_PROPS, ...(/_wall$/.test(state.name) ? { up: 'true' } : {}), ...state.props };
        for (const item of multipart.slice(0, 512)) {
          if (!item || typeof item !== 'object') continue;
          const it = item as Record<string, unknown>;
          if (!whenMatches(it.when, mpProps)) continue;
          const r = ApplySchema.safeParse(it.apply);
          if (r.success) refs.push(Array.isArray(r.data) ? r.data : [r.data]);
        }
      }
    }
    // 方块实体：模型里只有 particle，没有元素
    const parts: BakedPart[] = [];
    const missing: string[] = [];
    let loader = false;
    for (const group of refs) {
      const choices: BakedPart['choices'] = [];
      for (const ref of group) {
        const model = await lib.resolve(ref.model);
        if (!model) {
          warn.add(`模型读不到：${ref.model}`);
          missing.push(lib.missingOf(ref.model));
          continue;
        }
        particle ??= model.textures.has('particle') ? resolveTexture('#particle', model.textures) : null;
        loader ||= model.loader !== undefined;
        const tintOf = () => {
          if (!tint && !vanilla) untinted[index] = true;
          return tint;
        };
        const quads = bakeModel(model, ref, tintOf, warn, { light: !vanilla });
        choices.push({ weight: ref.weight ?? 1, quads });
      }
      if (choices.length > 0) parts.push({ choices });
    }
    if (parts.some((p) => p.choices.some((c) => c.quads.length > 0))) {
      if (missing.length > 0) issues[index] = { problem: 'missing-model', drawn: 'partial', missing };
      else if (loader) issues[index] = { problem: 'code-rendered', drawn: 'partial', missing: [] };
      return finish(parts, MODEL_AND_ENTITY.has(state.name) ? 'entity' : null);
    }
    if (bs && parts.length > 0 && refs.length > 0) {
      // 模型读到了、但没有元素：方块实体。原版命名空间里有实体模型的交给引擎；原版命名空间里别的告示牌不画。模组的一律用粒子贴图画成整方块，没有粒子贴图的画占位方块：不能变成空气
      const short = state.name.replace(/^minecraft:/, '');
      if (state.name.startsWith('minecraft:') && BLOCK_ENTITY_RE.test(short)) {
        note('entity', state.name);
        return finish([], 'entity');
      }
      if (vanilla && HIDDEN_ENTITY_RE.test(short)) {
        note('hidden', state.name);
        issues[index] = { problem: 'code-rendered', drawn: 'nothing', missing: [] };
        return finish([], 'hidden');
      }
      // 世界里看不见的方块：粒子贴图取的是物品图标（原版的光源、屏障和照它们写的模组方块都这样）。画成方块会挡住后面的东西
      if (!vanilla && particle && /^[^:]+:item\//.test(particle)) {
        note('hidden', state.name);
        issues[index] = { problem: 'code-rendered', drawn: 'nothing', missing: [] };
        return finish([], 'hidden');
      }
      if (particle) {
        note('particle', state.name);
        issues[index] = { problem: 'code-rendered', drawn: 'particle', missing };
        return finish([{ choices: [{ weight: 1, quads: cubeQuads(Object.fromEntries(FACES.map((f) => [f, particle!])) as Record<Face, string>, {}) }] }], 'particle');
      }
    }
    if (bs && refs.length === 0 && parts.length === 0 && bs.json.multipart) {
      // multipart 一个部件都不生效（例如孤立的栅栏柱以外什么都没有）：什么都不画
      return finish([], null);
    }
    const cat = catalogQuads(state.name);
    if (cat) {
      note('catalog', state.name);
      return finish([{ choices: [{ weight: 1, quads: cat.quads }] }], 'catalog', cat.render);
    }
    note('placeholder', state.name);
    issues[index] = { problem: missing.length > 0 ? 'missing-model' : parts.length > 0 ? 'code-rendered' : 'no-blockstate', drawn: 'placeholder', missing };
    return finish([{ choices: [{ weight: 1, quads: placeholderQuads() }] }], 'placeholder', 'opaque');
  };

  const blocks = await Promise.all(palette.map((s, i) => bakeOne(s, i).catch(() => null)));
  const labels: Record<string, string> = { hidden: '不画（游戏用代码画）', entity: '按实体模型画（方块实体）', particle: '按粒子贴图画成整方块', catalog: '按应用自带的方块目录画', placeholder: '找不到模型，画成占位方块' };
  const summary: string[] = [];
  for (const [kind, names] of fallbackCount) summary.push(`${names.length} 种方块${labels[kind] ?? kind}：${names.slice(0, 8).join('、')}${names.length > 8 ? '…' : ''}`);
  return { blocks, issues, untinted, warnings: [...summary, ...warn.list] };
}

// ---- 跨线程的边界（宿主 → 引擎 Worker）：逐项校验烘焙结果 ----

const faceEnum = z.enum(FACES);
const rgb = z.tuple([z.number().min(0).max(1), z.number().min(0).max(1), z.number().min(0).max(1)]);
const QuadSchema = z.strictObject({
  pos: z.array(z.number().min(-MAX_QUAD_POS).max(MAX_QUAD_POS)).length(12),
  uv: z.array(z.number().min(-MAX_QUAD_UV).max(MAX_QUAD_UV)).length(8),
  texture: z.string().min(1).max(256),
  cull: faceEnum.nullable(),
  dir: faceEnum,
  tint: rgb.nullable(),
  shade: z.boolean(),
  translucent: z.literal(true).optional(),
  light: z.int().min(1).max(15).optional(),
});
const BakedBlockSchema = z.strictObject({
  state: z.string().max(4096),
  name: z.string().max(256),
  parts: z.array(z.strictObject({ choices: z.array(z.strictObject({ weight: z.int().min(1), quads: z.array(QuadSchema).max(MAX_ELEMENTS * 6) })).min(1).max(256) })).max(512),
  fullFaces: z.int().min(0).max(63),
  fluid: z.enum(['water', 'lava']).nullable(),
  fallback: z.enum(['catalog', 'entity', 'fluid', 'particle', 'placeholder', 'hidden']).nullable(),
  render: z.enum(['opaque', 'cutout', 'translucent']).nullable(),
  particle: z.string().min(1).max(256).optional(),
});
/** 烘焙结果（和调色板同长，空气是 null） */
export const BakedBlocksSchema = z.array(BakedBlockSchema.nullable()).max(65_535);
