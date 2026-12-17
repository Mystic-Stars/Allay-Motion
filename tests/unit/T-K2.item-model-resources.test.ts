import { mkdtemp, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { createLogger } from '../../apps/desktop/src/main/logger';
import { createVanillaDownloader } from '../../apps/desktop/src/main/resources/download';
import { ResourceService } from '../../apps/desktop/src/main/resources/service';
import { SettingsStore } from '../../apps/desktop/src/main/settings-store';
import { IPC_ARGS } from '../../apps/desktop/src/shared/ipc-contract';
import { MAX_MODEL_JSON_BYTES, MAX_READ_MANY } from '../../apps/desktop/src/shared/structures';
import { makeFakeMinecraft, packMcmeta, solidPng, writeFiles, writeZip } from './helpers/resource-fixtures';

const definition = 'assets/sample/items/chip.json';
const model = 'assets/sample/models/custom/tools/chip.json';

it('T-K2-1 方块状态和模型允许子目录，物品定义只允许直接子文件，路径和批次均有上限', () => {
  const schema = IPC_ARGS['resources:readMany'];
  const valid = [definition, model, 'assets/sample/models/a.json', 'assets/sample/models/block/a/b.json',
    'assets/sample/models/item/tools/chip.json', 'assets/sample/blockstates/a.json', 'assets/sample/blockstates/a/b.json'];
  expect(schema.safeParse([valid]).success).toBe(true);
  for (const bad of ['items/nested/a.json', 'items/../a.json', 'items/a.png', 'models/custom/../a.json', 'models/item/./a.json', 'models/item//a.json', 'textures/item/a.png']) {
    expect(schema.safeParse([[`assets/sample/${bad}`]]).success).toBe(false);
  }
  for (const bad of [`/${model}`, `C:/${model}`, model.replaceAll('/', '\\'), model.replace('sample', '..'), model.replace('chip', 'a'.repeat(512))]) {
    expect(schema.safeParse([[bad]]).success).toBe(false);
  }
  expect(schema.safeParse([Array<string>(MAX_READ_MANY).fill(model)]).success).toBe(true);
  expect(schema.safeParse([Array<string>(MAX_READ_MANY + 1).fill(model)]).success).toBe(false);
});

it('T-K2-2 定义和模型逐文件取最高启用层；贴图按 ID 读取，超限或缺失的 JSON 返回 null', async () => {
  const dir = await mkdtemp(join(process.cwd(), '.k2-'));
  const builtinDir = join(dir, 'builtin');
  const log = createLogger(null, false);
  const settings = new SettingsStore(join(dir, 'settings.json'), log);
  const svc = new ResourceService({
    userDataDir: dir, builtinDir, settings, log,
    downloader: createVanillaDownloader({ cacheDir: join(dir, 'cache'), packaged: false }),
    gameEnv: { platform: 'win32', appData: dir, home: dir }, onChanged: () => undefined,
  });
  try {
    writeFiles(builtinDir, { [definition]: '"base-def"', [model]: '"base-model"' });
    const game = join(dir, '.minecraft');
    makeFakeMinecraft(game, [{ id: '1.21.4', type: 'release', releaseTime: '2024-12-03T00:00:00Z', jar: false }]);
    writeZip(join(game, 'versions', '1.21.4', '1.21.4.jar'), [
      { name: 'assets/minecraft/items/sample.json', data: '{}' }, { name: model, data: '"jar-model"' },
    ]);
    const pack = join(dir, 'pack');
    const png = solidPng('#334455');
    const large = 'assets/sample/items/large.json';
    writeFiles(pack, { 'pack.mcmeta': packMcmeta('sample'), [definition]: '"pack-def"', [model]: '"pack-model"',
      [large]: Buffer.alloc(MAX_MODEL_JSON_BYTES + 1), 'assets/sample/textures/item/tools/chip.png': png, 'assets/sample/textures/block/chip.png': png });
    await settings.load();
    await svc.init();
    await svc.setVanilla({ consent: true });
    const added = await svc.addPackFromPath(pack);
    if (!('ok' in added) || !added.ok) throw new Error('导入夹具失败');
    const read = async () => (await svc.readMany([model, large, definition, 'assets/sample/items/missing.json'])).map((b) => b && new TextDecoder().decode(b));
    expect(await read()).toEqual(['"pack-model"', null, '"pack-def"', null]);
    for (const id of ['sample:item/tools/chip', 'sample:block/chip']) expect((await svc.readTexture(id))?.png).toEqual(png);
    await svc.setEnabled(added.id, false);
    expect(await read()).toEqual(['"jar-model"', null, '"base-def"', null]);
    await svc.setVanilla({ enabled: false });
    expect(await read()).toEqual(['"base-model"', null, '"base-def"', null]);
  } finally {
    svc.close();
    await rm(dir, { recursive: true, force: true });
  }
});
