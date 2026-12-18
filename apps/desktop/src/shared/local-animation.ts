import { z } from 'zod';

// 仅有新建的空白动画和几何图层。外部不能指定工程、资源、文件、文档文本或导出任务编号。
const empty = z.strictObject({});
const layer = z.string().regex(/^(rect|ellipse|line)-[1-9][0-9]{0,2}$/);
const time = z.number().min(0).max(30);
const size = z.number().min(1).max(4000);
export const AnimationAction = z.discriminatedUnion('name', [
  z.strictObject({ name: z.literal('create_animation'), args: z.strictObject({ duration: z.number().min(0.1).max(30) }) }),
  z.strictObject({ name: z.literal('add_shape'), args: z.strictObject({ type: z.enum(['rect', 'ellipse', 'line']) }) }),
  z.strictObject({ name: z.literal('edit_shape'), args: z.strictObject({ layer, width: size, height: size, color: z.string().regex(/^#[0-9a-fA-F]{6}$/) }) }),
  z.strictObject({ name: z.literal('set_keyframe'), args: z.strictObject({
    layer, prop: z.enum(['x', 'y', 'rotZ', 'scale', 'opacity']), t: time, v: z.number().min(-8000).max(8000),
    ease: z.enum(['linear', 'quadIn', 'quadOut', 'cubicIn', 'cubicOut', 'hold']).optional(),
  }) }),
  z.strictObject({ name: z.literal('seek_preview'), args: z.strictObject({ t: time }) }),
  z.strictObject({ name: z.literal('start_export'), args: empty }),
  z.strictObject({ name: z.literal('get_export'), args: empty }),
  z.strictObject({ name: z.literal('cancel_export'), args: empty }),
]);
export type AnimationAction = z.infer<typeof AnimationAction>;
export const LocalAnimationRequest = z.strictObject({
  connection: z.uuid(),
  action: z.union([AnimationAction, z.literal('grant'), z.literal('revoke')]),
});
export type LocalAnimationRequest = z.infer<typeof LocalAnimationRequest>;
export const AnimationResult = z.union([
  z.strictObject({ ok: z.literal(true) }),
  z.strictObject({ layer }),
  z.strictObject({ time }),
  z.strictObject({ status: z.enum(['preparing', 'rendering', 'muxing', 'done', 'failed', 'canceled']), progress: z.number().min(0).max(1) }),
  z.strictObject({ error: z.enum(['inactive', 'busy', 'unavailable', 'invalid']) }),
]);
export type AnimationResult = z.infer<typeof AnimationResult>;
