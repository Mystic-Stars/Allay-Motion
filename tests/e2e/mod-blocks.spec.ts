// T-STR-MOD-5（docs/structures.md 5.7.1）：从文件对话框加一个模组 jar，结构里的模组方块按它的模型画，
// 画不全的列在结构控件下面；模组物品能在物品选择器里选到。jar 现拼，没有任何模组的文件；窗口不显示。
import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { solidPng, writeZip } from '../unit/helpers/resource-fixtures';
import { launchApp, makeUserDataDir, removeUserDataDir } from './helpers';

const FACES = ['up', 'down', 'north', 'south', 'east', 'west'];
const state = (model: string) => ({ variants: { '': { model } } });
const JSONS: Record<string, unknown> = {
  'blockstates/plank.json': state('fake:block/plank'),
  'models/block/plank.json': { textures: { all: 'fake:block/plank' }, elements: [{ from: [0, 0, 0], to: [16, 16, 16], faces: Object.fromEntries(FACES.map((f) => [f, { texture: '#all', cullface: f }])) }] },
  'blockstates/door.json': state('fake:block/door'),
  'models/block/door.json': { textures: { particle: 'fake:block/plank' } },
  'models/item/knife.json': { parent: 'builtin/generated', textures: { layer0: 'fake:item/knife' } },
  'lang/zh_cn.json': { 'item.fake.knife': '假小刀' },
  'lang/en_us.json': { 'item.fake.knife': 'Fake Knife' },
};

const ready = (page: Page) => page.waitForFunction(() => window.__allayTest?.previewUpToDate() === true, undefined, { timeout: 30_000 });
async function dispatch(page: Page, id: string, input?: unknown): Promise<unknown> {
  const r = await page.evaluate(({ id, input }) => window.__allayTest!.dispatch(id, input), { id, input });
  if (!r.ok) throw new Error(`${id}: ${r.message}`);
  return r.output;
}

test('T-STR-MOD-5 加模组 jar：方块按模型画，画不全的列出数量和原因，物品选得到', async () => {
  test.setTimeout(90_000);
  const dir = makeUserDataDir();
  const jar = join(dir, 'fake-mod.jar');
  writeZip(jar, [
    { name: 'fabric.mod.json', data: '{}' },
    { name: 'com/example/Main.class', data: 'not run' },
    ...Object.entries(JSONS).map(([path, json]) => ({ name: `assets/fake/${path}`, data: JSON.stringify(json) })),
    ...['block/plank', 'item/knife'].map((t) => ({ name: `assets/fake/textures/${t}.png`, data: solidPng('#C04020') })),
  ]);
  const { app, page } = await launchApp(dir);
  try {
    await page.evaluate(() => window.allay.settings.set({ language: 'zh-CN' }));
    await ready(page);
    await dispatch(page, 'animNew', { blank: true, duration: 1, output: { width: 160, height: 96, fps: 24 } });
    const id = await page.evaluate(async () => {
      const r = await window.allay.structures.save({ name: 'Mod car', size: [3, 1, 2], palette: ['minecraft:air', 'fake:plank', 'fake:door[open=true]', 'gone:lamp'], blocks: new Uint16Array([1, 1, 2, 1, 2, 3]), order: null, dataVersion: null });
      if (!r.ok) throw new Error(r.error);
      return r.structure.id;
    });
    const layer = await dispatch(page, 'animAddLayer', { type: 'structure' });
    await dispatch(page, 'animUpdateLayer', { layer, fields: { structure: id } });
    // 没加模组：三种都画不出来
    const line = page.getByTestId('structure-report');
    await expect(line).toHaveText('3 种方块画不全（6 格）', { timeout: 15_000 });
    await ready(page);
    const before = await page.evaluate(() => window.__allayTest!.previewHash(0));

    // 只替代原生选文件窗口；对话框里能选 .jar
    await app.evaluate(({ dialog }, path) => {
      const native = dialog as unknown as Record<string, unknown>;
      native.showOpenDialog = async (_win: unknown, options: { filters?: { extensions: string[] }[] }) =>
        options.filters?.[0]?.extensions.includes('jar') ? { canceled: false, filePaths: [path] } : { canceled: true, filePaths: [] };
    }, jar);
    expect(await page.evaluate(() => window.allay.resources.addPack('zip'))).toMatchObject({ ok: true });
    await expect(line).toHaveText('2 种方块画不全（3 格）', { timeout: 15_000 });
    await ready(page);
    expect(await page.evaluate(() => window.__allayTest!.previewHash(0))).not.toBe(before);
    await line.click();
    await expect(page.getByTestId('block-report-fake:door')).toContainText('2 格');
    await expect(page.getByTestId('block-report-fake:door')).toContainText('形状由模组代码生成');
    await expect(page.getByTestId('block-report-gone:lamp')).toContainText('没有方块状态文件');
    await expect(page.getByTestId('block-report-fake:plank')).toHaveCount(0);
    await page.keyboard.press('Escape');

    await dispatch(page, 'animAddLayer', { type: 'item' });
    await page.getByTestId('anim-layer-item').click();
    await page.getByPlaceholder(/搜索/).last().fill('假小刀');
    const cell = page.getByTestId('pick-fake:knife');
    await expect(cell).toHaveAttribute('aria-label', '假小刀');
    await expect(cell.locator('img')).toHaveCount(1, { timeout: 15_000 });
  } finally {
    await app.close();
    removeUserDataDir(dir);
  }
});
