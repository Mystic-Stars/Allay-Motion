// .bbmodel（Blockbench 工程文件）的读取（docs/model-editor.md）：外部文件 → 校验过、和写法版本无关的 ModelData。
// 只按公开的文件格式写，不含 Blockbench 的代码。单位是模型像素（16 像素一格），y 朝上，右手系，正面朝北（−z）。
// 不支持的内容都记进 issues，由界面列给用户；坏文件抛 ModelFileError，带上错在哪里。
import { z } from 'zod';
import { compileMolang, MAX_MOLANG_LENGTH, MolangError } from './molang';
import { readPngHeader } from './png';

export const MAX_MODEL_BYTES = 32 * 1024 * 1024;
export const MODEL_LIMITS = {
  bones: 1024,
  elements: 4096,
  faces: 32_768,
  textures: 64,
  /** 贴图的最大边长，和所有贴图加起来的像素数 */
  textureSide: 4096,
  texturePixels: 4096 * 4096 * 2,
  animations: 256,
  keyframes: 65_536,
  depth: 64,
} as const;
/** 读得了的最高大版本（meta.format_version） */
const MAX_FORMAT_MAJOR = 5;

export const MODEL_ISSUES = [
  'element', 'texture-external', 'texture-format', 'texture-animated', 'texture-layered', 'texture-pbr', 'untextured', 'face', 'shade', 'binding',
  'molang', 'molang-invalid', 'interpolation', 'rotation-space', 'animator', 'anim-timing', 'anim-controllers', 'display',
] as const;
export type ModelIssueCode = (typeof MODEL_ISSUES)[number];

export type ModelFileErrorCode = 'too-large' | 'not-json' | 'not-model' | 'too-new' | 'invalid' | 'limit' | 'bad-texture';

export class ModelFileError extends Error {
  constructor(readonly code: ModelFileErrorCode, readonly detail: string) {
    super(`${code}: ${detail}`);
  }
}

// ---- 归一后的样子（也是交给引擎的载荷，引擎再校验一次）----

const num = z.number().min(-1e6).max(1e6);
const vec3 = z.tuple([num, num, num]);
const vec2 = z.tuple([num, num]);
const label = z.string().max(256);
const value = z.union([num, z.string().max(MAX_MOLANG_LENGTH + 8)]);
const values = z.tuple([value, value, value]);
export const MODEL_CHANNELS = ['rotation', 'position', 'scale'] as const;
export const MODEL_LOOPS = ['once', 'loop', 'hold'] as const;

export const ModelKeySchema = z.strictObject({
  t: z.number().min(0).max(36_000),
  ease: z.enum(['linear', 'step', 'catmullrom', 'bezier']),
  /** 到这个键之前、离开这个键之后的值（跳变的键两个不一样） */
  pre: values,
  post: values,
  /** 贝塞尔手柄：[左时间, 左值, 右时间, 右值]，都是相对这个键的偏移 */
  handles: z.tuple([vec3, vec3, vec3, vec3]).optional(),
});
export type ModelKey = z.infer<typeof ModelKeySchema>;

export const ModelDataSchema = z
  .strictObject({
    format: z.string().max(64),
    bones: z.array(z.strictObject({ name: label, parent: z.int().min(-1), origin: vec3, rotation: vec3, visible: z.boolean() })).max(MODEL_LIMITS.bones),
    /** 一个元素一项：bone 是所在的骨骼（−1 是根），顶点相对 origin */
    parts: z.array(z.strictObject({
      bone: z.int().min(-1), origin: vec3, rotation: vec3, scale: vec3,
      faces: z.array(z.strictObject({
        texture: z.int().min(-1),
        normals: z.array(vec3).min(3).max(4),
        points: z.array(vec3).min(3).max(4),
        /** 0–1，v 朝下 */
        uv: z.array(vec2).min(3).max(4),
      })).max(MODEL_LIMITS.faces),
    })).max(MODEL_LIMITS.elements),
    textures: z.array(z.strictObject({
      name: label, width: z.int().min(1).max(MODEL_LIMITS.textureSide), height: z.int().min(1).max(MODEL_LIMITS.textureSide),
      mode: z.enum(['default', 'emissive', 'additive']),
    })).max(MODEL_LIMITS.textures),
    animations: z.array(z.strictObject({
      name: label, length: z.number().min(0).max(36_000), loop: z.enum(MODEL_LOOPS), override: z.boolean(), weight: value,
      tracks: z.array(z.strictObject({ bone: z.int().min(0), channel: z.enum(MODEL_CHANNELS), keys: z.array(ModelKeySchema).min(1).max(MODEL_LIMITS.keyframes) })).max(MODEL_LIMITS.bones * 3),
    })).max(MODEL_LIMITS.animations),
    /** 顶点的范围（没摆动作时，模型坐标） */
    bounds: z.strictObject({ min: vec3, max: vec3 }),
  })
  .superRefine((m, ctx) => {
    const bad = (path: (string | number)[], message: string) => ctx.addIssue({ code: 'custom', path, message });
    m.bones.forEach((b, i) => { if (b.parent >= i) bad(['bones', i, 'parent'], 'a parent must come before its children'); });
    let faces = 0;
    m.parts.forEach((p, i) => {
      if (p.bone >= m.bones.length) bad(['parts', i, 'bone'], 'unknown bone');
      faces += p.faces.length;
      for (const f of p.faces) if (f.texture >= m.textures.length || f.points.length !== f.uv.length || f.points.length !== f.normals.length) bad(['parts', i, 'faces'], 'bad face');
    });
    if (faces > MODEL_LIMITS.faces) bad(['parts'], 'too many faces');
    let keys = 0;
    m.animations.forEach((a, i) => a.tracks.forEach((t, j) => {
      keys += t.keys.length;
      if (t.bone >= m.bones.length) bad(['animations', i, 'tracks', j, 'bone'], 'unknown bone');
      if (t.keys.some((k, n) => n > 0 && k.t < t.keys[n - 1]!.t)) bad(['animations', i, 'tracks', j, 'keys'], 'keys must be sorted');
    }));
    if (keys > MODEL_LIMITS.keyframes) bad(['animations'], 'too many keyframes');
  });
