// 内嵌的建模组件（docs/model-editor.md 第 6 节）：主进程、preload、渲染进程共用的样子
import { z } from 'zod';
import { MODEL_IMPORT_ERRORS, ModelIdSchema, UserModelInfoSchema } from './models';

const Text = z.string().min(1).max(200);
export const ModelToolInfoSchema = z.strictObject({
  name: Text,
  version: z.string().regex(/^[0-9A-Za-z.-]{1,32}$/),
  publisher: Text,
  license: Text,
  homepage: z.url({ protocol: /^https$/ }).max(300),
});
export const ModelToolDownloadSchema = z.strictObject({
  url: z.url({ protocol: /^https$/ }).max(500),
  size: z.int().min(1).max(64 * 1024 * 1024),
  sha256: z.string().regex(/^[0-9a-f]{64}$/),
});
export const MODEL_TOOL_ERRORS = ['network', 'checksum', 'disk'] as const;
export type ModelToolError = (typeof MODEL_TOOL_ERRORS)[number];
export const ModelToolStateSchema = ModelToolInfoSchema.extend({
  url: z.string(),
  size: z.int(),
  status: z.enum(['absent', 'downloading', 'downloaded']),
  received: z.int().min(0),
  error: z.enum(MODEL_TOOL_ERRORS).nullable(),
});
export type ModelToolState = z.infer<typeof ModelToolStateSchema>;
export const ModelToolActionSchema = z.enum(['download', 'cancel', 'remove']);
export type ModelToolAction = z.infer<typeof ModelToolActionSchema>;
export const ModelToolOpenSchema = z.strictObject({ model: ModelIdSchema, language: z.enum(['zh-CN', 'en']) });
export const MODEL_TOOL_OPEN_ERRORS = ['not-downloaded', 'missing-model', 'checksum', 'failed'] as const;
export const ModelToolOpenResultSchema = z.union([z.strictObject({ ok: z.literal(true) }), z.strictObject({ ok: z.literal(false), error: z.enum(MODEL_TOOL_OPEN_ERRORS) })]);
export type ModelToolOpenResult = z.infer<typeof ModelToolOpenResultSchema>;
const Pixel = z.number().min(0).max(32_768);
export const ModelToolBoundsSchema = z.strictObject({ x: Pixel, y: Pixel, width: Pixel, height: Pixel });
export type ModelToolBounds = z.infer<typeof ModelToolBoundsSchema>;
export const ModelToolFinishResultSchema = z.union([
  /** created：模型库里原来没有，是这次新存的 */
  z.strictObject({ ok: z.literal(true), model: UserModelInfoSchema, created: z.boolean() }),
  /** no-answer：组件没有交回东西 */
  z.strictObject({ ok: z.literal(false), error: z.enum([...MODEL_IMPORT_ERRORS, 'no-answer']), detail: z.string().max(500) }),
]);
export type ModelToolFinishResult = z.infer<typeof ModelToolFinishResultSchema>;
