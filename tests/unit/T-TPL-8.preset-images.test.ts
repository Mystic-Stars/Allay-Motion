// T-TPL-8 用户的本地图片必须在主进程重启、原图移动、预设迁移后仍能读到。
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { FileGrants } from '../../apps/desktop/src/main/file-grants';
import { PresetStore } from '../../apps/desktop/src/main/templates/preset-store';
import type { TemplateBundle } from '../../apps/desktop/src/shared/templates';
import { applyPreset, parseManifest, resolveScript } from '../../packages/template-sdk/src/index';
import { solidPng } from './helpers/resource-fixtures';
import { baseManifest, log } from './helpers/template-fixtures';

const parsed = parseManifest(baseManifest({ params: [
  { key: 'logo', type: 'texture', label: 'Logo', allowFile: true, default: '' },
  { key: 'other', type: 'texture', label: 'Other', default: '' },
  { key: 'title', type: 'text', label: 'Title', maxLength: 80, default: '' },
] }));
if (!parsed.ok) throw new Error('bad image fixture');
const manifest = parsed.manifest;
const template = { id: manifest.id, version: manifest.version };
const bundle: TemplateBundle = {
  entry: { ...template, source: 'user', kind: 'script', manifest, baseMissing: false, trialWarnings: [], contentHash: '0'.repeat(16) },
  resolved: resolveScript(manifest),
  code: '',
};
const png = Buffer.from(solidPng('#20c9de'));
const base = { formatVersion: 1, name: 'Logo', template, params: { title: 'Show' }, createdAt: '2026-11-13T08:00:00Z' };
let root: string;
const open = (dir = root) => {
  const grants = new FileGrants();
  const store = new PresetStore(dir, log, undefined, { grants, templates: { read: async () => bundle } });
  return { grants, store };
};
beforeEach(() => { root = mkdtempSync(join(tmpdir(), 'allay-preset-img-')); });
afterEach(() => rmSync(root, { recursive: true, force: true }));

describe('T-TPL-8 预设携带图片', () => {
  it('保存后原图删除、重启、再导到另一台机器，能用新授权读取完全相同的图片', async () => {
    const first = open();
    const src = join(root, 'private-source.png');
    writeFileSync(src, png);
    const original = `file:${first.grants.grant(src)}`;
    const saved = await first.store.save({ ...base, params: { ...base.params, logo: original } });
    rmSync(src);
    const text = (await first.store.contents(saved.id))!;
    expect(text).not.toContain('private-source');
    expect(text).not.toContain('file:');
    expect(text).not.toContain(root);
    expect(JSON.parse(text)).toMatchObject({ params: { title: 'Show' }, images: { logo: png.toString('base64') } });
    const second = open();
    const presets = await second.store.list();
    expect(await second.store.list()).toEqual(presets);
    expect(presets).toHaveLength(1);
    const params = applyPreset(bundle.resolved.params, presets[0]!);
    expect(params.logo).not.toBe(saved.params.logo);
    expect(params.title).toBe('Show');
    const local = second.grants.resolve(String(params.logo).slice(5))!;
    expect(readFileSync(local)).toEqual(png);
    expect(readdirSync(join(root, 'preset-images'))).toHaveLength(1);
    const exported = join(root, 'show.allaypreset');
    writeFileSync(exported, text);
    // 同一次运行中副本被删或损坏，重新导入会修好，也不增加一份重复图片。
    rmSync(local);
    expect((await second.store.importFrom(exported)).ok).toBe(true);
    expect(readFileSync(local)).toEqual(png);
    writeFileSync(local, 'broken');
    expect((await second.store.importFrom(exported)).ok).toBe(true);
    expect(readFileSync(local)).toEqual(png);
    expect(readdirSync(join(root, 'preset-images'))).toHaveLength(1);
    const remote = open(join(root, 'elsewhere'));
    const result = await remote.store.importFrom(exported);
    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error(result.error);
    const remoteFile = remote.grants.resolve(String(result.entry.params.logo).slice(5))!;
    expect(remoteFile).not.toBe(local);
    expect(readFileSync(remoteFile)).toEqual(png);
    for (const item of await second.store.list()) await second.store.remove(item.id);
    expect(await second.store.list()).toEqual([]);
    expect(readFileSync(local)).toEqual(png);
  });

  it('旧预设里即使出现当前有效的临时授权也不能使用，其他参数仍保留', async () => {
    const { store, grants } = open();
    const legacy = join(root, 'legacy.allaypreset');
    const ref = `file:${grants.grant(join(root, 'private.png'))}`;
    writeFileSync(legacy, JSON.stringify({ ...base, params: { ...base.params, logo: ref } }));
    const imported = await store.importFrom(legacy);
    expect(imported).toMatchObject({ ok: true, entry: { params: base.params, missingImages: ['logo'] } });
    const entry = (await open().store.list())[0]!;
    expect(entry.params).toEqual(base.params);
    expect(entry.missingImages).toEqual(['logo']);
    expect(await store.contents(entry.id)).not.toContain(ref);
  });

  it('不能伪造文件、把文本或禁用选图的字段当作授权，也不保存坏的图片', async () => {
    const { store, grants } = open();
    const src = join(root, 'bad.png');
    writeFileSync(src, 'not an image');
    const bad = `file:${grants.grant(src)}`;
    const invalid: Record<string, string>[] = [
      { logo: bad }, { logo: `file:${'b'.repeat(36)}` }, { logo: 'file:/private.png' }, { title: bad }, { other: bad },
    ];
    for (const params of invalid) await expect(store.save({ ...base, params })).rejects.toThrow();
    expect(await store.list()).toEqual([]);
  });

  it('拒绝用图片名指定路径、覆盖已有值、无效编码和超量的预设', async () => {
    const { store } = open();
    const file = join(root, 'bad.allaypreset');
    const valid = png.toString('base64');
    for (const images of [
      { '../evil': valid }, { logo: '../something.png' }, { logo: Buffer.from('not a valid image file').toString('base64') },
      { logo: valid + '!' }, { title: valid }, Object.fromEntries(Array.from({ length: 129 }, (_, n) => [`image${n}`, valid])),
    ]) {
      writeFileSync(file, JSON.stringify({ ...base, images }));
      expect(await store.importFrom(file)).toMatchObject({ ok: false });
    }
    writeFileSync(file, JSON.stringify({ ...base, extra: ' '.repeat(1024 * 1024) }));
    expect(await store.importFrom(file)).toMatchObject({ ok: false, error: 'file too large' });
    expect(await store.list()).toEqual([]);
  });
});
