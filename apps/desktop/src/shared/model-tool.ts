// 外部建模软件（docs/model-editor.md 第 6 节）：主进程、preload、渲染进程共用的样子
import { z } from 'zod';
import { LAYER_ID_RE } from './animation/schema';
import { ImportModelResultSchema, MAX_MODELS, ModelIdSchema } from './models';

const Text = z.string().min(1).max(200);
const LayerId = z.string().regex(LAYER_ID_RE);
export const ModelToolInfoSchema = z.strictObject({
  name: Text,
  version: z.string().regex(/^[0-9A-Za-z.-]{1,32}$/),
  publisher: Text,
  license: Text,
  homepage: z.url({ protocol: /^https$/ }).max(300),
});
export const ModelToolDownloadSchema = z.strictObject({
  url: z.url({ protocol: /^https$/ }).max(500),
  size: z.int().min(1).max(512 * 1024 * 1024),
  sha256: z.string().regex(/^[0-9a-f]{64}$/),
});
export const MODEL_TOOL_ERRORS = ['network', 'checksum', 'disk', 'in-use'] as const;
export type ModelToolError = (typeof MODEL_TOOL_ERRORS)[number];
export const ModelToolStateSchema = ModelToolInfoSchema.extend({
  /** 这个系统上能下载的官方版；null 时只能选用本机已装的 */
  download: ModelToolDownloadSchema.pick({ url: true, size: true }).nullable(),
  status: z.enum(['absent', 'downloading', 'downloaded']),
  received: z.int().min(0),
  /** 用户选的本机那份的完整路径，只用来显示；有它就用它 */
  own: z.string().nullable(),
  error: z.enum(MODEL_TOOL_ERRORS).nullable(),
});
export type ModelToolState = z.infer<typeof ModelToolStateSchema>;
/** 路径不从界面来：choose 由主进程弹文件对话框 */
export const ModelToolActionSchema = z.enum(['download', 'cancel', 'remove', 'choose', 'forget']);
export type ModelToolAction = z.infer<typeof ModelToolActionSchema>;
export const ModelToolOpenSchema = z.strictObject({ layer: LayerId, model: ModelIdSchema });
export const MODEL_TOOL_OPEN_ERRORS = ['no-program', 'missing-model', 'checksum', 'disk', 'launch'] as const;
export const ModelToolOpenResultSchema = z.union([z.strictObject({ ok: z.literal(true) }), z.strictObject({ ok: z.literal(false), error: z.enum(MODEL_TOOL_OPEN_ERRORS) })]);
export type ModelToolOpenResult = z.infer<typeof ModelToolOpenResultSchema>;
/** 它存了文件：成功时已经进了模型库；失败时什么都没变 */
export const ModelToolEditSchema = z.strictObject({
  layer: LayerId,
  /** 这次编辑里图层用过的模型：图层现在用的是其中之一才换 */
  known: z.array(ModelIdSchema).max(MAX_MODELS + 1),
  /** 模型库里原来没有，是这次新存的 */
  created: z.boolean(),
  result: ImportModelResultSchema,
});
export type ModelToolEdit = z.infer<typeof ModelToolEditSchema>;
