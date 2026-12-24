import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TemplateManifestSchema } from '../../packages/template-sdk/src';
import { shaderFixture } from '../fixtures/shader-pack';
import { invalidateShaderCache, loadShader, onShaderMissing } from '../../apps/desktop/src/renderer/engine-host/shaders';
import { coverCheck, ExportRun, renderMode, type ExportRequest } from '../../apps/desktop/src/renderer/features/export/exportRunner';

const host = vi.hoisted(() => ({ load: vi.fn(), renderFrame: vi.fn(), dispose: vi.fn() }));
vi.mock('../../apps/desktop/src/renderer/engine-host/EngineHost', () => ({ EngineUnresponsiveError: class extends Error {}, EngineCrashedError: class extends Error {}, EngineHost: { create: async () => host } }));
vi.mock('../../apps/desktop/src/renderer/engine-host/resource-client', () => ({ createResolver: () => () => null, loadStamp: () => 'stamp' }));
vi.mock('../../apps/desktop/src/renderer/audio/app-audio', () => ({ soundBank: {}, reportMissingSounds: vi.fn() }));
vi.mock('../../apps/desktop/src/renderer/audio/mix', () => ({ mixFrames: () => 0, mixOffline: async () => ({ wav: null, missing: [] }) }));

const manifest = TemplateManifestSchema.parse({ formatVersion: 1, id: 'test.engine.fixture', version: '1.0.0', name: 'fixture', category: 'transition', params: [] });
const { settings, data } = shaderFixture();
const req: ExportRequest = {
  shader: settings, template: { ref: { id: manifest.id, version: manifest.version }, manifest, code: 'fixture', assets: null, hidden: [], params: [] },
  params: {}, output: { width: 64, height: 64, fps: 30 }, preset: 'prores4444', quality: 'draft', shutterAngle: 180, render: 'realtime', key: '#00FF00', suggestedName: 'fixture',
};
const readShaderPack = vi.fn();
const jobs = { start: vi.fn(), cancel: vi.fn(), writeFrame: vi.fn(), finish: vi.fn() };
const run = () => new ExportRun(req, vi.fn()).run();
const cover = () => coverCheck(req, new AbortController().signal);

beforeEach(() => {
  vi.resetAllMocks();
  invalidateShaderCache();
  vi.stubGlobal('window', { allay: { resources: { readShaderPack }, export: jobs } });
  readShaderPack.mockResolvedValue(data);
  host.load.mockResolvedValue({ duration: 1, cutTime: .5, audioCues: [] });
  jobs.start.mockResolvedValue({ ok: true, job: { jobId: 'fixture' } });
  jobs.cancel.mockResolvedValue(undefined);
  jobs.writeFrame.mockResolvedValue({ ok: true });
});
afterEach(() => vi.unstubAllGlobals());

describe('T-ENG-SHADER-EXPORT 预览缓存、遮盖检查和导出失败', () => {
  it('并行读同一个包只读一次。停用保留灯光，重扫后丢弃缓存', async () => {
    await Promise.all([loadShader(settings), loadShader(settings), loadShader({ ...settings, options: { GAIN: '1.5' } })]);
    expect(readShaderPack).toHaveBeenCalledTimes(1);
    const disabled = { ...settings, enabled: false, light: { position: [1, 2, 3] as [number, number, number], level: 9 } };
    expect(await loadShader(disabled)).toEqual({ settings: disabled, data: null });
    invalidateShaderCache();
    await loadShader(settings);
    expect(readShaderPack).toHaveBeenCalledTimes(2);
  });
  it('高质量只对开着光影的工程生效；遮盖检查和导出都按选的方式渲染，并量出一帧的耗时', async () => {
    expect(renderMode('high', settings)).toBe('high');
    expect(renderMode('high', { ...settings, enabled: false })).toBe('realtime');
    expect(renderMode('high', undefined)).toBe('realtime');
    expect(renderMode(undefined, settings)).toBe('realtime');
    host.renderFrame.mockResolvedValue(new Uint8Array(64 * 64 * 4).fill(255));
    const checked = await coverCheck({ ...req, render: 'high' }, new AbortController().signal);
    expect(checked).toMatchObject({ kind: 'checked', cutFrame: 15, minAlpha: 255, frameMs: expect.any(Number) });
    expect(host.renderFrame.mock.calls.map(([index, quality]) => [index, quality.render])).toEqual([[15, 'high'], [14, 'high']]);
    host.renderFrame.mockClear();
    expect(await coverCheck({ ...req, shader: { ...settings, enabled: false } }, new AbortController().signal)).toMatchObject({ kind: 'checked', frameMs: null });
    expect(host.renderFrame).toHaveBeenCalledTimes(1);
  });
  it('缓存后文件被删除，遮盖检查和导出都重新核实，不能启动编码', async () => {
    await loadShader(settings);
    const missing = vi.fn();
    onShaderMissing(missing);
    readShaderPack.mockResolvedValue(null);
    expect(await cover()).toMatchObject({ kind: 'shader-failed', issue: { code: 'missing' } });
    expect(missing).toHaveBeenCalledWith(settings.packId);
    // 预览重试仍然缺包不能触发新一轮重试。
    await loadShader(settings);
    expect(missing).toHaveBeenCalledTimes(1);
    // 预览重载后遮盖检查重跑、再次缺包，也不能再通知（否则检查与重载互相触发）。
    expect(await cover()).toMatchObject({ kind: 'shader-failed' });
    expect(missing).toHaveBeenCalledTimes(1);
    expect(await run()).toMatchObject({ kind: 'failed', frame: null, error: { code: 'shader-failed' }, shaderIssue: { code: 'missing' } });
    expect(jobs.start).not.toHaveBeenCalled();
    expect(host.load).not.toHaveBeenCalled();
  });
  it('装载诊断在启动编码之前可见', async () => {
    host.load.mockResolvedValue({ shaderIssue: { code: 'compute', detail: 'setup.csh' } });
    expect(await cover()).toMatchObject({ kind: 'shader-failed', issue: { code: 'compute' } });
    expect(await run()).toMatchObject({ kind: 'failed', frame: null, error: { code: 'shader-failed' } });
    expect(jobs.start).not.toHaveBeenCalled();
  });
  it('发生子帧错误就取消作业，不提交坏帧或封装文件', async () => {
    host.renderFrame.mockRejectedValue(Object.assign(new Error('draw'), { shaderIssue: { code: 'draw', detail: 'water' } }));
    expect(await cover()).toMatchObject({ kind: 'shader-failed', issue: { code: 'draw' } });
    host.renderFrame.mockResolvedValueOnce(new Uint8Array(4));
    expect(await run()).toMatchObject({ kind: 'failed', frame: 1, error: { code: 'shader-failed' } });
    expect(jobs.writeFrame).toHaveBeenCalledTimes(1);
    expect(jobs.cancel).toHaveBeenCalledWith('fixture');
    expect(jobs.finish).not.toHaveBeenCalled();
  });
});
