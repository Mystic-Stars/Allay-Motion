// T-ARC-PACK 使用两套独立临时素材库。所有二进制夹具均由脚本生成。
import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FileGrants } from '../../apps/desktop/src/main/file-grants';
import { createLogger } from '../../apps/desktop/src/main/logger';
import { ProjectArchive } from '../../apps/desktop/src/main/project/archive';
import { readArchive, sha256, writeArchive, type ArchiveManifest } from '../../apps/desktop/src/main/project/archive-format';
import { compareStack } from '../../apps/desktop/src/main/project/archive-locks';
import { ProjectService } from '../../apps/desktop/src/main/project/service';
import { fingerprintStack } from '../../apps/desktop/src/main/resources/archive-stack';
import { UserFontStore } from '../../apps/desktop/src/main/resources/fonts';
import { importedRoot, importSoundFiles, removeImportedSound } from '../../apps/desktop/src/main/resources/imported-sounds';
import { UserModelStore } from '../../apps/desktop/src/main/resources/models';
import { UserSkinStore } from '../../apps/desktop/src/main/resources/skins';
import { UserStructureStore } from '../../apps/desktop/src/main/resources/structures';
import { UserVideoStore } from '../../apps/desktop/src/main/resources/videos';
import { TemplateService } from '../../apps/desktop/src/main/templates/service';
import { AnimationDocSchema, newAnimationDoc } from '../../apps/desktop/src/shared/animation/schema';
import { IPC_ARGS } from '../../apps/desktop/src/shared/ipc-contract';
import { ProjectDataSchema, type ProjectData } from '../../apps/desktop/src/shared/project';
import type { ArchiveResult, ArchiveStack } from '../../apps/desktop/src/shared/project-archive';
import { collectProjectMedia } from '../../apps/desktop/src/shared/project-media';
import { encodePng } from '../../scripts/mascot-bake/png';
import { robotModel } from './helpers/bbmodel-fixtures';
import { BASE_CODE, baseManifest, derivedManifest } from './helpers/template-fixtures';

let dir: string;
let path: string;
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'am-pack-'));
  path = join(dir, 'copy.allaypack');
});
afterEach(async () => { await rm(dir, { recursive: true, force: true, maxRetries: 4 }); });

const image = (n = 42) => encodePng({ width: 64, height: 64, data: new Uint8Array(64 * 64 * 4).fill(n) });
const project = (layers: unknown[] = [], sounds: unknown[] = []): ProjectData => ProjectDataSchema.parse({
  name: 'Migration', template: { id: 'user.abcdef.animation', version: '0.0.0' }, params: {}, resourceHint: ['vanilla'],
  output: { width: 640, height: 360, fps: 30 }, export: { preset: 'prores4444', quality: 'standard', shutterAngle: 180 },
  preview: { background: 'checker' },
  animation: AnimationDocSchema.parse({ ...newAnimationDoc('Pack'), layers, sounds, script: { code: 'onFrame(t => { log(t) })' } }),
});
const layer = (type: string, extra: Record<string, unknown>) => ({ type, id: type, name: type, props: {}, ...extra });
const log = createLogger(null, false);
function flip(raw: Buffer, index: number): Buffer {
  const out = Buffer.from(raw);
  out[index] = out[index]! ^ 1;
  return out;
}
function crafted(raw: unknown): Buffer {
  const json = Buffer.from(JSON.stringify(raw));
  const n = Buffer.alloc(4);
  n.writeUInt32LE(json.length);
  return Buffer.concat([Buffer.from('AM-PACK\n'), n, Buffer.from(sha256(json), 'hex'), json]);
}
const inspect = (result: ArchiveResult) => {
  if (result.status !== 'review') throw new Error(JSON.stringify(result));
  return result.report;
};
function host(name: string, stack: ArchiveStack[] = []) {
  const userDataDir = join(dir, name);
  const grants = new FileGrants();
  const models = new UserModelStore(userDataDir);
  const skins = new UserSkinStore(userDataDir);
  const videos = new UserVideoStore(userDataDir);
  const structures = new UserStructureStore(userDataDir);
  const fonts = new UserFontStore(userDataDir);
  const templates = new TemplateService({ builtinDir: join(dir, 'builtin'), userDataDir, log, appVersion: '1.0.0' });
  const projects = new ProjectService({ userDataDir, log, appVersion: '1.0.0', grants, models, skins, videos });
  const sounds = importedRoot(userDataDir);
  const options: ConstructorParameters<typeof ProjectArchive>[0] = {
    userDataDir, appVersion: '1.0.0', grants, images: projects.images, models, skins, structures, videos, fonts, templates,
    resources: {
      archiveStack: async () => stack,
      importSounds: async (paths, label) => ({ ok: true, ...await importSoundFiles(sounds, paths, label) }),
      removeImportedSound: async (id) => {
        await removeImportedSound(sounds, id);
        throw new Error('资源栈回报失败也要继续回滚');
      },
    },
    choose: async () => path,
    save: async () => path,
  };
  const service = new ProjectArchive(options);
  const review = async (data: ProjectData) => inspect(await service.run({ action: 'review', data, locale: 'en' }));
  const choose = async () => inspect(await service.run({ action: 'choose' }));
  const save = (token: string, include: number[]) => service.run({ action: 'save', token, include, authorized: true });
  const restore = (token: string) => service.run({ action: 'restore', token });
  return { ...options, service, review, save, choose, restore, projects, templates, sounds };
}

