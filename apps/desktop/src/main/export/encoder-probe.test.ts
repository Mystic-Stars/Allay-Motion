import type { ExecFileException } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { probeH264 } from './encoder-probe';
import { ExportService } from './export-service';
import * as locate from './ffmpeg-locate';
import { FolderService } from '../folders';
import { createLogger } from '../logger';
import { SettingsStore } from '../settings-store';
import { H264ProbeSchema } from '../../shared/export';

type Callback = (error: Partial<ExecFileException> | null, stdout: Buffer, stderr: Buffer) => void;
const { execFile } = vi.hoisted(() => ({ execFile: vi.fn<(_file: string, _args: string[], _options: { timeout: number }, callback: Callback) => void>() }));
vi.mock('node:child_process', async (original) => ({ ...await original<Record<string, unknown>>(), execFile }));
vi.mock('electron', () => ({ app: { isPackaged: false, getAppPath: () => '.' } }));

const version = 'ffmpeg version test';
const pixels = 1920 * 1080;
const green = () => Buffer.alloc(2 * pixels * 4, Buffer.from([0, 255, 0, 255]));
const timeout = () => reply(Buffer.alloc(0), { killed: true, signal: 'SIGTERM' }, 'last stderr line');

function reply(stdout = Buffer.alloc(0), error: Partial<ExecFileException> | null = null, stderr = '') {
  execFile.mockImplementationOnce((_file, _args, _options, callback) => callback(error, stdout, Buffer.from(stderr)));
}

async function probe(candidates = ['libopenh264']) {
  const result = await probeH264({ ffmpeg: 'fake', listed: new Set(candidates), version, candidates });
  return H264ProbeSchema.parse(result);
}

afterEach(() => {
  execFile.mockReset();
  vi.restoreAllMocks();
});

describe('T-EXP-7 H.264 探测', () => {
  it('编码超时不禁用 MP4；解码超时的候选至少已经成功编码，优先暂用', async () => {
    timeout();
    reply();
    timeout();
    const candidates = ['h264_nvenc', 'libopenh264'];
    const result = await probe(candidates);
    expect(result.encoder).toBe('libopenh264');
    expect(result.attempts).toMatchObject([
      { result: 'timeout', stage: 'encode', detail: 'timed out after 20000 ms' },
      { result: 'timeout', stage: 'decode', detail: 'timed out after 20000 ms' },
    ]);
    expect(locate.buildInfo({ version, available: true, encoders: new Set(candidates) }, result).blockers['greenscreen-mp4']).toBeNull();
  });

  it('前一个超时也继续试，画质核对通过的候选优先', async () => {
    timeout();
    reply();
    reply(green());
    const result = await probe(['h264_nvenc', 'libopenh264']);
    expect(result.encoder).toBe('libopenh264');
    expect(result.attempts.map((attempt) => attempt.result)).toEqual(['timeout', 'ok']);
  });

  it.each([[17, 1], [5, Math.ceil(pixels * 0.001)]])('任一纯色帧有 %i 级误差、%i 个像素越界就拒绝', async (delta, count) => {
    const frames = green();
    for (let pixel = 0; pixel < count; pixel++) frames[(pixels + pixel) * 4] = delta;
    reply();
    reply(frames);
    const result = await probe();
    expect(result.encoder).toBeNull();
    expect(result.attempts[0]).toMatchObject({ result: 'failed', maxError: delta });
  });

  it('硬件不可用，进程报错退出，不作超时后备', async () => {
    reply(Buffer.alloc(0), { code: 1, killed: false }, 'device unavailable');
    const result = await probe();
    expect(result.encoder).toBeNull();
    expect(result.attempts[0]).toMatchObject({ result: 'failed', stage: 'encode', detail: 'device unavailable' });
    expect(execFile).toHaveBeenCalledTimes(1);
  });

  it('旧的全失败缓存作废；超时只在本次会话复用，下次启动重试，确认通过才落盘', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'allay-probe-test-'));
    try {
      const log = createLogger(null, false);
      const settings = new SettingsStore(join(dir, 'settings.json'), log);
      const common = { settings, log, getMainWindow: () => null };
      const service = () => new ExportService({ ...common, folders: new FolderService({ ...common, pickForTests: null }), ffmpegOverride: 'fake', testTarget: null, h264Candidates: null });
      vi.spyOn(locate, 'probeCaps').mockResolvedValue({ available: true, version, encoders: new Set(['libopenh264']) });
      await settings.updateExport({ h264: { check: 4, ffmpegVersion: version, encoder: null, attempts: [], probedAt: new Date().toISOString() } });
      const first = service();
      timeout();
      const provisional = await first.probeEncoders(false);
      expect(provisional?.encoder).toBe('libopenh264');
      expect((await first.ffmpegInfo()).h264).toEqual(provisional);
      expect(await first.probeEncoders(false)).toEqual(provisional);
      expect(execFile).toHaveBeenCalledTimes(1);
      expect(settings.exportSettings.h264).toBeNull();
      reply();
      reply(green());
      const verified = await service().probeEncoders(false);
      expect(verified?.attempts.at(-1)?.result).toBe('ok');
      expect(settings.exportSettings.h264).toEqual(verified);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});
