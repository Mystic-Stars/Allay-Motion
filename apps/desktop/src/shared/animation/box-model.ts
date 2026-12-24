// 拼方块的模型（docs/model-editor.md 5.1）：一组长方体加一张贴图，每个长方体在贴图上有自己的一块（盒式 UV 的展开）。
// 都是纯函数。单位是模型的像素（16 是一格），坐标和 .bbmodel 一样：y 朝上，正面朝 −z。
import { parseBbmodel, type ModelData } from '@allay/assets';
import { z } from 'zod';
import type { Pixel, Rgba, Sheet } from './skin-paint';

export type Vec3 = [number, number, number];
export interface Box {
  name: string;
  /** 最小的那个角 */
  from: Vec3;
  /** 整数，每个像素正好画成 1 个单位 */
  size: Vec3;
  /** 角度，绕 origin 转 */
  rotation: Vec3;
  origin: Vec3;
  /** 展开图在贴图上的左上角 */
  uv: [number, number];
  /** 跟着哪块骨骼：bones 里的下标，−1 是没有 */
  bone: number;
}
export interface BoxBone {
  name: string;
  /** 转动的轴心，和方块用同一套坐标（不是相对父级） */
  origin: Vec3;
  rotation: Vec3;
  /** bones 里的下标，−1 是没有 */
  parent: number;
  /** 文件里的编号，动作靠它找到骨骼 */
  uuid: string;
}
/** 文件里带的动作：不改，原样写回去。version 决定数值的写法（5.0 起转动的正负号变了） */
export interface BoxAnimations {
  version: '4.10' | '5.0';
  list: readonly unknown[];
}
export interface BoxSheet {
  boxes: Box[];
  bones: BoxBone[];
  animations: BoxAnimations | null;
  width: number;
  height: number;
  pixels: Uint8Array;
}

export const MAX_BOXES = 256;
export const MAX_BONES = 64;
export const MAX_BONE_NAME = 60;
export const MAX_BOX_SIZE = 64;
export const MAX_BOX_POSITION = 512;
/** 引擎给模型贴图的记号（packages/engine/src/model-geometry.ts 的 modelTextureId） */
export const MODEL_TEXTURE_PREFIX = 'model-texture:';
const PLAIN: Rgba = [200, 200, 200, 255];

export const FACES = ['up', 'down', 'east', 'north', 'west', 'south'] as const;
export type Face = (typeof FACES)[number];
const NORMALS: Record<Face, Vec3> = { up: [0, 1, 0], down: [0, -1, 0], east: [1, 0, 0], north: [0, 0, -1], west: [-1, 0, 0], south: [0, 0, 1] };
type Rect = readonly [number, number, number, number];

/** 每个面在自己那一块里的 [x, y, 宽, 高]，顺序同 FACES */
const faceRects = ([x, y, z]: Vec3): readonly Rect[] => [
  [z, 0, x, z],
  [z + x, 0, x, z],
  [0, z, z, y],
  [z, z, x, y],
  [z + x, z, z, y],
  [2 * z + x, z, x, y],
];
const blockSize = ([x, y, z]: Vec3): [number, number] => [2 * (x + z), y + z];
const pow2 = (n: number) => 2 ** Math.ceil(Math.log2(Math.max(16, n)));

/** 一行一行地排，高的在前；同样的长方体总是排出同样的结果 */
function pack(sizes: readonly Vec3[]): { at: [number, number][]; width: number; height: number } {
  const blocks = sizes.map((s, i) => ({ i, w: blockSize(s)[0], h: blockSize(s)[1] })).sort((a, b) => b.h - a.h || a.i - b.i);
  const width = pow2(Math.max(...blocks.map((b) => b.w), Math.sqrt(blocks.reduce((n, b) => n + b.w * b.h, 0))));
  const at: [number, number][] = [];
  let [x, y, row] = [0, 0, 0];
  for (const b of blocks) {
    if (x + b.w > width) [x, y, row] = [0, y + row, 0];
    at[b.i] = [x, y];
    x += b.w;
    row = Math.max(row, b.h);
  }
  return { at, width, height: pow2(y + row) };
}

/**
 * 换一组长方体，贴图跟着重新排：like 是像素从原来的第几个来，null 是素色的新的。
 * 面变大时多出来的部分接着边上的颜色，变小时裁掉
 */
