// 用虚拟时钟控制合并写入，按主进程发出通知的顺序投递整份设置，不依赖机器快慢。
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { currentAreas, showTab, switchWorkspace } from '../../apps/desktop/src/renderer/features/animation/areas';
import { useUiStore } from '../../apps/desktop/src/renderer/stores/uiStore';
import { applyUiPatch, defaultUiSettings, type UiSettings, type UiSettingsPatch } from '../../apps/desktop/src/shared/settings';

const ui = useUiStore.getState;
let main: UiSettings;
let sent: UiSettings[];
let resolve: (() => void)[];

beforeEach(() => {
  vi.useFakeTimers();
  main = defaultUiSettings();
  sent = [];
  resolve = [];
  ui().replace(structuredClone(main));
  vi.stubGlobal('window', { allay: { settings: {
    set(patch: UiSettingsPatch) {
      main = applyUiPatch(main, patch);
      const snapshot = structuredClone(main);
      sent.push(snapshot);
      return new Promise<UiSettings>((done) => resolve.push(() => done(snapshot)));
    },
  } } });
});

afterEach(async () => {
  vi.runOnlyPendingTimers();
  for (const done of resolve) done();
  await vi.runAllTimersAsync();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

it('T-ANIM-158 最近模板的全量通知不能覆盖尚在合并的工作区属性页', () => {
  switchWorkspace('animate');
  vi.advanceTimersByTime(150);
  ui().replace(sent[0]!);
  expect(currentAreas().layerTab).toBe('transform');
  ui().setEditor({ recentTemplates: ['allay.builtin.ice-shatter'] });
  vi.advanceTimersByTime(100);
  showTab('look');
  vi.advanceTimersByTime(50);
  expect(sent[1]!.layout.anim.areas.animate.layerTab).toBe('transform');
  ui().replace(sent[1]!);
  switchWorkspace('model');
  switchWorkspace('light');
  switchWorkspace('animate');
  expect(currentAreas().layerTab).toBe('look');
  vi.advanceTimersByTime(150);
  expect(main.layout.anim.areas.animate.layerTab).toBe('look');
  expect(main.editor.recentTemplates).toEqual(['allay.builtin.ice-shatter']);
});

it('T-ANIM-158 前一个布局通知抵达时，新布局已发出但还没收到回执', async () => {
  switchWorkspace('animate');
  vi.advanceTimersByTime(150);
  showTab('look');
  vi.advanceTimersByTime(150);
  ui().replace(sent[0]!);
  resolve[0]!();
  await vi.advanceTimersByTimeAsync(0);
  expect(currentAreas().layerTab).toBe('look');
  // 仅保护还未同步的字段，其他设置和主进程后来发出的改动都照常生效。
  ui().replace(applyUiPatch(sent[0]!, { theme: 'light', layout: { timeline: 490 } }));
  expect(ui().settings.theme).toBe('light');
  expect(ui().settings.layout.timeline).toBe(490);
  expect(currentAreas().layerTab).toBe('look');
  ui().replace(sent[1]!);
  ui().replace(defaultUiSettings());
  expect(ui().settings.layout.anim.workspace).toBe('layout');
  expect(currentAreas().layerTab).toBe('content');
});
