import { createHash } from 'node:crypto';
import { EventEmitter } from 'node:events';
import { mkdtemp, readdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { encodePng } from '../../scripts/mascot-bake/png';
import { FileGrants } from '../../apps/desktop/src/main/file-grants';
import { createLogger } from '../../apps/desktop/src/main/logger';
import { ProjectService } from '../../apps/desktop/src/main/project/service';
import { UserSkinStore } from '../../apps/desktop/src/main/resources/skins';
import { openVanillaLayer } from '../../apps/desktop/src/main/resources/vanilla';
import { broadcastSkinChanges } from '../../apps/desktop/src/main/structure-events';
import { subscribeTo } from '../../apps/desktop/src/preload/subscribe';
import { newAnimationDoc } from '../../apps/desktop/src/shared/animation/schema';
import { IPC_ARGS } from '../../apps/desktop/src/shared/ipc-contract';
import { ProjectDataSchema } from '../../apps/desktop/src/shared/project';
import { MAX_SKIN_BYTES, SkinChangedIdsSchema } from '../../apps/desktop/src/shared/skins';
import { writeZip } from './helpers/resource-fixtures';

vi.mock(import('node:fs/promises'), async (importOriginal) => {
  const fs = await importOriginal();
  return { ...fs, rename: vi.fn(fs.rename) };
});

let dir: string;
const png = (height = 64, width = 64) => encodePng({ width, height, data: new Uint8Array(width * height * 4).fill(173) });
beforeEach(async () => { dir = await mkdtemp(join(process.cwd(), '.k1-')); });
afterEach(async () => { await rm(dir, { recursive: true, force: true }); });

it('T-K1-1 解码两种尺寸；错误格式、截断、损坏像素和超限各有错误码', async () => {
  const skins = new UserSkinStore(dir);
  const path = join(dir, 'sample.png');
  for (const height of [32, 64]) {
    await writeFile(path, png(height));
    expect(await skins.importFile(path)).toMatchObject({ ok: true, skin: { width: 64, height } });
  }
  const badPixels = png();
  // 保留完整 IHDR 和 IEND，删除全部 IDAT，只有真正解码像素才能发现。
  const noPixels = Buffer.concat([badPixels.subarray(0, 33), badPixels.subarray(-12)]);
  for (const [bytes, error] of [[png(64, 32), 'bad-dimensions'], [Buffer.from('not png'), 'not-png'], [png().subarray(0, -4), 'invalid-png'],
    [noPixels, 'invalid-png'], [Buffer.alloc(MAX_SKIN_BYTES + 1), 'too-large']] as const) {
    await writeFile(path, bytes);
    expect(await skins.importFile(path)).toEqual({ ok: false, error });
  }
  expect(await skins.importFile(join(dir, 'absent'))).toEqual({ ok: false, error: 'unreadable' });
  expect(await skins.list()).toHaveLength(2);
});

it('T-K1-2 哈希去重、元数据持久化和并发变更；空操作不广播', async () => {
  const changed = vi.fn();
  const store = new UserSkinStore(dir, changed);
  const bytes = png(32);
  const id = createHash('sha256').update(bytes).digest('hex');
  const files = ['first.png', 'second.png'].map((name) => join(dir, name));
  await Promise.all(files.map((path) => writeFile(path, bytes)));
  const imports = await Promise.all(files.map((path) => store.importFile(path)));
  expect(imports[0]).toEqual(imports[1]);
  const [info] = await store.list();
  expect(info).toMatchObject({ id, name: 'first.png', width: 64, height: 32 });
  expect(Number.isFinite(Date.parse(info!.importedAt))).toBe(true);
  const updated = await store.rename(id, '  蓝色  ');
  expect(updated).toEqual({ ...info, name: '蓝色' });
  expect(await store.importFile(files[1]!)).toEqual({ ok: true, skin: updated });
  const reopened = new UserSkinStore(dir);
  expect(await reopened.list()).toEqual([updated]);
  expect(await reopened.read(id)).toEqual(new Uint8Array(bytes));
  expect(await store.remove(id)).toBe(true);
  expect(await store.remove(id)).toBe(false);
  expect(await store.rename(id, '已删除')).toBeNull();
  expect(await reopened.read(id)).toBeNull();
  expect(await reopened.list()).toEqual([]);
  expect(changed.mock.calls).toEqual([[[id]], [[id]], [[id]]]);
});

it('T-K1-3 原子发布：最终改名失败时 PNG 和元数据都不可见，可重试', async () => {
  const changed = vi.fn();
  const store = new UserSkinStore(dir, changed);
  const bytes = png();
  const id = createHash('sha256').update(bytes).digest('hex');
  const src = join(dir, 'sample.png');
  await writeFile(src, bytes);
  const observed = vi.fn();
  // 同一个库的读取会等改名结束；换一个实例，看改名途中磁盘上是什么样
  const beside = new UserSkinStore(dir);
  vi.mocked(rename).mockImplementationOnce(async (from, to) => {
    observed(to, (await readdir(String(from))).sort(), await beside.list(), await beside.read(id));
    throw new Error('模拟提交失败');
  });
  expect(await store.importFile(src)).toEqual({ ok: false, error: 'write-failed' });
  expect(observed).toHaveBeenCalledWith(join(dir, 'skins', id), ['meta.json', 'skin.png'], [], null);
  expect(await readdir(join(dir, 'skins'))).toEqual([]);
  expect(changed).not.toHaveBeenCalled();
  expect(await store.importFile(src)).toMatchObject({ ok: true, skin: { id } });
  vi.mocked(rename).mockRejectedValueOnce(new Error('模拟元数据替换失败'));
  await expect(store.rename(id, '新名')).rejects.toThrow();
  expect(await store.list()).toMatchObject([{ id, name: 'sample.png' }]);
  expect(changed).toHaveBeenCalledTimes(1);
});

it('T-K1-4 工程与动画默认值原样往返，换机报告缺失；重新导入和老工程迁移', async () => {
  const skins = new UserSkinStore(dir);
  const bytes = png();
  const id = createHash('sha256').update(bytes).digest('hex');
  const ref = { source: 'user', model: 'slim', id } as const;
  const original = join(dir, 'actor.png');
  await writeFile(original, bytes);
  await skins.importFile(original);
  const animation = newAnimationDoc('测试');
  animation.params.push({ type: 'skin', key: 'actor', label: '角色', default: ref });
  const data = ProjectDataSchema.parse({ name: '场景', template: { id: 'test.actor', version: '1.0.0' }, params: { actor: ref, other: { source: 'default', model: 'wide' } },
    output: { width: 640, height: 360, fps: 30 }, export: { preset: 'prores4444', quality: 'standard', shutterAngle: 180 }, preview: { background: 'checker' }, resourceHint: [], animation });
  expect(ProjectDataSchema.safeParse({ ...data, params: { actor: { ...ref, id: '../skin.png' } } }).success).toBe(false);
  const projects = new ProjectService({ userDataDir: dir, grants: new FileGrants(), appVersion: '1.0.0', log: createLogger(null, false), skins });
  const file = join(dir, 'scene.allay');
  expect(await projects.saveTo(file, data)).toMatchObject({ ok: true });
  expect(await projects.openPath(file)).toMatchObject({ ok: true, data: { params: data.params, animation }, missingSkins: [] });
  const disk = JSON.parse(await readFile(file, 'utf8')) as Record<string, unknown>;
  expect(disk.files).toEqual({});
  await skins.remove(id);
  expect(await projects.openPath(file)).toMatchObject({ ok: true, data: { params: data.params }, missingSkins: [{ key: 'actor', id }] });
  await writeFile(file, JSON.stringify({ ...disk, params: {}, animation: { ...animation, formatVersion: 1 } }));
  expect(await projects.openPath(file)).toMatchObject({ ok: true, data: { animation }, missingSkins: [{ key: 'actor', id }] });
  await skins.importFile(original);
  expect(await projects.openPath(file)).toMatchObject({ ok: true, missingSkins: [] });
  await writeFile(file, JSON.stringify({ ...disk, params: { actor: { ...ref, id: 'broken' }, label: '保留' } }));
  const repaired = await projects.openPath(file);
  if (repaired.canceled || !repaired.ok) throw new Error('工程无法打开');
  expect(repaired.data.params).toEqual({ label: '保留' });
});

it('T-K1-5 皮肤 IPC 只接受规定的参数、模型、哈希和显示名', () => {
  const id = 'f'.repeat(64);
  expect(IPC_ARGS['skins:import'].safeParse(['some.png']).success).toBe(false);
  expect(IPC_ARGS['skins:list'].safeParse([]).success).toBe(true);
  for (const method of ['skins:read', 'skins:remove'] as const) {
    expect(IPC_ARGS[method].safeParse([id]).success).toBe(true);
    expect(IPC_ARGS[method].safeParse(['../some.png']).success).toBe(false);
  }
  for (const name of [' ', 'x'.repeat(201)]) expect(IPC_ARGS['skins:rename'].safeParse([id, name]).success).toBe(false);
  expect(IPC_ARGS['skins:readDefault'].safeParse(['../slim']).success).toBe(false);
  expect(SkinChangedIdsSchema.safeParse([id, id]).success).toBe(false);
  const send = vi.fn();
  const live = { isDestroyed: () => false, webContents: { send, isDestroyed: () => false } };
  broadcastSkinChanges([id], [live, { ...live, isDestroyed: () => true }, live]);
  expect(send.mock.calls).toEqual([['skins:changed', [id]], ['skins:changed', [id]]]);
  const events = new EventEmitter();
  const callback = vi.fn();
  const off = subscribeTo<[string]>(events, 'skins:changed')(callback);
  events.emit('skins:changed', {}, [id]);
  expect(callback.mock.calls).toEqual([[[id]]]);
  off();
  expect(events.listenerCount('skins:changed')).toBe(0);
});

it('T-K1-6 从虚构 jar 读取宽臂和细臂皮肤，兼容旧路径', async () => {
  const jarPath = join(dir, 'fixture.jar');
  const wide = png(64), slim = png(32);
  writeZip(jarPath, [{ name: 'assets/minecraft/textures/entity/player/wide/steve.png', data: wide },
    { name: 'assets/minecraft/textures/entity/alex.png', data: slim }]);
  const layer = await openVanillaLayer({ gameDir: dir, versionId: 'fixture', releaseTime: '', jarPath, objectsDir: dir, assetIndexPath: null });
  try {
    expect(await layer.readDefaultSkin('wide')).toEqual(new Uint8Array(wide));
    expect(await layer.readDefaultSkin('slim')).toEqual(new Uint8Array(slim));
  } finally {
    layer.close();
  }
});
