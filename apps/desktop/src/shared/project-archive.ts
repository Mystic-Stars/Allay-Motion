// 离线工程包。界面只拿审核清单，路径和原文件留在主进程，选择项是该次预检中显示的行号。
import { z } from 'zod';
import { isValidVersion, TemplateIdSchema } from '@allay/template-sdk';
import { ProjectDataSchema } from './project';
import { MEDIA_KINDS } from './project-media';

export const ARCHIVE_EXTENSION = 'allaypack';
export const MAX_ARCHIVE_MEDIA = 2048;
export const MAX_ARCHIVE_BYTES = 16 * 1024 ** 3;
export const ArchiveHashSchema = z.string().regex(/^[0-9a-f]{64}$/);
export const ArchiveKindSchema = z.enum(MEDIA_KINDS);
export const ArchiveNameSchema = z.string().min(1).max(200).refine((s) => !/[\\/:<>|?*"]/.test(s) && !/[\p{Cc}\p{Cf}]/u.test(s) && !/^\.+$/.test(s));
export const ArchiveLockSchema = z.strictObject({
  id: TemplateIdSchema, version: z.string().max(64).refine(isValidVersion), hash: ArchiveHashSchema.nullable(),
});
export const ArchiveStackSchema = z.strictObject({
  kind: z.enum(['vanilla', 'pack']), name: ArchiveNameSchema, version: z.union([ArchiveNameSchema, z.literal('')]),
  hash: ArchiveHashSchema.nullable(),
});
export type ArchiveLock = z.infer<typeof ArchiveLockSchema>;
export type ArchiveStack = z.infer<typeof ArchiveStackSchema>;

const selection = z.array(z.int().min(0).lt(MAX_ARCHIVE_MEDIA)).max(MAX_ARCHIVE_MEDIA).refine((ids) => new Set(ids).size === ids.length);
export const ArchiveRequestSchema = z.discriminatedUnion('action', [
  z.strictObject({ action: z.literal('review'), data: ProjectDataSchema, locale: z.enum(['zh-CN', 'en']) }),
  z.strictObject({ action: z.literal('save'), token: z.uuid(), include: selection, authorized: z.literal(true) }),
  z.strictObject({ action: z.literal('choose') }),
  z.strictObject({ action: z.literal('restore'), token: z.uuid() }),
  z.strictObject({ action: z.literal('discard'), token: z.uuid() }),
]);
export type ArchiveRequest = z.infer<typeof ArchiveRequestSchema>;

const MatchSchema = z.enum(['match', 'missing', 'changed']);
export const ArchiveReportSchema = z.strictObject({
  mode: z.enum(['save', 'restore']), token: z.uuid(), name: z.string().min(1).max(120),
  appVersion: z.string().max(64), hasScript: z.boolean(), stackMatches: z.boolean(),
  templates: z.array(ArchiveLockSchema.extend({ state: MatchSchema })).max(512),
  stack: z.array(ArchiveStackSchema.extend({ state: MatchSchema })).max(256),
  media: z.array(z.strictObject({
    kind: ArchiveKindSchema, name: z.string().max(1024), bytes: z.int().nonnegative(), hash: ArchiveHashSchema.nullable(),
    state: z.enum(['select', 'included', 'external', 'local', 'missing', 'changed']),
    referenceOnly: z.boolean(), viaStructures: z.array(z.int().min(0).lt(MAX_ARCHIVE_MEDIA)).max(MAX_ARCHIVE_MEDIA).optional(),
  })).max(MAX_ARCHIVE_MEDIA),
});
export type ArchiveReport = z.infer<typeof ArchiveReportSchema>;

export const ArchiveErrorSchema = z.enum(['busy', 'expired', 'invalid', 'too-large', 'too-new', 'corrupt', 'changed', 'conflict', 'template', 'denied', 'read', 'write', 'media', 'rollback', 'unsupported']);
export type ArchiveError = z.infer<typeof ArchiveErrorSchema>;
export const ArchiveResultSchema = z.discriminatedUnion('status', [
  z.strictObject({ status: z.literal('review'), report: ArchiveReportSchema }),
  z.strictObject({ status: z.literal('saved'), count: z.int().nonnegative() }),
  z.strictObject({ status: z.literal('restored'), data: ProjectDataSchema, count: z.int().nonnegative() }),
  z.strictObject({ status: z.literal('canceled') }),
  z.strictObject({ status: z.literal('error'), error: ArchiveErrorSchema }),
]);
export type ArchiveResult = z.infer<typeof ArchiveResultSchema>;
