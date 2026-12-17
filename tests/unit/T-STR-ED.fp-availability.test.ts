// 第一人称（含快捷栏、背包）没有原版素材时不能用（用户 2026-12-08）：资源栈里要有启用的原版层，只有资源包不放行。
import { describe, expect, it } from 'vitest';
import { firstPersonAvailable } from '../../apps/desktop/src/renderer/features/structure-editor/availability';

const layer = (kind: 'builtin' | 'vanilla' | 'pack', enabled = true) => ({ id: kind, kind, name: kind, enabled, legacyFormat: false, warnings: [] });

describe('第一人称的入口', () => {
  it('有启用的原版层才放行', () => {
    expect(firstPersonAvailable({ layers: [layer('builtin'), layer('vanilla')] })).toBe(true);
    expect(firstPersonAvailable({ layers: [layer('builtin'), layer('vanilla'), layer('pack')] })).toBe(true);
  });
  it('没有原版层、原版层关着、只有资源包、还没取到资源栈：都禁用', () => {
    expect(firstPersonAvailable({ layers: [layer('builtin')] })).toBe(false);
    expect(firstPersonAvailable({ layers: [layer('builtin'), layer('vanilla', false)] })).toBe(false);
    expect(firstPersonAvailable({ layers: [layer('builtin'), layer('pack')] })).toBe(false);
    expect(firstPersonAvailable(null)).toBe(false);
  });
});
