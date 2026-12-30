import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { FileGrants } from '../../apps/desktop/src/main/file-grants';
import { ChannelStyleStore } from '../../apps/desktop/src/main/templates/channel-style-store';
import { IPC_ARGS } from '../../apps/desktop/src/shared/ipc-contract';
import { asTexture, bindStyle, captureStyle, emptyStyle, planStyle, styleBindings } from '../../apps/desktop/src/renderer/features/style/channel-style';
import { distributeMedia, editVariant, pasteTextRows, variantSnapshots, writeTextRows, type BatchDraft } from '../../apps/desktop/src/renderer/features/style/variants';
import { defaultParams, parseManifest, type ParamDef, type ParamValues } from '../../packages/template-sdk/src/index';
import endScreen from '../../packages/templates/end-screen/manifest.json';
import intro from '../../packages/templates/intro-logo/manifest.json';
import nameplate from '../../packages/templates/nameplate/manifest.json';
import versus from '../../packages/templates/versus-screen/manifest.json';
import { solidPng } from './helpers/resource-fixtures';

const data = Buffer.from(solidPng('#2277cc'));
const digest = createHash('sha256').update(data).digest('hex');
const style = { ...emptyStyle('Test'), channel: 'Host', tagline: 'Studio', primary: '#ABCDEF', foreground: '#FFDDEEAA' };
const ref = 'file:5a032fea-ae43-4ecf-a68e-0780f8919f65';
const source = (raw: unknown) => {
  const parsed = parseManifest(raw);
  if (!parsed.ok) throw new Error('invalid fixture');
  const { id, version, params } = parsed.manifest;
  return { ref: { id, version }, params: params!, hidden: [] as string[] };
};

