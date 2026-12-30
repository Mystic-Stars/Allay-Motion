// T-EXP-RESUME：直接重建主进程缓存实例来模拟崩溃，不借用应用的真实用户目录。
import { randomUUID } from 'node:crypto';
import { copyFile, mkdir, mkdtemp, readFile, readdir, rm, statfs, symlink, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TemplateManifestSchema, type ResourcePayload } from '../../packages/template-sdk/src';
import { ResumeCache } from '../../apps/desktop/src/main/export/resume-cache';
import { ExportJob } from '../../apps/desktop/src/main/export/export-job';
import { UserVideoStore } from '../../apps/desktop/src/main/resources/videos';
import { encodeWav } from '../../apps/desktop/src/renderer/audio/wav';
import { ResumeSnapshot, exportFingerprint } from '../../apps/desktop/src/renderer/features/export/resume';
import type { ExportRequest } from '../../apps/desktop/src/renderer/features/export/exportRunner';
import { ExportStartSchema, MAX_EXPORT_FRAMES, type ExportStartRequest } from '../../apps/desktop/src/shared/export';
import type { ResumeResource, ResumeUpdate } from '../../apps/desktop/src/shared/export-resume';
import { IPC_ARGS } from '../../apps/desktop/src/shared/ipc-contract';

const req: ExportStartRequest = {
  width: 64, height: 64, fps: 30, preset: 'png-sequence', totalFrames: 4,
  cutFrame: 1, suggestedName: 'scene', resume: 'a'.repeat(64),
};
const resource: ResumeResource = { kind: 'texture', id: 'demo:logo', digest: '2'.repeat(64) };
const frame = (n: number) => Buffer.alloc(64 * 64 * 4, Buffer.from([1, 2, 3, n]));
let dir: string;
let root: string;
let cache: ResumeCache;
const verify = (items: ResumeResource[] = []): ResumeUpdate => ({ mode: 'verify', items });
const make = () => new ResumeCache(root, '1.0', 1024 ** 2, 0);

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'allay-resume-'));
  root = join(dir, 'render-cache');
  cache = make();
});
afterEach(async () => {
  vi.unstubAllGlobals();
  await rm(dir, { force: true, recursive: true, maxRetries: 3 });
});

async function start(items: ResumeResource[] = []) {
  expect(await cache.begin('first', req, dir)).toMatchObject({ available: 0, resources: [] });
  expect(await cache.update('first', verify(items))).toEqual({ available: 0 });
}

async function location() {
  const [entry] = await cache.list();
  expect(entry).toBeDefined();
  return join(root, entry!.id);
}