export type ModelData = z.infer<typeof ModelDataSchema>;
type Vec3 = [number, number, number];

export interface ModelIssue {
  code: ModelIssueCode;
  count: number;
  /** 前几个例子（元素类型、贴图名、表达式里的名字） */
  names: string[];
}

export interface ParsedModel {
  data: ModelData;
  /** 和 data.textures 一一对应的 PNG 原字节（还没解码，大小已经查过） */
  images: Uint8Array[];
  /** 和 data.textures 一一对应：是文件里 textures 的第几项 */
  sources: number[];
  issues: ModelIssue[];
}

// ---- 文件的样子：只写用到的字段，多出来的不管 ----

const n = z.number();
const v3 = z.tuple([n, n, n]).rest(z.unknown()).transform(([a, b, c]): Vec3 => [a, b, c]);
const looseNumber = z.union([n, z.string()]);
const textureRef = z.union([n, z.string(), z.literal(false), z.null()]).optional();
const CubeFaceFile = z.looseObject({ uv: z.tuple([n, n, n, n]).optional(), texture: textureRef, rotation: n.optional(), enabled: z.boolean().optional() });
const ElementBase = z.looseObject({
  type: z.string().max(64).default('cube'), uuid: z.string().max(128).optional(), name: z.string().optional(),
  origin: v3.default([0, 0, 0]), rotation: v3.default([0, 0, 0]), visibility: z.boolean().default(true),
});
const CubeFile = ElementBase.extend({
  from: v3, to: v3, inflate: n.default(0), stretch: v3.default([1, 1, 1]), rescale: z.boolean().default(false), shade: z.boolean().default(true),
  box_uv: z.boolean().optional(), uv_offset: z.tuple([n, n]).default([0, 0]), mirror_uv: z.boolean().default(false),
  faces: z.partialRecord(z.enum(['north', 'east', 'south', 'west', 'up', 'down']), CubeFaceFile).default({}),
});
const MeshFile = ElementBase.extend({
  vertices: z.record(z.string(), v3), shading: z.string().optional(),
  faces: z.record(z.string(), z.looseObject({ vertices: z.array(z.string()), uv: z.record(z.string(), z.tuple([n, n]).rest(z.unknown())).default({}), texture: textureRef })),
});
const GroupFile = z.looseObject({
  uuid: z.string().max(128), name: z.string().default('bone'), origin: v3.default([0, 0, 0]), rotation: v3.default([0, 0, 0]), visibility: z.boolean().default(true),
  texture: textureRef, bedrock_binding: z.string().optional(),
});
const TextureFile = z.looseObject({
  uuid: z.string().optional(), id: z.union([z.string(), n]).optional(), name: z.string().default('texture'), source: z.string().optional(),
  uv_width: n.optional(), uv_height: n.optional(), render_mode: z.string().optional(), pbr_channel: z.string().optional(), use_as_default: z.boolean().optional(),
});
const handle = z.array(n).optional();
const KeyframeFile = z.looseObject({
  channel: z.string(), time: n, interpolation: z.string().default('linear'), data_points: z.array(z.looseObject({ x: looseNumber.optional(), y: looseNumber.optional(), z: looseNumber.optional() })).default([]),
  bezier_left_time: handle, bezier_left_value: handle, bezier_right_time: handle, bezier_right_value: handle,
});
const AnimationFile = z.looseObject({
  name: z.string().default('animation'), loop: z.union([z.string(), z.boolean()]).default('once'), length: n.default(0), override: z.boolean().default(false),
  blend_weight: looseNumber.default(''), start_delay: looseNumber.default(''), loop_delay: looseNumber.default(''), anim_time_update: looseNumber.default(''),
  animators: z.record(z.string(), z.looseObject({ type: z.string().default('bone'), rotation_global: z.boolean().default(false), quaternion_interpolation: z.boolean().default(false), keyframes: z.array(KeyframeFile).default([]) })).default({}),
});
const ModelFile = z.looseObject({
  meta: z.looseObject({ format_version: z.union([z.string(), n]).optional(), model_format: z.string().max(64).optional(), box_uv: z.boolean().optional(), bone_rig: z.boolean().optional() }),
  resolution: z.looseObject({ width: n.positive(), height: n.positive() }).default({ width: 16, height: 16 }),
  elements: z.array(z.unknown()).optional(), cubes: z.array(z.unknown()).optional(), groups: z.array(z.unknown()).default([]), outliner: z.array(z.unknown()).default([]),
  textures: z.array(TextureFile).default([]), animations: z.array(AnimationFile).default([]), animation_controllers: z.array(z.unknown()).default([]),
  display: z.record(z.string(), z.unknown()).default({}),
});