describe('T-TPL-STYLE 风格库与授权边界', () => {
  let dir: string;
  const open = () => {
    const grants = new FileGrants();
    const store = new ChannelStyleStore(dir, grants, { read: async (id) => id === digest ? data : null });
    return { store, grants };
  };
  beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'template-style-')); });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  it('重启后只从本机副本重签授权，图片去重且删除风格不破坏其他工程', async () => {
    const first = open();
    const path = join(dir, 'original-private.png');
    writeFileSync(path, data);
    const logo = `file:${first.grants.grant(path)}`;
    const saved = await first.store.save({ id: null, style: { ...style, logo, avatar: logo, outro: source(endScreen).ref } });
    rmSync(path);
    expect(saved.style.logo).not.toBe(logo);
    expect(saved.style.avatar).toBe(saved.style.logo);
    const text = readFileSync(join(dir, 'channel-styles.json'), 'utf8');
    expect(text).not.toContain('file:');
    expect(text).not.toContain('original-private');
    expect(text).toContain(digest);
    expect(readdirSync(join(dir, 'preset-images'))).toHaveLength(1);
    const next = open();
    const entry = await next.store.read(saved.id);
    expect(entry?.style.logo).not.toBe(saved.style.logo);
    expect(entry?.style.outro).toEqual(source(endScreen).ref);
    expect(entry?.missing).toEqual([]);
    const local = next.grants.resolve(entry!.style.logo.slice(5))!;
    expect(await next.store.skinTexture(digest)).toBe(entry?.style.logo);
    expect(await next.store.skinTexture('a'.repeat(64))).toBeNull();
    expect(await next.store.remove(saved.id)).toBe(true);
    expect(await next.store.read(saved.id)).toBeNull();
    expect(readFileSync(local)).toEqual(data);
  });

  it('不加载被替换的图片，保留文字和配色', async () => {
    const { store, grants } = open();
    const ref = await store.skinTexture(digest);
    const entry = await store.save({ id: null, style: { ...style, avatar: ref! } });
    writeFileSync(grants.resolve(ref!.slice(5))!, solidPng('#22FF55'));
    expect(await open().store.read(entry.id)).toMatchObject({ missing: ['avatar'], style: { avatar: '', channel: 'Host', primary: style.primary } });
  });

  it('多选图片只接收主进程对话框选择的普通图片，授权按原顺序且不返回路径', async () => {
    const { store, grants } = open();
    const paths = ['b.png', 'a.png'].map((name) => join(dir, name));
    for (const path of paths) writeFileSync(path, data);
    expect(IPC_ARGS['channelStyles:pickImages'].safeParse([paths]).success).toBe(false);
    const files = await store.grantImages(paths);
    expect(files.map((f) => f.name)).toEqual(['b.png', 'a.png']);
    expect(files.map((f) => grants.resolve(f.ref))).toEqual(paths);
    expect(JSON.stringify(files)).not.toContain(dir);
    await expect(store.grantImages(Array<string>(21).fill(paths[0]!))).rejects.toThrow();
    writeFileSync(paths[1]!, 'bad');
    await expect(store.grantImages(paths)).rejects.toThrow();
  });

  it('多次写入串行，更新、删除与新增互不覆盖，删除后不能凭旧 ID 覆盖', async () => {
    const { store } = open();
    const [a, b] = await Promise.all([store.save({ id: null, style }), store.save({ id: null, style: { ...style, name: 'B' } })]);
    expect(a.id).not.toBe(b.id);
    await store.save({ id: b.id, style: { ...style, name: 'updated' } });
    expect(await store.list()).toEqual([{ id: b.id, name: 'updated' }, { id: a.id, name: style.name }]);
    await store.remove(a.id);
    await expect(store.save({ id: a.id, style })).rejects.toThrow();
    expect(await store.list()).toHaveLength(1);
  });

  it('不允许伪造授权、路径和无效数据。损坏的库不会被覆盖', async () => {
    const { store } = open();
    const request = { id: null, style };
    expect(IPC_ARGS['channelStyles:save'].safeParse([request]).success).toBe(true);
    for (const extra of [
      { logo: '../secret.png' }, { avatar: 'file:/private/photo.png' }, { logo: 'asset:logo.png' },
      { skin: { source: 'user', id: '../../private', model: 'wide' } }, { heading: { family: 'system:sans' } },
      { outro: { id: 'user.test', version: '../x' } }, { mappings: { 'user.test': { name: 'unknown' } } },
      { path: 'C:/x' }, { name: ' ' },
    ]) expect(IPC_ARGS['channelStyles:save'].safeParse([{ id: null, style: { ...style, ...extra } }]).success).toBe(false);
    await expect(store.save({ id: null, style: { ...style, logo: ref } })).rejects.toThrow();
    const path = join(dir, 'channel-styles.json');
    for (const invalid of ['{', '{"formatVersion":2}', JSON.stringify({ formatVersion: 1, styles: [{ ...style, id: 'a'.repeat(32), logo: ref }] })]) {
      writeFileSync(path, invalid);
      await expect(store.save(request)).rejects.toThrow();
      expect(readFileSync(path, 'utf8')).toBe(invalid);
    }
  });
});

