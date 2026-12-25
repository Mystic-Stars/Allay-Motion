// 个人动作库（docs/animation-editor.md 6.22.1）：存在本机用户数据里的动作片段，换一个工程也能用。
// 库里每个动作一个文件，和导出的文件是同一种格式；导出的可以装多个。
import { z } from 'zod';
import { ClipSchema } from './animation/schema';

export const MOTION_EXT = 'allaymotion';
export const MAX_MOTIONS = 500;
/** 一个动作最大多少字节；导入的文件最大多少字节 */
export const MAX_MOTION_BYTES = 4 * 1024 * 1024;
export const MAX_MOTION_FILE_BYTES = 32 * 1024 * 1024;

export const MotionIdSchema = z.string().regex(/^[0-9a-f]{32}$/);
export const MotionNameSchema = z.string().trim().min(1).max(60);
/** 分类由用户自己写；空的是未分类 */
export const MotionCategorySchema = z.string().trim().max(30);

/** 一个动作的内容：除了名字和编号，和文档里的 clips 一样 */
export const MotionSchema = z.strictObject({
  name: MotionNameSchema,
  category: MotionCategorySchema.default(''),
  createdAt: z.iso.datetime(),
  ...ClipSchema.omit({ id: true, name: true }).shape,
});
export type Motion = z.infer<typeof MotionSchema>;
/** 外部客户端存的：它只看得到、改得动这些。只写在库里的文件上，导出时去掉、导入时不认 */
const MadeByClient = z.literal(true).optional();
export const MotionFileSchema = z.strictObject({ kind: z.literal('allay-motions'), formatVersion: z.literal(1), motions: z.array(MotionSchema).min(1).max(MAX_MOTIONS), client: MadeByClient });

export const MotionEntrySchema = MotionSchema.extend({ id: MotionIdSchema, client: MadeByClient });
export type MotionEntry = z.infer<typeof MotionEntrySchema>;
export const SaveMotionSchema = MotionSchema.omit({ createdAt: true }).extend({ client: MadeByClient });
export type SaveMotion = z.infer<typeof SaveMotionSchema>;
export const MotionPatchSchema = z.strictObject({ name: MotionNameSchema.optional(), category: MotionCategorySchema.optional() });
export type MotionPatch = z.infer<typeof MotionPatchSchema>;
export const MotionIdsSchema = z.array(MotionIdSchema).min(1).max(MAX_MOTIONS);

export const MOTION_ERRORS = ['unreadable', 'too-large', 'invalid', 'library-full', 'write-failed'] as const;
export type MotionError = (typeof MOTION_ERRORS)[number];
export type SaveMotionResult = { ok: true; motion: MotionEntry } | { ok: false; error: MotionError };
/** 已经有一模一样的不重复存，算在 skipped 里 */
export type ImportMotionsResult = { ok: true; added: number; skipped: number } | { canceled: true } | { ok: false; error: MotionError };