describe('T-EXP-RESUME 持久无损帧', () => {
  it('从未启用过时，查看导出设置不会创建续渲目录', async () => {
    expect(await cache.list()).toEqual([]);
    expect(await readdir(dir)).toEqual([]);
  });

  it.each(['png-sequence', 'prores4444'] as const)('T-EXP-5 写 WAV 时退出，不得在取消后重新启动编码器（%s）', async (preset) => {
    const job = new ExportJob({
      ...req, preset, audio: true, target: join(dir, 'movie'), tempDir: dir,
      ffmpeg: join(dir, 'missing-encoder'),
    });
    await job.start();
    const channel = new Float32Array(4800);
    const writing = job.writeAudio(encodeWav([channel, channel], 48_000));
    // 不让出事件循环，保证 writeFile 还没有回执。
    const [write, cancel] = await Promise.allSettled([writing, job.cancel()]);
    expect(cancel.status).toBe('fulfilled');
    expect(job.status).toBe('canceled');
    expect(write.status).toBe('fulfilled');
    expect(job.pid).toBeUndefined();
    expect(await readdir(dir)).toEqual([]);
  });

  it('多帧在途，进程消失后只重放连续且已核实的帧，导出成功清理', async () => {
    await start([resource]);
    expect(await Promise.all([1, 128, 255].map((n) => cache.write('first', frame(n))))).toEqual([undefined, undefined, undefined]);
    const path = await location();
    const temp = '.' + randomUUID() + '.tmp';
    await writeFile(join(path, temp), 'interrupted');
    cache = make(); // 故意不调用 end
    expect(await cache.begin('next', { ...req, suggestedName: 'renamed' }, dir)).toEqual({ available: 3, resources: [resource] });
    expect(await readdir(path)).not.toContain(temp);
    expect(await cache.read('next', 0)).toBeNull();
    expect(await cache.update('next', verify([resource]))).toEqual({ available: 3 });
    expect(await cache.read('next', 1)).toBeNull();
    expect(await cache.read('next', 0)).toEqual(frame(1));
    expect(await cache.read('next', 1)).toEqual(frame(128));
    expect(await cache.read('next', 2)).toEqual(frame(255));
    expect(await cache.read('next', 3)).toBeNull();
    await cache.write('next', frame(7));
    await cache.end('next', true);
    expect(await readdir(root)).toEqual([]);
  });

  it('T-EXP-QSV 回放只读当前任务已全部写入的帧，仍逐帧复核摘要，不改动续渲位置', async () => {
    await start();
    await cache.write('first', frame(1));
    expect(await cache.readCompleted('first', 0)).toBeNull();
    for (let i = 2; i <= req.totalFrames; i++) await cache.write('first', frame(i));
    expect(await cache.readCompleted('other', 0)).toBeNull();
    expect(await cache.readCompleted('first', -1)).toBeNull();
    expect(await cache.readCompleted('first', req.totalFrames)).toBeNull();
    expect(await cache.readCompleted('first', 0)).toEqual(frame(1));
    expect(await cache.readCompleted('first', 3)).toEqual(frame(4));
    expect(await cache.readCompleted('first', 0)).toEqual(frame(1));
    const folder = await location();
    await copyFile(join(folder, '00001.rgba'), join(folder, '00002.rgba'));
    expect(await cache.readCompleted('first', 2)).toBeNull();
    await cache.end('first', false);
    expect(await cache.readCompleted('first', 0)).toBeNull();
  });

  it('已缓存的是中段才装载的素材，内容改变后从零重画，不拼接旧尾帧', async () => {
    await start();
    await cache.write('first', frame(1));
    await cache.update('first', { mode: 'append', items: [resource] });
    await cache.write('first', frame(2));
    await cache.end('first', false);
    expect(await cache.begin('next', req, dir)).toMatchObject({ available: 2, resources: [resource] });
    expect(await cache.update('next', verify([{ ...resource, digest: '3'.repeat(64) }]))).toEqual({ available: 0 });
    expect(await cache.read('next', 0)).toBeNull();
    await cache.write('next', frame(8));
    await cache.end('next', false);
    expect(await make().list()).toMatchObject([{ frames: 1, active: false }]);
  });

  it('同尺寸的帧被换位，摘要不符就从该帧重画', async () => {
    await start();
    await cache.write('first', frame(11));
    await cache.write('first', frame(22));
    await cache.end('first', false);
    const path = await location();
    await copyFile(join(path, '00000.rgba'), join(path, '00001.rgba'));
    await cache.begin('retry', req, dir);
    expect(await cache.update('retry', verify())).toEqual({ available: 2 });
    expect(await cache.read('retry', 0)).toEqual(frame(11));
    expect(await cache.read('retry', 1)).toBeNull();
    await cache.write('retry', frame(33));
    await cache.end('retry', false);
    await cache.begin('again', req, dir);
    await cache.update('again', verify());
    expect(await cache.read('again', 0)).toEqual(frame(11));
    expect(await cache.read('again', 1)).toEqual(frame(33));
  });

  it('重启时只找回较早的清单，不能用它核验后续才出现的资源', async () => {
    await start([resource]);
    await cache.write('first', frame(1));
    const manifest = join(await location(), 'manifest.json');
    const earlier = await readFile(manifest);
    await cache.update('first', { mode: 'append', items: [{ ...resource, id: 'demo:late' }] });
    await cache.write('first', frame(2));
    await writeFile(manifest, earlier);
    cache = make();
    await cache.begin('next', req, dir);
    await cache.update('next', verify([resource]));
    expect(await cache.read('next', 0)).toEqual(frame(1));
    expect(await cache.read('next', 1)).toBeNull();
  });

  it('并行读取时完成顺序改变，前后两批资源各自绑定的帧仍可重放', async () => {
    const other = { ...resource, id: 'demo:late' };
    await start([resource]);
    await cache.write('first', frame(1));
    await cache.update('first', { mode: 'append', items: [other] });
    await cache.write('first', frame(2));
    await cache.end('first', false);
    await cache.begin('next', req, dir);
    await cache.update('next', verify([other, resource]));
    expect(await cache.read('next', 0)).toEqual(frame(1));
    expect(await cache.read('next', 1)).toEqual(frame(2));
  });

  it('清单损坏自动丢弃，不把它的帧归入新的清单', async () => {
    await start();
    await cache.write('first', frame(22));
    await cache.end('first', false);
    await writeFile(join(await location(), 'manifest.json'), '{');
    expect(await cache.begin('retry', req, dir)).toEqual({ available: 0, resources: [] });
    expect(await readdir(root)).toEqual([]);
  });

  it('尺寸、预设、版本和快照切换都不会命中', async () => {
    await start();
    await cache.write('first', frame(1));
    await cache.end('first', false);
    for (const patch of [{ width: 128 }, { fps: 60 as const }, { preset: 'prores4444' as const }, { resume: '0'.repeat(64) }]) {
      expect(await cache.begin('other', { ...req, ...patch }, dir)).toEqual({ available: 0, resources: [] });
      await cache.end('other', false);
    }
    expect(await new ResumeCache(root, '1.1').begin('upgrade', req, dir)).toEqual({ available: 0, resources: [] });
    expect(await cache.list()).toHaveLength(1);
  });

  it('取消与排队写同时到达，待所有已提交的帧落盘后释放占用，支持删除', async () => {
    await start();
    expect(await cache.begin('other', req, dir)).toMatchObject({ reason: 'busy' });
    await cache.write('first', frame(1));
    const [entry] = await cache.list();
    expect(entry?.active).toBe(true);
    expect(await cache.discard(entry!.id)).toBe(false);
    await Promise.all([cache.write('first', frame(2)), cache.write('first', frame(3)), cache.end('first', false)]);
    expect(await cache.list()).toMatchObject([{ active: false, frames: 3 }]);
    expect(await cache.discard(entry!.id)).toBe(true);
    expect(await cache.list()).toEqual([]);
  });

  it('空间预算包括清单和已有记录，触顶后仍可恢复已写入帧', async () => {
    const limit = Math.max(4096, (await statfs(dir)).bsize) * 2;
    cache = new ResumeCache(root, '1.0', limit, 0);
    await start();
    expect(await cache.write('first', frame(3))).toBeUndefined();
    expect(await cache.write('first', frame(4))).toBe('disk');
    await cache.end('first', false);
    expect(await cache.list()).toMatchObject([{ frames: 1, bytes: limit }]);
    await cache.begin('retry', req, dir);
    expect(await cache.update('retry', verify())).toMatchObject({ available: 1 });
    expect(await cache.read('retry', 0)).toEqual(frame(3));
  });

  it('可用空间低于预留门槛时禁写缓存', async () => {
    cache = new ResumeCache(root, '1.0', 8192, Number.MAX_SAFE_INTEGER);
    await cache.begin('first', req, dir);
    expect(await cache.update('first', verify())).toEqual({ available: 0, reason: 'disk' });
    expect(await cache.write('first', frame(1))).toBe('disk');
    await cache.end('first', false);
    expect(await cache.list()).toEqual([]);
  });

  it('过期记录清理，拒绝离开缓存目录和跟随目录链接', async () => {
    await start();
    await cache.write('first', frame(3));
    await cache.end('first', false);
    const old = new Date(Date.now() - 8 * 86_400_000);
    await utimes(join(await location(), '00000.rgba'), old, old);
    expect(await cache.list()).toEqual([]);
    const outside = join(dir, 'safe');
    await mkdir(outside);
    await writeFile(join(outside, 'manifest.json'), 'keep');
    const key = 'b'.repeat(64);
    await symlink(outside, join(root, key), process.platform === 'win32' ? 'junction' : 'dir');
    expect(await cache.discard(key)).toBe(false);
    expect(await cache.discard('../safe')).toBe(false);
    expect(await cache.list()).toEqual([]);
    expect(await readFile(join(outside, 'manifest.json'), 'utf8')).toBe('keep');
  });
});

