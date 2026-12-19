import { mkdtemp, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createLogger } from '../../apps/desktop/src/main/logger';
import { createVanillaDownloader } from '../../apps/desktop/src/main/resources/download';
import { ResourceService } from '../../apps/desktop/src/main/resources/service';
import { SettingsStore } from '../../apps/desktop/src/main/settings-store';
import { IPC_ARGS } from '../../apps/desktop/src/shared/ipc-contract';
import { GameLangSchema, MAX_GAME_LANG_BYTES, MAX_GAME_LANG_ENTRIES } from '../../apps/desktop/src/shared/resources';
import { packMcmeta, writeFiles } from './helpers/resource-fixtures';

const zhPath = 'assets/minecraft/lang/zh_cn.json';
const enPath = 'assets/minecraft/lang/en_us.json';
let dir: string;
let svc: ResourceService;

beforeEach(async () => {
  dir = await mkdtemp(join(process.cwd(), '.k4-'));
  const log = createLogger(null, false);
  const settings = new SettingsStore(join(dir, 'settings.json'), log);
  await settings.load();
  svc = new ResourceService({
    userDataDir: dir, builtinDir: join(dir, 'builtin'), settings, log,
    downloader: createVanillaDownloader({ cacheDir: join(dir, 'cache'), packaged: false }),
    gameEnv: { platform: 'win32', appData: dir, home: dir }, onChanged: () => undefined,
  });
  await svc.init();
  await svc.detectMinecraft();
});

afterEach(async () => {
  svc.close();
  await rm(dir, { recursive: true, force: true });
});

async function addPack(name: string, files: Record<string, string>) {
  const folder = join(dir, name);
  writeFiles(folder, { 'pack.mcmeta': packMcmeta(name), ...files });
  const added = await svc.addPackFromPath(folder);
  if (!('ok' in added) || !added.ok) throw new Error('虚构资源包导入失败');
  return added.id;
}

it('T-K4-1 只返回白名单前缀的字符串，缺失语言为 null，方块名沿用长度限制', async () => {
  const keys = [
    'block.minecraft.sample', 'item.minecraft.sample', 'enchantment.sample.echo', 'effect.minecraft.sample',
    'effect.none', 'effect.duration.infinite',
    'potion.sample', 'item.modifiers.sample', 'attribute.sample', 'painting.sample.title', 'instrument.sample',
    'itemGroup.sample', 'jukebox_song.sample', 'trim_material.sample', 'trim_pattern.sample', 'upgrade.sample',
    'item.durability', 'item.unbreakable', 'item.dyed', 'item.color.custom', 'item.nbt_tags', 'firework_star.sample',
    'container.sample', 'gui.sample', 'book.sample',
  ];
  const allowed = Object.fromEntries(keys.map((key) => [key, `虚构译文 ${key}`]));
  allowed['block.minecraft.long'] = '长'.repeat(201);
  await addPack('sample', { [zhPath]: JSON.stringify({ ...allowed,
    'effect.other_thing': '忽略', 'item.other.sample': '忽略', 'x.gui.sample': '忽略', 'itemgroup.sample': '忽略', 'book.number': 42,
  }) });
  expect(await svc.gameLang()).toEqual({ zh: allowed, en: null });
  expect(await svc.blockNames()).toEqual({ zh: { 'block.minecraft.sample': allowed['block.minecraft.sample'] }, en: null });
});

