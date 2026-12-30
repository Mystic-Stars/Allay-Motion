// 结构的 IPC 类型与入参校验（docs/structures.md 4.3）。
import { BiomeGridSchema, validBiomeGrid, BlockEntitiesSchema, validBlockEntityIndices, JIGSAW_AXIS, JIGSAW_DEPTH, JIGSAW_VOLUME, vanillaId, AIR, isSafeRelativePath, MAX_STRUCTURE_AXIS, MAX_STRUCTURE_PALETTE, MAX_STRUCTURE_VOLUME, parseBlockState, StructureIdSchema, StructureInventorySchema, USER_STRUCTURE_ID_RE, type StructureData, type StructureFormat, type StructureInventory } from '@allay/assets';
import { z } from 'zod';

export { StructureIdSchema };
export type { StructureData, StructureFormat, StructureInventory };
export type ReadStructure = StructureData & { inventory: StructureInventory | null };

export const UserStructureIdSchema = z.string().regex(USER_STRUCTURE_ID_RE);

export const StructureChangedIdsSchema = z.array(UserStructureIdSchema).min(1).max(2);

/** 方块状态和模型可放在任意子目录，物品定义只取 items 直接下属的文件。 */
export const MODEL_JSON_PATH_RE = /^assets\/[a-z0-9_.-]+\/(?:(?:blockstates|models)\/(?:[a-z0-9_.-]+\/)*|items\/)[a-z0-9_.-]+\.json$/;
export const MAX_READ_MANY = 512;
export const ModelJsonPathSchema = z
  .string()
  .max(512)
  .refine((p) => MODEL_JSON_PATH_RE.test(p) && isSafeRelativePath(p), { message: 'invalid model JSON path' });
export const ModelJsonPathsSchema = z.array(ModelJsonPathSchema).min(1).max(MAX_READ_MANY);
/** readMany 里单个文件的大小上限 */
export const MAX_MODEL_JSON_BYTES = 1024 * 1024;

export interface UserStructureInfo {
  id: string;
  name: string;
  format: StructureFormat;
  size: [number, number, number];
  solid: number;
  /** 认不出、当成空气的格数 */
  unknown?: number;
  importedAt: string;
  inventory?: StructureInventory;
  /** 外部客户端写的：draft 还没存进工程、模板或预设，没用上就会清掉；kept 留着 */
  client?: 'draft' | 'kept';
}

export interface StructureList {
  vanilla: { available: boolean; gameVersion: string | null; ids: string[] };
  user: UserStructureInfo[];
}

export interface StructureInfo {
  id: string;
  name: string;
  format: StructureFormat;
  size: [number, number, number];
  solid: number;
  distinctStates: number;
  /** 认不出、当成空气的格数 */
  unknown?: number;
  warnings: string[];
}

export type ImportStructureError = 'unsupported' | 'too-large' | 'corrupt';
export type ImportStructureResult = { ok: true; structure: UserStructureInfo } | { ok: false; error: ImportStructureError } | { canceled: true };

// ---- 保存编辑器里的结构（docs/structures.md 13.4，S6）：渲染进程给数据，主进程写成 .nbt 存进用户结构 ----

export const StructureNameSchema = z.string().trim().min(1).max(200);
const axis = z.int().min(1).max(MAX_STRUCTURE_AXIS);
const typed = <T extends ArrayBufferView>(ctor: abstract new (...args: never[]) => T) => z.custom<T>((v) => v instanceof ctor, { message: `expected ${ctor.name}` });

