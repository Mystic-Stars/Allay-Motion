import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TemplateManifestSchema } from '../../packages/template-sdk/src';
import { EXPORT_PRESETS, type ExportStartRequest } from '../../apps/desktop/src/shared/export';
import { dispatch, registerCommand } from '../../apps/desktop/src/renderer/app/registry';
import { useProjectStore } from '../../apps/desktop/src/renderer/stores/projectStore';
import { usePreviewStore } from '../../apps/desktop/src/renderer/stores/previewStore';
import { useUiStore } from '../../apps/desktop/src/renderer/stores/uiStore';
import { EXPORT_TASK_COMMANDS, MAX_BATCH, exportScope, getExportTask, openExportVariants, useExportTasks } from '../../apps/desktop/src/renderer/features/export/exportTasks';
import { setExportGate } from '../../apps/desktop/src/renderer/features/export/exportRunner';
import { withReviewedSounds } from '../../apps/desktop/src/renderer/features/export/soundApproval';
import { initI18n } from '../../apps/desktop/src/renderer/i18n';

const engine = vi.hoisted(() => ({
  load: vi.fn(), draw: vi.fn(), dispose: vi.fn(),
  offline: vi.fn(), replay: vi.fn(), available: 0,
  confirm: vi.fn(), mounted: vi.fn(),
}));
vi.mock('../../apps/desktop/src/renderer/features/project/confirm', () => ({ askChoice: engine.confirm, confirmReady: engine.mounted }));
vi.mock('../../apps/desktop/src/renderer/engine-host/EngineHost', () => ({
  EngineUnresponsiveError: class extends Error {},
  EngineCrashedError: class extends Error {},
  EngineHost: { create: async () => ({ load: engine.load, renderFrame: engine.draw, dispose: engine.dispose, warnings: async () => [] }) },
}));
vi.mock('../../apps/desktop/src/renderer/engine-host/resource-client', () => ({ createResolver: () => () => null, loadStamp: () => 'stamp' }));
vi.mock('../../apps/desktop/src/renderer/audio/app-audio', () => ({ soundBank: {}, reportMissingSounds: vi.fn() }));
vi.mock('../../apps/desktop/src/renderer/audio/mix', async (original) => ({ ...await original<object>(), mixOffline: engine.offline }));
vi.mock('../../apps/desktop/src/renderer/features/export/resume', () => ({
  exportFingerprint: async () => 'e'.repeat(64),
  ResumeSnapshot: class {
    async verify() { return engine.available; }
    async commit() {}
  },
}));

const fixture = TemplateManifestSchema.parse({ formatVersion: 1, id: 'test.render.sample', name: 'Sample', version: '1.0.0', category: 'transition', params: [
  { type: 'text', key: 'title', label: 'Title', default: 'a' },
] });
const output = { width: 320, height: 180, fps: 30 };
const requests: ExportStartRequest[] = [];
const written: number[][] = [];
const cancel = vi.fn();
const checkpoint = vi.fn();
const disposers: (() => void)[] = [];
const task = async (input: unknown, cmd = 'exportTask.start') => {
  const { taskId } = await dispatch(cmd, input) as { taskId: string };
  return taskId;
};
const settled = () => vi.waitFor(() => expect(useExportTasks.getState().activeId).toBeNull(), { interval: 2 });

