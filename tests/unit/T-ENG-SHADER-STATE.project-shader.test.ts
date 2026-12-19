// 光影的工程层级状态（2026-12-15，docs/02-engine.md 光影一节）：全局开启跨模板切换保持、工程文件往返与坏数据、
// 打开工程时本机缺光影包只提示一次且不改设定、光影选项的默认值与预设、游戏时间的换算。
// 第二版（2026-12-16）：没有光影设定的工程沿用全局设定、换包保留选项、只有换包和改选项才完整重载。
// 跨重启保存和打开工程时的提示见 T-ENG-SHADER-STATE.persist.test.ts。
import { TemplateManifestSchema, type ParamDef, type ShaderPackInfo, type ShaderSettings } from '../../packages/template-sdk/src/index';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

const notices = vi.hoisted(() => [] as { kind: string; text: string }[]);
vi.mock('../../apps/desktop/src/renderer/stores/noticeStore', () => ({ notify: (kind: string, text: string) => notices.push({ kind, text }) }));
// 选项由引擎侧的 Worker 解析；这里只测界面状态，不起 Worker
vi.mock('../../apps/desktop/src/renderer/engine-host/shaders', () => ({
  invalidateShaderCache: vi.fn(),
  shaderOptions: vi.fn(async () => ({ options: [], profiles: {}, sliders: [], screens: {}, lang: {} })),
}));

import { initI18n } from '../../apps/desktop/src/renderer/i18n';
import {
  applyProfile,
  changedCount,
  effectiveOptions,
  EMPTY_SHADER,
  isToggle,
  matchProfile,
  missingShaderPack,
  reportMissingShaderPack,
  selectPack,
  setOption,
  sweepSegments,
  tickClock,
  type ShaderOptionDef,
} from '../../apps/desktop/src/renderer/features/shaders/state';
import { clearHistory, isDirty, setParam, undo, useProjectStore } from '../../apps/desktop/src/renderer/stores/projectStore';
import { useShaderStore } from '../../apps/desktop/src/renderer/stores/shaderStore';
import type { TemplateSource } from '../../apps/desktop/src/renderer/templates/catalog';
import { ProjectDataSchema, ProjectFileSchema } from '../../apps/desktop/src/shared/project';

const PACK_A = 'a'.repeat(64);
const PACK_B = 'b'.repeat(64);

function source(id: string): TemplateSource {
  const manifest = TemplateManifestSchema.parse({ formatVersion: 1, id: `user.abc123.${id}`, version: '1.0.0', name: id, category: 'transition', params: [{ key: 'size', type: 'number', label: 'size', default: 0.5, min: 0, max: 1 }] });
  return { ref: { id: manifest.id, version: manifest.version }, manifest, params: manifest.params as ParamDef[], hidden: [], code: 'export default {}', assets: null };
}

const SHADER: ShaderSettings = { packId: PACK_A, name: 'Test Pack', enabled: true, options: { SHADOWS: 'false' }, worldTime: { start: 13000, speed: 20 }, interval: { from: 0.5, to: 1.5 }, light: { position: [1, 0, -3], level: 12, color: '#ffaa00' } };

const shaderPacks = vi.fn<() => Promise<ShaderPackInfo[]>>();

beforeAll(async () => {
  await initI18n('zh-CN');
  (globalThis as { window?: unknown }).window = { allay: { resources: { shaderPacks } } };
});

beforeEach(() => {
  useProjectStore.setState({ shader: undefined });
  useProjectStore.getState().reset({ template: source('demo'), name: null, handle: null, shader: undefined });
  clearHistory();
  useShaderStore.setState({ packs: null, loading: false, failed: false, options: {} });
  notices.length = 0;
  shaderPacks.mockReset();
});

