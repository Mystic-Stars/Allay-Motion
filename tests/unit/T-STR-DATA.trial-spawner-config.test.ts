import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { createLogger } from '../../apps/desktop/src/main/logger';
import { createVanillaDownloader } from '../../apps/desktop/src/main/resources/download';
import { ResourceService } from '../../apps/desktop/src/main/resources/service';
import { StructureService, UserStructureStore } from '../../apps/desktop/src/main/resources/structures';
import { readTrialSpawnerConfigs, TRIAL_SPAWNER_PREFIX } from '../../apps/desktop/src/main/resources/trial-spawner';
import { SettingsStore } from '../../apps/desktop/src/main/settings-store';
import { compound, gz, str, vanillaNbt } from './helpers/nbt-writer';
import { makeCatalogGame } from './helpers/resource-fixtures';

const config = 'minecraft:workshop/night';
const missing = 'minecraft:workshop/unknown';
const candidate = (id: string, weight?: number) => ({ data: { entity: { id } }, weight });
const panel = gz(vanillaNbt({
  size: [4, 1, 1], palette: [{ Name: 'minecraft:trial_spawner' }],
  blocks: [
    { pos: [0, 0, 0], state: 0, nbt: { normal_config: str(config) } },
    { pos: [1, 0, 0], state: 0, nbt: { normal_config: str(missing) } },
    { pos: [2, 0, 0], state: 0, nbt: { normal_config: str(missing) } },
    { pos: [3, 0, 0], state: 0, nbt: { normal_config: str(config), spawn_data: compound({ entity: compound({ id: str('test:finch') }) }) } },
  ],
}));

function makeGame(game: string, version: string, entity: string) {
  makeCatalogGame(game, version, '2030-01-01T00:00:00Z', [
    { name: 'assets/minecraft/fixture.txt', data: 'fixture' },
    { name: 'data/minecraft/structure/panel.nbt', data: panel },
    { name: 'data/minecraft/worldgen/template_pool/start.json', data: JSON.stringify({ fallback: 'minecraft:empty', elements: [
      { weight: 1, element: { element_type: 'minecraft:single_pool_element', location: 'minecraft:panel' } },
    ] }) },
    { name: 'data/minecraft/trial_spawner/workshop/night.json', data: JSON.stringify({ spawn_potentials: [
      candidate('test:wren'), candidate(entity, 7), candidate('test:moth', 7),
    ] }) },
  ]);
}

it('T-STR-DATA-9 原版零件、导入文件和拼装结果按权重补生物，缺失引用逐笼计数', async () => {
  const dir = await mkdtemp(join(process.cwd(), '.allay-spawner-'));
  const game = join(dir, '.minecraft');
  const log = createLogger(null, false);
  const settings = new SettingsStore(join(dir, 'settings.json'), log);
  const resources = new ResourceService({ userDataDir: dir, builtinDir: join(dir, 'builtin'), log, settings,
    gameEnv: { platform: 'win32', appData: dir, home: dir }, downloader: createVanillaDownloader({ cacheDir: join(dir, 'cache'), packaged: true }), onChanged: () => undefined });
  try {
    makeGame(game, '9.8', 'test:owl');
    makeGame(game, '9.9', 'test:fox');
    await settings.load();
    await resources.init();
    await resources.detectMinecraft();
    await resources.addVanillaSource({ kind: 'local', gameDir: game, versionId: '9.8' });
    const [first, concurrent] = await Promise.all([resources.trialSpawnerConfigs(), resources.trialSpawnerConfigs()]);
    expect(first).toBe(concurrent);
    const store = new UserStructureStore(dir);
    const structures = new StructureService(store, resources);
    const path = join(dir, 'panel.nbt');
    await writeFile(path, panel);
    const imported = await store.importFile(path);
    if (!('ok' in imported) || !imported.ok) throw new Error('导入夹具失败');
    const assembled = await structures.assemble({ startPool: 'minecraft:start', seed: 1 });
    if (!assembled.ok) throw new Error('拼装夹具失败');
    expect(assembled.stats.unresolvedTrialSpawnerConfigs).toBe(2);
    for (const id of ['minecraft:panel', imported.structure.id, assembled.structure.id]) {
      const data = await structures.read(id);
      expect(data?.warnings).toEqual(['有 2 个试炼刷怪笼的配置引用未解析']);
      const entries = data?.blockEntities?.map(entry => entry.data);
      expect(entries).toHaveLength(4);
      expect(entries).toContainEqual({ kind: 'trial_spawner', config, entity: 'test:owl' });
      expect(entries).toContainEqual({ kind: 'trial_spawner', config, entity: 'test:finch' });
      expect(entries?.filter(e => e.kind === 'trial_spawner' && e.config === missing)).toEqual(Array(2).fill({ kind: 'trial_spawner', config: missing }));
    }
    await resources.addVanillaSource({ kind: 'local', gameDir: game, versionId: '9.9' });
    expect((await structures.read(imported.structure.id))?.blockEntities?.[0]?.data).toEqual({ kind: 'trial_spawner', config, entity: 'test:fox' });
    await resources.setVanilla({ consent: false });
    const closed = await structures.read(imported.structure.id);
    expect(closed?.warnings).toEqual(['有 3 个试炼刷怪笼的配置引用未解析']);
    expect(closed?.blockEntities?.[0]?.data).toEqual({ kind: 'trial_spawner', config });
    expect((await structures.read(assembled.structure.id))?.blockEntities?.map(e => e.data)).toContainEqual({ kind: 'trial_spawner', config, entity: 'test:owl' });
  } finally { resources.close(); await rm(dir, { recursive: true, force: true }); }
});

it('T-STR-DATA-10 注册表跳过损坏、越界和无候选的条目，省略权重按 1 处理', async () => {
  const json = (entries: unknown[]) => JSON.stringify({ spawn_potentials: entries });
  const files = new Map(Object.entries({
    'valid.json': json([candidate('owl'), candidate('test:fox', 1)]),
    'malformed.json': '{', 'empty.json': json([]), 'bad-id.json': json([candidate('../owl')]),
    'bad-weight.json': json([candidate('test:owl', -1)]), 'too-many.json': json(Array(257).fill(candidate('test:owl'))),
  }));
  expect(await readTrialSpawnerConfigs({
    list: prefix => [...files.keys()].map(name => prefix + name),
    read: async path => new TextEncoder().encode(files.get(path.slice(TRIAL_SPAWNER_PREFIX.length))),
  })).toEqual(new Map([['minecraft:valid', 'minecraft:owl']]));
});
