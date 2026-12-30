// 编排包只携带快照、相对时间和待重绑的提示。不会打开脚本、路径和发包方的资源库。
import { z } from 'zod';
import { HeldItemSchema } from '@allay/template-sdk';
import { LAYER_ID_RE, MotionListSchema } from './animation/schema';
import { LIMB_NAMES, SOCKETS, type Socket } from './animation/roles';

export const MOTION_PACK_EXT = 'allaymoves';
export const MOTION_PACK_LIMIT = 16 * 1024 * 1024;
const label = z.string().trim().min(1).max(60);
const item = z.string().max(256).refine((s) => HeldItemSchema.safeParse(s).success, 'invalid held item id');
export const PACK_AIMS = [...LIMB_NAMES, 'gaze'] as const;
const mount = z.strictObject({
  name: label,
  part: z.enum(Object.keys(SOCKETS) as [Socket, ...Socket[]]),
  offset: z.partialRecord(z.enum(['x', 'y', 'z', 'rotX', 'rotY', 'rotZ']), z.number()),
});
export const MotionPackSchema = z.strictObject({
  kind: z.literal('allay-motion-pack'),
  formatVersion: z.literal(1),
  name: label,
  clips: MotionListSchema,
  items: z.strictObject({ mainHand: item.optional(), offHand: item.optional() }).optional(),
  aims: z.partialRecord(z.enum(PACK_AIMS), label).optional(),
  mounts: z.array(mount).max(64).optional(),
}).refine((p) => p.clips.some((o) => o.at === 0), 'pack must start at zero');
export type MotionPack = z.infer<typeof MotionPackSchema>;
const id = z.string().regex(LAYER_ID_RE);
export const MotionBindingsSchema = z.strictObject({
  items: z.boolean().optional(),
  aims: z.partialRecord(z.enum(PACK_AIMS), id).optional(),
  mounts: z.array(id.nullable()).max(64).optional(),
});
export type MotionBindings = z.infer<typeof MotionBindingsSchema>;
export type ImportMotionPackResult = { ok: true; pack: MotionPack } | { canceled: true } | { ok: false; error: 'unreadable' | 'too-large' | 'invalid' };
export type ExportMotionPackResult = { ok: true } | { canceled: true } | { ok: false; error: 'write-failed' | 'too-large' };