export function rearrange(sheet: BoxSheet, next: readonly { box: Box; like: number | null }[]): BoxSheet {
  const { at, width, height } = pack(next.map((n) => n.box.size));
  const pixels = new Uint8Array(width * height * 4);
  const boxes = next.map(({ box, like }, i): Box => {
    const [bx, by] = at[i]!;
    const source = like === null ? undefined : sheet.boxes[like];
    const old = source && faceRects(source.size);
    faceRects(box.size).forEach(([fx, fy, w, h], f) => {
      for (let y = 0; y < h; y++)
        for (let x = 0; x < w; x++) {
          const to = ((by + fy + y) * width + bx + fx + x) * 4;
          if (!source || !old) {
            pixels.set(PLAIN, to);
            continue;
          }
          const [ox, oy, ow, oh] = old[f]!;
          const from = ((source.uv[1] + oy + Math.min(y, oh - 1)) * sheet.width + source.uv[0] + ox + Math.min(x, ow - 1)) * 4;
          pixels.set(sheet.pixels.subarray(from, from + 4), to);
        }
    });
    return { ...box, uv: [bx, by] };
  });
  return { ...sheet, boxes, width, height, pixels };
}

export const EMPTY: BoxSheet = { boxes: [], bones: [], animations: null, width: 0, height: 0, pixels: new Uint8Array() };
/** 新模型的起点：一个 8 × 8 × 8 的素色方块，立在原点上 */
export const starterSheet = (name: string): BoxSheet => rearrange(EMPTY, [{ box: { name, from: [-4, 0, -4], size: [8, 8, 8], rotation: [0, 0, 0], origin: [0, 4, 0], uv: [0, 0], bone: -1 }, like: null }]);

const keep = (sheet: BoxSheet) => sheet.boxes.map((box, like) => ({ box, like }));

/** 改第 index 个的位置、大小、旋转。移动时旋转的中心跟着走 */
export function editBox(sheet: BoxSheet, index: number, patch: Partial<Pick<Box, 'from' | 'size' | 'rotation'>>): BoxSheet {
  const old = sheet.boxes[index];
  if (!old) return sheet;
  const { from } = patch;
  const box: Box = { ...old, ...patch, ...(from ? { origin: old.origin.map((v, i) => v + from[i]! - old.from[i]!) as Vec3 } : {}) };
  // 大小没变时贴图不动
  if (box.size.every((v, i) => v === old.size[i])) return { ...sheet, boxes: sheet.boxes.map((b, i) => (i === index ? box : b)) };
  return rearrange(sheet, keep(sheet).map((n) => (n.like === index ? { ...n, box } : n)));
}

/** 照第 index 个再来一个，贴着它的 face 面放（不写面时放在同一处）；满了时返回 null */
export function addBox(sheet: BoxSheet, index: number, face?: Face): BoxSheet | null {
  const like = sheet.boxes[index];
  if (!like || sheet.boxes.length >= MAX_BOXES) return null;
  const step = face ? NORMALS[face] : [0, 0, 0];
  const names = new Set(sheet.boxes.map((b) => b.name));
  const stem = like.name.replace(/ \d+$/, '');
  let n = 2;
  while (names.has(`${stem} ${n}`)) n++;
  // 旋转的中心不动：转过的方块，新的那个仍然贴着它的面
  const from = like.from.map((v, i) => Math.min(MAX_BOX_POSITION, Math.max(-MAX_BOX_POSITION, v + step[i]! * like.size[i]!))) as Vec3;
  return rearrange(sheet, [...keep(sheet), { box: { ...like, name: `${stem} ${n}`, from }, like: index }]);
}

/** 去掉第 index 个；至少留一个 */
export function removeBox(sheet: BoxSheet, index: number): BoxSheet {
  return sheet.boxes.length < 2 || !sheet.boxes[index] ? sheet : rearrange(sheet, keep(sheet).filter((n) => n.like !== index));
}

/** 没有重名的骨骼：骨骼图层按名字找骨骼 */
function boneName(bones: readonly BoxBone[], want: string, except = -1): string {
  const taken = new Set(bones.flatMap((b, i) => (i === except ? [] : [b.name])));
  const stem = want.trim().slice(0, MAX_BONE_NAME - 4) || 'bone';
  let name = stem;
  for (let n = 2; taken.has(name); n++) name = `${stem} ${n}`;
  return name;
}

/** 给第 box 个方块加一块骨骼：轴心在方块的中心，父级是它原来跟着的那块；满了时返回 null */
export function addBone(sheet: BoxSheet, box: number, name: string): BoxSheet | null {
  const on = sheet.boxes[box];
  if (!on || sheet.bones.length >= MAX_BONES) return null;
  let i = 0;
  while (sheet.bones.some((b) => b.uuid === boneUuid(i))) i++;
  const bone: BoxBone = { name: boneName(sheet.bones, name), origin: on.from.map((v, k) => v + on.size[k]! / 2) as Vec3, rotation: [0, 0, 0], parent: on.bone, uuid: boneUuid(i) };
  return { ...sheet, bones: [...sheet.bones, bone], boxes: sheet.boxes.map((b, k) => (k === box ? { ...b, bone: sheet.bones.length } : b)) };
}

