// 存档中的群系按 4×4×4 格取样。选区可能从采样格中间开始，只保留格内的偏移，不保留世界坐标。
import { z } from 'zod';
import { nbtCompound, nbtList, type NbtCompound } from './nbt';

export const BIOME_KEY = 'scene_biomes';
export const BiomeNameSchema = z.string().min(3).max(128).regex(/^[a-z0-9_.-]+:[a-z0-9_./-]+$/);
const edge = z.int().min(0).max(3);
export const BiomeGridSchema = z.strictObject({
  offset: z.tuple([edge, edge, edge]),
  palette: z.array(BiomeNameSchema).min(1).max(255),
  /** 0 表示没有数据，其他值是名称下标加 1。 */
  cells: z.custom<Uint8Array>((v) => v instanceof Uint8Array && v.length <= 1_048_576),
});
export type BiomeGrid = z.infer<typeof BiomeGridSchema>;
type Vec3 = readonly [number, number, number];

export function biomeSize(size: Vec3, offset: Vec3): [number, number, number] {
  return [(size[0] + offset[0] + 3) >> 2, (size[1] + offset[1] + 3) >> 2, (size[2] + offset[2] + 3) >> 2];
}

export function validBiomeGrid({ size, biomes }: { size: Vec3; biomes?: BiomeGrid }): boolean {
  if (!biomes) return true;
  const [x, y, z] = biomeSize(size, biomes.offset);
  if (x * y * z !== biomes.cells.length) return false;
  for (const cell of biomes.cells) if (cell > biomes.palette.length) return false;
  return true;
}

/** 裁掉四周的空气后，群系取样点也要跟着平移，不能重新从零对齐。 */
export function cropBiomes(grid: BiomeGrid, original: Vec3, from: Vec3, size: Vec3): BiomeGrid {
  const [X, , Z] = biomeSize(original, grid.offset);
  const x0 = from[0] + grid.offset[0], y0 = from[1] + grid.offset[1], z0 = from[2] + grid.offset[2];
  const offset: [number, number, number] = [x0 & 3, y0 & 3, z0 & 3];
  const [sx, sy, sz] = biomeSize(size, offset);
  const cells = new Uint8Array(sx * sy * sz);
  for (let y = 0; y < sy; y++)
    for (let z = 0; z < sz; z++) {
      const start = (((y0 >> 2) + y) * Z + (z0 >> 2) + z) * X + (x0 >> 2);
      cells.set(grid.cells.subarray(start, start + sx), (y * sz + z) * sx);
    }
  return { offset, palette: [...grid.palette], cells };
}

/** 自有扩展字段，第三方工具删掉它也不影响读取方块。校验不通过时只放弃群系。 */
export function readBiomes(root: NbtCompound, size: Vec3): BiomeGrid | undefined {
  const tag = nbtCompound(root.get(BIOME_KEY));
  if (!tag) return undefined;
  const raw = tag.get('cells');
  const origin = tag.get('offset');
  const palette = nbtList(tag.get('palette'))?.items;
  if (!(origin instanceof Int32Array) || origin.length !== 3 || !(raw instanceof Int8Array) || !palette || palette.length > 255) return undefined;
  const cells = new Uint8Array(raw.buffer, raw.byteOffset, raw.byteLength);
  const result = BiomeGridSchema.safeParse({ offset: [...origin], palette, cells });
  return result.success && validBiomeGrid({ size, biomes: result.data }) ? { ...result.data, cells: cells.slice() } : undefined;
}
