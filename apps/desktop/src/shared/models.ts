// 模型库（docs/model-editor.md）：主进程、preload、渲染进程共用的样子
import { MAX_MODEL_BYTES, MODEL_ISSUES, MODEL_LIMITS, MODEL_LOOPS } from '@allay/assets';
import { z } from 'zod';

/** 随机的 64 位十六进制，不随内容变：模型改了，引用它的动画跟着变 */
export const ModelIdSchema = z.string().length(64).regex(/^[0-9a-f]{64}$/);
export const MAX_MODELS = 1024;
export const ModelNameSchema = z.string().max(200).trim().min(1);
export const ModelIssueSchema = z.strictObject({ code: z.enum(MODEL_ISSUES), count: z.int().min(1), names: z.array(z.string().max(64)).max(5) });
export const UserModelInfoSchema = z.strictObject({
  id: ModelIdSchema,
  name: ModelNameSchema,
  /** 内容的 SHA-256：重复导入时认出来，也用来发现文件被改坏 */
  hash: z.string().regex(/^[0-9a-f]{64}$/),
  bones: z.int().min(0).max(MODEL_LIMITS.bones),
  faces: z.int().min(0).max(MODEL_LIMITS.faces),
  animations: z.array(z.strictObject({ name: z.string().max(256), length: z.number().min(0), loop: z.enum(MODEL_LOOPS) })).max(MODEL_LIMITS.animations),
  /** 文件里有、这里还不支持的内容 */
  issues: z.array(ModelIssueSchema).max(MODEL_ISSUES.length),
  importedAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
});
export type UserModelInfo = z.infer<typeof UserModelInfoSchema>;
export const ModelListSchema = z.array(UserModelInfoSchema).max(MAX_MODELS);
export const ModelChangedIdsSchema = z.tuple([ModelIdSchema]);
export const ModelBytesSchema = z.instanceof(Uint8Array).refine((b) => b.byteLength > 0 && b.byteLength <= MAX_MODEL_BYTES);
export const ModelReadResultSchema = ModelBytesSchema.nullable();
export const MODEL_IMPORT_ERRORS = ['too-large', 'not-json', 'not-model', 'too-new', 'invalid', 'limit', 'bad-texture', 'library-full', 'not-found', 'unreadable', 'write-failed'] as const;
export const ImportModelResultSchema = z.union([
  z.strictObject({ ok: z.literal(true), model: UserModelInfoSchema }),
  z.strictObject({ canceled: z.literal(true) }),
  /** detail 是错在哪里（字段路径、超出的数量、贴图名），界面原样跟在说明后面 */
  z.strictObject({ ok: z.literal(false), error: z.enum(MODEL_IMPORT_ERRORS), detail: z.string().max(500) }),
]);
export type ImportModelResult = z.infer<typeof ImportModelResultSchema>;

// 换文件分两步。先由用户选文件，再在看过差异后决定范围。界面只能交回主进程签发的票据。
export const MODEL_REVIEW_MS = 5 * 60_000;
export const ModelReplacementRequestSchema = z.strictObject({
  id: ModelIdSchema,
  epoch: z.int().nonnegative(),
  revision: z.int().nonnegative(),
});
export type ModelReplacementRequest = z.infer<typeof ModelReplacementRequestSchema>;
export const ModelReplacementPreviewSchema = z.union([
  z.strictObject({
    ok: z.literal(true), ticket: z.uuid(), originalHash: ModelIdSchema.nullable(),
    candidateHash: ModelIdSchema, name: ModelNameSchema, bytes: ModelBytesSchema,
  }),
  z.strictObject({ canceled: z.literal(true) }),
  z.strictObject({ ok: z.literal(false), error: z.enum(MODEL_IMPORT_ERRORS), detail: z.string().max(500) }),
]);
export type ModelReplacementPreview = z.infer<typeof ModelReplacementPreviewSchema>;
const Decision = ModelReplacementRequestSchema.extend({ ticket: z.uuid() });
export const ModelReplacementDecisionSchema = z.discriminatedUnion('scope', [
  Decision.extend({ scope: z.literal('cancel') }),
  Decision.extend({ scope: z.literal('project') }),
  Decision.extend({ scope: z.literal('library'), confirmShared: z.literal(true) }),
]);
export type ModelReplacementDecision = z.infer<typeof ModelReplacementDecisionSchema>;
export const ModelReplacementResultSchema = z.union([ImportModelResultSchema, z.strictObject({ ok: z.literal(false), error: z.literal('stale') })]);
export type ModelReplacementResult = z.infer<typeof ModelReplacementResultSchema>;