/** 这块骨骼自己和它下面的全部 */
export function boneBranch(bones: readonly BoxBone[], index: number): Set<number> {
  const out = new Set([index]);
  for (let size = 0; size !== out.size; ) {
    size = out.size;
    bones.forEach((b, i) => out.has(b.parent) && out.add(i));
  }
  return out;
}

/** 改名、轴心、父级；父级不能是自己或自己下面的 */
export function editBone(sheet: BoxSheet, index: number, patch: Partial<Pick<BoxBone, 'name' | 'origin' | 'parent'>>): BoxSheet {
  const old = sheet.bones[index];
  if (!old || (patch.parent !== undefined && (patch.parent < -1 || patch.parent >= sheet.bones.length || boneBranch(sheet.bones, index).has(patch.parent)))) return sheet;
  const next = { ...old, ...patch, ...(patch.name === undefined ? {} : { name: boneName(sheet.bones, patch.name, index) }) };
  return { ...sheet, bones: sheet.bones.map((b, i) => (i === index ? next : b)) };
}

/** 去掉一块骨骼：方块和子骨骼归它的父级，动作里它的那一份也去掉 */
export function removeBone(sheet: BoxSheet, index: number): BoxSheet {
  const gone = sheet.bones[index];
  if (!gone) return sheet;
  const to = (i: number) => {
    const at = i === index ? gone.parent : i;
    return at > index ? at - 1 : at;
  };
  const list = sheet.animations?.list.map((a) => {
    const animators = (a as { animators?: Record<string, unknown> } | null)?.animators;
    return animators ? { ...(a as object), animators: Object.fromEntries(Object.entries(animators).filter(([id]) => id !== gone.uuid)) } : a;
  });
  return {
    ...sheet,
    bones: sheet.bones.filter((_, i) => i !== index).map((b) => ({ ...b, parent: to(b.parent) })),
    boxes: sheet.boxes.map((b) => ({ ...b, bone: to(b.bone) })),
    animations: sheet.animations && { ...sheet.animations, list: list! },
  };
}

/** 让第 box 个方块跟着 bone（−1 是不跟） */
export const attachBox = (sheet: BoxSheet, box: number, bone: number): BoxSheet =>
  bone < -1 || bone >= sheet.bones.length ? sheet : { ...sheet, boxes: sheet.boxes.map((b, i) => (i === box ? { ...b, bone } : b)) };

/** 贴图上的这个像素属于哪个长方体的哪个面 */
export function boxAt(boxes: readonly Box[], [x, y]: Pixel): { index: number; face: Face } | null {
  for (const [index, b] of boxes.entries()) {
    const face = faceRects(b.size).findIndex(([fx, fy, w, h]) => x >= b.uv[0] + fx && x < b.uv[0] + fx + w && y >= b.uv[1] + fy && y < b.uv[1] + fy + h);
    if (face >= 0) return { index, face: FACES[face]! };
  }
  return null;
}

/** 一个长方体的六个面在贴图上的位置 */
export const boxFaces = (box: Box): { face: Face; x: number; y: number; width: number; height: number }[] =>
  faceRects(box.size).map(([x, y, width, height], i) => ({ face: FACES[i]!, x: box.uv[0] + x, y: box.uv[1] + y, width, height }));

/** 画笔和填充不越过一个面的边；橡皮擦成透明 */
export function boxPaintSheet({ boxes, width, height }: Pick<BoxSheet, 'boxes' | 'width' | 'height'>): Sheet {
  const regions = new Int32Array(width * height).fill(-1);
  boxes.forEach((b, i) =>
    faceRects(b.size).forEach(([fx, fy, w, h], f) => {
      for (let y = 0; y < h; y++) regions.fill(i * 6 + f, (b.uv[1] + fy + y) * width + b.uv[0] + fx, (b.uv[1] + fy + y) * width + b.uv[0] + fx + w);
    }),
  );
  return { width, region: (x, y) => (x >= 0 && y >= 0 && x < width && y < height ? regions[y * width + x]! : -1), clears: () => true };
}

