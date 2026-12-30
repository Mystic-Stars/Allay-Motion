import type * as ChildProcess from 'node:child_process';
import type * as FileSystem from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { EventEmitter } from 'node:events';
import { existsSync } from 'node:fs';
import { mkdtemp, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { exeName, platformDir } from '../../apps/desktop/src/main/export/ffmpeg-locate';
import { FileGrants } from '../../apps/desktop/src/main/file-grants';
import { createLogger } from '../../apps/desktop/src/main/logger';
import { ProjectService } from '../../apps/desktop/src/main/project/service';
import { VideoDecoder } from '../../apps/desktop/src/main/resources/video-decoder';
import * as probe from '../../apps/desktop/src/main/resources/video-probe';
import { UserVideoStore } from '../../apps/desktop/src/main/resources/videos';
import { newAnimationDoc } from '../../apps/desktop/src/shared/animation/schema';
import { IPC_ARGS } from '../../apps/desktop/src/shared/ipc-contract';
import { ProjectDataSchema } from '../../apps/desktop/src/shared/project';
import { MAX_VIDEO_BYTES, videoFrameAt } from '../../apps/desktop/src/shared/videos';

const fakeSpawn = vi.hoisted(() => vi.fn());
vi.mock('node:child_process', async (original) => {
  const cp = await original<typeof ChildProcess>();
  return { ...cp, spawn: (...args: Parameters<typeof cp.spawn>) => fakeSpawn.getMockImplementation() ? fakeSpawn(...args) : cp.spawn(...args) };
});

vi.mock('node:fs/promises', async (original) => {
  const fs = await original<typeof FileSystem>();
  return { ...fs, stat: vi.fn(fs.stat) };
});

let dir: string;
let store: UserVideoStore;
const changed = vi.fn();
const bin = join(process.cwd(), 'resources', 'ffmpeg', platformDir());
const ffmpeg = join(bin, exeName('ffmpeg'));
const hasTools = [ffmpeg, join(bin, exeName('ffprobe'))].every(existsSync);
if (!hasTools) console.info('T-K3 实际解码跳过：工作树 resources/ffmpeg 缺少 FFmpeg 或 ffprobe。');

beforeEach(async () => {
  dir = await mkdtemp(join(process.cwd(), '.k3-'));
  store = new UserVideoStore(dir, () => ffmpeg, changed);
});
afterEach(async () => {
  await store.close();
  fakeSpawn.mockReset();
  vi.restoreAllMocks();
  changed.mockClear();
  await rm(dir, { recursive: true, force: true });
});

it('T-K3-1 时间映射覆盖有理帧率、边界两侧、循环、偏移、倒放和定格', () => {
  const options = { fps: { num: 30000, den: 1001 }, frameCount: 30, loop: false, speed: 1, offset: 0 };
  for (let n = 0; n < 30; n++) {
    const t = n * 1001 / 30000;
    expect(videoFrameAt(t, options)).toBe(n);
    expect(videoFrameAt(t - 1e-10, options)).toBe(Math.max(0, n - 1));
  }
  expect(videoFrameAt(1.001, options)).toBe(29);
  expect(videoFrameAt(1.001, { ...options, loop: true })).toBe(0);
  expect(videoFrameAt(-0.001, { ...options, loop: true })).toBe(29);
  const fps = { num: 10, den: 1 };
  expect(videoFrameAt(0.1, { ...options, fps, offset: 0.1, speed: 2 })).toBe(3);
  expect(videoFrameAt(10, { ...options, fps, offset: 0.7, speed: 0 })).toBe(7);
  expect(videoFrameAt(0.5, { ...options, fps, offset: 0.4, speed: -1, loop: true })).toBe(29);
  expect(videoFrameAt(0, { ...options, offset: -1 })).toBe(0);
});

it('T-K3-2 IPC 限定 ID、帧号和最长边；超限文件在复制和启动探测前拒绝', async () => {
  const id = 'a'.repeat(64);
  for (const args of [[id, -1, 16], [id, 0.5, 16], [id, 0, 15], [id, 0, 4097], ['../source', 0, 16]]) {
    expect(IPC_ARGS['videos:frame'].safeParse(args).success).toBe(false);
  }
  expect(IPC_ARGS['videos:frame'].safeParse([id, 0, 4096]).success).toBe(true);
  expect(IPC_ARGS['videos:import'].safeParse(['external.mov']).success).toBe(false);
  const src = join(dir, 'big.mp4');
  await writeFile(src, 'x');
  // 模拟普通文件的逻辑大小，避免在 CI 的文件系统上分配 2 GiB。
  const info = await stat(src);
  Object.defineProperty(info, 'size', { value: MAX_VIDEO_BYTES + 1 });
  vi.mocked(stat).mockResolvedValueOnce(info);
  expect(await store.importFile(src)).toEqual({ ok: false, error: 'too-large' });
  expect(await store.list()).toEqual([]);
});

it('T-K3-6 探测结果校验帧数、分数帧率、范围、视频轨时长和透明模式', () => {
  const stream = { width: 1280, height: 720, codec_name: 'vp9', pix_fmt: 'yuv420p', nb_read_frames: '120',
    avg_frame_rate: '30000/1001', r_frame_rate: '30/1', tags: { ALPHA_MODE: '1', DURATION: '00:00:04.005000000' } };
  const parse = (extra = {}) => probe.parseVideoProbe({ streams: [{ ...stream, ...extra }],
    pixel_formats: [{ name: 'yuv420p', flags: { alpha: 0 } }] }, 'matroska');
  expect(parse()).toMatchObject({ decoder: 'libvpx-vp9', matrix: 'bt709', range: 'limited', metadata: {
    hasAlpha: true, duration: 4.005, frameCount: 120, fps: { num: 30000, den: 1001 } } });
  expect(parse({ color_range: 'pc', color_space: 'smpte170m', alpha_mode: 'premultiplied' })).toMatchObject({ range: 'full', matrix: 'bt601', premultiplied: true });
  expect(() => parse({ nb_frames: '121' })).toThrow();
  expect(() => parse({ avg_frame_rate: '0/0', r_frame_rate: '0/0' })).toThrow();
  expect(() => parse({ pix_fmt: 'unknown' })).toThrow();
});

const sample = {
  demuxer: 'matroska', matrix: 'bt709', range: 'full', decoder: null, premultiplied: false,
  metadata: { width: 4, height: 1, fps: { num: 24, den: 1 }, frameCount: 16, duration: 16 / 24, hasAlpha: true },
} as const;

it('T-K3-3 同一会话跨管道块读取、远跳重新定位、按字节淘汰，缓存命中不解码', async () => {
  const { metadata, ...decode } = sample;
  const file = { formatVersion: 1, bytes: 42, ...decode, video: { ...metadata, id: 'b'.repeat(64), name: 'clip', importedAt: new Date().toISOString() } } as const;
  const starts: number[] = [];
  fakeSpawn.mockImplementation((_bin, args: string[]) => {
    const first = Number(/gte\(n\\,(\d+)\)/.exec(args[args.indexOf('-vf') + 1]!)![1]);
    starts.push(first);
    const bytes = Buffer.concat(Array.from({ length: 16 - first }, (_, i) => Buffer.alloc(16, first + i)));
    const proc = Object.assign(new EventEmitter(), { stdout: Readable.from([bytes.subarray(0, 3), bytes.subarray(3, 18), bytes.subarray(18)]), kill: () => proc.emit('close', 0) });
    return proc;
  });
  const decoder = new VideoDecoder(32);
  try {
    const read = (index: number) => decoder.read(ffmpeg, 'source', file, index, 16);
    const first = await read(0);
    expect([...(await read(1)).rgba]).toEqual(Array(16).fill(1));
    expect(await read(0)).toBe(first);
    await read(2);
    expect(await read(0)).toBe(first);
    expect((await read(1)).rgba[15]).toBe(1);
    expect((await read(14)).rgba[0]).toBe(14);
    expect(starts).toEqual([0, 1, 14]);
  } finally { await decoder.forget(); }
});

it('T-K3-19 连续倒放在预算内分组解码，16 帧只需四次定位且每个源帧号都正确', async () => {
  const { metadata, ...decode } = sample;
  const file = { formatVersion: 1, bytes: 42, ...decode, video: { ...metadata, id: 'c'.repeat(64), name: 'reverse', importedAt: new Date().toISOString() } } as const;
  const starts: number[] = [];
  fakeSpawn.mockImplementation((_bin, args: string[]) => {
    const first = Number(/gte\(n\\,(\d+)\)/.exec(args[args.indexOf('-vf') + 1]!)![1]);
    starts.push(first);
    const rows = Array.from({ length: 16 - first }, (_, i) => Buffer.alloc(16, first + i));
    const proc = Object.assign(new EventEmitter(), { stdout: Readable.from(rows), kill: () => proc.emit('close', 0) });
    return proc;
  });
  // 总共容纳十帧，双会话下给一次倒放留五帧，不完全冲掉另一条素材。
  const decoder = new VideoDecoder(160);
  try {
    for (let index = 15; index >= 0; index--) {
      const frame = await decoder.read(ffmpeg, 'source', file, index, 16);
      expect([...frame.rgba]).toEqual(Array(16).fill(index));
    }
    expect(starts).toEqual([15, 10, 5, 0]);
    await decoder.forget(file.video.id);
    await decoder.read(ffmpeg, 'source', file, 14, 16);
    expect(starts.at(-1)).toBe(14);
  } finally { await decoder.forget(); }
});

it('T-K3-4 复制、去重、重命名、删除和按内容恢复；工程及动画默认值只保留引用', async () => {
  const path = join(dir, 'sample.mkv');
  const content = Buffer.from('模拟探测通过的内容');
  const id = createHash('sha256').update(content).digest('hex');
  await writeFile(path, content);
  await writeFile(join(dir, exeName('ffprobe')), '');
  store = new UserVideoStore(dir, () => join(dir, exeName('ffmpeg')), changed);
  const inspect = vi.spyOn(probe, 'probeVideo').mockResolvedValue(sample);
  const results = await Promise.all([store.importFile(path), store.importFile(path)]);
  expect(results[0]).toMatchObject({ ok: true, video: { id, ...sample.metadata } });
  expect(results[1]).toEqual(results[0]);
  expect(inspect).toHaveBeenCalledTimes(1);
  await store.rename(id, '  媒体框  ');
  expect(await store.list()).toMatchObject([{ id, name: '媒体框' }]);
  const ref = { id, offset: 0, loop: false, speed: 1 };
  const animation = newAnimationDoc('动画');
  animation.params.push({ type: 'video', key: 'screen', label: '媒体框', default: ref });
  const data = ProjectDataSchema.parse({ name: '视频测试', template: { id: 'test.clip', version: '1.0.0' }, params: { clip: ref },
    output: { width: 640, height: 360, fps: 30 }, export: { preset: 'prores4444', quality: 'standard', shutterAngle: 180 }, preview: { background: 'checker' }, resourceHint: [], animation });
  const projects = new ProjectService({ userDataDir: dir, appVersion: '1', grants: new FileGrants(), log: createLogger(null, false), videos: store });
  const project = join(dir, 'project.allay');
  expect(await projects.saveTo(project, data)).toMatchObject({ ok: true });
  expect(JSON.parse(await readFile(project, 'utf8'))).toMatchObject({ files: {}, params: { clip: ref } });
  expect(await projects.openPath(project)).toMatchObject({ ok: true, missingVideos: [] });
  expect(await store.remove(id)).toBe(true);
  expect(await projects.openPath(project)).toMatchObject({ data: { params: { clip: ref } }, missingVideos: [{ key: 'clip', id }, { key: 'screen', id }] });
  await store.importFile(path);
  expect(await projects.openPath(project)).toMatchObject({ missingVideos: [] });
  expect(changed.mock.calls).toEqual(Array.from({ length: 4 }, () => [[id]]));
});

describe.skipIf(!hasTools)('T-K3-5 FFmpeg 合成视频', () => {
  it.each(['limited', 'full'])('BT.709 %s 顺序与随机读的每个色块和直通 alpha 一致', async (range) => {
    const colors = [[220, 21, 44, 64], [15, 178, 69, 128], [43, 65, 200, 248], [80, 90, 100, 255]];
    const src = join(dir, 'colors.mkv');
    const pixels = Buffer.from(colors.flatMap((color) => Array.from({ length: 32 * 16 }, () => color).flat()));
    const run = spawnSync(ffmpeg, ['-nostdin', '-v', 'error', '-f', 'rawvideo', '-pix_fmt', 'rgba', '-s', '32x16', '-r', '4', '-i', 'pipe:0',
      '-vf', `scale=out_color_matrix=bt709:out_range=${range},format=yuva444p`, '-colorspace', 'bt709', '-color_range', range === 'full' ? 'pc' : 'tv', '-c:v', 'ffv1', src],
    { input: pixels, windowsHide: true });
    expect(run.status, run.stderr?.toString()).toBe(0);
    const result = await store.importFile(src);
    if (!('video' in result)) throw new Error(JSON.stringify(result));
    const meta = result.video;
    expect(meta).toMatchObject({ width: 32, height: 16, hasAlpha: true, frameCount: 4, duration: 1, fps: { num: 4, den: 1 } });
    const sequential = [];
    for (let n = 0; n < colors.length; n++) {
      const frame = await store.frame(meta.id, n, 16);
      expect(frame).toMatchObject({ width: 16, height: 8 });
      for (const [i, component] of colors[n]!.entries()) expect(Math.abs(frame.rgba[i]! - component)).toBeLessThanOrEqual(3);
      sequential.push(frame);
    }
    await store.close();
    store = new UserVideoStore(dir, () => ffmpeg);
    for (const n of [3, 1, 0, 2]) expect(await store.frame(meta.id, n, 16)).toEqual(sequential[n]);
  });
  it('WebM 的 VP9 解码保留独立透明平面', async () => {
    const path = join(dir, 'alpha.webm');
    const rgba = Buffer.from(Array.from({ length: 16 * 16 }, () => [160, 32, 48, 96]).flat());
    const run = spawnSync(ffmpeg, ['-nostdin', '-v', 'error', '-f', 'rawvideo', '-pix_fmt', 'rgba', '-s', '16x16', '-r', '1', '-i', 'pipe:0',
      '-vf', 'scale=out_color_matrix=bt709:out_range=limited,format=yuva420p', '-c:v', 'libvpx-vp9', '-lossless', '1', '-auto-alt-ref', '0', path], { input: rgba, windowsHide: true });
    expect(run.status, run.stderr?.toString()).toBe(0);
    const result = await store.importFile(path);
    if (!('video' in result)) throw new Error(JSON.stringify(result));
    expect(result.video.hasAlpha).toBe(true);
    const frame = await store.frame(result.video.id, 0, 16);
    expect(Math.abs(frame.rgba[3]! - 96)).toBeLessThanOrEqual(1);
    expect(Math.abs(frame.rgba[0]! - 160)).toBeLessThanOrEqual(4);
  });
  it('损坏容器返回错误码并清理临时条目', async () => {
    const path = join(dir, 'bad.mp4');
    await writeFile(path, 'broken');
    expect(await store.importFile(path)).toEqual({ ok: false, error: 'invalid-video' });
    expect(await readdir(join(dir, 'videos'))).toEqual([]);
    expect(changed).not.toHaveBeenCalled();
  });
});