describe('T-TPL-STYLE 跨模板映射', () => {
  it('从真实片头提取，套用到名牌和片尾，仅改兼容字段，保留时长和未映射的片尾文案', () => {
    const a = source(intro);
    const original = { ...defaultParams(a.params), name: 'Creator', tagline: 'Materials', logo: ref, nameColor: '#AABBCC' };
    const captured = captureStyle(a, original, style);
    expect(captured).toMatchObject({ channel: 'Creator', tagline: 'Materials', logo: ref, foreground: '#AABBCC' });
    const b = source(nameplate);
    const second = planStyle(b, defaultParams(b.params), captured, null);
    expect(second.patch).toMatchObject({ name: 'Creator', role: 'Materials', nameColor: '#AABBCC', accent: style.primary });
    expect(second.patch).not.toHaveProperty('hold');
    expect(second.patch).not.toHaveProperty('skin');
    const c = source(endScreen);
    const ending = planStyle(c, defaultParams(c.params), { ...captured, avatar: ref }, null);
    expect(ending.patch).toMatchObject({ avatar: ref, titleColor: '#AABBCC', ringColor: style.primary });
    expect(ending.patch).not.toHaveProperty('title');
  });

  it('显式映射仅对同模板生效，跨版本校验兼容性，隐藏和未允许选图的参数不能写', () => {
    const target = source(nameplate);
    const name = target.params.find((def) => def.key === 'name')!;
    const mapped = bindStyle(style, target.ref.id, name, 'tagline');
    expect(planStyle(target, {}, mapped, null).patch.name).toBe(style.tagline);
    const updated = { ...target, ref: { ...target.ref, version: '2.0.0' }, params: [{ ...name, type: 'color', default: '#000000' } as ParamDef] };
    expect(planStyle(updated, {}, mapped, null).patch).toEqual({});
    expect(planStyle(source(intro), {}, mapped, null).patch.name).toBe(style.channel);
    const keep = bindStyle(style, target.ref.id, name, 'keep');
    expect(planStyle(target, {}, keep, null).patch).not.toHaveProperty('name');
    expect(bindStyle(keep, target.ref.id, name, 'channel').mappings).toEqual({});
    const locked = { ...source(intro), hidden: ['name'], params: source(intro).params.map((p) => p.type === 'texture' ? { ...p, allowFile: false } : p) };
    expect(styleBindings(locked, style).map((b) => b.def.key)).not.toContain('logo');
    expect(planStyle(locked, {}, mapped, null).patch).not.toHaveProperty('name');
    expect(captureStyle(source(intro), { logo: 'asset:logo.png' }, style).logo).toBe('');
  });

  it('旧皮肤字段按需取得图片，结构化字段保留模型，多人角色不被统一覆盖', () => {
    const user = { source: 'user' as const, id: digest, model: 'slim' as const };
    const current = { ...style, skin: user };
    expect(planStyle(source(nameplate), {}, current, null).needsSkin).toBe(true);
    expect(planStyle(source(nameplate), {}, current, ref).patch.skin).toBe(ref);
    expect(asTexture({ source: 'default', model: 'slim' }, null)).toBe('minecraft:entity/player/slim/alex');
    const target = { ...source(nameplate), params: [{ key: 'skin', type: 'skin', label: 'skin', default: user }] as ParamDef[] };
    expect(planStyle(target, {}, current, null).patch.skin).toEqual(user);
    const absent = planStyle(target, { skin: { source: 'default', model: 'wide' } }, current, null, false);
    expect(absent.needsSkin).toBe(true);
    expect(absent.patch).not.toHaveProperty('skin');
    const multi = source(versus);
    const skinA = multi.params.find((p) => p.key === 'skinA')!;
    const patch = planStyle(multi, {}, bindStyle(current, multi.ref.id, skinA, 'skin'), ref).patch;
    expect(patch.skinA).toBe(ref);
    expect(patch).not.toHaveProperty('skinB');
  });

  it('按 SDK 清洗透明度，按码点截断文字并指出被截字段', () => {
    const target = source(nameplate);
    const { patch, truncated } = planStyle(target, {}, { ...style, channel: '🌙'.repeat(33) }, null);
    expect(patch.name).toBe('🌙'.repeat(32));
    expect(truncated).toEqual(['name']);
    expect(patch.nameColor).toBe('#FFDDEE');
  });
});

