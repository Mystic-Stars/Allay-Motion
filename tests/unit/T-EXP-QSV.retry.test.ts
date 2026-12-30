// 模拟本机 QSV 在最后一帧返回 Invalid FrameType:0，实际 FFmpeg 编码和回读仍由 test:export 验证。
import { EventEmitter } from 'node:events';
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PassThrough } from 'node:stream';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ExportJob, type ExportJobOptions } from '../../apps/desktop/src/main/export/export-job';
import { encodeWav } from '../../apps/desktop/src/renderer/audio/wav';

const failure = '[h264_qsv @ 00000123] Invalid FrameType:0.';
const mock = vi.hoisted(() => ({
  exits: [] as string[],
  hang: false,
  killed: 0,
  calls: [] as { args: string[]; frames: number[]; audio?: Buffer }[],
}));
vi.mock('node:child_process', async (original) => ({
  ...await original<object>(),
  spawn: (_exe: string, args: string[]) => {
    const child = Object.assign(new EventEmitter(), {
      stdin: new PassThrough(), stderr: new PassThrough(), exitCode: null as number | null, signalCode: null as string | null,
      kill: () => { mock.killed++; child.signalCode = 'SIGKILL'; child.emit('close', null); },
    });
    const audio = args.find((arg) => arg.endsWith('.wav'));
    const frames: number[] = [];
    mock.calls.push({ args, frames, ...(audio && { audio: readFileSync(audio) }) });
    const error = mock.exits.shift();
    child.stdin.on('data', (data: Buffer) => frames.push(data[0]!));
    child.stdin.on('finish', () => {
      if (child.signalCode) return;
      writeFileSync(args.at(-1)!, error ? 'partial' : 'complete');
      if (error) child.stderr.write(error + '\n');
      if (mock.hang) { mock.hang = false; return; }
      child.exitCode = error ? 1 : 0;
      child.emit('close', child.exitCode);
    });
    queueMicrotask(() => child.emit('spawn'));
    return child;
  },
}));

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'allay-qsv-retry-'));
  mock.exits.length = 0;
  mock.calls.length = 0;
  mock.hang = false;
  mock.killed = 0;
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

const big = { width: 1536, height: 1024 };
async function encoded(options: Partial<ExportJobOptions> = {}) {
  const spec: ExportJobOptions = { width: 64, height: 64, totalFrames: 3, fps: 30, cutFrame: 1,
    preset: 'greenscreen-mp4', ffmpeg: 'test', target: join(dir, 'clip.mp4'), tempDir: dir, h264Encoder: 'h264_qsv', ...options };
  const job = new ExportJob(spec);
  await job.start();
  if (spec.audio) {
    const channel = new Float32Array(4800);
    await job.writeAudio(encodeWav([channel, channel], 48_000));
  }
  // 每次写完后复用原始缓冲，回放不能读到最后一次写入的值。
  const frame = new Uint8Array(spec.width * spec.height * 4);
  for (let i = 1; i <= 3; i++) {
    frame[0] = i;
    await job.writeFrame(frame);
  }
  frame[0] = 9;
  return job;
}

describe('T-EXP-QSV 只在足以重建原始输入时恢复一次', () => {
  it.each(['greenscreen-mp4', 'opaque-mp4'] as const)('%s 使用相同的工具、设置、音轨和帧序，最终只交付一个文件', async (preset) => {
    mock.exits.push(failure);
    const job = await encoded({ preset, audio: true });
    expect(readFileSync(await job.finish(), 'utf8')).toBe('complete');
    expect(job.framesWritten).toBe(3);
    expect(job.status).toBe('done');
    expect(mock.calls).toHaveLength(2);
    expect(mock.calls[0]?.frames).toEqual([1, 2, 3]);
    expect(mock.calls[1]).toEqual(mock.calls[0]);
    expect(mock.calls[0]?.audio?.byteLength).toBeGreaterThan(44);
    expect(readdirSync(dir)).toEqual(['clip.mp4']);
  });

  it('编码任务已经明确失败但子进程没有退出，仅回收这一次失效的进程', async () => {
    mock.exits.push(failure + '\n[vost#0:0/h264_qsv @ 123] Task finished with error: Invalid data found when processing input');
    mock.hang = true;
    const job = await encoded();
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      const done = job.finish();
      await vi.advanceTimersByTimeAsync(1_999);
      expect(mock.killed).toBe(0);
      await vi.advanceTimersByTimeAsync(2);
      expect(mock.killed).toBe(1);
      expect(readFileSync(await done, 'utf8')).toBe('complete');
      expect(mock.calls).toHaveLength(2);
      await vi.advanceTimersByTimeAsync(10_000);
      expect(mock.killed).toBe(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it('正常编码尚未结束时不设时限，取消后不能重启', async () => {
    mock.hang = true;
    const job = await encoded();
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      const finishing = expect(job.finish()).rejects.toThrow();
      await vi.advanceTimersByTimeAsync(60_000);
      expect(mock.killed).toBe(0);
      await job.cancel();
      await finishing;
      expect(job.status).toBe('canceled');
      expect(mock.calls).toHaveLength(1);
      expect(readdirSync(dir)).toEqual([]);
    } finally {
      vi.useRealTimers();
    }
  });

  it('再次失败停止，不留下半成品和音轨，不会重复记进度', async () => {
    mock.exits.push(failure, failure);
    const job = await encoded({ audio: true });
    await expect(job.finish()).rejects.toThrow('Invalid FrameType:0');
    expect(job.status).toBe('failed');
    expect(job.framesWritten).toBe(3);
    expect(mock.calls).toHaveLength(2);
    expect(readdirSync(dir)).toEqual([]);
  });

  it.each([
    ['h264_nvenc', failure], ['h264_qsv', 'Invalid data'], ['h264_qsv', failure + '\nNo space left on device'],
  ])('其他编码器或其他错误不重试 %s / %s', async (h264Encoder, error) => {
    mock.exits.push(error);
    const job = await encoded({ h264Encoder });
    await expect(job.finish()).rejects.toThrow();
    expect(mock.calls).toHaveLength(1);
    expect(readdirSync(dir)).toEqual([]);
  });

  it('超过内存预算只能从同次任务的完整续渲缓存按序取帧', async () => {
    mock.exits.push(failure);
    const job = await encoded(big);
    const read = vi.fn(async (index: number) => Buffer.alloc(big.width * big.height * 4, index + 1));
    await job.finish(read);
    expect(read.mock.calls).toEqual([[0], [1], [2]]);
    expect(mock.calls[1]).toEqual(mock.calls[0]);
    expect(job.framesWritten).toBe(3);
  });

  it('超过预算没有缓存或缓存途中损坏就报错，不合成残缺视频', async () => {
    mock.exits.push(failure);
    await expect((await encoded(big)).finish()).rejects.toThrow('Invalid FrameType:0');
    expect(mock.calls).toHaveLength(1);
    mock.exits.push(failure);
    const job = await encoded(big);
    await expect(job.finish(async (i) => i === 0 ? Buffer.alloc(big.width * big.height * 4) : null)).rejects.toThrow();
    expect(job.status).toBe('failed');
    expect(readdirSync(dir)).toEqual([]);
  });

  it('读取续渲缓存时取消，不允许启动新进程或覆盖文件', async () => {
    mock.exits.push(failure);
    const job = await encoded(big);
    await expect(job.finish(async () => {
      await job.cancel();
      return Buffer.alloc(big.width * big.height * 4);
    })).rejects.toThrow();
    expect(job.status).toBe('canceled');
    expect(mock.calls).toHaveLength(1);
    expect(readdirSync(dir)).toEqual([]);
  });
});