beforeEach(async () => {
  await initI18n('en');
  vi.resetAllMocks();
  engine.mounted.mockReturnValue(true);
  cancel.mockResolvedValue(undefined);
  requests.length = written.length = engine.available = 0;
  engine.load.mockResolvedValue({ duration: 1, cutTime: 0.5, warnings: [], audioCues: [{ at: 0, sound: 'voice' }] });
  engine.draw.mockImplementation(async (i: number) => new Uint8Array([i, 0, 0, i === 15 ? 155 : 255]));
  engine.offline.mockResolvedValue({ wav: null, peakNormalized: false, missing: [], undecodable: [] });
  vi.stubGlobal('window', { allay: { export: {
    start: async (r: ExportStartRequest) => {
      requests.push(r);
      written.push([]);
      return { ok: true, job: { jobId: crypto.randomUUID(), encoder: null } };
    },
    writeFrame: async (_id: string, pixels: Uint8Array) => { written.at(-1)!.push(pixels[0]!); return { ok: true }; },
    finish: async () => ({ ok: true, frames: written.at(-1)!.length, path: 'movie' }),
    replayFrame: engine.replay,
    queue: checkpoint,
    cancel,
  } } });
  usePreviewStore.setState({ status: { kind: 'ready', warnings: [] } });
  useProjectStore.getState().reset({
    name: 'fixture', handle: null, output, template: { ref: { id: fixture.id, version: fixture.version }, manifest: fixture, params: fixture.params!, code: 'fixture', assets: null, hidden: [] },
  });
  useExportTasks.setState({ batch: null, variants: null, tasks: {}, activeId: null, owner: null });
  for (const command of EXPORT_TASK_COMMANDS) disposers.push(registerCommand(command));
});
afterEach(() => {
  setExportGate(null);
  while (disposers.length) disposers.pop()!();
  vi.unstubAllGlobals();
});

