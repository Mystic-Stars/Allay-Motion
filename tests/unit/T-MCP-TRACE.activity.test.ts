import { describe, expect, it } from 'vitest';
import { ServiceActivity, activityDetail, type ServiceCall } from '../../apps/desktop/src/shared/service-activity';
import { UiSettingsPatchSchema, UiSettingsSchema, applyUiPatch, defaultUiSettings } from '../../apps/desktop/src/shared/settings';
import { activityArea, recordActivity } from '../../apps/desktop/src/renderer/features/dev/activityTrail';
import en from '../../apps/desktop/src/renderer/i18n/locales/studio/en.json';
import zh from '../../apps/desktop/src/renderer/i18n/locales/studio/zh-CN.json';

const start: ServiceCall = { type: 'call', phase: 'running', service: 'fake', tool: 'edit_layers', sequence: 1 };
const done: ServiceCall = { ...start, phase: 'ok', detail: { kind: 'timeline', keyAt: 0 } };

describe('T-MCP-TRACE Agent 光标', () => {
  it('旧设置和畸形值默认关闭，只持久化偏好，不能从设置中伪造调用', () => {
    const initial = defaultUiSettings();
    expect(initial.showAgentActivity).toBe(false);
    expect(UiSettingsSchema.parse({ agentPointerStyle: 'dot' })).not.toHaveProperty('agentPointerStyle');
    expect(UiSettingsPatchSchema.safeParse({ agentPointerStyle: 'dot' }).success).toBe(false);
    expect(UiSettingsSchema.parse({}).showAgentActivity).toBe(false);
    expect(UiSettingsSchema.parse({ showAgentActivity: 'true' }).showAgentActivity).toBe(false);
    const enabled = applyUiPatch(initial, UiSettingsPatchSchema.parse({ showAgentActivity: true }));
    expect(UiSettingsSchema.parse(enabled)).toEqual({ ...initial, showAgentActivity: true });
    expect(applyUiPatch(enabled, { showAgentActivity: false })).toEqual(initial);
    expect(UiSettingsPatchSchema.safeParse({ showAgentActivity: 1 }).success).toBe(false);
    expect(UiSettingsPatchSchema.safeParse({ activity: [start] }).success).toBe(false);
  });

  it('只跟随最新调用，旧调用和重复回执不会让光标折返', () => {
    const first = recordActivity(null, start);
    expect(recordActivity(first, done)).toEqual(done);
    const next = { ...start, sequence: 2, tool: 'render_frames' };
    const state = recordActivity(first, next);
    expect(state).toEqual(next);
    expect(recordActivity(state, done)).toBe(state);
    expect(recordActivity(state, { ...done, sequence: 2 })).toBe(state);
    expect(recordActivity(state, start)).toBe(state);
    expect(recordActivity(state, next)).toBe(state);
    const last = recordActivity(state, { ...next, phase: 'ok' });
    expect(recordActivity(last, { ...next, phase: 'failed' })).toBe(last);
  });

  it('多连接不串用，断开后或重新打开显示时不能收到之前的结果', () => {
    const state = recordActivity(null, start);
    expect(recordActivity(state, { ...done, service: 'other' })).toBe(state);
    expect(recordActivity(state, { type: 'clear', service: 'other' })).toBe(state);
    const cleared = recordActivity(state, { type: 'clear', service: 'fake' });
    expect(cleared).toBeNull();
    expect(recordActivity(cleared, done)).toBeNull();
    expect(recordActivity(cleared, { ...start, sequence: 5 })).toMatchObject({ sequence: 5 });
  });

  it('不接收自由文本、批量操作列表、畸形时间或与结果无关的字段', () => {
    for (const raw of [
      { ...start, source: 'private' }, { ...start, tool: 'unrecognized' }, { ...start, phase: 'unexpected' },
      { ...done, detail: { kind: 'edits', steps: ['add'] } }, { ...done, detail: { kind: 'timeline', keyAt: -1 } },
      { ...done, detail: { kind: 'timeline', keyAt: Infinity } }, { ...done, detail: { kind: 'timeline', id: 'text' } },
      { ...done, phase: 'denied' }, { ...done, tool: 'get_animation' }, { ...start, detail: { kind: 'frames', count: 7 } },
      { type: 'clear', service: 'fake', token: 'private' },
    ]) {
      expect(ServiceActivity.safeParse(raw).success).toBe(false);
      expect(recordActivity(start, raw)).toBe(start);
    }
  });

  it('只有时间轴编辑需要补充落点，拒绝和取消不会指向编辑目标', () => {
    expect(activityArea(start)).toBe('outliner');
    expect(activityArea(done)).toBe('timeline');
    for (const phase of ['denied', 'failed', 'canceled'] as const) {
      expect(activityArea({ ...start, phase })).toBeNull();
    }
    expect(activityArea({ ...start, tool: 'render_frames' })).toBe('preview');
    expect(activityArea({ ...start, tool: 'review_animation' })).toBe('preview');
    expect(activityDetail({ name: 'render_frames', args: { times: [0, 1.5] } })).toBeUndefined();
    expect(activityDetail({ name: 'select_layers', args: { ids: ['text', 'a'] } })).toBeUndefined();
    expect(activityDetail({ name: 'get_animation', args: { layers: ['a'] } })).toBeUndefined();
    expect(activityDetail({ name: 'edit_layers', args: { revision: 1, operations: [
      { op: 'setKey', id: 'text', prop: 'x', t: 25, v: 3 }, { op: 'setKey', id: 'text', prop: 'y', t: 0, v: 5 },
    ] } })).toEqual({ kind: 'timeline', keyAt: 0 });
    expect(activityDetail({ name: 'edit_layers', args: { revision: 2, operations: [
      { op: 'removeKey', id: 'text', prop: 'y', t: 0 },
    ] } })).toEqual({ kind: 'timeline' });
  });

  it('中英文只提供显示开关和说明，不保留操作标签和样式菜单', () => {
    for (const { agentTrace } of [zh, en]) {
      expect(Object.keys(agentTrace).sort()).toEqual(['hint', 'show']);
      expect(agentTrace.show).toMatch(/光标|cursor/);
      expect(agentTrace.hint).toMatch(/鼠标|mouse/);
    }
  });
});
