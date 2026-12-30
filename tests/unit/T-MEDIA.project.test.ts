// 工程媒体往返、缺图和重连；所有二进制输入在测试目录现做，不依赖用户自己的素材。
import { createHash } from 'node:crypto';
import { link, mkdir, mkdtemp, readFile, realpath, rename, rm, symlink, unlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { encodePng } from '../../scripts/mascot-bake/png';
import { FileGrants } from '../../apps/desktop/src/main/file-grants';
import { createLogger } from '../../apps/desktop/src/main/logger';
import { ordinaryImage } from '../../apps/desktop/src/main/project/image-links';
import { relinkMediaFolder } from '../../apps/desktop/src/main/project/media-folder';
import { ProjectService } from '../../apps/desktop/src/main/project/service';
import { UserModelStore } from '../../apps/desktop/src/main/resources/models';
import { UserSkinStore } from '../../apps/desktop/src/main/resources/skins';
import { UserStructureStore } from '../../apps/desktop/src/main/resources/structures';
import { UserTextureStore } from '../../apps/desktop/src/main/resources/user-textures';
import { UserVideoStore } from '../../apps/desktop/src/main/resources/videos';
import { UserFontStore } from '../../apps/desktop/src/main/resources/fonts';
import { AnimationDocSchema, newAnimationDoc } from '../../apps/desktop/src/shared/animation/schema';
import { IPC_ARGS } from '../../apps/desktop/src/shared/ipc-contract';
import { ProjectDataSchema, ProjectFileSchema, type ProjectData } from '../../apps/desktop/src/shared/project';
import { animationImageSlots, collectProjectMedia, remapProjectMedia, withOfflineImages } from '../../apps/desktop/src/shared/project-media';
import { robotModel } from './helpers/bbmodel-fixtures';

let root: string;
beforeEach(async () => { root = await mkdtemp(join(tmpdir(), 'allay-media-')); });
afterEach(async () => { await rm(root, { recursive: true, force: true }); });

const png = (fill = 185) => encodePng({ width: 64, height: 64, data: new Uint8Array(64 * 64 * 4).fill(fill) });
const hash = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');
const make = (name = 'profile') => {
  const dir = join(root, name);
  const grants = new FileGrants();
  const models = new UserModelStore(dir);
  const skins = new UserSkinStore(dir);
  const videos = new UserVideoStore(dir);
  const projects = new ProjectService({ userDataDir: dir, grants, appVersion: '1.0.0', log: createLogger(null, false), models, skins, videos });
  return {
    projects, models, skins, videos, grants,
    structures: { store: new UserStructureStore(dir) }, textures: new UserTextureStore(dir), fonts: new UserFontStore(dir),
    resources: { importSounds: async () => ({ ok: true as const, ids: [], skipped: 0 }) },
  };
};
const project = (patch: Partial<ProjectData> = {}): ProjectData => ProjectDataSchema.parse({
  name: 'demo', template: { id: 'test.project', version: '1.0.0' }, params: {},
  output: { width: 512, height: 288, fps: 30 }, export: { preset: 'prores4444', quality: 'standard', shutterAngle: 180 },
  preview: { background: 'checker' }, resourceHint: [], ...patch,
});
const open = async (svc: ProjectService, file: string) => {
  const result = await svc.openPath(file);
  if (result.canceled || !result.ok) throw new Error('工程打不开');
  return result;
};
const disk = async (file: string) => ProjectFileSchema.parse(JSON.parse(await readFile(file, 'utf8')));
const item = (id: string, type: string, fields: object) => ({ id, name: id, type, props: {}, ...fields });
const doc = (layers: unknown[], extra: object = {}) => AnimationDocSchema.parse({ ...newAnimationDoc('场景'), layers, ...extra });

describe('T-MEDIA 工程中的外部素材', () => {
  it('T-MEDIA-1 离线图片、披风与嵌套模板参数保留路径；改字后覆盖再接回仍可用', async () => {
    const a = make();
    const logo = join(root, 'logo.png');
    const missing = join(root, 'detached.png');
    await writeFile(logo, png());
    const ref = 'file:' + a.grants.grant(logo);
    const nested = item('title', 'template', { template: { id: 'test.intro', version: '1.0.0' }, params: { logo: ref, subtitle: 'asset:layer-image-a.png' }, paramTypes: { logo: 'texture', subtitle: 'text' } });
    const animation = doc([item('pic', 'image', { image: ref }), item('actor', 'player', { cape: { texture: ref } }), nested]);
    const file = join(root, 'scene.allay');
    await a.projects.saveTo(file, project({ animation, params: { logo: ref } }));
    expect((await disk(file)).animationFiles).toEqual({ pic: logo, actor: logo, 'title:logo': logo });
    await rename(logo, missing);
    const b = make();
    const offline = await open(b.projects, file);
    expect(offline.missingFiles).toEqual(['logo', 'pic', 'actor', 'title · logo']);
    expect(offline.unapprovedFiles).toBeUndefined();
    const data = withOfflineImages(offline.data);
    const refs = collectProjectMedia(data).filter((m) => m.kind === 'image');
    expect(refs).toHaveLength(1);
    expect(refs[0]!.uses).toHaveLength(4);
    expect(b.grants.resolve(refs[0]!.id.slice(5))).toBeNull();
    expect(JSON.stringify(offline)).not.toContain('logo.png');
    data.name = '只改了标题';
    expect(await b.projects.saveTo(file, data)).toMatchObject({ ok: true });
    expect((await disk(file)).files).toEqual({ logo });
    await rename(missing, logo);
    const c = make();
    const reopened = await open(c.projects, file);
    expect(reopened.missingFiles).toEqual([]);
    expect(reopened.data.name).toBe(data.name);
    expect(reopened.data.animation!.layers[2]).toMatchObject({ params: { subtitle: 'asset:layer-image-a.png' } });
    for (const slot of animationImageSlots(reopened.data.animation!)) expect(c.grants.resolve(slot.get().slice(5))).toBe(logo);
  });

  it('T-MEDIA-2 外来工程、篡改路径和伪造会话编号不能得到读取权，另存也不会补签', async () => {
    const a = make();
    const original = join(root, 'logo.png');
    const other = join(root, 'private.png');
    await writeFile(original, png());
    await writeFile(other, png(24));
    const ref = 'file:' + a.grants.grant(original);
    const file = join(root, 'original.allay');
    await a.projects.saveTo(file, project({ params: { logo: ref } }));
    const foreign = make('another-profile');
    const opened = await open(foreign.projects, file);
    expect(opened.unapprovedFiles).toBe(1);
    expect(foreign.grants.resolve(String(withOfflineImages(opened.data).params.logo).slice(5))).toBeNull();
    const raw = await disk(file);
    const forged = join(root, 'forged.allay');
    await writeFile(forged, JSON.stringify({ ...raw, files: { logo: other }, params: { logo: ref, alias: ref }, animation: doc([item('pic', 'image', { image: ref })]) }));
    const result = await open(a.projects, forged);
    expect(result.unapprovedFiles).toBe(1);
    expect(result.data.params).toEqual({});
    expect(result.data.animation!.layers[0]).toMatchObject({ image: '' });
    const token = String(withOfflineImages(result.data).params.logo);
    expect(token).not.toBe(ref);
    expect(a.grants.resolve(token.slice(5))).toBeNull();
    expect(await a.projects.images.inspect([token])).toMatchObject([{ status: 'missing', name: 'private.png', needsPermission: true }]);
    await a.projects.saveTo(forged, result.data);
    expect((await disk(forged)).files).toEqual({ logo: other });
    expect((await open(make().projects, forged)).unapprovedFiles).toBe(1);
    expect(IPC_ARGS['project:inspectImages'].safeParse([[other]]).success).toBe(false);
    expect(IPC_ARGS['project:relinkFolder'].safeParse([[{ kind: 'image', id: token, path: other }]]).success).toBe(false);
    expect(IPC_ARGS['project:relinkFolder'].safeParse([[{ kind: 'image', id: token }]]).success).toBe(true);
    expect(ProjectDataSchema.safeParse({ ...result.data, files: { logo: original } }).success).toBe(false);
  });

  it('T-MEDIA-3 选目录后按摘要找改名图片和皮肤，无摘要时只接受唯一同名图片，跳过硬链接', async () => {
    const a = make();
    const folder = join(root, 'chosen');
    const inner = join(folder, 'subfolder');
    await mkdir(inner, { recursive: true });
    const picture = png();
    const digest = hash(picture);
    await writeFile(join(inner, 'renamed.png'), picture);
    await writeFile(join(folder, 'logo.png'), png(155));
    await writeFile(join(inner, 'logo.png'), png(108));
    await writeFile(join(root, 'outside.png'), png(82));
    await link(join(root, 'outside.png'), join(folder, 'outside.png'));
    const token = async (name: string, key?: string) => 'file:' + (await a.projects.images.restore(name, { hash: key })).ref;
    const first = await token('logo.png', digest);
    const ambiguous = await token('logo.png');
    const one = await token('renamed.png');
    const hard = await token('outside.png');
    const r = await relinkMediaFolder(a, folder, [
      { kind: 'image', id: first }, { kind: 'skin', id: digest }, { kind: 'image', id: ambiguous }, { kind: 'image', id: one }, { kind: 'image', id: hard },
    ]);
    if (r.canceled) throw new Error('未选择目录');
    expect(r.limited).toBe(false);
    expect(r.replacements.map((v) => v.id)).toEqual([first, digest, one]);
    // 目录批量匹配从所选目录的真实路径开始，授权必须是该目录下的确切文件。
    expect(a.grants.resolve(r.replacements[0]!.nextId.slice(5))).toBe(join(await realpath(folder), 'subfolder', 'renamed.png'));
    expect(await a.skins.list()).toMatchObject([{ id: digest }]);
  });

  it('T-MEDIA-3 本地长短路径均可读，貌似短名的目录被换成联接后不能沿用旧授权', async () => {
    const a = make();
    const album = join(root, 'PHOTOS~1');
    // 名字避开 PHOTOS 前缀，防止系统刚好把 PHOTOS~1 自动分配给移动后的目录。
    const moved = join(root, 'backup-album');
    await mkdir(album);
    const raw = join(album, 'frame.png');
    await writeFile(raw, png());
    expect(await ordinaryImage(raw)).toBe(true);
    expect(await ordinaryImage(await realpath(raw))).toBe(true);
    const link = await a.projects.images.persist(a.grants.grant(raw));
    expect(link?.stamp.hash).toBeDefined();
    expect(link?.stamp.proof).toBeDefined();
    await rename(album, moved);
    await symlink(await realpath(moved), album, process.platform === 'win32' ? 'junction' : 'dir');
    try {
      expect(await ordinaryImage(raw)).toBe(false);
      const restored = await a.projects.images.restore(raw, link!.stamp);
      expect(restored.offline).toBe(true);
      expect(a.grants.resolve(restored.ref)).toBeNull();
    } finally {
      await unlink(album);
    }
  });

  it('T-MEDIA-4 模型重导后按摘要批量修复随机编号，保留各自动作、骨骼和速度', async () => {
    const a = make();
    const folder = join(root, 'models');
    await mkdir(folder);
    const file = join(folder, 'actor.bbmodel');
    await writeFile(file, JSON.stringify(robotModel()));
    const r = await a.models.importFile(file);
    if (!('ok' in r) || !r.ok) throw new Error('模型导入失败');
    const id = r.model.id;
    const layers = [item('a', 'model', { model: id, animation: 'walk', speed: 1.5 }), item('b', 'model', { model: id, animation: 'wave', speed: 0.5 }), item('bone', 'bone', { parent: 'a', bone: 'head', props: { rotX: 20 } })];
    const path = join(root, 'actors.allay');
    await a.projects.saveTo(path, project({ animation: doc(layers) }));
    const b = make('another-profile');
    const data = (await open(b.projects, path)).data;
    expect(data.mediaHints).toEqual([{ kind: 'model', id, hash: r.model.hash, name: r.model.name }]);
    const batch = await relinkMediaFolder(b, folder, [{ kind: 'model', id, hash: data.mediaHints![0]!.hash }]);
    if (batch.canceled) throw new Error('未选择目录');
    const next = batch.replacements[0]!.nextId;
    expect(next).not.toBe(id);
    expect(remapProjectMedia(data, batch.replacements).animation!.layers).toMatchObject([{ model: next, speed: 1.5, animation: 'walk' }, { model: next, speed: 0.5, animation: 'wave' }, { parent: 'a', bone: 'head', props: { rotX: 20 } }]);
    expect(data.animation!.layers[0]).toMatchObject({ model: id });
  });

  it('T-MEDIA-5 直连皮肤、参考视频、参数绑定、音效和其他构图版本都可定位，普通文本原样保留', async () => {
    const local = make();
    const id = 'b'.repeat(64);
    const skin = { source: 'user', id, model: 'wide' };
    const video = { id, offset: 2, loop: true, speed: -0.5 };
    const snapshot = doc([item('image', 'image', { image: '', video })], { cover: { t: 0 } });
    const animation = doc([
      item('actor', 'player', { skin }), item('bound', 'player', { skin: { $param: 'hero' } }),
      item('video', 'image', { image: '', video, referenceOnly: true }), item('quote', 'text', { text: id }),
    ], {
      params: [{ type: 'skin', key: 'hero', label: '主角', default: skin }],
      sounds: [{ id: 'cue', at: 0, sound: 'allay_user:imported.narrator', offset: 0.5 }],
      cover: { t: 0, versions: [{ id: 'v1', name: '另一版', width: 1080, height: 1080, fps: 30, doc: snapshot }] },
    });
    const path = join(root, 'bindings.allay');
    await local.projects.saveTo(path, project({ animation }));
    const result = await open(local.projects, path);
    expect(result.missingSkins).toEqual([{ key: 'actor', id }, { key: 'hero', id }]);
    expect(result.missingVideos).toHaveLength(2);
    const refs = collectProjectMedia(result.data);
    const clip = refs.find((m) => m.kind === 'video')!;
    expect(clip.previewOnly).toBe(true);
    expect(clip.uses.some((u) => u.coverVersion === 'v1')).toBe(true);
    expect(refs.find((m) => m.kind === 'skin')!.uses.map((u) => u.layerId)).toEqual(['actor', 'bound']);
    const nextId = 'c'.repeat(64);
    const remapped = remapProjectMedia(result.data, [{ kind: 'skin', id, nextId }, { kind: 'video', id, nextId }, { kind: 'sound', id: 'allay_user:imported.narrator', nextId: 'allay_user:imported.next' }]);
    expect(remapped.animation!.layers).toMatchObject([{ skin: { id: nextId, model: 'wide' } }, { skin: { $param: 'hero' } }, { video: { ...video, id: nextId } }, { text: id }]);
    expect(remapped.animation!.params[0]).toMatchObject({ default: { id: nextId } });
    expect(remapped.animation!.sounds[0]).toMatchObject({ sound: 'allay_user:imported.next', offset: 0.5 });
    expect(remapped.animation!.cover!.versions![0]!.doc.layers[0]).toMatchObject({ video: { ...video, id: nextId } });
  });

  it('T-MEDIA-11 封面版本的图片与同名模板子参数互不覆盖，重开后两者各自读到原图', async () => {
    const a = make();
    const first = join(root, 'one.png');
    const second = join(root, 'two.png');
    await writeFile(first, png(18));
    await writeFile(second, png(91));
    const current = item('v1', 'template', {
      template: { id: 'test.intro', version: '1.0.0' },
      params: { logo: 'file:' + a.grants.grant(first) },
      paramTypes: { logo: 'texture' },
    });
    const version = doc([item('logo', 'image', { image: 'file:' + a.grants.grant(second) })], { cover: { t: 0 } });
    const animation = doc([current], { cover: {
      t: 0, versions: [{ id: 'v1', name: 'Older', width: 720, height: 720, fps: 24, doc: version }],
    } });
    const path = join(root, 'versions.allay');
    await a.projects.saveTo(path, project({ animation }));
    expect((await disk(path)).animationFiles).toEqual({ 'v1:logo': first, '@v1:logo': second });
    const b = make();
    const restored = (await open(b.projects, path)).data;
    expect(animationImageSlots(restored.animation!).map((s) => b.grants.resolve(s.get().slice(5)))).toEqual([first, second]);
    const refs = collectProjectMedia(restored).filter((m) => m.kind === 'image');
    expect(refs.filter((m) => m.previewOnly)).toHaveLength(1);
    expect(refs.find((m) => m.previewOnly)!.uses[0]).toMatchObject({ coverVersion: 'v1', layerId: 'logo' });
  });

  it('T-MEDIA-12 内容更改要显示差异，不能用两个同名缺图覆盖唯一候选图', async () => {
    const a = make();
    const dir = join(root, 'photos');
    await mkdir(dir);
    const path = join(dir, 'logo.png');
    const old = png(42);
    await writeFile(path, old);
    const ref = 'file:' + a.grants.grant(path);
    expect(await a.projects.images.inspect([ref])).toMatchObject([{ status: 'ok', hash: hash(old) }]);
    await writeFile(path, png(17));
    expect(await a.projects.images.inspect([ref])).toMatchObject([{ status: 'changed', hash: hash(old) }]);
    const first = await a.projects.images.restore('a/logo.png', undefined);
    const second = await a.projects.images.restore('b/logo.png', undefined);
    expect(await relinkMediaFolder(a, dir, [
      { kind: 'image', id: 'file:' + first.ref }, { kind: 'image', id: 'file:' + second.ref },
    ])).toEqual({ canceled: false, replacements: [], limited: false });
  });
});