describe('T-ARC-PACK 工程迁移', () => {
  it('T-ARC-LOCK-12 普通工程转工程包再跨机还原，原有资源栈记录不随本机变化，也不复制本机路径', async () => {
    const original: ArchiveStack[] = [{ kind: 'pack', name: 'Original', version: '23', hash: 'a'.repeat(64) }];
    const a = host('author', [{ kind: 'pack', name: 'Original', version: '23', hash: 'b'.repeat(64) }]);
    const b = host('reader');
    const data: ProjectData = {
      ...project(), dependencyLock: { formatVersion: 1, templates: [], stack: original },
      resourceHint: ['pack:C:/private/preflight'], shader: { name: 'C:/private/lighting.zip', packId: 'f'.repeat(64), enabled: false, options: {} },
    };
    const review = await a.review(data);
    expect(review.stackMatches).toBe(false);
    expect(review.stack[0]).toMatchObject({ state: 'changed', hash: original[0]!.hash });
    expect(await a.save(review.token, [])).toMatchObject({ status: 'saved' });
    const raw = (await readArchive(path)).manifest;
    expect(raw.data.dependencyLock).toBeUndefined();
    expect(raw.data.resourceHint).toEqual(['pack:Original']);
    expect(raw.data.shader?.name).toBe('lighting.zip');
    expect(JSON.stringify(raw)).not.toContain('C:/private');
    expect(raw.stack).toEqual(original);
    const incoming = await b.choose();
    expect(incoming.stack[0]?.state).toBe('missing');
    expect(await b.restore(incoming.token)).toMatchObject({ status: 'restored', data: { dependencyLock: data.dependencyLock } });
  });
  it('T-ARC-PACK-20 预检后本地复用素材被移除须重查，不接受旧清单的匹配结果', async () => {
    const a = host('a');
    const b = host('b');
    const skin = await a.skins.save('Original', image());
    if (!('skin' in skin)) throw new Error();
    const data = project([layer('player', { skin: { source: 'user', id: skin.skin.id, model: 'wide' } })]);
    await b.skins.save('Local', image());
    expect(await a.save((await a.review(data)).token, [0])).toMatchObject({ status: 'saved' });
    const report = await b.choose();
    expect(report.media[0]?.state).toBe('local');
    await b.skins.remove(skin.skin.id);
    expect(await b.restore(report.token)).toEqual({ status: 'error', error: 'changed' });
    expect(await b.skins.list()).toHaveLength(0);
    expect(await b.restore((await b.choose()).token)).toMatchObject({ status: 'restored', count: 1 });
  });
  it('T-ARC-PACK-19 原文件被占用导致回滚不完整时明确报告，继续清理其他新条目', async () => {
    const a = host('before');
    const b = host('after');
    const file = join(dir, 'source.png');
    await writeFile(file, image());
    const model = await a.models.save('Asset', Buffer.from(JSON.stringify(robotModel())));
    const skin = await a.skins.save('Player', image(99));
    if (!('model' in model) || !('skin' in skin)) throw new Error();
    const data = project([
      layer('image', { image: 'file:' + a.grants.grant(file) }),
      layer('model', { model: model.model.id }),
      layer('player', { skin: { source: 'user', model: 'wide', id: skin.skin.id } }),
    ]);
    expect(await a.save((await a.review(data)).token, [0, 1, 2])).toMatchObject({ status: 'saved' });
    vi.spyOn(b.skins, 'save').mockResolvedValueOnce({ ok: false, error: 'library-full' });
    vi.spyOn(b.models, 'remove').mockRejectedValueOnce(new Error('locked'));
    expect(await b.restore((await b.choose()).token)).toEqual({ status: 'error', error: 'rollback' });
    expect(await b.models.list()).toHaveLength(1);
    expect(await readdir(join(b.userDataDir, 'project-media'))).toEqual([]);
    expect(await b.skins.list()).toEqual([]);
  });
  it('T-ARC-PACK-16 保留有问题的字体和结构索引，不能拿残缺列表改写原文件', async () => {
    const a = host('source');
    const type = join(dir, 'text.otf');
    await writeFile(type, 'OTTO-generated');
    const font = await a.fonts.importFile(type);
    const structure = await a.structures.saveData({
      name: 'Home', size: [1, 1, 1], blocks: new Uint16Array([1]), palette: ['minecraft:air', 'minecraft:stone'],
      dataVersion: null, order: null,
    });
    if (!font.ok || !('structure' in structure)) throw new Error();
    const data = project([
      layer('text', { text: 'Test', font: { family: font.font.id } }),
      layer('structure', { structure: structure.structure.id }),
    ]);
    expect(await a.save((await a.review(data)).token, [0, 1])).toMatchObject({ status: 'saved' });
    for (const folder of ['fonts', 'structures']) {
      const target = host('bad-' + folder);
      const base = join(target.userDataDir, folder);
      await mkdir(base, { recursive: true });
      const index = join(base, 'index.json');
      const original = '[{"id":"unknown","name":"keep"}]';
      await writeFile(index, original);
      const report = await target.choose();
      expect(await target.restore(report.token)).toEqual({ status: 'error', error: 'media' });
      expect(await readFile(index, 'utf8')).toBe(original);
      expect(await readdir(base)).toEqual(['index.json']);
      expect(await target.fonts.list()).toEqual([]);
      expect(await target.structures.list()).toEqual([]);
    }
  });

  it('T-ARC-PACK-17 封面快照和模板图层共享图片，嵌套脚本也有提醒，更新副本引用不改变模板和字幕', async () => {
    const a = host('author');
    const b = host('reader');
    const tpl = { id: 'user.test.base', version: '1.2.0' };
    for (const h of [a, b]) {
      const target = join(h.userDataDir, 'templates', tpl.id, tpl.version);
      await mkdir(target, { recursive: true });
      await writeFile(join(target, 'manifest.json'), JSON.stringify(baseManifest()));
      await writeFile(join(target, 'template.js'), BASE_CODE);
      await h.templates.init();
    }
    const png = join(dir, 'shared.png');
    await writeFile(png, image());
    const imageRef = 'file:' + a.grants.grant(png);
    const snapshot = { ...project([layer('image', { image: imageRef })]).animation!, cover: { t: 0 } };
    const base = project([
      layer('template', { template: tpl, params: { logo: imageRef }, paramTypes: { logo: 'texture' } }),
      layer('text', { text: 'unchanged' }),
    ]);
    const doc = { ...base.animation!, script: undefined, cover: { t: 0, versions: [{ id: 'v1', name: 'Other', width: 640, height: 360, fps: 30, doc: snapshot }] } };
    const data = ProjectDataSchema.parse({ ...base, animation: doc });
    const report = await a.review(data);
    expect(report.hasScript).toBe(true);
    expect(report.templates).toMatchObject([{ ...tpl, state: 'match' }]);
    expect(report.media.filter((m) => m.kind === 'image')).toHaveLength(1);
    expect(await a.save(report.token, [report.media.findIndex((m) => m.kind === 'image')])).toMatchObject({ status: 'saved' });
    const receiving = await b.choose();
    expect(receiving.hasScript).toBe(true);
    const restored = await b.restore(receiving.token);
    if (restored.status !== 'restored') throw new Error(JSON.stringify(restored));
    const ref = collectProjectMedia(restored.data).find((r) => r.kind === 'image')!;
    expect(ref.uses).toHaveLength(2);
    expect(ref.id).not.toBe(imageRef);
    expect(restored.data.animation?.cover?.versions?.[0]?.doc.layers[0]).toMatchObject({ image: ref.id });
    expect(restored.data.animation?.layers).toMatchObject([{ template: tpl, params: { logo: ref.id } }, { text: 'unchanged' }]);
  });
  it('T-ARC-PACK-15 音效按内容匹配改名的同一文件，另一台机器未登记的同名原件仍保留', async () => {
    const source = host('audio-src');
    const same = host('audio-same');
    const conflict = host('audio-conflict');
    const file = join(dir, 'tone.wav');
    const rename = join(dir, 'renamed.wav');
    const bytes = Buffer.from('524946462600000057415645666d7420100000000100010080bb0000007701000200100064617461020000000100', 'hex');
    await writeFile(file, bytes);
    await writeFile(rename, bytes);
    const [id] = (await importSoundFiles(source.sounds, [file])).ids;
    const [other] = (await importSoundFiles(same.sounds, [rename])).ids;
    const data = project([], [{ at: 0, sound: id }]);
    expect(await source.save((await source.review(data)).token, [0])).toMatchObject({ status: 'saved' });
    const report = await same.choose();
    expect(report.media[0]?.state).toBe('local');
    expect(await same.restore(report.token)).toMatchObject({ status: 'restored', count: 0, data: { animation: { sounds: [{ sound: other }] } } });
    const soundsDir = join(conflict.sounds, 'assets', 'allay_user', 'sounds', 'imported');
    await mkdir(soundsDir, { recursive: true });
    const unlisted = join(soundsDir, 'am_' + sha256(bytes).slice(0, 32) + '_0.wav');
    await writeFile(unlisted, 'preserved');
    expect(await conflict.restore((await conflict.choose()).token)).toMatchObject({ status: 'restored', count: 1 });
    expect(await readFile(unlisted, 'utf8')).toBe('preserved');
    expect(await readdir(soundsDir)).toHaveLength(2);
    const corrupt = host('audio-corrupt');
    await mkdir(corrupt.sounds, { recursive: true });
    await writeFile(join(corrupt.sounds, 'names.json'), 'incomplete');
    expect(await corrupt.restore((await corrupt.choose()).token)).toMatchObject({ status: 'error', error: 'media' });
    expect(await readFile(join(corrupt.sounds, 'names.json'), 'utf8')).toBe('incomplete');
  });
  it('T-ARC-PACK-13 结构物品栏的皮肤需要独立授权，不选择结构也不能单独导出藏在物品栏里的皮肤', async () => {
    const a = host('source');
    const b = host('target');
    const skin = await a.skins.save('Inventory', image());
    if (!('skin' in skin)) throw new Error();
    const structure = await a.structures.saveData({
      name: 'Home', size: [1, 1, 1], blocks: new Uint16Array([1]), palette: ['minecraft:air', 'minecraft:stone'],
      dataVersion: null, order: new Uint32Array([0]), inventory: {
        hotbar: Array(9).fill(null), main: Array(27).fill(null), armor: Array(4).fill(null), selected: 2, offhand: null, mode: 'creative',
        skin: { source: 'user', id: skin.skin.id, model: 'wide' },
      },
    });
    if (!('structure' in structure)) throw new Error();
    const data = project([layer('structure', { structure: structure.structure.id })]);
    const report = await a.review(data);
    expect(report.media[1]).toMatchObject({ kind: 'skin', viaStructures: [0], state: 'select' });
    expect(await a.save(report.token, [1])).toEqual({ status: 'error', error: 'denied' });
    expect(await a.save(report.token, [])).toEqual({ status: 'saved', count: 0 });
    expect((await readArchive(path)).manifest.media).toHaveLength(1);
    expect(await a.save((await a.review(data)).token, [0, 1])).toEqual({ status: 'saved', count: 2 });
    expect(await b.restore((await b.choose()).token)).toMatchObject({ status: 'restored', count: 2 });
    expect((await b.structures.list())[0]?.inventory?.skin).toMatchObject({ id: skin.skin.id });
    expect(await b.skins.read(skin.skin.id)).toEqual(await a.skins.read(skin.skin.id));
  });
  it('T-ARC-PACK-11 损坏的同编号本机文件不能被迁移过程覆盖', async () => {
    const a = host('source');
    const b = host('target');
    const skin = await a.skins.save('Skin', image());
    if (!('skin' in skin)) throw new Error();
    const data = project([layer('player', { skin: { source: 'user', id: skin.skin.id, model: 'slim' } })]);
    expect(await a.save((await a.review(data)).token, [0])).toMatchObject({ status: 'saved' });
    const existing = join(b.userDataDir, 'skins', skin.skin.id);
    await mkdir(existing, { recursive: true });
    const file = join(existing, 'skin.png');
    await writeFile(file, 'protected');
    expect(await b.service.run({ action: 'choose' })).toEqual({ status: 'error', error: 'conflict' });
    expect(await readFile(file, 'utf8')).toBe('protected');
  });

  it('T-ARC-PACK-12 模型内本机路径不会进包，校验制止过深 JSON 和藏在其他字段里的令牌', async () => {
    const a = host('source');
    const model = robotModel();
    model.textures[0]!.path = 'C:/private/author.png';
    const saved = await a.models.save('Sample', Buffer.from(JSON.stringify(model)));
    if (!('model' in saved)) throw new Error();
    const report = await a.review(project([layer('model', { model: saved.model.id })]));
    expect(report.media[0]?.state).toBe('external');
    expect(await a.save(report.token, [0])).toEqual({ status: 'error', error: 'denied' });
    expect(await a.save(report.token, [])).toMatchObject({ status: 'saved' });
    expect((await readFile(path, 'utf8')).includes('author.png')).toBe(false);
    const { manifest } = await readArchive(path);
    const forged = { ...manifest, data: { ...manifest.data, name: 'file:' + randomUUID() } };
    await writeFile(path, crafted(forged));
    expect(await a.service.run({ action: 'choose' })).toEqual({ status: 'error', error: 'invalid' });
    let value: unknown = 'deep';
    for (let i = 0; i < 300; i++) value = [value];
    await writeFile(path, crafted({ ...manifest, data: { ...manifest.data, params: { value } } }));
    expect(await a.service.run({ action: 'choose' })).toEqual({ status: 'error', error: 'too-large' });
  });
  it('T-ARC-PACK-5 模板、实际基模板和子模板版本及指纹全部锁定，不携带模板代码', async () => {
    const child = { id: 'user.other.child', version: '1.0.0' };
    const tpl = { id: 'user.test.derived', version: '1.0.0' };
    async function install(name: string, code = BASE_CODE) {
      const h = host(name);
      for (const [manifest, script] of [
        [baseManifest({ templateLayers: [child] }), BASE_CODE], [derivedManifest(), null], [baseManifest(child), code],
      ] as const) {
        const target = join(h.userDataDir, 'templates', String(manifest.id), String(manifest.version));
        await mkdir(target, { recursive: true });
        await writeFile(join(target, 'manifest.json'), JSON.stringify(manifest));
        if (script) await writeFile(join(target, 'template.js'), script);
      }
      await h.templates.init();
      return h;
    }
    const a = await install('source');
    const data = { ...project(), template: tpl, animation: undefined, params: { size: 4.5 } };
    const report = await a.review(data);
    expect(report.templates.map(({ id }) => id)).toEqual([tpl.id, 'user.test.base', child.id]);
    expect(await a.save(report.token, [])).toMatchObject({ status: 'saved' });
    expect((await readFile(path, 'utf8')).includes('async setup(ctx)')).toBe(false);
    const b = await install('target', BASE_CODE + '\n// changed');
    const wrong = await b.choose();
    expect(wrong.templates.at(-1)).toMatchObject({ id: child.id, state: 'changed' });
    expect(await b.restore(wrong.token)).toEqual({ status: 'error', error: 'template' });
    const absent = host('missing');
    expect((await absent.choose()).templates.every((l) => l.state === 'missing')).toBe(true);
    const c = await install('same');
    const exact = await c.choose();
    expect(await c.restore(exact.token)).toMatchObject({ status: 'restored', data: { template: tpl, params: { size: 4.5, mode: 'a' } } });
  });

  it('T-ARC-PACK-6 入库中途失败仅回滚本次新增的内容，不碰原稿与已有模型', async () => {
    const a = host('a');
    const b = host('b');
    const existing = await b.models.save('Local', Buffer.from(JSON.stringify(robotModel({ body: [0, 7, 8] }))));
    const model = await a.models.save('From package', Buffer.from(JSON.stringify(robotModel())));
    const skin = await a.skins.save('Skin', image());
    if (!('model' in model) || !('skin' in skin) || !('model' in existing)) throw new Error();
    const file = join(dir, 'existing.allay');
    await writeFile(file, 'previous');
    const data = project([layer('model', { model: model.model.id }), layer('player', { skin: { source: 'user', id: skin.skin.id, model: 'slim' } })]);
    expect(await a.save((await a.review(data)).token, [0, 1])).toMatchObject({ status: 'saved' });
    const report = await b.choose();
    vi.spyOn(b.skins, 'save').mockResolvedValueOnce({ ok: false, error: 'library-full' });
    expect(await b.restore(report.token)).toEqual({ status: 'error', error: 'media' });
    expect(await b.models.list()).toEqual([existing.model]);
    expect(await b.skins.list()).toEqual([]);
    expect(await readFile(file, 'utf8')).toBe('previous');
    expect((await readdir(b.userDataDir)).filter((p) => p.startsWith('.project-import-'))).toEqual([]);
    expect(await b.restore(report.token)).toMatchObject({ status: 'restored', count: 2 });
  });

  it('T-ARC-PACK-7 IPC 只接收清单令牌和经确认的无重复行号，取消和旧令牌都无副作用', async () => {
    const schema = IPC_ARGS['project:archive'];
    const token = randomUUID();
    const request = { action: 'save', token, include: [0], authorized: true };
    expect(schema.safeParse([request]).success).toBe(true);
    for (const raw of [
      { ...request, path: 'C:/test' }, { ...request, token: 'abc' }, { ...request, authorized: false },
      { ...request, include: [0, 0] }, { ...request, include: [-1] }, { ...request, include: [2048] },
      { action: 'choose', path: 'C:/bad' }, { action: 'restore', token, scriptTrusted: true },
      { action: 'review', data: { ...project(), files: { foo: 'C:/bad' } }, locale: 'en' },
    ]) expect(schema.safeParse([raw]).success).toBe(false);
    const h = host('local');
    const report = await h.review(project());
    expect(await h.save(token, [])).toEqual({ status: 'error', error: 'expired' });
    expect(await h.save(report.token, [1])).toEqual({ status: 'error', error: 'denied' });
    expect(await h.service.run({ action: 'discard', token: report.token })).toEqual({ status: 'canceled' });
    expect(await h.save(report.token, [])).toEqual({ status: 'error', error: 'expired' });
    expect(existsSync(path)).toBe(false);
  });

  it('T-ARC-PACK-8 资源栈指纹取实际文件内容和版本，不含路径，不取关闭的层或导入声音层', async () => {
    const file = join(dir, 'layers.bin');
    await writeFile(file, 'generated');
    const base = { enabled: true, legacyFormat: false, warnings: [], name: 'Layer', path: file };
    const entries = [
      { ...base, id: 'base', kind: 'vanilla' as const, gameVersion: '1.21.1', gameDir: dir },
      { ...base, id: 'pack', kind: 'pack' as const, packFormat: 42 },
      { ...base, id: 'off', kind: 'pack' as const, enabled: false },
      { ...base, id: 'sounds', kind: 'pack' as const, source: 'imported' as const },
    ];
    const read = vi.fn((id: string) => ({ file, ...(id === 'base' && { index: null }) }));
    const stack = await fingerprintStack(entries, read);
    expect(read).toHaveBeenCalledTimes(2);
    expect(stack.map((l) => l.version)).toEqual(['1.21.1', '42']);
    expect(JSON.stringify(stack)).not.toContain('layers.bin');
    expect(compareStack(stack, stack).stackMatches).toBe(true);
    expect(compareStack(stack, [...stack].reverse()).stackMatches).toBe(false);
    await writeFile(file, 'different');
    expect(compareStack(stack, await fingerprintStack(entries, read)).stackMatches).toBe(false);
  });

  it('T-ARC-PACK-9 多块视频原文件逐字节校验，找不到解码工具也不会写半份工程', async () => {
    const bytes = Buffer.alloc(2 ** 21 + 123, 21);
    const id = sha256(bytes);
    const data = project([layer('image', { image: '', video: { id, loop: false, speed: 1, offset: 0 }, referenceOnly: true })]);
    const manifest: ArchiveManifest = { formatVersion: 1, appVersion: '1.0.0', data, templates: [], stack: [], media: [
      { kind: 'video', name: 'clip.mkv', id, format: 'mkv', bytes: bytes.byteLength, hash: id, included: true },
    ] };
    const file = join(dir, 'test.mkv');
    await writeFile(file, bytes);
    await writeArchive(path, manifest, async () => ({ path: file }));
    const stage = join(dir, 'restored.mkv');
    const { digest } = await readArchive(path);
    await readArchive(path, { expected: digest, file: () => stage });
    expect((await readFile(stage)).equals(bytes)).toBe(true);
    const target = host('b');
    const report = await target.choose();
    expect(report.media[0]).toMatchObject({ referenceOnly: true, state: 'included' });
    expect(await target.restore(report.token)).toEqual({ status: 'error', error: 'media' });
    expect(await target.videos.list()).toEqual([]);
  });
  it('T-ARC-PACK-2 旧格式失联图片仍可迁移，原版、资源包和纹理仅列依赖；绝不把本机授权写入包里', async () => {
    const source = host('a', [{ kind: 'vanilla', name: '1.20', version: '1.20', hash: '2'.repeat(64) }]);
    const target = host('b');
    const previous = join(dir, 'old.allay');
    const file = join(dir, 'hidden.png');
    await writeFile(file, image());
    const data = project([
      layer('image', { image: '' }),
      layer('structure', { structure: 'minecraft:house', textures: { 'minecraft:block/stone': 'user-texture:' + 'b'.repeat(64) } }),
    ]);
    await writeFile(previous, JSON.stringify({ ...data, formatVersion: 1, animationFiles: { image: file } }));
    const opened = await source.projects.openPath(previous);
    if (opened.canceled || !opened.ok) throw new Error('旧文件读取失败');
    const report = await source.review(opened.data);
    expect(report.media.map((m) => m.state)).toEqual(['missing', 'external', 'external']);
    expect(await source.save(report.token, [0])).toEqual({ status: 'error', error: 'denied' });
    expect(await source.save(report.token, [1])).toEqual({ status: 'error', error: 'denied' });
    expect(await source.save(report.token, [2])).toEqual({ status: 'error', error: 'denied' });
    expect(await source.save(report.token, [])).toEqual({ status: 'saved', count: 0 });
    expect((await readFile(path)).includes(image())).toBe(false);
    const incoming = await target.choose();
    expect(incoming.stackMatches).toBe(false);
    expect(incoming.stack[0]).toMatchObject({ kind: 'vanilla', version: '1.20', state: 'missing' });
    const copy = await target.restore(incoming.token);
    if (copy.status !== 'restored') throw new Error(JSON.stringify(copy));
    const ref = collectProjectMedia(copy.data).find((r) => r.kind === 'image')!;
    expect(target.grants.resolve(ref.id.slice(5))).toBeNull();
    expect(await target.images.inspect([ref.id])).toMatchObject([{ name: 'hidden.png', needsPermission: true, status: 'missing' }]);
    expect(await target.projects.saveTo(join(dir, 'next.allay'), copy.data)).toMatchObject({ ok: true });
  });

  it('T-ARC-PACK-3 预检后改动源文件、清单、正文或追加尾部均拒绝，原目标和素材库不变', async () => {
    const source = host('a');
    const target = host('b');
    const file = join(dir, 'photo.png');
    await writeFile(file, image());
    const data = project([layer('image', { image: 'file:' + source.grants.grant(file) })]);
    const report = await source.review(data);
    await writeFile(path, 'original');
    await writeFile(file, image(50));
    expect(await source.save(report.token, [0])).toEqual({ status: 'error', error: 'changed' });
    expect(await readFile(path, 'utf8')).toBe('original');
    expect((await readdir(dir)).some((p) => p.endsWith('.part'))).toBe(false);
    await writeFile(file, image());
    expect(await source.save(report.token, [0])).toEqual({ status: 'saved', count: 1 });
    const incoming = await target.choose();
    const raw = await readFile(path);
    for (const bad of [raw.subarray(0, -1), Buffer.concat([raw, Buffer.alloc(1)]), flip(raw, 100), flip(raw, raw.length - 1)]) {
      await writeFile(path, bad);
      expect(await target.restore(incoming.token)).toMatchObject({ status: 'error', error: 'corrupt' });
      expect(await readdir(target.userDataDir)).toEqual([]);
    }
    await writeFile(path, raw);
    const replacement = await source.review({ ...data, name: 'other' });
    await source.save(replacement.token, [0]);
    expect(await target.restore(incoming.token)).toMatchObject({ status: 'error', error: 'changed' });
    expect(await readdir(target.userDataDir)).toEqual([]);
  });

  it('T-ARC-PACK-4 清单拒绝冒名文件、路径、越界、重复及外来权限，伪造的图片令牌无法读取本机授权', async () => {
    const source = host('a');
    const target = host('b');
    const filename = join(dir, 'valid.png');
    await writeFile(filename, image());
    const data = project([layer('image', { image: 'file:' + source.grants.grant(filename) })]);
    await source.save((await source.review(data)).token, []);
    const { manifest } = await readArchive(path);
    const entry = manifest.media[0]!;
    const bad = [
      { ...manifest, path: filename }, { ...manifest, formatVersion: 2 }, { ...manifest, media: [] },
      { ...manifest, media: [entry, entry] }, { ...manifest, media: [{ ...entry, name: '../image.png' }] },
      { ...manifest, media: [{ ...entry, format: '../png' }] }, { ...manifest, media: [{ ...entry, bytes: 2 ** 32 }] },
      { ...manifest, media: [{ ...entry, kind: 'structure', id: 'minecraft:house', included: true }] },
      { ...manifest, data: { ...manifest.data, files: { image: filename } } },
      { ...manifest, data: { ...manifest.data, offlineImages: { params: {}, layers: {} } } },
    ];
    for (const item of bad) {
      await writeFile(path, crafted(item));
      expect(await target.service.run({ action: 'choose' })).toMatchObject({ status: 'error' });
    }
    const trap = 'file:' + target.grants.grant(filename);
    const forged = { ...manifest, data: project([layer('image', { image: trap })]), media: [{ ...entry, id: trap }] };
    await writeFile(path, crafted(forged));
    const result = await target.restore((await target.choose()).token);
    if (result.status !== 'restored') throw new Error(JSON.stringify(result));
    const ref = collectProjectMedia(result.data)[0]!.id;
    expect(ref).not.toBe(trap);
    expect(target.grants.resolve(ref.slice(5))).toBeNull();
  });
  it('T-ARC-PACK-1 真实模型、用户皮肤、结构、图片、音效和字体跨库往返，复用同内容，按哈希重映射并保留脚本', async () => {
    const a = host('one');
    const b = host('two');
    const png = image();
    const src = join(dir, 'photo.png');
    await writeFile(src, png);
    const token = a.grants.grant(src);
    const model = await a.models.save('Fixture', Buffer.from(JSON.stringify(robotModel())));
    const skin = await a.skins.save('Player', image(13));
    const file = join(dir, 'title.otf');
    await writeFile(file, 'OTTO-synthetic');
    const font = await a.fonts.importFile(file);
    const structure = await a.structures.saveData({
      name: 'House', size: [1, 1, 1], blocks: new Uint16Array([1]), palette: ['minecraft:air', 'minecraft:stone'],
      dataVersion: null, order: new Uint32Array([0]),
      inventory: { hotbar: Array(9).fill(null), main: Array(27).fill(null), armor: Array(4).fill(null), selected: 2, offhand: null, mode: 'creative' },
    });
    if (!('model' in model) || !('skin' in skin) || !('structure' in structure) || !font.ok) throw new Error('夹具入库失败');
    const wav = join(dir, 'bell.wav');
    const bytes = Buffer.from('524946462600000057415645666d7420100000000100010080bb0000007701000200100064617461020000000000', 'hex');
    await writeFile(wav, bytes);
    const [event] = (await importSoundFiles(a.sounds, [wav])).ids;
    await writeFile(wav, Buffer.concat([bytes, Buffer.from([0, 1])]));
    await importSoundFiles(b.sounds, [wav]);
    const data = project([
      layer('model', { model: model.model.id, animation: 'walk' }),
      layer('image', { image: 'file:' + token }),
      layer('player', { skin: { source: 'user', id: skin.skin.id, model: 'slim' }, cape: { texture: 'file:' + token } }),
      layer('structure', { structure: structure.structure.id }),
      layer('text', { text: 'ABC', font: { family: font.font.id } }),
    ], [{ at: 0.25, sound: event, gain: 0.75 }, { at: 0.4, sound: 'minecraft:block.stone.step' }]);
    const report = await a.review(data);
    expect(report.media.map((m) => m.state)).toEqual(['select', 'select', 'select', 'select', 'select', 'select', 'external']);
    expect(await a.save(report.token, [0, 1, 2, 3, 4, 5])).toEqual({ status: 'saved', count: 6 });
    const raw = await readFile(path);
    expect(raw.includes(Buffer.from(token))).toBe(false);
    expect(raw.includes(Buffer.from(dir))).toBe(false);
    const incoming = await b.choose();
    expect(incoming.hasScript).toBe(true);
    expect(await b.models.list()).toHaveLength(0);
    const restored = await b.restore(incoming.token);
    if (restored.status !== 'restored') throw new Error(JSON.stringify(restored));
    expect(restored.count).toBe(6);
    const refs = collectProjectMedia(restored.data);
    const byKind = (kind: string) => refs.find((r) => r.kind === kind)!;
    expect(byKind('image').uses).toHaveLength(2);
    expect(await readFile(b.grants.resolve(byKind('image').id.slice(5))!)).toEqual(png);
    expect(byKind('model').id).not.toBe(model.model.id);
    expect(await b.models.read(byKind('model').id)).toEqual(await a.models.read(model.model.id));
    expect(restored.data.animation?.layers[0]).toMatchObject({ animation: 'walk' });
    expect(restored.data.animation?.script).toEqual(data.animation?.script);
    expect(existsSync(join(b.userDataDir, 'trusted-scripts.json'))).toBe(false);
    expect(byKind('sound').id).not.toBe(event);
    expect(await readFile(join(b.sounds, 'assets', 'allay_user', 'sounds', 'imported', 'bell.wav'))).toEqual(await readFile(wav));
    expect((await b.structures.list())[0]).toMatchObject({ name: 'House', inventory: { selected: 2 } });
    expect(await b.skins.read(skin.skin.id)).toEqual(await a.skins.read(skin.skin.id));
    expect(await b.fonts.list()).toEqual([font.font]);
    expect(await b.restore(incoming.token)).toEqual({ status: 'error', error: 'expired' });
    expect(await b.restore((await b.choose()).token)).toMatchObject({ status: 'restored', count: 0 });
    expect(await b.models.list()).toHaveLength(1);
    const saved = join(dir, 'recovered.allay');
    expect(await b.projects.saveTo(saved, restored.data)).toMatchObject({ ok: true });
    const reopen = await host('two').projects.openPath(saved);
    expect(reopen).toMatchObject({ ok: true, missingFiles: [], data: { animation: { script: data.animation?.script } } });
  });

});
