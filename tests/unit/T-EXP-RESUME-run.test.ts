// T-EXP-RESUME：真实执行渲染进程的导出循环、主进程任务管理和磁盘缓存。
// 引擎与编码器用可控的失败替身，实际编码和像素回读另见 e2e/export-resume.spec.ts。
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TemplateManifestSchema } from '../../packages/template-sdk/src';
import { ExportService } from '../../apps/desktop/src/main/export/export-service';
import { ExportJob, ExportJobError } from '../../apps/desktop/src/main/export/export-job';
import * as locate from '../../apps/desktop/src/main/export/ffmpeg-locate';
import { FolderService } from '../../apps/desktop/src/main/folders';
import { createLogger } from '../../apps/desktop/src/main/logger';
import { SettingsStore } from '../../apps/desktop/src/main/settings-store';
import { ExportRun, type ExportProgress, type ExportRequest } from '../../apps/desktop/src/renderer/features/export/exportRunner';

const fake = vi.hoisted(() => ({
  dir: '', blocker: false, failOn: -1, muxError: false,
  draw: [] as number[], encode: [] as number[], mix: vi.fn(),
}));
// Electron 只装在桌面包里，从和主进程相同的位置解析替身。
const electronPath = vi.hoisted(async () => {
  const { createRequire } = await import('node:module');
  return createRequire(new URL('../../apps/desktop/package.json', import.meta.url)).resolve('electron');
});
vi.mock(await electronPath, () => ({
  app: { isPackaged: false, getAppPath: () => '.', getPath: () => fake.dir, getVersion: () => '1.0' },
  powerSaveBlocker: {
    start: () => { fake.blocker = true; return 1; },
    isStarted: () => fake.blocker,
    stop: () => { fake.blocker = false; },
  },
}));
vi.mock('node:fs/promises', async (original) => ({
  ...await original<Record<string, unknown>>(),
  statfs: async () => ({ bsize: 4096n, bavail: 2_000_000n }),
}));
vi.mock('../../apps/desktop/src/renderer/engine-host/EngineHost', () => ({
  EngineUnresponsiveError: class extends Error {},
  EngineCrashedError: class extends Error {},
  EngineHost: {
    create: async () => ({
      load: async () => ({ duration: 1, cutTime: 0.5, warnings: [], audioCues: [] }),
      renderFrame: async (index: number) => {
        fake.draw.push(index);
        if (index === fake.failOn) throw new Error('failed on frame ' + index);
        return new Uint8Array(64 * 64 * 4).fill(index);
      },
      warnings: async () => [],
      dispose: () => undefined,
    }),
  },
}));
vi.mock('../../apps/desktop/src/renderer/engine-host/resource-client', () => ({ createResolver: () => async () => null, loadStamp: () => 'stack' }));
vi.mock('../../apps/desktop/src/renderer/audio/app-audio', () => ({ soundBank: {}, reportMissingSounds: vi.fn() }));
vi.mock('../../apps/desktop/src/renderer/audio/mix', () => ({ mixFrames: () => 0, mixOffline: fake.mix }));

const manifest = TemplateManifestSchema.parse({ formatVersion: 1, id: 'test.render.resume', version: '1.0.0', name: 'fixture', category: 'transition', params: [] });
const input: ExportRequest = {
  template: { manifest, ref: { id: manifest.id, version: manifest.version }, params: [], hidden: [], code: 'demo', assets: null },
  params: {}, output: { width: 64, height: 64, fps: 30 }, preset: 'png-sequence', quality: 'standard',
  key: '#00FF00', render: 'realtime', shutterAngle: 180, suggestedName: 'test', range: { first: 14, last: 20 }, resume: true,
};

function service() {
  const log = createLogger(null, false);
  const settings = new SettingsStore(join(fake.dir, 'settings.json'), log);
  const common = { settings, log, getMainWindow: () => null };
  return new ExportService({ ...common, folders: new FolderService({ ...common, pickForTests: null }), ffmpegOverride: 'stub', testTarget: fake.dir, h264Candidates: null });
}