describe('T-TPL-STYLE 批量数据', () => {
  const defs = source(nameplate).params;
  const text = defs.filter((def) => def.type === 'text');
  it('支持表格和单列粘贴，拒绝超限、额外列和把路径粘到非文字字段', () => {
    expect(pasteTextRows('一\t甲\r\n二\r\n三\t\r\n', text, 3)).toEqual({ rows: [{ name: '一', role: '甲' }, { name: '二' }, { name: '三', role: '' }] });
    expect(pasteTextRows('一\n二', text, 1)).toEqual({ issue: 'rowLimit', line: 2 });
    expect(pasteTextRows('一\t二\t三', text, 2)).toEqual({ issue: 'columnLimit', line: 1 });
    expect(pasteTextRows('一\t二\t../logo.png', defs, 2)).toEqual({ issue: 'columnLimit', line: 1 });
    expect(pasteTextRows('一\n' + '🌙'.repeat(33), text, 2)).toEqual({ issue: 'textLimit', line: 2 });
  });
  it('修整同名文件，不修改原稿或其他版本，重置后恢复底稿参数', () => {
    const original = defaultParams(defs);
    const before = structuredClone(original);
    const a = { id: 1, name: 'a:b', changes: { name: 'Guest', skin: ref } as ParamValues };
    const b = editVariant({ ...a, id: 2, name: 'A/b' }, original, 'name', 'Player');
    const queue = variantSnapshots(defs, original, [a, b], 'en');
    expect(queue.map(({ name }) => name)).toEqual(['a_b', 'A_b (2)']);
    expect(queue[0]!.params).toMatchObject({ name: 'Guest', skin: ref, role: original.role });
    expect(queue[1]!.params).toMatchObject({ name: 'Player', skin: ref, role: original.role });
    expect(queue[0]!.params.nameFont).not.toBe(queue[1]!.params.nameFont);
    expect(editVariant(b, original, 'name', original.name!).changes).toEqual({ skin: ref });
    expect(original).toEqual(before);
  });

  it('按行分配多张头像和皮肤，额外素材自动增加版本，少选时保留已有行和手臂类型', () => {
    const original: BatchDraft = { rows: [{ id: 1, changes: { name: 'Guest' }, name: 'intro' }], active: 1, next: 2, fresh: false, styled: false };
    const key = source(endScreen).params.find((def) => def.key === 'avatar')!;
    const secondRef = ref.replace('5a0', '7b1');
    const assigned = distributeMedia(original, {}, key, [{ name: 'red.png', value: ref }, { name: 'blue.webp', value: secondRef }]);
    expect(assigned.rows).toEqual([
      { id: 1, name: 'intro', changes: { name: 'Guest', avatar: ref } },
      { id: 2, name: '02_blue', changes: { avatar: secondRef } },
    ]);
    const skin = { source: 'default' as const, model: 'slim' as const };
    const def = { key: 'skin', type: 'skin' as const, label: 'skin', default: skin };
    const picked = distributeMedia(assigned, { skin }, def, [{ name: 'Alex', value: digest }]);
    expect(picked.rows[0]!.changes.skin).toEqual({ source: 'user', model: 'slim', id: digest });
    expect(picked.rows[1]).toEqual(assigned.rows[1]);
    expect(original.rows).toEqual([{ id: 1, name: 'intro', changes: { name: 'Guest' } }]);
    expect(() => distributeMedia(original, {}, key, [{ name: 'unsafe', value: '../image.png' }])).toThrow();
    expect(() => distributeMedia(original, {}, def, [{ name: 'unsafe', value: ref }])).toThrow();
    expect(() => distributeMedia(original, {}, text[0]!, [{ name: 'unsafe', value: ref }])).toThrow();
  });

  it('先设头像再分列粘贴，按行更新保留头像，追加不动旧行', () => {
    const before = { rows: [{ id: 1, changes: { avatar: ref, name: 'A' }, name: 'temp' }], active: 1, next: 2, fresh: false, styled: true };
    const updated = writeTextRows(before, [{ name: 'First' }, { name: 'Second' }], 'name', true);
    expect(updated.rows).toEqual([
      { id: 1, name: 'temp', changes: { avatar: ref, name: 'First' } },
      { id: 2, name: '02_Second', changes: { name: 'Second' } },
    ]);
    expect(writeTextRows(updated, [{ role: 'Third' }], 'role', false)).toMatchObject({
      active: 3, next: 4, styled: true, rows: [...updated.rows, { id: 3, name: '03_Third', changes: { role: 'Third' } }],
    });
    expect(before.rows[0]!.changes).toEqual({ avatar: ref, name: 'A' });
  });
});
