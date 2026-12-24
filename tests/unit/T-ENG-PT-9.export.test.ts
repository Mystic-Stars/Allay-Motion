import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TemplateManifestSchema } from '../../packages/template-sdk/src';
import { AnimationDocSchema, newAnimationDoc, type AnimationDoc } from '../../apps/desktop/src/shared/animation/schema';
import { addScene, hasLitScene } from '../../apps/desktop/src/shared/animation/scene3d';
import { videoSamples } from '../../apps/desktop/src/renderer/engine-host/path-trace';
import { coverCheck, ExportRun, renderMode, type ExportRequest } from '../../apps/desktop/src/renderer/features/export/exportRunner';

const host = vi.hoisted(() => ({ load: vi.fn(), renderFrame: vi.fn(), renderTraced: vi.fn(), warnings: vi.fn(), dispose: vi.fn() }));
vi.mock('../../apps/desktop/src/renderer/engine-host/EngineHost', () => ({ EngineUnresponsiveError: class extends Error {}, EngineCrashedError: class extends Error {}, EngineHost: { create: async () => host } }));
vi.mock('../../apps/desktop/src/renderer/engine-host/resource-client', () => ({ createResolver: () => () => null, loadStamp: () => 'stamp' }));
vi.mock('../../apps/desktop/src/renderer/audio/app-audio', () => ({ soundBank: {}, reportMissingSounds: vi.fn() }));
vi.mock('../../apps/desktop/src/renderer/audio/mix', () => ({ mixFrames: () => 0, mixOffline: async () => ({ wav: null, missing: [] }) }));

const lit = (over: Partial<AnimationDoc> = {}): AnimationDoc => {
  const { doc } = addScene(newAnimationDoc('fixture'), '场景', { ambient: '环境光', sun: '太阳' });
  return AnimationDocSchema.parse({ ...doc, camera: { type: 'perspective', fov: 40 }, ...over });
};
const manifest = TemplateManifestSchema.parse({ formatVersion: 1, id: 'test.engine.traced', version: '1.0.0', name: 'fixture', category: 'transition', params: [] });
const template = { ref: { id: manifest.id, version: manifest.version }, manifest, code: 'fixture', assets: null, hidden: [], params: [], animation: { doc: lit() } } as unknown as ExportRequest['template'];
const req: ExportRequest = { template, params: {}, output: { width: 4, height: 4, fps: 4 }, preset: 'prores4444', quality: 'standard', shutterAngle: 180, render: 'high', key: '#00FF00', suggestedName: 'fixture' };
const jobs = { start: vi.fn(), cancel: vi.fn(), writeFrame: vi.fn(), finish: vi.fn() };
const pixels = (v: number) => new Uint8Array(64).fill(v);

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubGlobal('window', { allay: { export: jobs } });
  vi.stubGlobal('fetch', async () => new Response(new ArrayBuffer(8)));
  host.load.mockResolvedValue({ duration: 1, cutTime: null, audioCues: [], warnings: [] });
  host.warnings.mockResolvedValue([]);
  host.renderFrame.mockResolvedValue(pixels(1));
  host.renderTraced.mockResolvedValue({ ok: true, pixels: pixels(2) });
  jobs.start.mockResolvedValue({ ok: true, job: { jobId: 'fixture', encoder: null } });
  jobs.cancel.mockResolvedValue(undefined);
  jobs.writeFrame.mockResolvedValue({ ok: true });
  jobs.finish.mockResolvedValue({ ok: true, path: 'x', frames: 4 });
});
afterEach(() => vi.unstubAllGlobals());

describe('T-ENG-PT-9 视频导出用路径追踪', () => {
  it('要有透视镜头和带灯光的三维场景；开着光影时归光影', () => {
    expect(hasLitScene(lit())).toBe(true);
    expect(hasLitScene(lit({ camera: newAnimationDoc('fixture').camera }))).toBe(false);
    const doc = lit();
    expect(hasLitScene({ ...doc, layers: doc.layers.filter((l) => l.type !== 'light') })).toBe(false);
    expect(hasLitScene({ ...doc, layers: doc.layers.map((l) => (l.type === 'group' ? { ...l, hidden: true } : l)) })).toBe(false);
    expect(renderMode('high', undefined, template)).toBe('high');
    expect(renderMode('high', undefined, { animation: undefined })).toBe('realtime');
    expect(renderMode(undefined, undefined, template)).toBe('realtime');
  });

  it('采样摊到子帧上，至少 8 次；快门角 0 只画一次', () => {
    expect(videoSamples({ subframes: 8, shutterAngle: 180 })).toEqual({ subframes: 8, samples: 8 });
    expect(videoSamples({ subframes: 32, shutterAngle: 180 })).toEqual({ subframes: 32, samples: 8 });
    expect(videoSamples({ subframes: 8, shutterAngle: 0 })).toEqual({ subframes: 1, samples: 64 });
  });

  it('逐帧追踪；场景不在的那一帧照常画', async () => {
    host.renderTraced.mockImplementation(async (i: number) => (i === 2 ? { ok: false, reason: 'no-scene', message: '' } : { ok: true, pixels: pixels(2) }));
    expect(await new ExportRun(req, vi.fn()).run()).toMatchObject({ kind: 'done' });
    expect(host.renderTraced.mock.calls.map((c) => [c[0], c[1], c[5]])).toEqual([0, 1, 2, 3, 4].map((i) => [i, 8, { subframes: 8, shutterAngle: 180, render: 'high' }]));
    expect(jobs.writeFrame.mock.calls.map((c) => (c[1] as Uint8Array)[0])).toEqual([2, 2, 1, 2, 2]);
  });

  it('显存不够时停下并说明原因，不换成实时', async () => {
    host.renderTraced.mockResolvedValue({ ok: false, reason: 'out-of-memory', message: 'oom' });
    expect(await new ExportRun(req, vi.fn()).run()).toMatchObject({ kind: 'failed', frame: 0, error: { code: 'render-out-of-memory' } });
    expect(host.renderFrame).not.toHaveBeenCalled();
    expect(jobs.cancel).toHaveBeenCalled();
  });

  it('估时：量第二次的一个子帧，乘上子帧数', async () => {
    const at = [0, 1000, 1250];
    vi.spyOn(performance, 'now').mockImplementation(() => at.shift() ?? 9999);
    expect(await coverCheck(req, new AbortController().signal)).toEqual({ kind: 'overlay', frameMs: 2000 });
    expect(host.renderTraced).toHaveBeenCalledTimes(2);
  });
});