it('T-K4-2 两个接口共用并发读取，切换资源包后按新 stamp 逐语言选取文件', async () => {
  const base = { 'block.minecraft.tile': '底层格', 'item.minecraft.pin': '底层针' };
  const top = { 'block.minecraft.tile': '上层格' };
  const en = { 'item.minecraft.pin': 'Sample pin' };
  await addPack('base', { [zhPath]: JSON.stringify(base), [enPath]: JSON.stringify(en) });
  const id = await addPack('top', { [zhPath]: JSON.stringify(top) });
  const stamp = svc.resourceStamp;
  const read = vi.spyOn(svc, 'read');
  const [blocks, game] = await Promise.all([svc.blockNames(), svc.gameLang()]);
  expect(game).toEqual({ zh: top, en });
  expect(blocks).toEqual({ zh: top, en: {} });
  await svc.gameLang();
  expect(read.mock.calls).toEqual([[zhPath], [enPath]]);

  await svc.setEnabled(id, false);
  expect(svc.resourceStamp).not.toBe(stamp);
  expect(await svc.gameLang()).toEqual({ zh: base, en });
  expect(await svc.blockNames()).toEqual({ zh: { 'block.minecraft.tile': '底层格' }, en: {} });
  expect(read.mock.calls).toEqual([[zhPath], [enPath], [zhPath], [enPath]]);
});

it('T-K4-3 接受 8 MiB 的文件，多一个字节只拒绝该语言', async () => {
  const table = { 'gui.sample': '测试字' };
  const json = JSON.stringify(table);
  const atLimit = json + ' '.repeat(MAX_GAME_LANG_BYTES - Buffer.byteLength(json));
  await addPack('limits', { [zhPath]: atLimit, [enPath]: atLimit + ' ' });
  expect(await svc.gameLang()).toEqual({ zh: table, en: null });
});

it('T-K4-4 通道无参数，返回契约逐语言限制条目数和 UTF-8 JSON 字节数', async () => {
  const args = IPC_ARGS['resources:gameLang'];
  expect(args.safeParse([]).success).toBe(true);
  expect(args.safeParse([enPath]).success).toBe(false);
  const many = Object.fromEntries(Array.from({ length: MAX_GAME_LANG_ENTRIES + 1 }, (_, i) => [`book.${i}`, 'a']));
  const en = { 'book.sample': 'Sample' };
  await addPack('many', { [zhPath]: JSON.stringify(many), [enPath]: JSON.stringify(en) });
  expect(await svc.gameLang()).toEqual({ zh: null, en });
  const large = { 'book.sample': '字'.repeat(Math.ceil(MAX_GAME_LANG_BYTES / 3)) };
  for (const zh of [large, many, { 'x.book.sample': '值' }, { 'book.sample': 1 }]) {
    expect(GameLangSchema.parse({ zh, en })).toEqual({ zh: null, en });
  }
});

it('T-K4-5 清单出错时只是没有资源包命名空间的名字，原版语言表照旧', async () => {
  const zh = { 'block.minecraft.tile': '底层格' };
  await addPack('base', { [zhPath]: JSON.stringify(zh), 'assets/mypack/items/ruby.json': '{}', 'assets/mypack/lang/zh_cn.json': JSON.stringify({ 'item.mypack.ruby': '红宝石' }) });
  vi.spyOn(svc, 'catalog').mockRejectedValue(new Error('清单坏了'));
  expect(await svc.gameLang()).toEqual({ zh, en: null });
});

it('T-K4-6 命名空间超过上限时默认包的 allay 也取到名字（排第一个）', async () => {
  const files: Record<string, string> = {};
  for (let i = 0; i < 80; i++) {
    const ns = `aa${String(i).padStart(2, '0')}`;
    files[`assets/${ns}/items/x.json`] = '{}';
    files[`assets/${ns}/lang/en_us.json`] = JSON.stringify({ [`item.${ns}.x`]: `X ${i}` });
  }
  files['assets/allay/items/x.json'] = '{}';
  files['assets/allay/lang/en_us.json'] = JSON.stringify({ 'item.allay.x': 'Allay X' });
  await addPack('many', files);
  const lang = await svc.gameLang();
  expect(lang.packs?.en?.['item.allay.x']).toBe('Allay X');
  expect(Object.keys(lang.packs?.en ?? {}).length).toBeLessThanOrEqual(64);
});