describe('T-EXP-QUEUE 区间、断点和串行导出', () => {
  it('帧号为原片绝对帧，音频取相同时间窗，剪辑点相对文件首帧，保留实际缺声和遮盖情况', async () => {
    engine.offline.mockResolvedValueOnce({ wav: null, peakNormalized: false, missing: ['voice'], undecodable: ['voice'] });
    engine.confirm.mockResolvedValueOnce('ignore');
    const id = await task({ range: { first: 12, last: 17 } });
    await settled();
    expect(engine.confirm).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ body: expect.stringMatching(/1 unavailable sound event.*voice/) }));
    expect(written).toEqual([[12, 13, 14, 15, 16, 17]]);
    expect(requests[0]).toMatchObject({ cutFrame: 3, totalFrames: 6 });
    expect(engine.offline.mock.calls[0]).toMatchObject([[{ at: 0, sound: 'voice' }], 9600, {}, { from: 0.4, fullLength: 49600 }]);
    expect(getExportTask(id)?.result).toMatchObject({ cutFrame: 3, cutMinAlpha: 155, missingSounds: 1, undecodable: 1, frames: 6 });
  });

  it('不覆盖工程设置，上一份封装后才开始下一份。单帧与变体可以混在同一批', async () => {
    const selected = { first: 1, last: 1 };
    const items = [
      { preset: 'png-sequence', output, params: { title: 'One' }, range: selected, fileName: 'a' },
      { preset: 'webm-vp9', output: { width: 180, height: 320, fps: 24 }, params: { title: 'Two' }, range: { first: 12, last: 13 }, fileName: 'b' },
    ];
    const original = useProjectStore.getState();
    const id = await task(items, 'exportTask.batch');
    await settled();
    const batch = useExportTasks.getState().batch!;
    expect(batch.index).toBe(1);
    expect(batch.entries[0]?.id).toBe(id);
    expect(batch.entries.map((e) => getExportTask(e.id)?.status)).toEqual(['done', 'done']);
    expect(engine.load.mock.calls.map(([v]) => v.params.title)).toEqual(['One', 'Two']);
    expect(requests).toMatchObject([{ ...output, suggestedName: 'a', totalFrames: 1, cutFrame: null }, { width: 180, height: 320, fps: 24, totalFrames: 2, cutFrame: 0 }]);
    expect(written).toEqual([[1], [12, 13]]);
    expect(engine.offline.mock.calls[0]![3].batch).toBe(engine.offline.mock.calls[1]![3].batch);
    expect(useProjectStore.getState()).toBe(original);
    expect(useUiStore.getState().exporting).toBe(false);
  });

  it('T-EXP-QUEUE-OWNER 运行中打开同名工程，后续项仍按原工程的参数和空间音效设置混音', async () => {
    const project = useProjectStore.getState();
    const { settings } = useUiStore.getState();
    const spatial = settings.editor.spatialAudio;
    engine.draw.mockImplementationOnce(async () => {
      useProjectStore.getState().reset({
        name: project.name, template: project.template!, handle: null, output, params: { title: 'Replacement' },
      });
      useUiStore.setState({ settings: { ...settings, editor: { ...settings.editor, spatialAudio: !spatial } } });
      return new Uint8Array([0, 0, 0, 255]);
    });
    try {
      await task([0, 1].map((frame) => ({ range: { first: frame, last: frame } })), 'exportTask.batch');
      await settled();
      expect(useProjectStore.getState().epoch).not.toBe(project.epoch);
      const { owner, batch } = useExportTasks.getState();
      expect(owner).toEqual({ id: batch!.entries[1]!.id, scope: exportScope(project), templateId: fixture.id });
      expect(owner?.scope).not.toBe(exportScope());
      expect(engine.load.mock.calls.map(([v]) => v.params.title)).toEqual(['a', 'a']);
      expect(engine.offline.mock.calls.map((call) => call[3].spatial)).toEqual([spatial, spatial]);
    } finally {
      useUiStore.setState({ settings });
    }
  });

  it('T-EXP-QUEUE 同一批的五种格式分别保留画幅、帧率和源帧号，未缺声时不询问', async () => {
    const sizes = [[1920, 1080, 60], [1080, 1920, 30], [1080, 1080, 24], [2560, 1440, 50], [3840, 2160, 25]] as const;
    expect(EXPORT_PRESETS).toHaveLength(sizes.length);
    const items = EXPORT_PRESETS.map((preset, i) => {
      const [width, height, fps] = sizes[i]!;
      return { preset, output: { width, height, fps }, range: { first: i, last: i }, fileName: preset };
    });
    await task(items, 'exportTask.batch');
    await settled();
    expect(requests).toMatchObject(items.map(({ preset, output }) => ({ ...output, preset, totalFrames: 1, suggestedName: preset })));
    expect(written).toEqual([[0], [1], [2], [3], [4]]);
    expect(engine.confirm).not.toHaveBeenCalled();
  });

  it('批量套用只打开设置，不自动执行。上限、畸形范围和路径参数在创建任务前拦截', async () => {
    expect(openExportVariants([])).toBe(false);
    expect(openExportVariants([{ name: 'x/A', params: { title: 'One' } }])).toBe(true);
    expect(useUiStore.getState().dialog).toBe('export');
    expect(useExportTasks.getState().variants).toMatchObject([{ fileName: 'x_A', params: { title: 'One' } }]);
    for (const input of [[], Array.from({ length: MAX_BATCH + 1 }, () => ({})), [{}, { path: 'folder' }], [{ range: { first: 2, last: 1 } }], [{ output: { ...output, width: 65 } }]]) {
      await expect(task(input, 'exportTask.batch')).rejects.toMatchObject({ code: 'invalid-input' });
    }
    const id = await task({ range: { first: 28, last: 36 } });
    await settled();
    expect(getExportTask(id)?.error?.code).toBe('frame-mismatch');
    expect(requests).toHaveLength(0);
  });

  it('失败时停在出错的绝对帧，保留早先结果，重试余下项不重复第一份', async () => {
    engine.draw.mockResolvedValueOnce(new Uint8Array([0, 0, 0, 255])).mockRejectedValueOnce(new Error('drawing failed'));
    const items = [0, 4, 9].map((i) => ({ fileName: String(i), range: { first: i, last: i } }));
    await task(items, 'exportTask.batch');
    await settled();
    const batch = useExportTasks.getState().batch!;
    expect(batch.index).toBe(1);
    expect(getExportTask(batch.entries[0]!.id)?.result?.path).toBe('movie');
    expect(getExportTask(batch.entries[1]!.id)?.error?.frame).toBe(4);
    expect(getExportTask(batch.entries[2]!.id)).toBeNull();
    expect(cancel).toHaveBeenCalledTimes(1);
    await task(batch.entries.slice(batch.index).map((entry) => entry.options), 'exportTask.batch');
    await settled();
    expect(requests.map((r) => r.suggestedName)).toEqual(['0', '4', '4', '9']);
  });

  it.each([false, true])('暂停不丢已写帧，暂停中可取消并停止后续任务（取消 %s）', async (stop) => {
    let release!: () => void;
    const paused = new Promise<void>((resolve) => {
      setExportGate((n) => {
        if (n !== 1) return Promise.resolve();
        resolve();
        return new Promise<void>((done) => { release = done; });
      });
    });
    const id = await task([{ range: { first: 10, last: 18 } }, { range: { first: 25, last: 26 } }], 'exportTask.batch');
    await paused;
    expect(await dispatch('exportTask.pause', { taskId: id, paused: true })).toBe(true);
    setExportGate(null);
    release();
    await new Promise((done) => setTimeout(done, 10));
    expect(getExportTask(id)).toMatchObject({ status: 'rendering', paused: true, written: 1 });
    expect(requests).toHaveLength(1);
    if (stop) {
      expect(await dispatch('exportTask.cancel', { taskId: id })).toEqual({ status: 'canceled' });
      expect(requests).toHaveLength(1);
    } else {
      await dispatch('exportTask.pause', { taskId: id, paused: false });
      await settled();
      expect(written).toEqual([[10, 11, 12, 13, 14, 15, 16, 17, 18], [25, 26]]);
    }
    expect(useUiStore.getState().exporting).toBe(false);
  });

  it('重放选区内的前缀，保留剪辑帧最低 alpha，缺一帧就从该帧开始按原始编号续画', async () => {
    engine.available = 5;
    engine.replay.mockImplementation(async (_job: string, i: number) => {
      if (i === 3) return { ok: true, hit: false };
      written.at(-1)!.push(13 + i);
      return { ok: true, hit: true, minAlpha: i === 2 ? 155 : null };
    });
    const id = await task({ range: { first: 13, last: 19 }, resume: true });
    await settled();
    expect(written).toEqual([[13, 14, 15, 16, 17, 18, 19]]);
    expect(engine.draw.mock.calls.map(([i]) => i)).toEqual([16, 17, 18, 19]);
    expect(getExportTask(id)).toMatchObject({ reused: 3, result: { cutFrame: 2, cutMinAlpha: 155 } });
  });
  it.each(['stale', 'cancel', 'continue'])('先记录每项进度再启动下一份，回执延迟或取消时不误启动（%s）', async (mode) => {
    const scope = { id: fixture.id, version: fixture.version, project: 'fixture' };
    const cursor = { scope, key: crypto.randomUUID(), next: 2 };
    let release!: () => void;
    const wait = new Promise<void>((done) => { release = done; });
    checkpoint.mockImplementation(async () => { await wait; return { ok: mode !== 'stale' }; });
    const items = [3, 4].map((i) => ({ range: { first: i, last: i } }));
    const id = await task({ items, cursor }, 'exportTask.batch');
    await vi.waitFor(() => expect(checkpoint).toHaveBeenCalledTimes(1), { interval: 2 });
    expect(checkpoint).toHaveBeenCalledWith({ ...cursor, next: 3, kind: 'advance' });
    expect(requests).toHaveLength(1);
    const canceled = mode === 'cancel' ? dispatch('exportTask.cancel', { taskId: id }) : null;
    release();
    await canceled;
    await settled();
    expect(getExportTask(id)?.status).toBe('done');
    expect(written).toEqual(mode === 'continue' ? [[3], [4]] : [[3]]);
    if (mode === 'cancel') expect(getExportTask(id)?.queueStopped).toBe(true);
    if (mode === 'stale') expect(getExportTask(id)?.queueWriteFailed).toBe(true);
    if (mode === 'continue') expect(checkpoint).toHaveBeenLastCalledWith({ ...cursor, next: 4, kind: 'advance' });
  });
});