async function run() {
  const jobs = service();
  vi.stubGlobal('window', { allay: { export: jobs, resources: { stamp: async () => 'stack' } } });
  const progress: ExportProgress[] = [];
  const result = await new ExportRun(input, (p) => progress.push(p)).run();
  expect(fake.blocker).toBe(false);
  return { result, entries: await jobs.listResumes(), reused: progress.findLast((p) => p.reused !== undefined)?.reused };
}

beforeEach(async () => {
  fake.dir = await mkdtemp(join(tmpdir(), 'allay-test-run-'));
  fake.failOn = -1;
  fake.muxError = false;
  fake.mix.mockReset().mockResolvedValue({ wav: null, missing: [], peakNormalized: false });
  vi.spyOn(locate, 'probeCaps').mockResolvedValue({ available: true, version: 'stub', encoders: new Set(['png']) });
  vi.spyOn(ExportJob.prototype, 'start').mockImplementation(async () => { fake.draw.length = 0; fake.encode.length = 0; });
  vi.spyOn(ExportJob.prototype, 'writeFrame').mockImplementation(async (pixels) => { fake.encode.push(pixels[0]!); });
  vi.spyOn(ExportJob.prototype, 'framesWritten', 'get').mockImplementation(() => fake.encode.length);
  vi.spyOn(ExportJob.prototype, 'status', 'get').mockImplementation(() => fake.muxError ? 'failed' : 'done');
  vi.spyOn(ExportJob.prototype, 'finish').mockImplementation(async () => {
    if (fake.muxError) throw new ExportJobError({ code: 'disk-full', detail: 'test' });
    return 'output';
  });
  vi.spyOn(ExportJob.prototype, 'cancel').mockResolvedValue();
});
afterEach(async () => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  await rm(fake.dir, { recursive: true, force: true, maxRetries: 3 });
});

describe('T-EXP-RESUME 失败后重新开始任务', () => {
  it('页面退出后立即退出应用，两次清理都等待同一个任务结束', async () => {
    const jobs = service();
    const started = await jobs.start({ width: 64, height: 64, fps: 30, preset: 'png-sequence', totalFrames: 3, cutFrame: null, suggestedName: 'exit' });
    expect(started.ok).toBe(true);
    let finish!: () => void;
    const pending = new Promise<void>((resolve) => { finish = resolve; });
    const cancel = vi.mocked(ExportJob.prototype.cancel).mockReturnValueOnce(pending);
    const rendererGone = jobs.cancelAll();
    const quitting = jobs.cancelAll();
    const waiting = await Promise.race([quitting.then(() => false), new Promise<boolean>((resolve) => setImmediate(() => resolve(true)))]);
    finish();
    await Promise.all([rendererGone, quitting]);
    expect(waiting).toBe(true);
    expect(cancel).toHaveBeenCalledTimes(1);
    expect(fake.blocker).toBe(false);
  });

  it('中段画帧出错，重试保留已写入的图像和相对剪辑点，只重画失败帧及后续', async () => {
    fake.failOn = 18;
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    expect(await run()).toMatchObject({ result: { kind: 'failed', frame: 18 }, entries: [{ frames: 4, active: false }] });
    expect(log).toHaveBeenCalledWith(expect.stringContaining('failed on frame 18'));
    fake.failOn = -1;
    expect(await run()).toMatchObject({ result: { kind: 'done', frames: 7, cutFrame: 1, cutMinAlpha: 15 }, entries: [], reused: 4 });
    expect(fake.draw).toEqual([18, 19, 20]);
    expect(fake.encode).toEqual([14, 15, 16, 17, 18, 19, 20]);
    expect(fake.mix).toHaveBeenCalledTimes(2);
  });

  it('封装失败后所有帧仍可用，重试重新混音编码，无需再画帧', async () => {
    fake.muxError = true;
    expect(await run()).toMatchObject({ result: { kind: 'failed', error: { code: 'disk-full' } }, entries: [{ frames: 7 }] });
    fake.muxError = false;
    expect(await run()).toMatchObject({ result: { kind: 'done', frames: 7, cutMinAlpha: 15 }, entries: [], reused: 7 });
    expect(fake.draw).toEqual([]);
    expect(fake.encode).toEqual([14, 15, 16, 17, 18, 19, 20]);
    expect(fake.mix).toHaveBeenCalledTimes(2);
  });
});