describe('T-ENG-SHADER-STATE-1 全局开启跨模板切换保持', () => {
  it('换模板（setTemplate）后光影设定原样保留', () => {
    expect(useProjectStore.getState().setShader(SHADER)).toBe(true);
    useProjectStore.getState().setTemplate(source('other'));
    expect(useProjectStore.getState().template!.ref.id).toBe('user.abc123.other');
    expect(useProjectStore.getState().shader).toEqual(SHADER);
  });

  it('新建工程（reset 不带 shader）沿用；打开带光影设定的工程用工程里的；没有光影设定的旧工程（shader 为 undefined）沿用', () => {
    useProjectStore.getState().setShader(SHADER);
    useProjectStore.getState().reset({ template: source('fresh'), name: null, handle: null });
    expect(useProjectStore.getState().shader).toEqual(SHADER);
    const other = { ...SHADER, packId: PACK_B, name: 'Other' };
    useProjectStore.getState().reset({ template: source('opened'), name: 'p', handle: null, shader: other });
    expect(useProjectStore.getState().shader).toEqual(other);
    useProjectStore.getState().reset({ template: source('plain'), name: 'q', handle: null, shader: undefined });
    expect(useProjectStore.getState().shader).toEqual(other);
    // 工程里存着停用的光影设定：以工程的为准（停用），不沿用全局的启用状态
    const off = { ...SHADER, enabled: false };
    useProjectStore.getState().reset({ template: source('off'), name: 'r', handle: null, shader: off });
    expect(useProjectStore.getState().shader).toEqual(off);
    expect(isDirty(useProjectStore.getState())).toBe(false);
  });

  it('改方块光源、生效区间、游戏时间、启停只加 revision 不完整重载；换包、改选项加 structureRevision', () => {
    useProjectStore.getState().setShader(SHADER);
    const step = (change: () => void, structural: boolean) => {
      const { revision, structureRevision } = useProjectStore.getState();
      change();
      expect(useProjectStore.getState().revision).toBe(revision + 1);
      expect(useProjectStore.getState().structureRevision).toBe(structureRevision + (structural ? 1 : 0));
    };
    step(() => useProjectStore.getState().patchShader({ light: { position: [2, 1, -4], level: 9 } }), false);
    step(() => useProjectStore.getState().patchShader({ light: undefined }), false);
    step(() => useProjectStore.getState().patchShader({ interval: { from: 0, to: 2 } }), false);
    step(() => useProjectStore.getState().patchShader({ interval: undefined }), false);
    step(() => useProjectStore.getState().patchShader({ worldTime: { start: 18000, speed: 0 } }), false);
    step(() => useProjectStore.getState().patchShader({ enabled: false }), false);
    step(() => useProjectStore.getState().patchShader({ enabled: true }), false);
    step(() => useProjectStore.getState().patchShader({ options: { SHADOWS: 'true' } }), true);
    step(() => useProjectStore.getState().setShader(selectPack(useProjectStore.getState().shader, { id: PACK_B, name: 'B' })), true);
  });

  it('改光影设定算未保存的改动，触发完整重载但不进撤销历史；保存后清掉', () => {
    const rev = useProjectStore.getState().revision;
    expect(isDirty(useProjectStore.getState())).toBe(false);
    useProjectStore.getState().setShader(SHADER);
    expect(useProjectStore.getState().revision).toBe(rev + 1);
    expect(isDirty(useProjectStore.getState())).toBe(true);
    useProjectStore.getState().markSaved('p', '00000000-0000-4000-8000-000000000000');
    expect(isDirty(useProjectStore.getState())).toBe(false);
    // 撤销参数不会把光影带回去
    setParam('size', 0.8, 'en');
    undo();
    expect(useProjectStore.getState().shader).toEqual(SHADER);
  });

  it('值没变不算改动；过不了 schema 的设定被拒绝、原设定不动', () => {
    useProjectStore.getState().setShader(SHADER);
    const r = useProjectStore.getState().revision;
    useProjectStore.getState().setShader({ ...SHADER });
    expect(useProjectStore.getState().revision).toBe(r);
    expect(useProjectStore.getState().setShader({ ...SHADER, packId: 'not-a-hash' })).toBe(false);
    expect(useProjectStore.getState().setShader({ ...SHADER, light: { position: [0, 0, 0], level: 16 } })).toBe(false);
    expect(useProjectStore.getState().setShader({ ...SHADER, interval: { from: 2, to: 1 } })).toBe(false);
    expect(useProjectStore.getState().shader).toEqual(SHADER);
  });

  it('patchShader：没选包时可调场景但不能启用光影；值为 undefined 的键删掉', () => {
    expect(useProjectStore.getState().patchShader({ enabled: true })).toBe(false);
    expect(useProjectStore.getState().patchShader({ light: SHADER.light })).toBe(true);
    expect(useProjectStore.getState().shader).toEqual({ ...EMPTY_SHADER, light: SHADER.light });
    useProjectStore.getState().setShader(SHADER);
    useProjectStore.getState().patchShader({ interval: undefined, enabled: false });
    const s = useProjectStore.getState().shader!;
    expect('interval' in s).toBe(false);
    expect(s.enabled).toBe(false);
    expect(s.light).toEqual(SHADER.light);
  });
});

