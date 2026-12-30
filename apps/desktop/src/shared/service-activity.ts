import { z } from 'zod';
import { MAX_ANIMATION_DURATION } from './animation/schema';
import { AnimationAction } from './local-animation';
import { ServiceId } from './local-services';

// 只接收固定的操作名。未知请求统一归为 unknown，不接受客户端给出的名称、参数、结果或错误文本。
export const ServiceTool = z.enum([...AnimationAction.options.map((tool) => tool.shape.name.value), 'get_template_api', 'unknown'] as const);
export type ServiceTool = z.infer<typeof ServiceTool>;
const Detail = z.strictObject({ kind: z.literal('timeline'), keyAt: z.number().min(0).max(MAX_ANIMATION_DURATION).optional() });
export type ActivityDetail = z.infer<typeof Detail>;

/** 编号由主进程分配，和客户端的请求编号、连接与授权凭据都无关。 */
export const ServiceActivity = z.discriminatedUnion('type', [
  z.strictObject({ type: z.literal('clear'), service: ServiceId }),
  z.strictObject({
    type: z.literal('call'), service: ServiceId, sequence: z.int().positive(), tool: ServiceTool,
    phase: z.enum(['running', 'ok', 'denied', 'failed', 'waiting', 'canceled']),
    detail: Detail.optional(),
  }).refine(({ tool, phase, detail }) => !detail || (tool === 'edit_layers' && phase === 'ok')),
]);
export type ServiceActivity = z.infer<typeof ServiceActivity>;
export type ServiceCall = Extract<ServiceActivity, { type: 'call' }>;

/** 光标只需要知道编辑是否在时间轴上，以及最后写入的关键帧时间。 */
export function activityDetail(action: AnimationAction): ActivityDetail | undefined {
  if (action.name !== 'edit_layers') return;
  const key = action.args.operations.findLast((op) => op.op === 'setKey');
  if (key) return { kind: 'timeline', keyAt: key.t };
  if (action.args.operations.some(({ op }) =>
    ['removeKey', 'setEase', 'smoothKeys', 'shiftKeys', 'scaleKeys', 'setLoop', 'placeClip', 'split'].includes(op))) {
    return { kind: 'timeline' };
  }
}
