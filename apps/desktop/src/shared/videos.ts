import { VideoIdSchema } from '@allay/template-sdk';
import { z } from 'zod';

export const MAX_VIDEO_BYTES = 2 * 1024 ** 3;
export const VideoNameSchema = z.string().max(200).trim().min(1);
export const VideoEdgeSchema = z.int().min(16).max(4096);
export const VideoFpsSchema = z.strictObject({ num: z.int().positive(), den: z.int().positive() });
export const UserVideoInfoSchema = z.strictObject({
  id: VideoIdSchema, name: VideoNameSchema, importedAt: z.iso.datetime(),
  width: z.int().positive(), height: z.int().positive(), fps: VideoFpsSchema,
  frameCount: z.int().positive(), duration: z.number().positive(), hasAlpha: z.boolean(),
});
export type UserVideoInfo = z.infer<typeof UserVideoInfoSchema>;
export const ImportVideoResultSchema = z.union([
  z.strictObject({ ok: z.literal(true), video: UserVideoInfoSchema }),
  z.strictObject({ canceled: z.literal(true) }),
  z.strictObject({ ok: z.literal(false), error: z.enum(['unsupported-format', 'unreadable', 'too-large', 'tools-missing', 'invalid-video', 'write-failed']) }),
]);
export type ImportVideoResult = z.infer<typeof ImportVideoResultSchema>;
export const VideoChangedIdsSchema = z.tuple([VideoIdSchema]);
export const VideoFrameSchema = z.strictObject({
  width: z.int().min(1).max(4096), height: z.int().min(1).max(4096), rgba: z.instanceof(Uint8Array),
}).refine(({ width, height, rgba }) => rgba.byteLength === width * height * 4);
export type VideoFrame = z.infer<typeof VideoFrameSchema>;

// 桌面、模板和动画 Worker 必须用相同的有理帧率映射。
export { videoFrameAt } from '@allay/template-sdk';