/** 入参校验：尺寸、体积、调色板（第 0 项是空气、每项是合法的方块状态）、每格的下标、搭建顺序的长度 */
export const SaveStructureRequestSchema = z
  .strictObject({
    name: StructureNameSchema,
    replaces: UserStructureIdSchema.optional(),
    /** 外部客户端写的，先记成草稿 */
    draft: z.literal(true).optional(),
    inventory: StructureInventorySchema.optional(),
    size: z.tuple([axis, axis, axis]),
    palette: z.array(z.string().min(1).max(4096)).min(1).max(MAX_STRUCTURE_PALETTE),
    blockEntities: BlockEntitiesSchema.optional(),
    biomes: BiomeGridSchema.optional(),
    blocks: z.union([typed<Uint16Array>(Uint16Array), typed<Uint32Array>(Uint32Array)]),
    order: typed<Uint32Array>(Uint32Array).nullable(),
    dataVersion: z.int32().nonnegative().nullable(),
  })
  .refine(validBlockEntityIndices, { message: 'invalid block entity indices' })
  .refine(validBiomeGrid, { message: 'invalid biome grid' })
  .refine((r) => r.size[0] * r.size[1] * r.size[2] <= MAX_STRUCTURE_VOLUME && r.blocks.length === r.size[0] * r.size[1] * r.size[2], { message: 'blocks length must equal volume' })
  .refine((r) => r.order === null || (r.order.length === r.blocks.length && r.order.length <= MAX_STRUCTURE_VOLUME && r.order.every((step) => step <= 0x7fffffff)), { message: 'invalid build order' })
  .refine((r) => r.palette[0] === AIR && r.palette.every((p) => parseBlockState(p) !== null), { message: 'bad palette' })
  .refine(
    (r) => {
      const n = r.palette.length;
      if (r.blocks.length > MAX_STRUCTURE_VOLUME) return false;
      for (let i = 0; i < r.blocks.length; i++) if (r.blocks[i]! >= n) return false;
      return true;
    },
    { message: 'block index out of palette' },
  );
export type SaveStructureRequest = z.infer<typeof SaveStructureRequestSchema>;
export type SaveStructureResult = { ok: true; structure: UserStructureInfo } | { ok: false; error: 'too-large' | 'corrupt' | 'not-found' };

export const StructureExportFormatSchema = z.enum(['schem', 'litematic']);
export type StructureExportFormat = z.infer<typeof StructureExportFormatSchema>;
export type ExportStructureResult = { ok: true } | { canceled: true } | { ok: false; error: 'not-found' | 'too-large' | 'write-failed' };

const assemblyOptions = {
  seed: z.union([z.string().trim().min(1).max(64).refine((s) => !/\p{Cc}/u.test(s)), z.int()]),
  depth: z.int().min(0).max(JIGSAW_DEPTH).optional(),
  maxSize: z.int().min(1).max(JIGSAW_AXIS).optional(),
};
export const AssembleRequestSchema = z.union([
  z.strictObject({ structure: vanillaId.refine((id) => !id.includes('/')), ...assemblyOptions }),
  z.strictObject({ startPool: vanillaId, ...assemblyOptions }),
]);
export type AssembleRequest = z.infer<typeof AssembleRequestSchema>;
const reach = z.int().min(1).max(256);
export const VanillaPoolsSchema = z.strictObject({
  version: z.string().max(255).nullable(),
  structures: z.array(z.strictObject({
    id: vanillaId, startPool: vanillaId, depth: z.int().min(0).max(JIGSAW_DEPTH),
    distance: z.union([reach, z.strictObject({ horizontal: reach, vertical: reach })]),
  })).max(1024),
});
const assemblyAxis = z.int().min(1).max(JIGSAW_AXIS);
const stat = z.int().nonnegative();
export const AssembleResultSchema = z.discriminatedUnion('ok', [
  z.strictObject({ ok: z.literal(true), structure: z.strictObject({
    id: UserStructureIdSchema, name: StructureNameSchema, format: z.literal('nbt'),
    size: z.tuple([assemblyAxis, assemblyAxis, assemblyAxis]), solid: stat.max(JIGSAW_VOLUME),
    importedAt: z.iso.datetime(), inventory: StructureInventorySchema.optional(),
  }), stats: z.strictObject({ pieces: stat.min(1).max(4096), skippedElements: stat, skippedProcessors: stat, skippedBlockEntities: stat.optional(), skippedBlockEntityFields: stat.optional(), unresolvedTrialSpawnerConfigs: stat.optional() }) }),
  z.strictObject({ ok: z.literal(false), error: z.enum(['no-vanilla', 'busy', 'not-found', 'corrupt', 'unsupported', 'too-large']) }),
]);
export type VanillaPools = z.infer<typeof VanillaPoolsSchema>;
export type AssembleResult = z.infer<typeof AssembleResultSchema>;
