// 第一人称模式（含快捷栏、背包）能不能用（用户 2026-12-08 决定：要和 Java 版长得一模一样，没有下载原版素材或资源包就禁止使用）。
// 界面贴图只从资源栈取（硬性规则 1，不打包），不画纯色退路：资源栈里没有启用的原版层就不放行——
// 资源包可以覆盖这些贴图，但只有资源包、没有原版层时也不放行。上帝视角编辑不受影响。
import type { ResourceState } from '../../../shared/resources';

export function firstPersonAvailable(state: Pick<ResourceState, 'layers'> | null | undefined): boolean {
  return !!state && state.layers.some((l) => l.kind === 'vanilla' && l.enabled);
}
