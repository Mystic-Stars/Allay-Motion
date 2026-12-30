import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TemplateManifestSchema } from '../../packages/template-sdk/src';
import { inspectDelivery, summarizeChecks } from '../../apps/desktop/src/renderer/features/export/preflight';
import { reviewExternalExport } from '../../apps/desktop/src/renderer/features/export/external';
import { visualFallbacks } from '../../apps/desktop/src/renderer/features/export/visualWarnings';
import { useProjectStore } from '../../apps/desktop/src/renderer/stores/projectStore';
import { useUiStore } from '../../apps/desktop/src/renderer/stores/uiStore';
import { initI18n } from '../../apps/desktop/src/renderer/i18n';

const checks = vi.hoisted(() => ({
  cover: vi.fn(), media: vi.fn(), structures: vi.fn(), voices: vi.fn(), states: vi.fn(), disk: vi.fn(), ask: vi.fn(),
}));
vi.mock('../../apps/desktop/src/renderer/features/project/actions', () => ({ projectData: () => ({}) }));
vi.mock('../../apps/desktop/src/renderer/features/project/media', () => ({ inspectProjectMedia: checks.media }));
vi.mock('../../apps/desktop/src/renderer/audio/app-audio', () => ({ soundBank: { prepare: checks.voices } }));
vi.mock('../../apps/desktop/src/renderer/audio/sound-library', () => ({ soundFileStates: checks.states }));
vi.mock('../../apps/desktop/src/renderer/engine-host/structure-check', () => ({ budgetWarnings: () => [], checkStructureLayers: checks.structures }));
vi.mock('../../apps/desktop/src/renderer/features/export/exportRunner', () => ({ coverCheck: checks.cover, renderMode: () => 'realtime', QUALITY_SUBFRAMES: { draft: 1, standard: 8 } }));
vi.mock('../../apps/desktop/src/renderer/features/project/confirm', () => ({ confirmReady: () => true, askChoice: checks.ask }));

const manifest = TemplateManifestSchema.parse({ formatVersion: 1, id: 'test.preflight', version: '1.0.0', name: 'Test', category: 'transition', params: [] });
const loaded = {
  duration: 1, cutTime: 0.5, warnings: [], audioCues: [
    { at: 0.5, sound: 'allay_user:imported.line', gain: 1, variant: { file: 'voice' } },
    { at: 0, duration: 0.1, sound: 'before', gain: 1 }, { at: 0.9, sound: 'after', gain: 1 },
    { at: 0.5, sound: 'muted', gain: 0 },
  ],
};
const inspect = (preset: 'prores4444' | 'opaque-mp4') => ({ preset, range: { first: 12, last: 18 } });

beforeEach(async () => {
  await initI18n('en');
  vi.resetAllMocks();
  useUiStore.setState({ dialog: null });
  useProjectStore.getState().reset({
    name: 'Project', handle: null, output: { width: 192, height: 108, fps: 30 },
    template: { ref: { id: manifest.id, version: manifest.version }, manifest, params: [], hidden: [], code: 'test', assets: null },
  });
  vi.stubGlobal('window', { allay: { app: { info: async () => ({ platform: 'win32' }) }, export: { freeSpace: checks.disk } } });
  checks.cover.mockImplementation(async (_req, _signal, onLoad) => {
    onLoad(loaded);
    return { kind: 'checked', cutFrame: 3, minAlpha: 255, frameMs: null };
  });
  checks.disk.mockResolvedValue({ folder: 'private-location', output: 1e10, temp: 1e10, sameVolume: false });
  checks.voices.mockResolvedValue({ voices: [], missing: [], undecodable: [] });
  checks.media.mockResolvedValue([]);
  checks.structures.mockResolvedValue([]);
  checks.states.mockResolvedValue({});
});
afterEach(() => vi.unstubAllGlobals());

