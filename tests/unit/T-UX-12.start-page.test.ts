import { describe, expect, it } from 'vitest';
import { recentDate } from '../../apps/desktop/src/renderer/features/start/recent-date';
import { startPageVisible } from '../../apps/desktop/src/renderer/stores/uiStore';
import { applyUiPatch, defaultUiSettings, UiSettingsPatchSchema, UiSettingsSchema } from '../../apps/desktop/src/shared/settings';

describe('T-UX-12 “新建”页（单元）', () => {
  it('“启动时直接进编辑器”缺省关闭，旧设置文件读成关闭，只收布尔值', () => {
    expect(defaultUiSettings().startInEditor).toBe(false);
    const { startInEditor: _, ...old } = defaultUiSettings();
    expect(UiSettingsSchema.parse(old).startInEditor).toBe(false);
    expect(UiSettingsPatchSchema.safeParse({ startInEditor: 'yes' }).success).toBe(false);
    expect(applyUiPatch(defaultUiSettings(), { startInEditor: true }).startInEditor).toBe(true);
  });

  it('两个引导开着时不出现，走完才轮到它', () => {
    const state = (onboardingCompleted: boolean, tourCompleted: boolean) => ({ startPage: 'launch' as const, onboardingOpen: false, tourOpen: false, settings: { onboardingCompleted, tourCompleted } });
    expect(startPageVisible(state(false, false))).toBe(false);
    expect(startPageVisible(state(true, false))).toBe(false);
    expect(startPageVisible(state(true, true))).toBe(true);
    expect(startPageVisible({ ...state(true, true), startPage: null })).toBe(false);
  });

  it('最近的工程的时间：今天、昨天、今年的日期、往年带年份；坏的时间不显示', () => {
    const now = new Date(2026, 11, 23, 9);
    const at = (...d: [number, number, number, number]) => new Date(...d).toISOString();
    expect(recentDate(at(2026, 11, 23, 1), 'zh-CN', now)).toBe('今天');
    expect(recentDate(at(2026, 11, 22, 23), 'zh-CN', now)).toBe('昨天');
    expect(recentDate(at(2026, 11, 22, 23), 'en', now)).toBe('yesterday');
    expect(recentDate(at(2026, 11, 20, 12), 'zh-CN', now)).toBe('12月20日');
    expect(recentDate(at(2025, 4, 3, 12), 'zh-CN', now)).toBe('2025年5月3日');
    expect(recentDate('x', 'en', now)).toBe('');
  });
});
