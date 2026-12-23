import { mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { importZipPack, inspectPack, NotAPackError, openFolderPack, openZip, openZipPack } from '../../apps/desktop/src/main/resources';
import { listPacksIn } from '../../apps/desktop/src/main/resources/local-packs';
import { packMcmeta, solidPng, tex, writeFiles, writeZip, type ZipEntrySpec } from './helpers/resource-fixtures';

// T-AST-8：添加资源包时认出里面是什么，每种拒绝各有原因；外面多套一层文件夹的包照样能用。夹具全部现拼

let dir: string;
let userData: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'allay-t-ast-8-'));
  userData = join(dir, 'userData');
  mkdirSync(userData);
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

const png = solidPng('#ff00ff');
const zipOf = (name: string, entries: ZipEntrySpec[]): string => {
  const file = join(dir, name);
  writeZip(file, entries);
  return file;
};
const good: ZipEntrySpec[] = [{ name: 'pack.mcmeta', data: packMcmeta('good') }, { name: tex('stone'), data: png }];
const inside = (folder: string, entries: ZipEntrySpec[]) => entries.map((e) => ({ ...e, name: `${folder}/${e.name}` }));
const imported = () => {
  try {
    return readdirSync(join(userData, 'packs'));
  } catch {
    return [];
  }
};

describe('T-AST-8 认出包里是什么', () => {
  it.each<[string, ZipEntrySpec[], string, string]>([
    ['正常的包', good, 'pack', ''],
    ['只有 assets，没有说明文件', [{ name: tex('stone'), data: png }], 'pack', ''],
    ['资源包自己带着 shaders/', [...good, { name: 'shaders/readme.txt', data: 'x' }], 'pack', ''],
    ['多套一层文件夹', inside('My Pack', good), 'pack', 'My Pack/'],
    ['多套一层，外面还有系统顺手塞的文件', [...inside('My Pack', good), { name: '__MACOSX/My Pack/._pack.mcmeta', data: 'x' }, { name: '.DS_Store', data: 'x' }], 'pack', 'My Pack/'],
    ['光影包', [{ name: 'shaders/final.fsh', data: 'x' }], 'shader-pack', ''],
    ['多套一层的光影包', [{ name: 'Some Shader/shaders/final.fsh', data: 'x' }], 'shader-pack', ''],
    ['根下有两个文件夹：不猜', [...inside('A', good), ...inside('B', good)], 'unknown', ''],
    ['文件夹旁边还有别的文件：不猜', [...inside('A', good), { name: 'readme.txt', data: 'x' }], 'unknown', ''],
    ['套了两层：不猜', inside('A', inside('B', good)), 'unknown', ''],
    ['别的压缩包', [{ name: 'photo.txt', data: 'x' }], 'unknown', ''],
  ])('%s', async (_label, entries, kind, root) => {
    const zip = await openZip(zipOf('a.zip', entries));
    expect(inspectPack(zip)).toEqual({ kind, root });
    zip.close();
  });

  it('多套一层的 zip 和文件夹：说明、贴图都读得到，路径从里面那层算起', async () => {
    const zip = await openZipPack(zipOf('nested.zip', inside('My Pack', good)), 'zip:nested');
    const folder = join(dir, 'outer');
    writeFiles(folder, { 'My Pack/pack.mcmeta': packMcmeta('good'), [`My Pack/${tex('stone')}`]: png });
    for (const layer of [zip, await openFolderPack(folder, 'folder:nested')]) {
      expect(layer.description).toBe('good');
      expect(layer.has(tex('stone'))).toBe(true);
      expect(layer.has(`My Pack/${tex('stone')}`)).toBe(false);
      expect(layer.list('assets/')).toEqual([tex('stone')]);
      expect(Buffer.from((await layer.read(tex('stone')))!).equals(Buffer.from(png))).toBe(true);
      layer.close();
    }
  });

  it.each<[string, ZipEntrySpec[], string]>([
    ['光影包', [{ name: 'shaders/final.fsh', data: 'x' }], 'shader-pack'],
    ['别的压缩包', [{ name: 'photo.txt', data: 'x' }], 'not-pack'],
  ])('%s：不收，也不留文件', async (_label, entries, reason) => {
    const error = await importZipPack(zipOf('x.zip', entries), userData).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(NotAPackError);
    expect(error).toMatchObject({ reason });
    expect(imported()).toEqual([]);
  });

  it('套一层不放宽安全检查：里面那层有越界路径，整个包照样拒绝，原因是路径不安全', async () => {
    const file = zipOf('evil.zip', [...inside('My Pack', good), { name: 'My Pack/../../evil.txt', data: 'x' }]);
    await expect(importZipPack(file, userData)).rejects.toMatchObject({ name: 'ZipRejectedError', reason: 'unsafe-path' });
    expect(imported()).toEqual([]);
  });

  it('每种拒绝都有自己的原因', async () => {
    const fake = join(dir, 'fake.zip');
    writeFileSync(fake, 'definitely not a zip');
    await expect(openZip(fake)).rejects.toMatchObject({ reason: 'damaged' });
    for (const name of ['../evil.txt', '/evil.txt', 'C:/evil.txt', '..\\evil.txt']) await expect(openZip(zipOf('evil.zip', [{ name, data: 'x' }]))).rejects.toMatchObject({ reason: 'unsafe-path' });
    const file = zipOf('good.zip', good);
    await expect(openZip(file, { maxEntries: 1 })).rejects.toMatchObject({ reason: 'too-many' });
  });

  it('本机资源包列表：多套一层的读得到说明，光影包和别的 zip 不列出', async () => {
    const packs = join(dir, 'resourcepacks');
    writeZip(join(packs, 'Nested.zip'), inside('My Pack', good));
    writeZip(join(packs, 'Shader.zip'), [{ name: 'shaders/final.fsh', data: 'x' }]);
    writeZip(join(packs, 'Other.zip'), [{ name: 'photo.txt', data: 'x' }]);
    expect((await listPacksIn(packs)).map((p) => [p.name, p.description])).toEqual([['Nested', 'good']]);
  });
});