describe('T-EXP-PREFLIGHT 交付前检查', () => {
  it('普通原版缺声一样需要明确确认。多规格共用一次预检，外部调用拒绝时不记同意', async () => {
    const event = 'minecraft:block.stone.place';
    const cue = { sound: event, at: 0.5, gain: 1 };
    checks.cover.mockImplementation(async (_req, _signal, onLoad) => {
      onLoad({ ...loaded, audioCues: [cue] });
      return { kind: 'overlay', frameMs: null };
    });
    checks.voices.mockResolvedValue({ voices: [], missing: [event], undecodable: [] });
    const signal = new AbortController().signal;
    const rows = await inspectDelivery(useProjectStore.getState(), [inspect('prores4444'), inspect('opaque-mp4')], signal, vi.fn());
    expect(summarizeChecks(rows)).toMatchObject({ sounds: [event], confirm: true, blocked: false, media: [], remote: [], seams: [] });
    expect(checks.cover).toHaveBeenCalledTimes(1);
    const accepted = vi.fn();
    checks.ask.mockResolvedValueOnce(null).mockResolvedValueOnce('proceed');
    expect(await reviewExternalExport(signal, () => true, accepted)).toBe(false);
    expect(accepted).not.toHaveBeenCalled();
    expect(await reviewExternalExport(signal, () => true, accepted)).toBe(true);
    expect(checks.ask).toHaveBeenCalledTimes(2);
    expect(accepted).toHaveBeenCalledExactlyOnceWith([event]);
  });
  it('事件、变体和选区内曲线静音时不询问。窗内存在音量峰值才需要检查声音文件', async () => {
    const cue = { sound: 'minecraft:entity.player.hurt', at: 0, gain: 1 };
    const muted = [
      { ...cue, gain: 0 }, { ...cue, variant: { volume: 0, file: 'muted' } },
      { ...cue, gainKeys: [{ t: 0, v: 1 }, { t: 0.4, v: 0 }, { t: 0.7, v: 0 }, { t: 1, v: 1 }] },
      { ...cue, duration: 0.4 }, { ...cue, at: 0.8 },
    ];
    checks.cover.mockImplementation(async (_req, _signal, onLoad) => {
      onLoad({ ...loaded, audioCues: muted });
      return { kind: 'overlay', frameMs: null };
    });
    const rows = await inspectDelivery(useProjectStore.getState(), [inspect('prores4444')], new AbortController().signal, vi.fn());
    expect(summarizeChecks(rows)).toMatchObject({ sounds: [], confirm: false, blocked: false });
    expect(checks.voices).toHaveBeenCalledExactlyOnceWith([]);
    expect(checks.states).toHaveBeenCalledExactlyOnceWith([], false);
    const active = { ...cue, gainKeys: [{ t: 0, v: 0 }, { t: 0.5, v: 1 }, { t: 0.6, v: 0 }] };
    checks.cover.mockImplementationOnce(async (_req, _signal, onLoad) => {
      onLoad({ ...loaded, audioCues: [...muted, active] });
      return { kind: 'overlay', frameMs: null };
    });
    await inspectDelivery(useProjectStore.getState(), [inspect('prores4444')], new AbortController().signal, vi.fn());
    expect(checks.voices).toHaveBeenLastCalledWith([active]);
  });
  it('只展示引擎警告的固定分类，丢弃模板自定义的日志原文', () => {
    expect(visualFallbacks([
      'texture sample:a is missing; a placeholder is used', 'held item not found: sample:b', 'skin example is missing; the default skin is used',
      'text: 1 character(s) have no glyph in any font (example)', 'missing video demo', 'unrelated text', 'custom template note',
    ])).toEqual(['texture', 'skin', 'text', 'video']);
  });
  it('同画布同选区只画一次，成片不报透明接缝，略过区间外和静音声音，预检不下载', async () => {
    checks.cover.mockImplementation(async (_req, _signal, onLoad) => {
      onLoad(loaded);
      return { kind: 'checked', cutFrame: 3, minAlpha: 7, frameMs: null };
    });
    const rows = await inspectDelivery(useProjectStore.getState(), [inspect('prores4444'), inspect('opaque-mp4')], new AbortController().signal, vi.fn());
    expect(checks.cover).toHaveBeenCalledTimes(1);
    expect(checks.voices).toHaveBeenCalledExactlyOnceWith([loaded.audioCues[0]]);
    expect(checks.states).toHaveBeenCalledExactlyOnceWith(['voice'], false);
    expect(rows.map((r) => r.space)).toMatchObject([{ preset: 'prores4444', totalFrames: 7 }, { preset: 'opaque-mp4', totalFrames: 7 }]);
    expect(summarizeChecks(rows)).toMatchObject({ seams: [{ n: 1, frame: 3 }], confirm: true, blocked: false });
  });
  it('缺失、变化、超预算和不可解码分别报告，忽略仅参考的视频、未使用的声音及重复结构', async () => {
    checks.media.mockResolvedValue([
      { id: 'v', kind: 'video', status: 'missing', previewOnly: true, uses: [] },
      { id: 's', kind: 'skin', status: 'changed', uses: [] },
      { id: 'a', kind: 'structure', status: 'missing', uses: [] },
      { id: 'b', kind: 'sound', status: 'missing', uses: [] },
      { id: 'ok', kind: 'model', status: 'ok', uses: [] },
    ]);
    checks.structures.mockResolvedValue([{ code: 'missing', structure: 'a' }, { code: 'budget', structure: 'c', layerId: 'house' }]);
    checks.voices.mockResolvedValue({ voices: [], missing: ['voice'], undecodable: ['voice'] });
    const rows = await inspectDelivery(useProjectStore.getState(), [inspect('prores4444'), inspect('prores4444')], new AbortController().signal, vi.fn());
    expect(summarizeChecks(rows)).toMatchObject({ media: [{ id: 's' }, { id: 'a' }], structures: [{ code: 'budget' }], sounds: ['voice'], undecodable: ['voice'], confirm: true, blocked: false });
  });
  it('失去光影文件和越界选区禁止开始，检查中断不会继续下一项', async () => {
    checks.cover.mockResolvedValueOnce({ kind: 'shader-failed', issue: { code: 'missing' } });
    const ctrl = new AbortController();
    const rows = await inspectDelivery(useProjectStore.getState(), [{}, { range: { first: 0, last: 31 } }], ctrl.signal, vi.fn());
    expect(rows[1]?.invalid).toBe(true);
    expect(summarizeChecks(rows).blocked).toBe(true);
    ctrl.abort();
    await expect(inspectDelivery(useProjectStore.getState(), [{}], ctrl.signal, vi.fn())).rejects.toThrow();
    expect(checks.cover).toHaveBeenCalledTimes(2);
  });
  it('外部导出正常时不重复确认，有风险可返回面板，撤权后即便点确认也不能继续', async () => {
    const signal = new AbortController().signal;
    expect(await reviewExternalExport(signal, () => true)).toBe(true);
    expect(checks.ask).not.toHaveBeenCalled();
    checks.media.mockResolvedValue([{ kind: 'model', id: 'private-model', status: 'missing', uses: [] }]);
    checks.ask.mockResolvedValueOnce('review');
    expect(await reviewExternalExport(signal, () => true)).toBe(false);
    expect(useUiStore.getState().dialog).toBe('export');
    expect(checks.ask.mock.calls[0]![0].body).not.toContain('private');
    let current = true;
    checks.ask.mockImplementationOnce(async () => { current = false; return 'proceed'; });
    expect(await reviewExternalExport(signal, () => current)).toBe(false);
    checks.ask.mockResolvedValueOnce('proceed');
    expect(await reviewExternalExport(signal, () => true)).toBe(true);
  });
});
