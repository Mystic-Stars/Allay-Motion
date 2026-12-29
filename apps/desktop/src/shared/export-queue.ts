// 持久化的是用户明确保存的输出方案与当前进度，不含素材、路径、模板代码和一次性文件授权。
import { FILE_REF_RE, ParamValuesSchema, TemplateIdSchema } from '@allay/template-sdk';
import { z } from 'zod';
import { ExportStartSchema, sanitizeFileName } from './export';
import { ResumeSettingsSchema } from './export-resume';

/** 与主进程可定位的最近成品数一致。 */
export const MAX_BATCH = 20;
export const MAX_QUEUE_BYTES = 2 * 1024 * 1024;
export const ExportRangeSchema = ResumeSettingsSchema.shape.range.unwrap();

export const ExportOptionsSchema = ResumeSettingsSchema.partial().extend({
  preset: ExportStartSchema.shape.preset.optional(),
  fileName: z.string().trim().min(1).max(120).optional(),
  output: ExportStartSchema.pick({ width: true, height: true, fps: true }).optional(),
  resume: z.boolean().optional(),
  params: ParamValuesSchema.optional(),
});
export type ExportOptions = z.infer<typeof ExportOptionsSchema>;

function containsFileToken(value: unknown): boolean {
  if (typeof value === 'string') return FILE_REF_RE.test(value);
  return !!value && typeof value === 'object' && Object.values(value).some(containsFileToken);
}

/** 文件名只允许安全的叶子名。普通动画不保存隐藏文档，带模板数据的项目拒绝短期图片引用。 */
const StoredOptions = ExportOptionsSchema.required({ preset: true, output: true, fileName: true, quality: true, shutterAngle: true, key: true })
  .refine((o) => sanitizeFileName(o.fileName) === o.fileName && !containsFileToken(o.params) && !o.params?.animationSource);
export const QueueItemsSchema = z.array(StoredOptions).min(1).max(MAX_BATCH);
export const QueueScopeSchema = z.strictObject({
  id: TemplateIdSchema,
  version: z.string().min(1).max(64),
  project: z.string().max(120).nullable(),
});
export type QueueScope = z.infer<typeof QueueScopeSchema>;
export const QueueDraftSchema = z.strictObject({
  formatVersion: z.literal(1),
  key: z.uuid(),
  savedAt: z.iso.datetime(),
  items: QueueItemsSchema,
  next: z.int().min(0).max(MAX_BATCH),
}).refine(({ items, next }) => next <= items.length);
export type QueueDraft = z.infer<typeof QueueDraftSchema>;
export const QueueCursorSchema = z.strictObject({ scope: QueueScopeSchema, key: z.uuid(), next: z.int().min(0).max(MAX_BATCH) });
export type QueueCursor = z.infer<typeof QueueCursorSchema>;
export const QueueOperationSchema = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('read'), scope: QueueScopeSchema }),
  z.strictObject({ kind: z.literal('save'), scope: QueueScopeSchema, items: QueueItemsSchema, replaces: z.uuid().nullable() }),
  QueueCursorSchema.extend({ kind: z.literal('advance') }),
  z.strictObject({ kind: z.literal('remove'), scope: QueueScopeSchema, key: z.uuid() }),
]);
export const QueueResultSchema = z.union([
  z.strictObject({ ok: z.literal(true), draft: QueueDraftSchema.nullable() }),
  z.strictObject({ ok: z.literal(false), code: z.enum(['conflict', 'invalid', 'io']) }),
]);
export type QueueOperation = z.infer<typeof QueueOperationSchema>;
export type QueueResult = z.infer<typeof QueueResultSchema>;
