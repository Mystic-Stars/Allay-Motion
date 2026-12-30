// 断点续渲只传摘要、素材标识和当前任务 ID。帧文件的目录和文件名完全由主进程决定。
import { MAX_DURATION_SECONDS, RenderModeSchema, RenderPassRequestSchema, ResourceKindSchema } from '@allay/template-sdk';
import { z } from 'zod';
import type { ExportFps, ExportPreset } from './export';

export const ResumeIdSchema = z.string().regex(/^[0-9a-f]{64}$/);
export const MAX_RESUME_RESOURCES = 8192;
export const RESUME_LIMIT = 4 * 1024 ** 3;
export const RESUME_DAYS = 7;

// file: 的授权 UUID 只在本次运行有效，清单里用画面输入中的序号代替。资源标识绝不作为路径使用。
const ResourceName = z.string().min(1).max(1024).refine((id) =>
  !id.includes('\\') && !id.includes('..') && !id.includes('\0') && !/^(?:\/|[a-z]:\/|file:(?!slot-\d+$))/i.test(id),
);
export const ResumeResourceSchema = z.strictObject({ kind: ResourceKindSchema, id: ResourceName, digest: ResumeIdSchema })
  .refine((item) => item.kind !== 'video' || ResumeIdSchema.safeParse(item.id).success);
export const ResumeResourcesSchema = z.array(ResumeResourceSchema).max(MAX_RESUME_RESOURCES);
export type ResumeResource = z.infer<typeof ResumeResourceSchema>;
const frame = z.int().min(0).max(MAX_DURATION_SECONDS * 60 + 1);
/** 仅回填导出控件，不能带入文件路径、模板参数或脚本。 */
export const ResumeSettingsSchema = z.strictObject({
  quality: z.enum(['draft', 'standard', 'high', 'ultra']),
  render: RenderModeSchema,
  pass: RenderPassRequestSchema.optional(),
  shutterAngle: z.number().min(0).max(360),
  key: z.string().regex(/^#[0-9a-fA-F]{6}$/),
  range: z.strictObject({ first: frame, last: frame }).refine(({ first, last }) => first <= last).optional(),
});
export type ResumeSettings = z.infer<typeof ResumeSettingsSchema>;
export const ResumeUpdateSchema = z.discriminatedUnion('mode', [
  z.strictObject({ mode: z.literal('verify'), items: ResumeResourcesSchema, settings: ResumeSettingsSchema.optional() }),
  z.strictObject({ mode: z.literal('append'), items: ResumeResourcesSchema.nonempty() }),
  z.strictObject({ mode: z.literal('disable') }),
]);
export type ResumeUpdate = z.infer<typeof ResumeUpdateSchema>;
export type ResumeWarning = 'disk' | 'busy' | 'unavailable';
export interface ResumeStatus {
  available: number;
  reason?: ResumeWarning;
  resources?: ResumeResource[];
}
export interface ResumeEntry {
  id: string;
  name: string;
  width: number;
  height: number;
  fps: ExportFps;
  preset: ExportPreset;
  settings?: ResumeSettings;
  total: number;
  frames: number;
  bytes: number;
  updated: number;
  active: boolean;
}
