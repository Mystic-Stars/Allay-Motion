// T-STR-CREATOR：真实页面、预览引擎和结构预检 Worker 之间的配合。方块和存档在临时目录现拼。
import { mkdirSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { AnimationDocSchema } from '../../apps/desktop/src/shared/animation/schema';
import { byte, compound, gz, int, list, litematic, long, str, writeNbt } from '../unit/helpers/nbt-writer';
import { COMPRESS, regionsOf } from '../unit/helpers/world-fixtures';
import { launchApp, makeUserDataDir, removeUserDataDir } from './helpers';

const ready = (page: Page) => page.waitForFunction(() => window.__allayTest?.previewUpToDate() === true, undefined, { timeout: 30_000 });
async function dispatch(page: Page, id: string, input?: unknown): Promise<unknown> {
  const r = await page.evaluate(({ id, input }) => window.__allayTest!.dispatch(id, input), { id, input });
  if (!r.ok) throw new Error(`${id}: ${r.message}`);
  return r.output;
}
async function layer(page: Page) {
  const { text } = await dispatch(page, 'animGet') as { text: string };
  const selected = AnimationDocSchema.parse(JSON.parse(text)).layers.find((l) => l.type === 'structure');
  if (!selected) throw new Error('Missing structure layer');
  return selected;
}

test('T-STR-CREATOR-1 碎裂前检查内面，旧工程超限能关掉碎裂恢复画面', async () => {
  test.setTimeout(120_000);
  const dir = makeUserDataDir();
  const bytes = gz(litematic({ name: 'Cube', regions: [{ name: 'main', pos: [0, 0, 0], size: [56, 56, 56], palette: [{ Name: 'minecraft:air' }, { Name: 'minecraft:stone' }], values: new Array<number>(56 ** 3).fill(1) }] }));
  const hash = createHash('sha256').update(bytes).digest('hex').slice(0, 32);
  const info = { id: `user:${hash}`, name: 'Cube', format: 'litematic', size: [56, 56, 56], solid: 56 ** 3, importedAt: '2026-12-28T00:00:00.000Z' };
  mkdirSync(join(dir, 'structures'), { recursive: true });
  writeFileSync(join(dir, 'structures', `${hash}.litematic`), bytes);
  writeFileSync(join(dir, 'structures', 'index.json'), JSON.stringify([info]));
  const { app, page } = await launchApp(dir);
  try {
    await ready(page);
    await dispatch(page, 'animNew', { blank: true, duration: 3, output: { width: 320, height: 180, fps: 30 } });
    await page.getByTestId('anim-add-layer').click();
    await page.getByTestId('anim-add-structure').click();
    const id = (await layer(page)).id;
    await dispatch(page, 'animUpdateLayer', { layer: id, fields: { structure: info.id, size: 8 } });
    await ready(page);
    const hash = await page.evaluate(() => window.__allayTest!.previewHash(0));
    await page.getByTestId('anim-shatter').click();
    await expect(page.getByTestId('anim-shatter-budget')).toContainText(/2,000,000|2000000/, { timeout: 30_000 });
    expect((await layer(page)).shatter).toBeUndefined();
    // 直接写入相当于打开旧文档。不能把它误报成文件找不到。
    await dispatch(page, 'animUpdateLayer', { layer: id, fields: { shatter: { at: 1 } } });
    await ready(page);
    const problem = page.getByTestId('anim-structure-budget');
    await expect(problem).toContainText(/2,000,000|2000000/, { timeout: 30_000 });
    await problem.getByRole('button').click();
    await ready(page);
    expect((await layer(page)).shatter).toBeUndefined();
    expect(await page.evaluate(() => window.__allayTest!.previewHash(0))).toBe(hash);
    await expect(problem).toBeHidden();
    expect(await page.evaluate(() => window.__allayTest!.missingKeys())).toEqual([]);
  } finally {
    await app.close();
    removeUserDataDir(dir);
  }
});

test('T-STR-CREATOR-2 导入时切换配色，显式同步时间天气，光影未启用也能改环境', async () => {
  test.setTimeout(90_000);
  const dir = makeUserDataDir();
  const save = join(dir, 'world');
  mkdirSync(join(save, 'region'), { recursive: true });
  writeFileSync(join(save, 'level.dat'), gz(writeNbt(compound({ Data: compound({ LevelName: str('Sky garden'), DayTime: long(12000n), raining: byte(1) }) }))));
  const chunk = writeNbt(compound({
    DataVersion: int(4000), xPos: int(0), zPos: int(0),
    sections: list([compound({
      Y: byte(4), block_states: compound({ palette: list([compound({ Name: str('minecraft:grass_block') })]) }),
      biomes: compound({ palette: list([str('minecraft:forest')]) }),
    })]),
  }));
  for (const [name, bytes] of Object.entries(regionsOf([{ x: 0, z: 0, type: 2, data: COMPRESS[2]!(chunk) }]))) writeFileSync(join(save, 'region', name), bytes);
  const { app, page } = await launchApp(dir);
  try {
    await app.evaluate(({ dialog }, path) => {
      dialog.showOpenDialog = (async () => ({ canceled: false, filePaths: [path] })) as unknown as typeof dialog.showOpenDialog;
    }, save);
    await ready(page);
    expect(await page.evaluate(() => window.__allayTest!.selectTemplate('allay.builtin.structure-reveal', '1.0.0'))).toBe(true);
    await ready(page);
    await page.getByTestId('param-structure').click();
    await page.getByTestId('structure-import-world').click();
    await page.getByTestId('world-open-folder').click();
    await expect(page.getByTestId('world-save')).toContainText('Sky garden');
    for (const [f, v] of [['x1', '0'], ['x2', '6'], ['y1', '64'], ['y2', '65'], ['z1', '0'], ['z2', '6']] as const) await page.getByTestId(`world-${f}`).fill(v);
    await page.getByTestId('world-inspect').click();
    await expect(page.getByTestId('world-environment')).toContainText(/森林|Forest/);
    await expect(page.getByTestId('world-sync')).toHaveAttribute('aria-checked', 'false');
    await page.getByTestId('world-tint').click();
    await page.getByRole('option', { name: /沼泽|Swamp/ }).click();
    await page.getByTestId('world-sync').click();
    await page.getByTestId('world-run').click();
    await expect(page.getByTestId('world-import')).toBeHidden();
    await expect.poll(() => page.evaluate(async () => {
      const first = (await window.allay.structures.list()).user[0];
      return first && (await window.allay.structures.read(first.id))?.biomes?.palette;
    })).toEqual(['minecraft:swamp']);
    await page.getByTestId('shaders-button').click();
    await expect(page.getByTestId('shader-enabled')).toHaveAttribute('aria-checked', 'false');
    await expect(page.getByTestId('shader-day-strip')).toHaveAttribute('aria-valuenow', '12000');
    await expect(page.getByTestId('shader-weather')).toContainText(/降雨|Rain/);
    await expect(page.getByTestId('shader-biome')).toContainText(/沼泽|Swamp/);
    await page.getByTestId('shader-dimension').getByText(/下界|Nether/).click();
    await expect(page.getByTestId('shader-weather')).toHaveCount(0);
    await page.getByTestId('shader-environment-reset').click();
    await expect(page.getByTestId('shader-weather')).toContainText(/跟随雨雪|Follow rain/);
    expect(await page.evaluate(() => window.__allayTest!.missingKeys())).toEqual([]);
  } finally {
    await app.close();
    removeUserDataDir(dir);
  }
});
