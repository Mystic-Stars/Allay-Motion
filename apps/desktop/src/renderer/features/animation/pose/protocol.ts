// 工程只接收已经转换并验证过的动作轨道；原始字节和完整骨架始终留在导入线程里。
import { z } from 'zod';
import { ClipSchema } from '../../../../shared/animation/schema';

export const MAX_BVH_BYTES = 16 * 1024 * 1024;
export const MAX_BVH_FRAMES = 12_000;
export const MAX_BVH_JOINTS = 128;
export const MAX_BVH_VALUES = 1_500_000;
export const PARTS = ['body', 'head', 'leftArm', 'rightArm', 'leftElbow', 'rightElbow', 'leftLeg', 'rightLeg', 'leftKnee', 'rightKnee', 'root'] as const;
export type CapturePart = typeof PARTS[number];
const JointIndex = z.int().min(0).max(MAX_BVH_JOINTS - 1);
const JointMap = z.strictObject({
  root: JointIndex, body: JointIndex.optional(), head: JointIndex.optional(),
  rightArm: JointIndex.optional(), rightElbow: JointIndex.optional(), leftArm: JointIndex.optional(), leftElbow: JointIndex.optional(),
  rightLeg: JointIndex.optional(), rightKnee: JointIndex.optional(), leftLeg: JointIndex.optional(), leftKnee: JointIndex.optional(),
});
export const CaptureName = z.string().min(1).max(96).regex(/^[^\p{Cc}\p{Cf}{}]+$/u);
export const CaptureInterval = z.number().min(0.001).max(1);
const FrameIndex = z.int().min(0).max(MAX_BVH_FRAMES - 1);
export const CaptureSettings = z.strictObject({
  mapping: JointMap,
  first: FrameIndex,
  last: FrameIndex,
  scale: z.number().min(0.000001).max(1000),
  heading: z.number().min(-180).max(180),
  up: z.enum(['Y', 'Z']),
  movement: z.enum(['all', 'vertical', 'none']),
  tolerance: z.number().min(0).max(10),
});
export type CaptureSettings = z.infer<typeof CaptureSettings>;

const Summary = z.strictObject({
  names: z.array(CaptureName).min(1).max(MAX_BVH_JOINTS),
  interval: CaptureInterval,
  frames: z.int().min(1).max(MAX_BVH_FRAMES),
  defaults: CaptureSettings,
});
export type CaptureSummary = z.infer<typeof Summary>;
const Failures = z.enum(['file', 'size', 'limits', 'syntax', 'channels', 'numbers', 'frames', 'mapping', 'range', 'dense', 'empty', 'failed']);
export type CaptureFailure = z.infer<typeof Failures>;
export class CaptureError extends Error {
  constructor(readonly code: CaptureFailure) {
    super(code);
  }
}
const RequestId = z.int().positive();
export const CaptureRequest = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('open'), bytes: z.instanceof(ArrayBuffer).refine((bytes) => bytes.byteLength <= MAX_BVH_BYTES) }),
  z.strictObject({ kind: z.literal('convert'), id: RequestId, settings: CaptureSettings }),
]);
export type CaptureRequest = z.infer<typeof CaptureRequest>;
const Preview = ClipSchema.pick({ length: true, tracks: true }).refine((clip) => {
  const tracks = Object.values(clip.tracks);
  return tracks.length > 0 && tracks.every((keys) => keys && keys.at(-1)!.t <= clip.length);
});
export type CapturePreview = z.infer<typeof Preview>;
export const CaptureResponse = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('ready'), summary: Summary }),
  z.strictObject({ kind: z.literal('preview'), id: RequestId, clip: Preview }),
  z.strictObject({ kind: z.literal('error'), id: RequestId.optional(), error: Failures }),
]);
export type CaptureResponse = z.infer<typeof CaptureResponse>;