/** 选中的长方体每个面描一圈边，只给编辑时的画面看 */
export function outlined({ boxes, width, pixels }: Pick<BoxSheet, 'boxes' | 'width' | 'pixels'>, index: number, [r, g, b]: Rgba): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(pixels);
  const box = boxes[index];
  if (!box) return out;
  for (const [fx, fy, w, h] of faceRects(box.size))
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        if (x > 0 && y > 0 && x < w - 1 && y < h - 1) continue;
        const i = ((box.uv[1] + fy + y) * width + box.uv[0] + fx + x) * 4;
        // 透明的像素也描出来，不然擦空了的长方体看不到选中
        out.set(out[i + 3]! < 26 ? [r, g, b, 255] : [(out[i]! + r) >> 1, (out[i + 1]! + g) >> 1, (out[i + 2]! + b) >> 1, 255], i);
      }
  return out;
}

export function base64(bytes: Uint8Array): string {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}
export const pngUrl = (png: Uint8Array): string => `data:image/png;base64,${base64(png)}`;

const uuid = (kind: number, i: number) => `00000000-0000-4000-800${kind}-${i.toString(16).padStart(12, '0')}`;

export const boneUuid = (i: number) => uuid(2, i);
type Shape = Pick<BoxSheet, 'boxes' | 'bones' | 'animations' | 'width' | 'height'>;

/** 写成 .bbmodel（通用格式、盒式 UV），Blockbench 能直接打开。同样的内容得到同样的字节 */
export function writeBoxes({ boxes, bones, animations, width, height }: Shape, name: string, png: string): string {
  const split = animations?.version === '5.0';
  const group = (b: BoxBone) => ({ name: b.name, origin: b.origin, rotation: b.rotation, uuid: b.uuid, export: true, isOpen: true, visibility: true });
  const inside = (parent: number): unknown[] => [
    ...boxes.flatMap((b, i) => (b.bone === parent ? [uuid(0, i)] : [])),
    ...bones.flatMap((b, i) => (b.parent === parent ? [{ ...(split ? { uuid: b.uuid, isOpen: true } : group(b)), children: inside(i) }] : [])),
  ];
  const faces = Object.fromEntries(FACES.map((f) => [f, { uv: [0, 0, 0, 0], texture: 0 }]));
  return JSON.stringify({
    meta: { format_version: split ? '5.0' : '4.10', model_format: 'free', box_uv: true },
    name,
    resolution: { width, height },
    elements: boxes.map((b, i) => ({
      name: b.name, box_uv: true, rescale: false, locked: false, light_emission: 0, render_order: 'default', allow_mirror_modeling: true,
      from: b.from, to: b.from.map((v, k) => v + b.size[k]!), autouv: 0, color: i % 8, origin: b.origin, rotation: b.rotation, uv_offset: b.uv, faces, type: 'cube', uuid: uuid(0, i),
    })),
    ...(split ? { groups: bones.map(group) } : {}),
    outliner: inside(-1),
    textures: [{ name: 'texture.png', id: '0', width, height, uv_width: width, uv_height: height, render_mode: 'default', internal: true, uuid: uuid(1, 0), source: png }],
    ...(animations ? { animations: animations.list } : {}),
  });
}

/** 只有文件头的 PNG：编辑中只要形状，贴图的像素另外给引擎，不必每动一下都编码 */
function headerOnly(width: number, height: number): string {
  const head = new Uint8Array(33);
  head.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52]);
  const view = new DataView(head.buffer);
  view.setUint32(16, width);
  view.setUint32(20, height);
  head.set([8, 6], 24);
  return pngUrl(head);
}
/** 编辑中的形状，走和存盘后完全一样的读取：看到的就是存下来的 */
export const boxModelData = (sheet: Omit<Shape, 'animations'>): ModelData => parseBbmodel(writeBoxes({ ...sheet, animations: null }, 'model', headerOnly(sheet.width, sheet.height))).data;

