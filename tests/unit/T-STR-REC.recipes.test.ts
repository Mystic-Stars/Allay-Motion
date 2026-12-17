import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createLogger } from '../../apps/desktop/src/main/logger';
import { createVanillaDownloader } from '../../apps/desktop/src/main/resources/download';
import { readRecipeList } from '../../apps/desktop/src/main/resources/recipes';
import { ResourceService } from '../../apps/desktop/src/main/resources/service';
import { listVersions, openVanillaLayer } from '../../apps/desktop/src/main/resources/vanilla';
import { SettingsStore } from '../../apps/desktop/src/main/settings-store';
import { IPC_ARGS } from '../../apps/desktop/src/shared/ipc-contract';
import { IPC } from '../../apps/desktop/src/shared/ipc-channels';
import { matchCrafting } from '../../apps/desktop/src/shared/recipes';
import { makeCatalogGame } from './helpers/resource-fixtures';

const a = 'test:azure', b = 'test:amber', c = 'test:clasp';
const output = { id: 'test:emblem', count: 3 };
let dir: string;
beforeEach(() => { dir = mkdtempSync(join(process.cwd(), '.allay-recipes-')); });
afterEach(() => { rmSync(dir, { recursive: true, force: true }); });

function makeGame(game: string, version: string, legacy: boolean) {
  const recipe = legacy ? 'recipes' : 'recipe';
  const tags = legacy ? 'tags/items' : 'tags/item';
  const json = (path: string, value: unknown) => ({ name: `data/minecraft/${path}.json`, data: JSON.stringify(value) });
  const entry = (name: string, type: string, args: object) => json(`${recipe}/${name}`, { type: 'minecraft:' + type, ...args });
  const result = legacy ? { item: output.id, count: 3 } : output;
  makeCatalogGame(game, version, '2030-01-01T00:00:00Z', [
    { name: 'assets/minecraft/fake.txt', data: 'fixture' },
    json(`${tags}/parts/small`, { values: [b, { id: '#absent', required: false }] }),
    json(`${tags}/parts/all`, { values: ['#parts/small', a] }),
    json(`${tags}/loop_a`, { values: ['#loop_b'] }), json(`${tags}/loop_b`, { values: ['#loop_a'] }),
    entry('offset', 'crafting_shaped', { pattern: ['   ', ' AB', '  B'], key: { A: legacy ? [{ tag: 'parts/all' }, { item: 'test:blue' }] : ['#parts/all', 'test:blue'], B: legacy ? { item: c } : c }, result }),
    entry('loose', 'crafting_shapeless', { ingredients: ['#parts/all', { item: a }], result }),
    entry('wide', 'crafting_shaped', { pattern: ['AAA'], key: { A: a }, result }),
    entry('bad', 'crafting_shapeless', { ingredients: ['#loop_a'], result }), entry('unknown', 'future', {}),
    entry('transmute', 'crafting_transmute', { input: a, material: b, result: c }),
    entry('transform', 'smithing_transform', { template: c, base: a, addition: b, result }),
    entry('trim', 'smithing_trim', { template: c, base: a, addition: b }),
    entry('heat', 'smelting', { ingredient: a, result: c }),
    { name: `data/minecraft/${recipe}/oversize.json`, data: ' '.repeat(128 * 1024 + 1) },
    { name: `data/minecraft/${recipe}/malformed.json`, data: '[' },
  ]);
}