describe('T-ENG-SHADER-STATE-2 工程文件记录光影包和选项', () => {
  const data = {
    name: 'p',
    template: { id: 'allay.builtin.block-wipe', version: '1.0.0' },
    params: {},
    output: { width: 1920, height: 1080, fps: 60 },
    export: { preset: 'prores4444', quality: 'standard', shutterAngle: 180, key: '#00FF00' },
    preview: { background: 'checker' },
    resourceHint: [],
  };
  it('保存的数据带 shader；没有 shader 的旧工程照常', () => {
    expect(ProjectDataSchema.parse({ ...data, shader: SHADER }).shader).toEqual(SHADER);
    expect(ProjectDataSchema.parse(data).shader).toBeUndefined();
    expect(ProjectDataSchema.safeParse({ ...data, shader: { ...SHADER, options: { 'bad key': '1' } } }).success).toBe(false);
  });
  it('磁盘上的光影设定坏了只丢这一项，工程照常打开', () => {
    const file = { formatVersion: 1, ...data };
    expect(ProjectFileSchema.parse({ ...file, shader: SHADER }).shader).toEqual(SHADER);
    const broken = ProjectFileSchema.parse({ ...file, shader: { packId: PACK_A, enabled: 'yes' } });
    expect(broken.shader).toBeUndefined();
    expect(broken.template.id).toBe('allay.builtin.block-wipe');
  });
});

describe('T-ENG-SHADER-STATE-3 本机缺光影包', () => {
  it('缺时提示一次，设定不动；有时不提示；工程没用光影时不扫描', async () => {
    useProjectStore.getState().setShader(SHADER);
    shaderPacks.mockResolvedValue([{ id: PACK_B, name: 'Other' }]);
    expect(await reportMissingShaderPack(SHADER)).toBe(true);
    expect(notices).toHaveLength(1);
    expect(notices[0]!.text).toContain('Test Pack');
    expect(useProjectStore.getState().shader).toEqual(SHADER);

    shaderPacks.mockResolvedValue([{ id: PACK_A, name: 'Test Pack' }]);
    expect(await reportMissingShaderPack(SHADER)).toBe(false);
    expect(notices).toHaveLength(1);

    shaderPacks.mockClear();
    expect(await reportMissingShaderPack(undefined)).toBe(false);
    expect(await reportMissingShaderPack(EMPTY_SHADER)).toBe(false);
    expect(missingShaderPack(EMPTY_SHADER, [])).toBe(false);
    expect(shaderPacks).not.toHaveBeenCalled();
  });
  it('silent 时只返回结果不提示；列表读不到时不算缺', async () => {
    shaderPacks.mockResolvedValue([]);
    expect(await reportMissingShaderPack(SHADER, { silent: true })).toBe(true);
    expect(notices).toHaveLength(0);
    shaderPacks.mockRejectedValue(new Error('boom'));
    expect(await reportMissingShaderPack(SHADER)).toBe(false);
    expect(useShaderStore.getState().failed).toBe(true);
    expect(missingShaderPack(SHADER, null)).toBe(false);
  });
});