describe('T-EXP-SOUND-APPROVAL 只有本人已确认的事件可以静音交付', () => {
  const a = 'minecraft:block.stone.place';
  const b = 'allay_user:imported.voice';
  const silent = (...missing: string[]) => ({ missing, undecodable: [], wav: null, peakNormalized: false });
  const job = { preset: 'png-sequence', range: { first: 15, last: 15 } };

  it.each([a, b])('直接调用命令时不能伪造确认。取消后既没有启动编码，也没有写出帧或缓存（%s）', async (event) => {
    engine.offline.mockResolvedValue(silent(event));
    for (const bypass of [{ ignoreMissing: true }, { approvedSounds: [event] }, { skipReview: true }]) {
      await expect(task({ ...job, ...bypass })).rejects.toMatchObject({ code: 'invalid-input' });
    }
    let release!: () => void;
    engine.confirm.mockImplementationOnce(() => new Promise<null>((resolve) => { release = () => resolve(null); }));
    const id = await task({ ...job, resume: true });
    await vi.waitFor(() => expect(engine.confirm).toHaveBeenCalledTimes(1), { interval: 2 });
    expect(engine.confirm.mock.calls[0]![0].body).toContain(event);
    expect(getExportTask(id)?.status).toBe('preparing');
    expect(requests).toEqual([]);
    release();
    await settled();
    expect(getExportTask(id)).toMatchObject({ status: 'canceled', written: 0, result: null });
    expect(requests).toEqual([]);
    expect(engine.replay).not.toHaveBeenCalled();
    expect(engine.draw).not.toHaveBeenCalled();
  });

  it('同一队列的相同缺声只问一次。后来丢失的项需另行确认，不复用给恢复和重试', async () => {
    engine.offline.mockResolvedValueOnce(silent(a)).mockResolvedValueOnce(silent(a, b)).mockResolvedValue(silent(b, a));
    engine.confirm.mockResolvedValueOnce('ignore').mockResolvedValueOnce(null);
    await withReviewedSounds([a], () => task([job, job, job], 'exportTask.batch'));
    await settled();
    expect(engine.confirm).toHaveBeenCalledTimes(1);
    expect(engine.confirm.mock.calls[0]![0].body).toContain(b);
    expect(engine.confirm.mock.calls[0]![0].body).not.toContain(a);
    expect(written).toEqual([[15], [15], [15]]);
    const batch = useExportTasks.getState().batch!;
    expect(batch.entries.every((entry) => !JSON.stringify(entry.options).includes(a))).toBe(true);
    const next = await task({ ...job, resume: true });
    await settled();
    expect(engine.confirm).toHaveBeenCalledTimes(2);
    expect(engine.confirm.mock.calls[1]![0].body).toContain(a);
    expect(engine.confirm.mock.calls[1]![0].body).toContain(b);
    expect(getExportTask(next)?.status).toBe('canceled');
    expect(requests).toHaveLength(3);
  });

  it('没有确认宿主时明确失败。启动参数不合法时不把一次性同意泄漏给下一次任务', async () => {
    engine.mounted.mockReturnValue(false);
    engine.offline.mockResolvedValue(silent(a));
    await expect(withReviewedSounds([a], () => task({ path: 'bad' }))).rejects.toMatchObject({ code: 'invalid-input' });
    const id = await task(job);
    await settled();
    expect(getExportTask(id)).toMatchObject({ status: 'failed', error: { code: 'sound-unavailable' } });
    expect(engine.confirm).not.toHaveBeenCalled();
    expect(requests).toEqual([]);
  });

  it('撤权或取消可以打断正在等待的缺声确认，用户的迟到回复不会生成文件', async () => {
    engine.offline.mockResolvedValue(silent(a));
    engine.confirm.mockImplementationOnce(({ signal }: { signal: AbortSignal }) =>
      new Promise((resolve) => signal.addEventListener('abort', () => resolve('ignore'), { once: true })));
    const id = await task(job);
    await vi.waitFor(() => expect(engine.confirm).toHaveBeenCalledTimes(1), { interval: 2 });
    expect(await dispatch('exportTask.cancel', { taskId: id })).toEqual({ status: 'canceled' });
    expect(requests).toEqual([]);
  });
});
