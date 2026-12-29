// 封面（docs/cover-maker.md）：尺寸预设、保存请求的 schema 和文件头检查。主进程和渲染进程共用；进程边界用这里的 schema 校验。
import { z } from 'zod';
import { MIN_DIMENSION } from './export';

/** 封面导出的最长边上限（像素），比通用静帧接口的 STILL_MAX_EDGE 高（docs/cover-maker.md 3） */
export const COVER_MAX_EDGE = 3840;

/** 尺寸预设：顺序就是下拉菜单的顺序，第一个是默认 */
export const COVER_PRESETS = [
  { key: 'wide', width: 1280, height: 720 },
  { key: 'wideHd', width: 1920, height: 1080 },
  { key: 'wide1610', width: 1920, height: 1200 },
  { key: 'vertical', width: 1080, height: 1920 },
  { key: 'square', width: 1080, height: 1080 },
] as const;
export type CoverPresetKey = (typeof COVER_PRESETS)[number]['key'];
export const DEFAULT_COVER_SIZE = { width: COVER_PRESETS[0].width, height: COVER_PRESETS[0].height };

/** 自定义尺寸的修正：限制在 64–3840，奇数向下取偶数 */
export function coverDimension(value: number): number {
  const v = Number.isFinite(value) ? Math.round(value) : MIN_DIMENSION;
  const clamped = Math.min(COVER_MAX_EDGE, Math.max(MIN_DIMENSION, v));
  return clamped - (clamped % 2);
}

export const COVER_FORMATS = ['png', 'jpg'] as const;
export const CoverFormatSchema = z.enum(COVER_FORMATS);
export type CoverFormat = z.infer<typeof CoverFormatSchema>;

/** 一张封面文件的上限：3840×3840 的 RGBA 不压缩约 56 MB */
export const MAX_COVER_BYTES = 64 * 1024 * 1024;

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

/** 字节是不是这个格式：PNG 看 8 字节签名，JPEG 看 SOI（FF D8 FF）和结尾的 EOI（FF D9） */
export function hasCoverHeader(format: CoverFormat, bytes: Uint8Array): boolean {
  if (format === 'png') return bytes.length > PNG_SIGNATURE.length && PNG_SIGNATURE.every((b, i) => bytes[i] === b);
  const n = bytes.length;
  return n > 4 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff && bytes[n - 2] === 0xff && bytes[n - 1] === 0xd9;
}

/** 文件名里不能有路径分隔符和 Windows 的保留字符；主进程只用它当对话框的缺省名 */
const RESERVED = new Set(['\\', '/', ':', '*', '?', '"', '<', '>', '|']);
/** 字符都能出现在 Windows 文件名里（没有路径分隔符、保留字符和控制字符） */
export function isSafeFileName(name: string): boolean {
  return [...name].every((c) => c.charCodeAt(0) >= 0x20 && !RESERVED.has(c));
}
/** 把不能出现在文件名里的字符换成下划线 */
export function safeFileName(name: string): string {
  return [...name].map((c) => (c.charCodeAt(0) < 0x20 || RESERVED.has(c) ? '_' : c)).join('');
}
export const CoverNameSchema = z.string().trim().min(1).max(120).refine(isSafeFileName, { message: 'invalid file name' });

export const CoverSaveSchema = z
  .strictObject({
    format: CoverFormatSchema,
    /** 编码好的文件字节 */
    bytes: z.instanceof(Uint8Array).refine((b) => b.byteLength <= MAX_COVER_BYTES, { message: 'cover is too large' }),
    /** 不带扩展名的缺省文件名 */
    suggestedName: CoverNameSchema,
  })
  .refine((r) => hasCoverHeader(r.format, r.bytes), { message: 'bytes do not match the format', path: ['bytes'] });
export type CoverSaveRequest = z.infer<typeof CoverSaveSchema>;

/** 保存的 ID：主进程签发，只用来“在文件夹中显示” */
export const CoverSaveIdSchema = z.uuid();

export type CoverSaveError = 'write-failed';
export type CoverSaveResult = { ok: true; id: string; fileName: string } | { canceled: true } | { ok: false; error: CoverSaveError };

/** 批量写盘前先固定名单。主进程只收不带扩展名的普通文件名，目录由系统对话框指定。 */
export const MAX_COVER_BATCH = 256;
export const CoverBatchSchema = z.array(z.strictObject({
  format: CoverFormatSchema,
  suggestedName: CoverNameSchema.refine((name) =>
    !name.startsWith('.') && !name.endsWith('.') && !/^(con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³])\s*(\.|$)/i.test(name) &&
    new TextEncoder().encode(name).length <= 224, 'invalid batch file name'),
})).min(1).max(MAX_COVER_BATCH);
export type CoverBatch = z.infer<typeof CoverBatchSchema>;
export type CoverBatchResult = { ok: true; id: string } | { canceled: true } | { ok: false; error: CoverSaveError };