const manifest = TemplateManifestSchema.parse({
  formatVersion: 1, id: 'demo.template', name: 'fixture', version: '1.0.0', category: 'transition',
  params: [{ key: 'picture', label: 'picture', type: 'texture', default: '', allowFile: true }],
});
const request = (image?: string): ExportRequest => ({
  template: {
    ref: { id: 'demo.template', version: '1.0.0' },
    code: 'demo', assets: null, hidden: [],
    manifest, params: manifest.params!,
  },
  output: { width: 64, height: 64, fps: 30 }, params: image ? { picture: image } : {},
  quality: 'standard', preset: req.preset, key: '#00FF00', render: 'realtime', suggestedName: 'scene', shutterAngle: 180,
  range: { first: 5, last: 8 }, resume: true,
});

describe('T-EXP-RESUME 画面快照与素材', () => {
  function api(stamp = 'pack') {
    const updateResume = vi.fn((id: string, update: ResumeUpdate) => cache.update(id, update));
    vi.stubGlobal('window', { allay: { resources: { stamp: async () => stamp }, export: { updateResume } } });
    return updateResume;
  }

  it('输出文件名不影响指纹。画面参数、选区起点、画质、代码和资源栈参与指纹', async () => {
    api();
    const input = request();
    const digest = await exportFingerprint(input, 4);
    expect(digest).toMatch(/^[a-f0-9]{64}$/);
    expect(await exportFingerprint({ ...input, suggestedName: 'retry' }, 4)).toBe(digest);
    for (const patch of [
      { range: { first: 6, last: 9 } }, { quality: 'ultra' as const }, { params: { x: 4 } }, { shutterAngle: 90 },
      { template: { ...input.template, code: 'updated' } }, { render: 'high' as const }, { pass: { kind: 'normal' as const, scene: 'scene' } },
    ]) expect(await exportFingerprint({ ...input, ...patch }, 4)).not.toBe(digest);
    api('changed');
    expect(await exportFingerprint(input, 4)).not.toBe(digest);
  });

  it('重开后图片授权编号变化，验证相同像素才命中。清单不含授权编号或工程代码', async () => {
    const calls = api();
    const source = 'file:' + randomUUID();
    const reopened = 'file:' + randomUUID();
    const one = request(source);
    const two = request(reopened);
    expect(await exportFingerprint(one, 4)).toBe(await exportFingerprint(two, 4));
    const resolve = (n: number) => vi.fn(async (): Promise<ResourcePayload> => ({ kind: 'rgba', width: 1, height: 1, data: new Uint8Array([1, 2, n, 255]) }));
    const begin = async (jobId: string) => ({ jobId, resume: await cache.begin(jobId, req, dir), target: 'output', encoder: null });
    const first = new ResumeSnapshot(resolve(42), one);
    expect(await first.verify(await begin('first'))).toBe(0);
    await first.resolveResource('texture', source);
    await first.commit('first');
    await first.commit('first');
    expect(calls).toHaveBeenCalledTimes(2);
    await cache.write('first', frame(2));
    await cache.end('first', false);
    const meta = await readFile(join(await location(), 'manifest.json'), 'utf8');
    expect(meta).not.toContain(source);
    expect(meta).not.toContain('demo');
    expect(meta).toContain('file:slot-0');
    expect(await cache.list()).toMatchObject([{ settings: { quality: 'standard', range: { first: 5, last: 8 } } }]);
    const resolver = resolve(42);
    expect(await new ResumeSnapshot(resolver, two).verify(await begin('retry'))).toBe(1);
    expect(resolver).toHaveBeenCalledWith('texture', reopened);
    await cache.end('retry', false);
    expect(await new ResumeSnapshot(resolve(43), two).verify(await begin('changed'))).toBe(0);
    expect(await cache.read('changed', 0)).toBeNull();
  });

  it('同版本子模板更换正文或包内贴图，不能继续使用旧画面', async () => {
    api();
    const input = request();
    const child = { manifest, code: 'first', hidden: [] };
    expect(await exportFingerprint(input, 4, [child])).not.toBe(await exportFingerprint(input, 4, [{ ...child, code: 'second' }]));
    const id = 'layer-asset:demo.template@1.0.0:logo.png';
    const image = (value: number): ResourcePayload => ({ kind: 'rgba', width: 1, height: 1, data: new Uint8Array([value, 0, 0, 255]) });
    const normal = vi.fn(async () => null);
    const job = async (jobId: string) => ({ jobId, resume: await cache.begin(jobId, req, dir), target: 'output', encoder: null });
    const initial = new ResumeSnapshot(normal, input);
    initial.loadedLayers([child], async () => image(1));
    await initial.layerImage(id, image(1));
    await initial.verify(await job('first'));
    await cache.write('first', frame(1));
    await cache.end('first', false);
    const next = new ResumeSnapshot(normal, input);
    const read = vi.fn(async () => image(2));
    next.loadedLayers([child], read);
    expect(await next.verify(await job('retry'))).toBe(0);
    expect(read).toHaveBeenCalledWith(id);
    expect(normal).not.toHaveBeenCalled();
    expect(await cache.read('retry', 0)).toBeNull();
  });

  it('视频编号、尺寸和字节数都一样，但本地库文件被替换时旧帧失效', async () => {
    const id = '4'.repeat(64);
    const videoDir = join(dir, 'videos', id);
    await mkdir(videoDir, { recursive: true });
    const source = join(videoDir, 'source');
    await writeFile(source, 'aaaa');
    await writeFile(join(videoDir, 'meta.json'), JSON.stringify({
      formatVersion: 1, bytes: 4, demuxer: 'mov', decoder: null, matrix: 'bt709', range: 'full', premultiplied: false,
      video: { id, name: 'clip', importedAt: new Date().toISOString(), width: 4, height: 2, fps: { num: 24, den: 1 }, frameCount: 24, duration: 1, hasAlpha: true },
    }));
    const videos = new UserVideoStore(dir);
    const check = verify([{ kind: 'video', id, digest: resource.digest }]);
    const stamp = (name: string) => videos.resumeStamp(name);
    try {
      await cache.begin('first', req, dir);
      expect(await cache.update('first', check, stamp)).toEqual({ available: 0 });
      await cache.write('first', frame(4));
      await cache.end('first', false);
      await cache.begin('unchanged', req, dir);
      expect(await cache.update('unchanged', check, stamp)).toEqual({ available: 1 });
      await cache.end('unchanged', false);
      await writeFile(source, 'bbbb');
      const changed = new Date(Date.now() - 60_000);
      await utimes(source, changed, changed);
      await cache.begin('modified', req, dir);
      expect(await cache.update('modified', check, stamp)).toEqual({ available: 0 });
      expect(await cache.read('modified', 0)).toBeNull();
      expect(await videos.resumeStamp('../source')).toBeNull();
    } finally {
      await videos.close();
    }
  });

  it('找不到懒加载的模型时不跳过警告，也不提交这一帧', async () => {
    api();
    const snapshot = new ResumeSnapshot(async () => null, request());
    const jobId = 'retry';
    const resume = await cache.begin(jobId, req, dir);
    await snapshot.verify({ jobId, resume, target: 'output', encoder: null });
    await cache.write(jobId, frame(1));
    await snapshot.resolveResource('model', 'missing');
    await snapshot.commit(jobId);
    expect(await cache.write(jobId, frame(2))).toBe('unavailable');
    await cache.end(jobId, false);
    expect(await cache.list()).toMatchObject([{ frames: 1 }]);
  });

  it('结构超过预算的警告留给完成页，产生该警告的帧不复用', async () => {
    api();
    const snapshot = new ResumeSnapshot(async () => ({ kind: 'structure', data: {}, baked: [], warnings: [] }), request());
    const jobId = 'retry';
    const resume = await cache.begin(jobId, req, dir);
    await snapshot.verify({ jobId, resume, target: 'output', encoder: null });
    await snapshot.resolveResource('structure', 'demo:house');
    const warning = 'structure demo:house exceeds triangles limit 1000 on layer house';
    await snapshot.commit(jobId, async () => [warning]);
    expect(snapshot.warnings).toEqual([warning]);
    expect(await cache.write(jobId, frame(2))).toBe('unavailable');
  });

  it('T-ARC-6 不允许传实际路径、越界的帧号、授权引用或越出白名单的回填选项', () => {
    const job = randomUUID();
    expect(ExportStartSchema.safeParse(req).success).toBe(true);
    expect(ExportStartSchema.safeParse({ ...req, resume: 'cache/id' }).success).toBe(false);
    expect(IPC_ARGS['export:discardResume'].safeParse(['../safe']).success).toBe(false);
    expect(IPC_ARGS['export:listResumes'].safeParse(['dir']).success).toBe(false);
    for (const i of [-1, MAX_EXPORT_FRAMES, 0.5]) expect(IPC_ARGS['export:replayFrame'].safeParse([job, i]).success).toBe(false);
    for (const id of ['../safe', 'file:' + randomUUID(), 'C:/safe']) {
      expect(IPC_ARGS['export:updateResume'].safeParse([job, verify([{ ...resource, id }])]).success).toBe(false);
    }
    expect(IPC_ARGS['export:updateResume'].safeParse([job, { ...verify(), settings: { path: '/outside' } }]).success).toBe(false);
    expect(IPC_ARGS['export:updateResume'].safeParse([job, verify([resource])]).success).toBe(true);
  });
});
