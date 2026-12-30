// 从 Java 版存档导入一块区域（docs/structures.md 第 15 节）：IPC 类型和校验。渲染进程只拿到存档的编号和名字，不拿路径。
import { BIOME_PRESETS, MAX_STRUCTURE_AXIS, MAX_STRUCTURE_VOLUME, WORLD_MAX_Y, WORLD_MIN_Y, type ChunkProblem } from '@allay/assets';
import { z } from 'zod';
import { StructureNameSchema, type UserStructureInfo } from './structures';

/** 俯视图一块是 8 × 8 个区块 */
export const TILE_CHUNKS = 8;
export const TILE_BLOCKS = TILE_CHUNKS * 16;
/** 游戏的世界边界 */
const EDGE = 30_000_000;
const horizontal = z.int().min(-EDGE).max(EDGE);
const height = z.int().min(WORLD_MIN_Y).max(WORLD_MAX_Y);

export const WorldIdSchema = z.uuid();
export const WorldKindSchema = z.enum(['folder', 'zip']);
const place = { world: WorldIdSchema, save: z.int().min(0).max(999), dimension: z.int().min(0).max(999) };

export const WorldTileRequestSchema = z
  .strictObject({ ...place, x: z.int().min(-EDGE / TILE_BLOCKS).max(EDGE / TILE_BLOCKS), z: z.int().min(-EDGE / TILE_BLOCKS).max(EDGE / TILE_BLOCKS), minY: height, maxY: height })
  .refine((r) => r.minY <= r.maxY, { message: 'minY must not exceed maxY' });
export type WorldTileRequest = z.infer<typeof WorldTileRequestSchema>;

const corner = z.tuple([horizontal, height, horizontal]);
export const WorldBoxRequestSchema = z.strictObject({ ...place, min: corner, max: corner, tint: z.enum(BIOME_PRESETS).optional() }).refine((r) => r.min.every((v, i) => v <= r.max[i]!), { message: 'min must not exceed max' });
export type WorldBoxRequest = z.infer<typeof WorldBoxRequestSchema>;

export interface WorldDimension {
  /** minecraft:overworld、模组的 <命名空间>:<名字> */
  id: string;
  /** 有区域文件的格子（每格 512 × 512 方块） */
  regions: [number, number][];
}
export interface WorldSave {
  name: string;
  /** 存档是哪个游戏版本存的；读不到为 null */
  version: string | null;
  spawn: [number, number] | null;
  dayTime?: number;
  weather?: 'clear' | 'rain' | 'thunder';
  dimensions: WorldDimension[];
}
export type OpenWorldError = 'not-found' | 'damaged' | 'unsafe' | 'too-large';
export type OpenWorldResult = { ok: true; world: string; name: string; saves: WorldSave[] } | { ok: false; error: OpenWorldError } | { canceled: true };

export type { ChunkProblem };
export interface BadChunk {
  /** 区块坐标 */
  x: number;
  z: number;
  reason: ChunkProblem;
}

/** 一块俯视图：每列最高的方块；cells 是 names 的下标加 1，0 表示这一列没有方块。x 在前，共 TILE_BLOCKS² 格 */
export interface WorldTile {
  names: string[];
  cells: Uint16Array;
  heights: Int16Array;
  /** 与 cells 一一对应，0 用原色，其他值为 BIOME_PRESETS 的下标加一。 */
  climates?: Uint8Array;
  bad: BadChunk[];
}

export interface WorldSummary {
  ok: true;
  size: [number, number, number];
  solid: number;
  biomes?: { name: string; count: number }[];
  /** 每种方块状态的格数 */
  states: { state: string; count: number }[];
  /** 看不见、换成空气的方块 */
  hidden: { name: string; count: number }[];
  /** 名字认不出、当成空气的格数 */
  unknown: number;
  /** 保留下来的方块实体（告示牌、旗帜这些） */
  blockEntities: number;
  /** 选中范围里还没生成的区块 */
  missing: number;
  chunks: number;
  bad: BadChunk[];
}
export type InspectWorldResult = WorldSummary | { ok: false; error: 'too-large' | 'closed' | 'failed' };
export type ImportWorldResult = { ok: true; structure: UserStructureInfo } | { ok: false; error: 'too-large' | 'closed' | 'failed' };

export const WorldImportRequestSchema = z.tuple([WorldBoxRequestSchema, StructureNameSchema]);

/** 范围超没超结构的上限：超出的轴和体积；没超为 null */
export function overLimit(size: readonly [number, number, number]): { axes: ('x' | 'y' | 'z')[]; volume: number } | null {
  const axes = (['x', 'y', 'z'] as const).filter((_, i) => size[i]! > MAX_STRUCTURE_AXIS);
  const volume = size[0] * size[1] * size[2];
  return axes.length > 0 || volume > MAX_STRUCTURE_VOLUME ? { axes, volume } : null;
}
export { MAX_STRUCTURE_AXIS, MAX_STRUCTURE_VOLUME };