describe('T-ENG-SHADER-STATE-4 选光影包与光影选项', () => {
  const defs: ShaderOptionDef[] = [
    { name: 'SHADOWS', values: ['true', 'false'], defaultValue: 'true' },
    { name: 'QUALITY', values: ['1', '2', '3'], defaultValue: '2', description: 'Shadow quality' },
    { name: 'BLOOM', values: ['0.0', '0.5', '1.0'], defaultValue: '0.5' },
  ];
  it('换包保留选项和场景设定并启用；选回同一个包同样保留', () => {
    const next = selectPack({ ...SHADER, enabled: false }, { id: PACK_B, name: 'B' });
    expect(next).toEqual({ ...SHADER, packId: PACK_B, name: 'B', enabled: true });
    // 新包里没有的选项按默认值算，换回原来的包时还在
    expect(effectiveOptions(defs, { ...next.options, QUALITY: '3' })).toEqual({ SHADOWS: 'false', QUALITY: '3', BLOOM: '0.5' });
    expect(selectPack(next, { id: PACK_A, name: 'Test Pack' })).toEqual(SHADER);
    expect(selectPack({ ...SHADER, enabled: false }, { id: PACK_A, name: 'Renamed' })).toEqual({ ...SHADER, name: 'Renamed', enabled: true });
    expect(selectPack(undefined, { id: PACK_A, name: 'A' })).toEqual({ packId: PACK_A, name: 'A', enabled: true, options: {} });
  });
  it('只存与默认值不同的选项；不在可选值里的值按默认值算', () => {
    expect(isToggle(defs[0]!)).toBe(true);
    expect(isToggle(defs[1]!)).toBe(false);
    let o = setOption(defs, {}, 'QUALITY', '3');
    expect(o).toEqual({ QUALITY: '3' });
    o = setOption(defs, o, 'QUALITY', '2');
    expect(o).toEqual({});
    expect(effectiveOptions(defs, { QUALITY: '9', UNKNOWN: 'x' })).toEqual({ SHADOWS: 'true', QUALITY: '2', BLOOM: '0.5' });
    expect(changedCount(defs, { SHADOWS: 'false', UNKNOWN: 'x' })).toBe(1);
  });
  it('套用预设与识别当前预设', () => {
    const profiles = { LOW: { SHADOWS: 'false', QUALITY: '1' }, MEDIUM: { QUALITY: '2' }, HIGH: { QUALITY: '3', BLOOM: '1.0' } };
    expect(applyProfile(defs, profiles.LOW)).toEqual({ SHADOWS: 'false', QUALITY: '1' });
    expect(matchProfile(defs, profiles, {})).toBe('MEDIUM');
    expect(matchProfile(defs, profiles, applyProfile(defs, profiles.HIGH))).toBe('HIGH');
    expect(matchProfile(defs, profiles, { BLOOM: '0.0' })).toBeNull();
  });
});

describe('T-ENG-SHADER-STATE-5 游戏时间', () => {
  it('tick 换算成游戏里的钟点（0 是早上 6 点）', () => {
    expect(tickClock(0)).toBe('06:00');
    expect(tickClock(6000)).toBe('12:00');
    expect(tickClock(18000)).toBe('00:00');
    expect(tickClock(23999)).toBe('05:59');
    expect(tickClock(-1000)).toBe('05:00');
  });
  it('随时间推移时太阳走过的范围：跨过一天末尾分两段，倒流向左，走满一天是整条', () => {
    expect(sweepSegments(6000, 0, 2)).toEqual([]);
    expect(sweepSegments(6000, 1000, 3)).toEqual([{ from: 0.25, to: 0.375 }]);
    expect(sweepSegments(23000, 1000, 2)).toEqual([
      { from: 23000 / 24000, to: 1 },
      { from: 0, to: 1000 / 24000 },
    ]);
    expect(sweepSegments(1000, -1000, 2)).toEqual([
      { from: 23000 / 24000, to: 1 },
      { from: 0, to: 1000 / 24000 },
    ]);
    expect(sweepSegments(0, 24000, 1)).toEqual([{ from: 0, to: 1 }]);
  });
});
