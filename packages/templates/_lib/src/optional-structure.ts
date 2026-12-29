// 原版结构不在本机时用模板原有的替代画面。用户选的结构超出渲染上限时，替代画面仍能看，但要把原因告诉宿主。
import type { SetupContext } from '@allay/template-sdk';

export function optionalStructure(ctx: SetupContext, id: string, cutaway: boolean, key = 'structure') {
  return ctx.resources.structure(id, {
    optional: true,
    cutaway,
    onBudgetExceeded: (kind, limit) => ctx.warn(`structure ${id} exceeds ${kind} limit ${limit} on parameter ${key}`),
  });
}
