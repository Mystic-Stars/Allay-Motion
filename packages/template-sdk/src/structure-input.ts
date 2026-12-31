// 即时结构的外形和预算先于数组遍历校验。具体状态、实体数据由引擎复用 assets 解析。
import { z } from 'zod';
import { TextureSwapsSchema } from './held-items';

const axis = z.int().min(1).max(1024);
const boundedList = (limit: number) => z.custom<unknown[]>((v) => Array.isArray(v) && v.length <= limit);
export const StructureInputSchema = z.strictObject({
  size: boundedList(3).pipe(z.tuple([axis, axis, axis])),
  palette: boundedList(65_535).pipe(z.array(z.string().max(4096)).min(1)),
  // 不用 z.array 转换大体积的 TypedArray。每个下标在复制到引擎网格之前检查，禁止静默截断。
  blocks: z.custom<ArrayLike<number>>((v) => typeof v === 'object' && v !== null && 'length' in v && Number.isSafeInteger(v.length)),
  blockEntities: boundedList(65_536).optional(),
}).refine(({ size: [x, y, z], blocks }) => x * y * z <= 256 ** 3 && blocks.length === x * y * z, 'invalid structure volume or blocks length');

/** 能单独动的格子：坐标、除了原来的样子以外还可能换成哪些方块状态 */
export const MovableCellsSchema = boundedList(256).pipe(z.array(z.strictObject({
  at: boundedList(3).pipe(z.tuple([z.int(), z.int(), z.int()])),
  states: boundedList(64).pipe(z.array(z.string().min(1).max(4096))).optional(),
})));

export const BuildStructureOptionsSchema = z.strictObject({
  hide: boundedList(1024).pipe(z.array(z.string().max(256))).optional(),
  shading: z.boolean().optional(),
  cutaway: z.boolean().optional(),
  luminance: z.boolean().optional(),
  textures: TextureSwapsSchema.optional(),
  clean: z.number().min(0).max(1).optional(),
  movable: MovableCellsSchema.optional(),
});
