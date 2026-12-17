import { VideoIdSchema, type VideoValue } from '@allay/template-sdk';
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

type Playback = Pick<UserVideoInfo, 'fps' | 'frameCount'> & Omit<NonNullable<VideoValue>, 'id'>;

/** 把 JSON 数字的十进制写法还原为分数，避免偏移、速度和帧率的连续乘加造成边界误差。 */
function fraction(value: number): [bigint, bigint] {
  const [digits, exponent = '0'] = value.toString().split('e');
  const power = Number(exponent) - (digits!.split('.')[1]?.length ?? 0);
  const integer = BigInt(digits!.replace('.', ''));
  return power >= 0 ? [integer * 10n ** BigInt(power), 1n] : [integer, 10n ** BigInt(-power)];
}

/** 源时间（秒）= offset + t × speed；负速度倒放，零速度定格。 */
export function videoFrameAt(t: number, { fps, frameCount, loop, offset, speed }: Playback): number {
  const [time, td] = fraction(t), [rate, rd] = fraction(speed), [start, sd] = fraction(offset);
  const n = (time * rate * sd + start * td * rd) * BigInt(fps.num);
  const d = td * rd * sd * BigInt(fps.den);
  let frame = n / d;
  if (n % d < 0n) frame--;
  // i/fps 传入时可能是帧边界向下舍入后的 double（例如 1/30）。认回同一个时间点。
  if (speed !== 0 && n % d !== 0n && Number.isSafeInteger(Number(frame + 1n))) {
    const boundary = (k: bigint) => (Number(k) * fps.den / fps.num - offset) / speed;
    if (boundary(frame + 1n) === t && boundary(frame) !== t && boundary(frame + 2n) !== t) frame++;
  }
  const count = BigInt(frameCount);
  return Number(loop ? (frame % count + count) % count : frame < 0n ? 0n : frame >= count ? count - 1n : frame);
}