const num = z.number();
const triple = z.tuple([num, num, num]);
const BoxElement = z.looseObject({
  type: z.literal('cube').default('cube'), uuid: z.string(), name: z.string().default('cube'), box_uv: z.boolean().optional(),
  from: triple, to: triple, origin: triple.default([0, 0, 0]), rotation: triple.default([0, 0, 0]), uv_offset: z.tuple([num, num]).default([0, 0]),
  inflate: z.literal(0).optional(), rescale: z.literal(false).optional(), mirror_uv: z.literal(false).optional(), visibility: z.literal(true).optional(), shade: z.literal(true).optional(),
  stretch: triple.refine((v) => v.every((n) => n === 1)).optional(),
  faces: z.record(z.enum(FACES), z.looseObject({ texture: z.unknown(), rotation: z.literal(0).optional(), enabled: z.literal(true).optional() })),
});
const BoxGroup = z.looseObject({
  uuid: z.string().min(1).max(128), name: z.string().default('bone'), origin: triple.default([0, 0, 0]), rotation: triple.default([0, 0, 0]),
  visibility: z.literal(true).optional(), bedrock_binding: z.literal('').optional(),
});
const Nothing = z.union([z.array(z.unknown()).max(0), z.literal(''), z.record(z.string(), z.never())]).optional();
const BoxFile = z.looseObject({
  meta: z.looseObject({ format_version: z.string(), model_format: z.literal('free'), box_uv: z.boolean().optional() }),
  resolution: z.looseObject({ width: num, height: num }),
  elements: z.array(BoxElement).min(1).max(MAX_BOXES),
  groups: z.array(z.looseObject({ uuid: z.string() })).max(MAX_BONES).default([]),
  outliner: z.array(z.unknown()),
  textures: z.array(z.looseObject({ uuid: z.string().optional(), id: z.unknown(), render_mode: z.enum(['default']).optional() })).length(1),
  animations: z.array(z.unknown()).default([]),
  animation_controllers: Nothing, animation_variable_placeholders: Nothing, display: Nothing,
});

/**
 * 从 .bbmodel 读出长方体，好接着改形状。只认写得回去、不丢东西的：一张贴图、整数大小、盒式 UV、
 * 没有网格、镜像和膨胀；动作原样带着，别的返回 null（只能画像素）
 */
export function readBoxes(text: string, image: { width: number; height: number; pixels: Uint8Array }): BoxSheet | null {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return null;
  }
  const file = BoxFile.safeParse(raw);
  if (!file.success) return null;
  const { meta, resolution, elements, groups, outliner, textures, animations } = file.data;
  const major = Number.parseInt(meta.format_version, 10);
  if (!(major >= 4) || resolution.width !== image.width || resolution.height !== image.height) return null;
  // 骨骼：5.0 起单独放在 groups 里、大纲只留编号；以前整个写在大纲里。父级总是排在前面
  const known = new Map(groups.map((g) => [g.uuid, g]));
  const ids = new Set(elements.map((e) => e.uuid));
  const bones: BoxBone[] = [];
  const owner = new Map<string, number>();
  const walk = (nodes: readonly unknown[], parent: number): boolean =>
    nodes.every((node) => {
      if (typeof node === 'string') return ids.has(node) && !owner.has(node) && owner.set(node, parent) !== undefined;
      const item = z.looseObject({ uuid: z.string(), children: z.array(z.unknown()).default([]) }).safeParse(node);
      const g = item.success ? BoxGroup.safeParse({ ...item.data, ...known.get(item.data.uuid) }) : null;
      if (!item.success || !g?.success || bones.length >= MAX_BONES || bones.some((b) => b.uuid === g.data.uuid)) return false;
      const { name, origin, rotation, uuid } = g.data;
      bones.push({ name: name.slice(0, 256), origin, rotation, parent, uuid });
      return walk(item.data.children, bones.length - 1);
    });
  if (!walk(outliner, -1) || ids.size !== elements.length || owner.size !== elements.length || known.size > bones.length) return null;

  const [texture] = textures;
  const boxes: Box[] = [];
  for (const e of elements) {
    const size = e.to.map((v, i) => Math.round((v - e.from[i]!) * 1e4) / 1e4) as Vec3;
    const [w, h] = blockSize(size);
    const [u, v] = e.uv_offset;
    const own = Object.values(e.faces).every((f) => f.texture === 0 || (texture!.uuid !== undefined && f.texture === texture!.uuid));
    if ((e.box_uv ?? meta.box_uv) !== true || !own || !size.every((s) => Number.isInteger(s) && s >= 1 && s <= MAX_BOX_SIZE)) return null;
    if (!e.from.every((p) => Math.abs(p) <= MAX_BOX_POSITION) || !Number.isInteger(u) || !Number.isInteger(v) || u < 0 || v < 0 || u + w > image.width || v + h > image.height) return null;
    boxes.push({ name: e.name.slice(0, 200) || 'cube', from: e.from, size, rotation: e.rotation, origin: e.origin, uv: [u, v], bone: owner.get(e.uuid)! });
  }
  // 几个长方体共用一块贴图的拆开，各画各的
  const { width, height, pixels } = image;
  const sheet: BoxSheet = { boxes, bones, animations: animations.length > 0 ? { version: major >= 5 ? '5.0' : '4.10', list: animations } : null, width, height, pixels };
  return rearrange(sheet, keep(sheet));
}