/** 工程格式里影响画面的几条规则。没列出的（插件定义的）按 free */
interface FormatRules {
  /** 不分面选贴图，都用第一张（或标为默认的那张） */
  singleTexture?: boolean;
  /** UV 按每张贴图自己的尺寸算 */
  textureUv?: boolean;
  animatedTextures?: boolean;
  /** 组不带变换，网格从 0–16 而不是以原点为中心 */
  block?: boolean;
  floatBoxUv?: boolean;
  quads?: boolean;
}
const FORMATS: Readonly<Record<string, FormatRules>> = {
  free: { textureUv: true, animatedTextures: true },
  java_block: { block: true, animatedTextures: true },
  bedrock: { singleTexture: true, animatedTextures: true },
  bedrock_old: { singleTexture: true, animatedTextures: true },
  bedrock_block: { animatedTextures: true },
  modded_entity: { singleTexture: true, floatBoxUv: true },
  skin: { singleTexture: true },
  optifine_entity: { textureUv: true },
  optifine_part: { textureUv: true },
};

function versionOf(raw: string | number | undefined): number[] {
  return String(raw ?? '0').split('.').map((p) => Number.parseInt(p, 10) || 0);
}
const before = (v: readonly number[], major: number, minor: number) => v[0]! < major || (v[0] === major && (v[1] ?? 0) < minor);

const BASE64 = new Map([...'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'].map((c, i) => [c.charCodeAt(0), i]));

function decodeBase64(text: string): Uint8Array | null {
  const body = text.replace(/=+$/, '');
  const out = new Uint8Array(Math.floor((body.length * 3) / 4));
  let bits = 0;
  let held = 0;
  let at = 0;
  for (let i = 0; i < body.length; i++) {
    const v = BASE64.get(body.charCodeAt(i));
    if (v === undefined) return null;
    held = ((held << 6) | v) & 0xffffff;
    bits += 6;
    if (bits >= 8) out[at++] = (held >> (bits -= 8)) & 255;
  }
  return out;
}

function check<T>(schema: z.ZodType<T>, raw: unknown, where: string): T {
  const r = schema.safeParse(raw);
  if (r.success) return r.data;
  const first = r.error.issues[0];
  throw new ModelFileError('invalid', `${[where, ...(first?.path ?? [])].filter((p) => p !== '').join('.')}: ${first?.message ?? 'invalid'}`.slice(0, 300));
}

const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const unit = (a: Vec3): Vec3 => {
  const l = Math.hypot(...a);
  return l > 0 ? [a[0] / l, a[1] / l, a[2] / l] : [0, 1, 0];
};

/** 每个面的四个角（从外面看：左上、右上、左下、右下），每个坐标取最小（0）还是最大（1） */
const CUBE_FACES = {
  east: { normal: [1, 0, 0], corners: [[1, 1, 1], [1, 1, 0], [1, 0, 1], [1, 0, 0]] },
  west: { normal: [-1, 0, 0], corners: [[0, 1, 0], [0, 1, 1], [0, 0, 0], [0, 0, 1]] },
  up: { normal: [0, 1, 0], corners: [[0, 1, 0], [1, 1, 0], [0, 1, 1], [1, 1, 1]] },
  down: { normal: [0, -1, 0], corners: [[0, 0, 1], [1, 0, 1], [0, 0, 0], [1, 0, 0]] },
  south: { normal: [0, 0, 1], corners: [[0, 1, 1], [1, 1, 1], [0, 0, 1], [1, 0, 1]] },
  north: { normal: [0, 0, -1], corners: [[1, 1, 0], [0, 1, 0], [1, 0, 0], [0, 0, 0]] },
} as const;
type FaceName = keyof typeof CUBE_FACES;
const FACE_NAMES = Object.keys(CUBE_FACES) as FaceName[];

/** 盒式 UV 的展开：宽 x、高 y、深 z 的长方体六个面在贴图上的 [u0, v0, u1, v1] */
function boxUv([x, y, z]: Vec3, [u, v]: readonly [number, number], mirror: boolean): Record<FaceName, [number, number, number, number]> {
  const side = (from: number, width: number): [number, number, number, number] => (mirror ? [u + from + width, v + z, u + from, v + z + y] : [u + from, v + z, u + from + width, v + z + y]);
  const [east, west] = [side(0, z), side(z + x, z)];
  // 顶面、底面从北边往下看，左右是反的
  const cap = (from: number, v0: number, v1: number): [number, number, number, number] => (mirror ? [u + from, v0, u + from + x, v1] : [u + from + x, v0, u + from, v1]);
  return { east: mirror ? west : east, west: mirror ? east : west, north: side(z, x), south: side(2 * z + x, x), up: cap(z, v + z, v), down: cap(z + x, v, v + z) };
}