describe('T-STR-REC 原版配方', () => {
  it.each([false, true])('T-STR-REC-1 读取夹具 jar（旧格式 %s），解析递归标签并匹配图案、镜像和平移', async (legacy) => {
    makeGame(dir, '9.8', legacy);
    const [install] = await listVersions(dir);
    const layer = await openVanillaLayer(install!);
    try {
      expect(layer.list('data/')).toEqual([]);
      expect(await layer.read(`data/minecraft/${legacy ? 'recipes' : 'recipe'}/offset.json`)).toBeNull();
      const { recipes, skipped, version } = await layer.recipes();
      expect([version, skipped, recipes.length]).toEqual(['9.8', 4, 7]);
      expect(recipes.find((r) => r.id === 'minecraft:offset')).toMatchObject({ pattern: ['AB', ' B'], key: { A: [b, a, 'test:blue'], B: [c] } });
      expect(matchCrafting([b, c, null, c], recipes)).toEqual(output);
      expect(matchCrafting([null, null, null, null, c, b, null, c, null], recipes)).toEqual(output);
      expect(matchCrafting(['test:blue', c, null, c], recipes)).toEqual(output);
      expect(matchCrafting([b, c, a, c], recipes)).toBeNull();
      expect(matchCrafting([a, a, a, null], recipes)).toBeNull();
      expect(matchCrafting([a, a, a, null, null, null, null, null, null], recipes)).toEqual(output);
      // 无序第一格可以是 a/b，第二格只能是 a。两个原料不能占用同一格。
      expect(matchCrafting([{ id: a, count: 42 }, null, null, b], recipes)).toEqual(output);
      expect(matchCrafting([b, b, null, null], recipes)).toBeNull();
      expect(matchCrafting([a, null, null, null], recipes)).toBeNull();
      expect(recipes.find((r) => r.type === 'crafting_transmute')).toMatchObject({ inputs: [[a], [b]], result: { id: c, count: 1 } });
      expect(recipes.find((r) => r.type === 'smithing_trim')).toMatchObject({ inputs: [[c], [a], [b]], result: null });
      expect(recipes.find((r) => r.type === 'smithing_transform')).toMatchObject({ inputs: [[c], [a], [b]], result: output });
      expect(recipes.find((r) => r.type === 'smelting')).toMatchObject({ inputs: [[a]], result: { id: c, count: 1 } });
    } finally { layer.close(); }
  });

  it('T-STR-REC-2 文件数量超限时返回原因，IPC 只允许无参调用', async () => {
    const result = await readRecipeList({
      list: (prefix) => prefix.endsWith('/recipe/') ? Array.from({ length: 8193 }, (_, i) => `${prefix}${i}.json`) : [],
      read: async () => null,
    }, 'test');
    expect(result).toMatchObject({ reason: 'limit-exceeded', recipes: [] });
    expect(IPC_ARGS[IPC.recipes.list].safeParse([]).success).toBe(true);
    expect(IPC_ARGS[IPC.recipes.list].safeParse(['data/minecraft/recipe/']).success).toBe(false);
  });

  it('T-STR-REC-3 按当前获准的基底缓存，切换版本或关闭原版层后更新', async () => {
    const game = join(dir, '.minecraft');
    makeGame(game, '9.8', true);
    makeGame(game, '9.9', false);
    const log = createLogger(null, false);
    const settings = new SettingsStore(join(dir, 'settings.json'), log);
    await settings.load();
    const service = new ResourceService({ userDataDir: dir, builtinDir: join(dir, 'builtin'), log, settings,
      gameEnv: { platform: 'win32', appData: dir, home: dir }, downloader: createVanillaDownloader({ cacheDir: join(dir, 'cache'), packaged: true }), onChanged: () => undefined });
    try {
      await service.init();
      await service.detectMinecraft();
      const empty = { version: null, reason: 'no-vanilla', recipes: [], skipped: 0 };
      expect(await service.listRecipes()).toEqual(empty);
      await service.addVanillaSource({ kind: 'local', gameDir: game, versionId: '9.8' });
      const [first, concurrent] = await Promise.all([service.listRecipes(), service.listRecipes()]);
      expect(first).toBe(concurrent);
      expect(first.version).toBe('9.8');
      const firstBase = service.state().vanilla.baseId!;
      const state = await service.addVanillaSource({ kind: 'local', gameDir: game, versionId: '9.9' });
      expect((await service.listRecipes()).version).toBe('9.9');
      await service.setEnabled(state.vanilla.baseId!, false);
      expect((await service.listRecipes()).version).toBe('9.8');
      await service.setEnabled(firstBase, false);
      expect(await service.listRecipes()).toEqual(empty);
      await service.setEnabled(firstBase, true);
      makeCatalogGame(game, '9.8', '2030-01-01T00:00:00Z', [{ name: 'assets/minecraft/fake.txt', data: 'replaced' }]);
      await service.detectMinecraft();
      expect(await service.listRecipes()).toEqual({ version: '9.8', recipes: [], skipped: 0 });
      await service.setVanilla({ consent: false });
      expect(await service.listRecipes()).toEqual(empty);
    } finally { service.close(); }
  });
});
