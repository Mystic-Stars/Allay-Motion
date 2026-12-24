// 外部客户端用文字描述的小模型（docs/model-editor.md 4）：一组方块和它们的颜色 → 拼方块的模型。纯函数。
// 坐标和动画的画面一致：+x 向右、+y 向上、+z 朝观众，正面朝观众。模型文件里正面朝 −z，这里绕竖轴转半圈换过去。
import { z } from 'zod';
import { boxFaces, boneUuid, EMPTY, MAX_BOXES, MAX_BOX_POSITION, MAX_BOX_SIZE, rearrange, type Box, type BoxSheet, type Face, type Vec3 } from './box-model';
import type { FieldIssue } from './issues';

const Color = z.string().regex(/^#[0-9a-fA-F]{6}([0-9a-fA-F]{2})?$/);
const at = z.number().min(-MAX_BOX_POSITION).max(MAX_BOX_POSITION);
const angle = z.number().min(-360).max(360);
const size = z.int().min(1).max(MAX_BOX_SIZE);
const triple = <T extends z.ZodType>(s: T) => z.tuple([s, s, s]);
/** 一种颜色，或一行行的字符：每个字符是调色板里的一种颜色，点是透明 */
const Paint = z.union([Color, z.array(z.string().max(MAX_BOX_SIZE)).min(1).max(MAX_BOX_SIZE)]);
export const SPEC_FACES = ['front', 'back', 'left', 'right', 'top', 'bottom'] as const;

const BoneName = z.string().trim().min(1).max(60);

export const ModelSpecSchema = z.strictObject({
  palette: z.record(z.string().regex(/^[^.\s]$/u), Color).optional(),
  boxes: z.array(z.strictObject({
    name: z.string().trim().min(1).max(60).optional(),
    from: triple(at), size: triple(size), rotation: triple(angle).optional(), origin: triple(at).optional(),
    color: Color.optional(), faces: z.partialRecord(z.enum(SPEC_FACES), Paint).optional(), bone: BoneName.optional(),
  })).min(1).max(MAX_BOXES),
  /** 父骨骼要写在前面；origin 是转动的轴心，和方块用同一套坐标 */
  bones: z.array(z.strictObject({ name: BoneName, origin: triple(at), parent: BoneName.optional() })).max(64).optional(),
});
export type ModelSpec = z.infer<typeof ModelSpecSchema>;

/** 展开图里每个面的原样方向：四个侧面从外面看；上下两面都是从上往下看，第一行是后面 */
const FACE_OF: Record<Face, (typeof SPEC_FACES)[number]> = { north: 'front', south: 'back', east: 'left', west: 'right', up: 'top', down: 'bottom' };
const rgba = (hex: string) => [1, 3, 5, 7].map((i) => (i < hex.length ? Number.parseInt(hex.slice(i, i + 2), 16) : 255));
// −0 写进文件是 0，和读回来的对不上，直接归零
const flip = ([x, y, z]: Vec3): Vec3 => [-x + 0, y, -z + 0];

/**
 * 半透明的面写深度，先画的会挡掉它后面的：不透明的盒子排在前面，半透明的从后往前（正面朝观众时叠放正确）。
 * 只排半透明的，都不透明时顺序照写的
 */
function drawOrder(boxes: ModelSpec['boxes'], palette: Readonly<Record<string, string>>): ModelSpec['boxes'][number][] {
  const soft = (hex: string | undefined) => hex !== undefined && hex.length === 9 && !/(?:00|ff)$/i.test(hex);
  const glass = (b: ModelSpec['boxes'][number]) => soft(b.color) || Object.values(b.faces ?? {}).some((p) => (typeof p === 'string' ? soft(p) : p.some((row) => [...row].some((c) => Object.hasOwn(palette, c) && soft(palette[c])))));
  const front = (b: ModelSpec['boxes'][number]) => b.from[2] + b.size[2];
  return [...boxes.filter((b) => !glass(b)), ...boxes.filter(glass).sort((a, b) => front(a) - front(b))];
}

export function modelFromSpec({ palette = {}, boxes: listed, bones = [] }: ModelSpec): { sheet: BoxSheet } | { issues: FieldIssue[] } {
  const issues: FieldIssue[] = [];
  const boxes = drawOrder(listed, palette);
  // 问题指到写的那一个，名字也按写的顺序编
  const at = boxes.map((b) => listed.indexOf(b));
  const indexOf = new Map<string, number>();
  const list = bones.map((b, i) => {
    const parent = b.parent === undefined ? -1 : indexOf.get(b.parent);
    if (parent === undefined) issues.push({ path: `bones.${i}.parent`, message: `"${b.parent}" is not a bone listed before this one` });
    if (indexOf.has(b.name)) issues.push({ path: `bones.${i}.name`, message: `there is already a bone "${b.name}"` });
    indexOf.set(b.name, i);
    return { name: b.name, origin: flip(b.origin), parent: parent ?? -1, rotation: [0, 0, 0] as Vec3, uuid: boneUuid(i) };
  });
  const of = boxes.map((b, i) => {
    const bone = b.bone === undefined ? -1 : indexOf.get(b.bone);
    if (bone === undefined) issues.push({ path: `boxes.${at[i]}.bone`, message: `"${b.bone}" is not in bones` });
    return bone ?? -1;
  });
  const next = boxes.map((b, i): { box: Box; like: null } => {
    const centre = b.from.map((v, k) => v + b.size[k]! / 2) as Vec3;
    const far = b.from.map((v, k) => v + b.size[k]!) as Vec3;
    return { like: null, box: { name: b.name ?? `box ${at[i]! + 1}`, from: [-far[0] + 0, b.from[1], -far[2] + 0], size: b.size, rotation: flip(b.rotation ?? [0, 0, 0]), origin: flip(b.origin ?? centre), uv: [0, 0], bone: of[i]! } };
  });
  const sheet = rearrange({ ...EMPTY, bones: list }, next);
  sheet.boxes.forEach((box, i) => {
    const { color, faces = {} } = boxes[i]!;
    for (const { face, x, y, width, height } of boxFaces(box)) {
      const name = FACE_OF[face];
      const paint = faces[name] ?? color;
      if (paint === undefined) continue;
      const fail = (message: string) => { issues.push({ path: `boxes.${at[i]}.faces.${name}`, message }); };
      const rows = typeof paint === 'string' ? null : paint.map((r) => [...r]);
      if (rows && (rows.length !== height || rows.some((r) => r.length !== width))) {
        fail(`needs ${height} rows of ${width} characters`);
        continue;
      }
      face: for (let py = 0; py < height; py++)
        for (let px = 0; px < width; px++) {
          const key = rows?.[py]![px];
          const hex = rows ? (key === '.' ? '#00000000' : Object.hasOwn(palette, key!) ? palette[key!] : undefined) : (paint as string);
          if (hex === undefined) {
            fail(`"${key}" is not in the palette`);
            break face;
          }
          sheet.pixels.set(rgba(hex), ((y + py) * sheet.width + x + px) * 4);
        }
    }
  });
  return issues.length > 0 ? { issues: issues.slice(0, 20) } : { sheet };
}