/** 四边形的四个顶点排成绕一圈的顺序（文件里的顺序可能是交叉的） */
function ringOrder(p: readonly Vec3[]): number[] {
  if (p.length < 4) return p.map((_, i) => i);
  // 顶点 c 和 top 在直线 a–b 的两侧时，a–b 是对角线
  const crosses = (a: Vec3, b: Vec3, top: Vec3, c: Vec3) => {
    const d = unit(sub(b, a));
    const away = (q: Vec3): Vec3 => {
      const r = sub(q, a);
      const k = dot(r, d);
      return [r[0] - d[0] * k, r[1] - d[1] * k, r[2] - d[2] * k];
    };
    return dot(away(top), away(c)) < 0;
  };
  if (crosses(p[1]!, p[2]!, p[0]!, p[3]!)) return [2, 0, 1, 3];
  if (crosses(p[0]!, p[1]!, p[2]!, p[3]!)) return [0, 2, 1, 3];
  return [0, 1, 2, 3];
}

class Issues {
  private readonly map = new Map<ModelIssueCode, ModelIssue>();
  add(code: ModelIssueCode, name = ''): void {
    let i = this.map.get(code);
    if (!i) this.map.set(code, (i = { code, count: 0, names: [] }));
    i.count++;
    const short = name.slice(0, 64);
    if (short && i.names.length < 5 && !i.names.includes(short)) i.names.push(short);
  }
  list(): ModelIssue[] {
    return [...this.map.values()];
  }
}

/** 读一个 .bbmodel 的文字（UTF-8 由调用方解码）。坏文件抛 ModelFileError */
export function parseBbmodel(source: string): ParsedModel {
  if (source.length > MAX_MODEL_BYTES) throw new ModelFileError('too-large', `${source.length}`);
  let raw: unknown;
  try {
    raw = JSON.parse(source.replace(/^\uFEFF/, ''));
  } catch {
    throw new ModelFileError('not-json', '');
  }
  if (typeof raw !== 'object' || raw === null || typeof (raw as { meta?: unknown }).meta !== 'object' || (raw as { meta?: unknown }).meta === null) throw new ModelFileError('not-model', 'meta');
  const file = check(ModelFile, raw, '');
  const version = versionOf(file.meta.format_version);
  if (version[0]! > MAX_FORMAT_MAJOR) throw new ModelFileError('too-new', String(file.meta.format_version));
  const format = file.meta.model_format ?? (file.meta.bone_rig ? 'bedrock_old' : 'java_block');
  const rules = FORMATS[format] ?? FORMATS.free!;
  const issues = new Issues();
  const limit = (what: 'bones' | 'elements' | 'faces' | 'textures' | 'animations' | 'keyframes', count: number) => {
    if (count > MODEL_LIMITS[what]) throw new ModelFileError('limit', `${what} ${count} > ${MODEL_LIMITS[what]}`);
  };

  // 贴图
  limit('textures', file.textures.length);
  const textures: ModelData['textures'] = [];
  const images: Uint8Array[] = [];
  const sources: number[] = [];
  /** 文件里的第几张 → data.textures 的下标；用不了的是 −1 */
  const slots: number[] = [];
  /** 每张贴图的 UV 尺寸和横条动画的帧数 */
  const uvSizes: { w: number; h: number; frames: number }[] = [];
  let pixels = 0;
  for (const t of file.textures) {
    slots.push(-1);
    const name = t.name.slice(0, 256);
    if (t.pbr_channel && t.pbr_channel !== 'color') {
      issues.add('texture-pbr', name);
      continue;
    }
    const m = /^data:([a-z/+.-]+);base64,/i.exec(t.source?.slice(0, 64) ?? '');
    if (!m) {
      issues.add('texture-external', name);
      continue;
    }
    if (m[1]!.toLowerCase() !== 'image/png') {
      issues.add('texture-format', name);
      continue;
    }
    const bytes = decodeBase64(t.source!.slice(m[0].length));
    const head = bytes && readPngHeader(bytes);
    if (!bytes || !head) throw new ModelFileError('bad-texture', name);
    const { width, height } = head;
    pixels += width * height;
    if (width < 1 || height < 1 || width > MODEL_LIMITS.textureSide || height > MODEL_LIMITS.textureSide || pixels > MODEL_LIMITS.texturePixels) throw new ModelFileError('limit', `texture ${name} ${width}×${height}`);
    if (t.render_mode === 'layered') issues.add('texture-layered', name);
    const own = rules.textureUv && (t.uv_width ?? 0) > 0 && (t.uv_height ?? 0) > 0;
    const w = own ? t.uv_width! : file.resolution.width;
    const h = own ? t.uv_height! : file.resolution.height;
    const frames = rules.animatedTextures ? Math.max(1, Math.ceil((w / h) * (height / width) - 0.05)) : 1;
    if (frames > 1) issues.add('texture-animated', name);
    slots[slots.length - 1] = textures.length;
    uvSizes.push({ w, h, frames });
    textures.push({ name, width, height, mode: t.render_mode === 'emissive' || t.render_mode === 'additive' ? t.render_mode : 'default' });
    images.push(bytes);
    sources.push(slots.length - 1);
  }
  const marked = file.textures.findIndex((t) => t.use_as_default);
  const fallback = slots[marked >= 0 ? marked : 0] ?? -1;
  const textureOf = (ref: z.infer<typeof textureRef>): number => {
    if (rules.singleTexture) return fallback;
    if (typeof ref === 'number') return slots[ref] ?? -1;
    if (typeof ref === 'string') {
      const i = file.textures.findIndex((t) => t.uuid === ref || String(t.id) === ref.replace(/^#/, ''));
      return i >= 0 ? slots[i]! : -1;
    }
    return -1;
  };

  // 骨骼：5.0 起组单独放在 groups 里、大纲只留编号；以前整个写在大纲里
  const elements = new Map<string, unknown>();
  const list = file.elements ?? file.cubes ?? [];
  limit('elements', list.length);
  list.forEach((e, i) => elements.set(typeof (e as { uuid?: unknown } | null)?.uuid === 'string' ? (e as { uuid: string }).uuid : `#${i}`, e));
  limit('bones', file.groups.length);
  const groups = new Map(file.groups.map((g, i) => [(g as { uuid?: string } | null)?.uuid ?? `#${i}`, g]));
  const bones: ModelData['bones'] = [];
  const boneIds = new Map<string, number>();
  const groupTextures: z.infer<typeof textureRef>[] = [];
  const origins: Vec3[] = [];
  /** 元素 → 所在的骨骼 */
  const owner = new Map<string, number>();
  const walk = (nodes: readonly unknown[], parent: number, depth: number, shown: boolean) => {
    if (depth > MODEL_LIMITS.depth) throw new ModelFileError('limit', 'outliner depth');
    for (const node of nodes) {
      if (typeof node === 'string') {
        if (elements.has(node)) {
          owner.set(node, parent);
          if (!shown) hidden.add(node);
        }
        continue;
      }
      if (typeof node !== 'object' || node === null) continue;
      const item = node as { uuid?: unknown; children?: unknown };
      const id = typeof item.uuid === 'string' ? item.uuid : `#${bones.length}`;
      const children = Array.isArray(item.children) ? item.children : [];
      if (elements.has(id)) {
        // 能带子项的元素（骨架）：本身不支持，子项照样挂在外面的骨骼上
        owner.set(id, parent);
        walk(children, parent, depth + 1, shown);
        continue;
      }
      const g = check(GroupFile, { ...item, ...(groups.get(id) as object | undefined), uuid: id }, `groups.${bones.length}`);
      if (boneIds.has(id)) throw new ModelFileError('invalid', `duplicate group ${id}`);
      if (g.bedrock_binding) issues.add('binding', g.name);
      const rotation: Vec3 = before(version, 3, 2) ? [g.rotation[0], g.rotation[1], -g.rotation[2]] : g.rotation;
      const index = bones.length;
      limit('bones', index + 1);
      // 方块模型里的组只是分类，不带变换
      const origin: Vec3 = rules.block ? [0, 0, 0] : g.origin;
      bones.push({ name: g.name.slice(0, 256), parent, origin: sub(origin, parent >= 0 ? origins[parent]! : [0, 0, 0]), rotation: rules.block ? [0, 0, 0] : rotation, visible: g.visibility });
      origins.push(origin);
      groupTextures.push(g.texture);
      boneIds.set(id, index);
      walk(children, index, depth + 1, shown && g.visibility);
    }
  };
  const hidden = new Set<string>();
  walk(file.outliner, -1, 0, true);

  // 元素
  const parts: ModelData['parts'] = [];
  let faceCount = 0;
  const legacyMirror = file.meta.box_uv === true && before(version, 4, 5);
  let index = 0;
  for (const [id, rawElement] of elements) {
    const where = `elements.${index++}`;
    const base = check(ElementBase, rawElement, where);
    const bone = owner.get(id) ?? -1;
    if (base.type !== 'cube' && base.type !== 'mesh') {
      issues.add('element', base.type);
      continue;
    }
    if (!base.visibility || hidden.has(id)) continue;
    const parentOrigin: Vec3 = bone >= 0 ? origins[bone]! : [0, 0, 0];
    const boneTexture = bone >= 0 ? groupTextures[bone] : undefined;
    const pick = (ref: z.infer<typeof textureRef>) => {
      const slot = textureOf(ref ?? boneTexture);
      if (slot < 0) issues.add('untextured', base.name ?? '');
      return slot;
    };
    const uvAt = (slot: number, u: number, v: number): [number, number] => {
      const s = uvSizes[slot] ?? { w: file.resolution.width, h: file.resolution.height, frames: 1 };
      return [u / s.w, v / s.h / s.frames];
    };
    const faces: ModelData['parts'][number]['faces'] = [];
    let scale: Vec3 = [1, 1, 1];
    if (base.type === 'cube') {
      const c = check(CubeFile, rawElement, where);
      const size = sub(c.to, c.from);
      const grow = size.map((s, i) => (s / 2 + c.inflate) * c.stretch[i]!);
      const mid = c.from.map((f, i) => f + size[i]! / 2);
      const ends: [Vec3, Vec3] = [mid.map((m, i) => m - grow[i]!) as Vec3, mid.map((m, i) => m + grow[i]!) as Vec3];
      const box = c.box_uv ?? file.meta.box_uv ?? false;
      const mirror = c.mirror_uv || (legacyMirror && !c.shade);
      if (!c.shade && !legacyMirror) issues.add('shade', c.name);
      const whole = rules.floatBoxUv ? size : (size.map((s) => Math.floor(s + 1e-7)) as Vec3);
      const boxed = box ? boxUv(whole, c.uv_offset, mirror) : null;
      if (c.rescale) {
        const k = c.rotation.map((deg) => {
          const a = Math.abs(deg) > 45 ? 90 - Math.abs(deg) : Math.abs(deg);
          return 1 / Math.cos((a * Math.PI) / 180);
        });
        scale = [k[1]! * k[2]!, k[0]! * k[2]!, k[0]! * k[1]!];
      }
      for (const name of FACE_NAMES) {
        const f = c.faces[name];
        // texture 写成 null 的面是删掉的
        if (f?.texture === null || f?.enabled === false || (!f && !box)) continue;
        const { normal, corners } = CUBE_FACES[name];
        const points = corners.map((at) => sub([ends[at[0]][0], ends[at[1]][1], ends[at[2]][2]], c.origin));
        if (Math.hypot(...cross(sub(points[1]!, points[0]!), sub(points[2]!, points[0]!))) < 1e-9) continue;
        const slot = pick(f?.texture);
        let [u0, v0, u1, v1] = boxed ? boxed[name] : (f?.uv ?? [0, 0, 0, 0]);
        if (boxed) {
          // 往里收一点点，免得边上取到隔壁的像素
          const inset = (a: number, b: number) => (Math.sign(b - a) || 1) / 64;
          const [du, dv] = [inset(u0, u1), inset(v0, v1)];
          [u0, v0, u1, v1] = [u0 + du, v0 + dv, u1 - du, v1 - dv];
        }
        let uv: [number, number][] = [uvAt(slot, u0, v0), uvAt(slot, u1, v0), uvAt(slot, u0, v1), uvAt(slot, u1, v1)];
        for (let r = f?.rotation ?? 0; r > 0; r -= 90) uv = [uv[2]!, uv[0]!, uv[3]!, uv[1]!];
        const n3: Vec3 = [normal[0], normal[1], normal[2]];
        // 角的顺序换成绕一圈、从外面看逆时针
        faces.push({ texture: slot, points: [0, 2, 3, 1].map((i) => points[i]!), uv: [0, 2, 3, 1].map((i) => uv[i]!), normals: [n3, n3, n3, n3] });
      }
    } else {
      const m = check(MeshFile, rawElement, where);
      const built: { keys: string[]; normal: Vec3; face: ModelData['parts'][number]['faces'][number] }[] = [];
      for (const f of Object.values(m.faces)) {
        if (f.texture === null || f.vertices.length < 3) continue;
        if (f.vertices.length > 4) {
          issues.add('face', m.name);
          continue;
        }
        const raws = f.vertices.map((k) => m.vertices[k]);
        if (raws.some((p) => !p)) throw new ModelFileError('invalid', `${where}.faces: unknown vertex`);
        const order = ringOrder(raws as Vec3[]);
        const keys = order.map((i) => f.vertices[i]!);
        const points = order.map((i) => raws[i]!);
        const area = cross(sub(points[1]!, points[0]!), sub(points[2]!, points[0]!));
        if (Math.hypot(...area) < 1e-12) continue;
        const slot = pick(f.texture);
        const normal = unit(area);
        built.push({ keys, normal, face: { texture: slot, points, uv: keys.map((k) => uvAt(slot, f.uv[k]?.[0] ?? 0, f.uv[k]?.[1] ?? 0)), normals: points.map(() => normal) } });
      }
      if (m.shading === 'smooth') {
        const sums = new Map<string, Vec3>();
        for (const b of built) for (const k of b.keys) {
          const s = sums.get(k) ?? [0, 0, 0];
          sums.set(k, [s[0] + b.normal[0], s[1] + b.normal[1], s[2] + b.normal[2]]);
        }
        for (const b of built) b.face.normals = b.keys.map((k) => unit(sums.get(k)!));
      }
      faces.push(...built.map((b) => b.face));
    }
    faceCount += faces.length;
    limit('faces', faceCount);
    if (faces.length > 0) parts.push({ bone, origin: sub(base.origin, parentOrigin), rotation: base.rotation, scale, faces });
  }

  // 动作
  limit('animations', file.animations.length);
  /** 5.0 以前位移的 x、旋转的 x 和 y 存的是反号 */
  const flipped = before(version, 5, 0);
  let keyCount = 0;
  const animations: ModelData['animations'] = file.animations.map((a) => {
    const expression = (rawValue: string | number | undefined, negate: boolean, empty: number): string | number => {
      if (rawValue === undefined || rawValue === '') return empty;
      const plain = Number(rawValue);
      if (Number.isFinite(plain)) return Math.min(1e6, Math.max(-1e6, negate ? -plain : plain));
      const text = String(rawValue).trim().replace(/;+$/, '').replace(/^return\s+/i, '');
      try {
        const e = compileMolang(text);
        for (const u of e.unsupported) issues.add('molang', u);
      } catch (error) {
        if (!(error instanceof MolangError)) throw error;
        issues.add('molang-invalid', text);
        return empty;
      }
      return negate ? `-(${text})` : text;
    };
    const tracks: ModelData['animations'][number]['tracks'] = [];
    for (const [id, animator] of Object.entries(a.animators)) {
      const bone = boneIds.get(id);
      if (animator.type !== 'bone' || bone === undefined) {
        if (animator.keyframes.length > 0) issues.add('animator', animator.type);
        continue;
      }
      if (animator.rotation_global || animator.quaternion_interpolation) issues.add('rotation-space', bones[bone]!.name);
      for (const channel of MODEL_CHANNELS) {
        const keys = animator.keyframes.filter((k) => k.channel === channel && k.data_points.length > 0).map((k): ModelKey => {
          const empty = channel === 'scale' ? 1 : 0;
          const negX = flipped && channel !== 'scale';
          const negY = flipped && channel === 'rotation';
          const point = (p: (typeof k.data_points)[number]): ModelKey['pre'] => [expression(p.x, negX, empty), expression(p.y, negY, empty), expression(p.z, false, empty)];
          const known = k.interpolation === 'linear' || k.interpolation === 'step' || k.interpolation === 'catmullrom' || k.interpolation === 'bezier';
          if (!known) issues.add('interpolation', k.interpolation);
          const h = (v: number[] | undefined, d: number): Vec3 => [v?.[0] ?? d, v?.[1] ?? d, v?.[2] ?? d];
          const signed = (v: Vec3): Vec3 => [negX ? -v[0] : v[0], negY ? -v[1] : v[1], v[2]];
          return {
            t: Math.max(0, k.time), ease: known ? (k.interpolation as ModelKey['ease']) : 'linear', pre: point(k.data_points[0]!), post: point(k.data_points[k.data_points.length - 1]!),
            ...(k.interpolation === 'bezier' ? { handles: [h(k.bezier_left_time, -0.1), signed(h(k.bezier_left_value, 0)), h(k.bezier_right_time, 0.1), signed(h(k.bezier_right_value, 0))] as ModelKey['handles'] } : {}),
          };
        }).sort((x, y) => x.t - y.t);
        keyCount += keys.length;
        limit('keyframes', keyCount);
        if (keys.length > 0) tracks.push({ bone, channel, keys });
      }
    }
    if ([a.start_delay, a.loop_delay, a.anim_time_update].some((v) => v !== '' && Number(v) !== 0 && !/^(query|q)\.anim_time$/i.test(String(v).trim()))) issues.add('anim-timing', a.name);
    const loop = a.loop === true ? 'loop' : MODEL_LOOPS.find((l) => l === a.loop) ?? 'once';
    const last = Math.max(0, ...tracks.map((t) => t.keys[t.keys.length - 1]!.t));
    return { name: a.name.slice(0, 256), length: a.length > 0 ? a.length : last, loop, override: a.override, weight: expression(a.blend_weight, false, 1), tracks };
  });
  if (file.animation_controllers.length > 0) issues.add('anim-controllers');
  if (Object.keys(file.display).length > 0) issues.add('display');

  // 0–16 的方块模型挪到以原点为中心
  if (rules.block) {
    for (const b of bones) if (b.parent < 0) b.origin = [b.origin[0] - 8, b.origin[1], b.origin[2] - 8];
    for (const p of parts) if (p.bone < 0) p.origin = [p.origin[0] - 8, p.origin[1], p.origin[2] - 8];
  }
  const model = { format: format.slice(0, 64), bones, parts, textures, animations };
  return { data: check(ModelDataSchema, { ...model, bounds: modelBounds(model) }, 'model'), images, sources, issues: issues.list() };
}

/** 绕 X、再 Y、再 Z（同骨骼的 ZYX 顺序），角度 */
export function rotateZyx([x, y, z]: Vec3, [rx, ry, rz]: Vec3): Vec3 {
  const [a, b, c] = [rx, ry, rz].map((d) => (d * Math.PI) / 180) as Vec3;
  const [y1, z1] = [y * Math.cos(a) - z * Math.sin(a), y * Math.sin(a) + z * Math.cos(a)];
  const [x2, z2] = [x * Math.cos(b) + z1 * Math.sin(b), -x * Math.sin(b) + z1 * Math.cos(b)];
  return [x2 * Math.cos(c) - y1 * Math.sin(c), x2 * Math.sin(c) + y1 * Math.cos(c), z2];
}

function modelBounds(m: Pick<ModelData, 'bones' | 'parts'>): ModelData['bounds'] {
  const min: Vec3 = [Infinity, Infinity, Infinity];
  const max: Vec3 = [-Infinity, -Infinity, -Infinity];
  for (const p of m.parts)
    for (const f of p.faces)
      for (const q of f.points) {
        let at = rotateZyx([q[0] * p.scale[0], q[1] * p.scale[1], q[2] * p.scale[2]], p.rotation).map((v, i) => v + p.origin[i]!) as Vec3;
        for (let b = p.bone; b >= 0; b = m.bones[b]!.parent) at = rotateZyx(at, m.bones[b]!.rotation).map((v, i) => v + m.bones[b]!.origin[i]!) as Vec3;
        for (let i = 0; i < 3; i++) {
          min[i] = Math.min(min[i]!, at[i]!);
          max[i] = Math.max(max[i]!, at[i]!);
        }
      }
  return Number.isFinite(min[0]) ? { min, max } : { min: [0, 0, 0], max: [0, 0, 0] };
}

// ---- 动作求值 ----

export interface ModelPose {
  rotation: Vec3;
  position: Vec3;
  scale: Vec3;
}

export interface ModelAnimator {
  readonly names: readonly string[];
  /** 播放到第几秒（动作自己的时间）；once 播完是 null（回到没摆动作的样子） */
  clock(name: string, seconds: number, loop?: 'once' | 'loop' | 'hold'): number | null;
  /** 每块骨骼在静止姿势上加多少（旋转是度、位移是像素，缩放相乘）。没有轨道的骨骼不在里面 */
  pose(name: string, time: number): ReadonlyMap<number, ModelPose>;
  /** 这个动作是不是盖掉静止姿势（override） */
  overrides(name: string): boolean;
}

type Sampler = (time: number, axis: number) => number;

function trackSampler(keys: readonly ModelKey[], loop: boolean): Sampler {
  const compiled = keys.map((k) => ({ ...k, a: k.pre.map((v) => compileMolang(v)), b: k.post.map((v) => compileMolang(v)), split: k.pre.some((v, i) => v !== k.post[i]) }));
  return (time, axis) => {
    let i = -1;
    while (i + 1 < compiled.length && compiled[i + 1]!.t <= time + 1e-9) i++;
    const from = compiled[i];
    const to = compiled[i + 1];
    if (!from) return to!.a[axis]!.evaluate(time);
    const start = from.b[axis]!.evaluate(time);
    if (!to || from.ease === 'step' || to.t <= from.t) return start;
    const end = to.a[axis]!.evaluate(time);
    const k = (time - from.t) / (to.t - from.t);
    if (from.ease === 'catmullrom' || to.ease === 'catmullrom') {
      const closed = loop && compiled.length >= 3;
      const prev = from.split ? undefined : (compiled[i - 1] ?? (closed ? compiled[compiled.length - 2] : undefined));
      const next = to.split ? undefined : (compiled[i + 2] ?? (closed ? compiled[1] : undefined));
      const p0 = prev ? prev.b[axis]!.evaluate(time) : start;
      const p3 = next ? next.a[axis]!.evaluate(time) : end;
      const [m0, m1] = [(end - p0) / 2, (p3 - start) / 2];
      return (2 * start - 2 * end + m0 + m1) * k ** 3 + (-3 * start + 3 * end - 2 * m0 - m1) * k * k + m0 * k + start;
    }
    if (from.ease === 'bezier' || to.ease === 'bezier') {
      const gap = to.t - from.t;
      const x1 = Math.min(gap, Math.max(0, from.handles?.[2][axis] ?? 0));
      const x2 = gap + Math.max(-gap, Math.min(0, to.handles?.[0][axis] ?? 0));
      const curve = (p1: number, p2: number, p3: number, s: number) => 3 * (1 - s) ** 2 * s * p1 + 3 * (1 - s) * s * s * p2 + s ** 3 * p3;
      let [lo, hi] = [0, 1];
      for (let n = 0; n < 40; n++) {
        const s = (lo + hi) / 2;
        if (curve(x1, x2, gap, s) < k * gap) lo = s;
        else hi = s;
      }
      return start + curve(from.handles?.[3][axis] ?? 0, end - start + (to.handles?.[1][axis] ?? 0), end - start, (lo + hi) / 2);
    }
    return start + (end - start) * k;
  };
}

/** 动作的求值器：时间的纯函数，不记上一帧 */
export function createModelAnimator(data: Pick<ModelData, 'animations'>): ModelAnimator {
  const compile = (a: ModelData['animations'][number]) => ({ ...a, power: compileMolang(a.weight), samplers: a.tracks.map((t) => ({ ...t, at: trackSampler(t.keys, a.loop === 'loop') })) });
  const compiled = new Map<string, ReturnType<typeof compile>>();
  const find = (name: string) => {
    const known = compiled.get(name);
    if (known) return known;
    const a = data.animations.find((x) => x.name === name);
    if (!a) return undefined;
    const c = compile(a);
    compiled.set(name, c);
    return c;
  };
  return {
    names: [...new Set(data.animations.map((a) => a.name))],
    overrides: (name) => find(name)?.override === true,
    clock(name, seconds, loop) {
      const a = find(name);
      if (!a || seconds < 0) return null;
      const mode = loop ?? a.loop;
      if (seconds <= a.length && !(mode === 'loop' && seconds === a.length)) return seconds;
      if (mode === 'loop') return a.length > 0 ? seconds % a.length : 0;
      return mode === 'hold' ? a.length : null;
    },
    pose(name, time) {
      const out = new Map<number, ModelPose>();
      const a = find(name);
      if (!a) return out;
      const w = Math.max(0, a.power.evaluate(time));
      for (const t of a.samplers) {
        let p = out.get(t.bone);
        if (!p) out.set(t.bone, (p = { rotation: [0, 0, 0], position: [0, 0, 0], scale: [1, 1, 1] }));
        for (let i = 0; i < 3; i++) {
          const v = t.at(time, i);
          p[t.channel][i] = t.channel === 'scale' ? 1 + (v - 1) * w : v * w;
        }
      }
      return out;
    },
  };
}
