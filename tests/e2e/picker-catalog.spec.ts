// T-PICK-E2E 物品、方块选择器的完整清单（docs/03-assets.md 3.7.2）：假原版 jar 里的物品定义、方块状态和语言文件
// （测试脚本现拼的 JSON 和纯色色块，不是原版文件）。选择器列出资源栈里的全部物品和方块，名字取语言表，
// 盾牌、旗帜这种按实体渲染画的物品、箱子这种方块实体都有缩略图；打开上千项的选择器时主线程没有长任务。
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { makeCatalogGame, solidPng, type ZipEntrySpec } from '../unit/helpers/resource-fixtures';
import { launchApp, makeUserDataDir, removeUserDataDir, rendererOf } from './helpers';

const ready = (page: Page) => page.waitForFunction(() => window.__allayTest?.previewUpToDate(), undefined, { timeout: 30000 });
async function dispatch(page: Page, id: string, input?: unknown) {
  const result = await page.evaluate(({ id, input }) => window.__allayTest!.dispatch(id, input), { id, input });
  if (!result.ok) throw new Error(`${id}: ${result.message}`);
  return result.output;
}

/** 填充用的物品和方块数（接近原版 26.1.2 的规模：约 1500 个物品、1170 个方块状态） */
const FILLER_ITEMS = 1500;
const FILLER_BLOCKS = 1100;

function gameEntries(): ZipEntrySpec[] {
  const json = (name: string, v: unknown): ZipEntrySpec => ({ name, data: JSON.stringify(v), method: 'deflate' });
  const png = (name: string, color: string): ZipEntrySpec => ({ name: `assets/minecraft/textures/${name}.png`, data: solidPng(color), method: 'deflate' });
  const special = (base: string, model: unknown) => ({ model: { type: 'minecraft:special', base, model } });
  const lang: Record<string, string> = {
    'item.minecraft.shield': 'Shield',
    'item.minecraft.diamond': 'Diamond',
    'block.minecraft.red_banner': 'Red Banner',
    'block.minecraft.torch': 'Torch',
    'block.minecraft.chest': 'Chest',
    'block.minecraft.stone': 'Stone',
  };
  const out: ZipEntrySpec[] = [
    { name: 'META-INF/MANIFEST.MF', data: 'Manifest-Version: 1.0\n' },
    png('block/stone', '#808080'),
    png('block/torch', '#f0c020'),
    png('item/diamond', '#20d0d0'),
    png('entity/shield/base_nopattern', '#a07040'),
    png('entity/banner/base', '#e0e0e0'),
    png('entity/chest/normal', '#a06020'),
    json('assets/minecraft/models/item/generated.json', { parent: 'builtin/generated' }),
    json('assets/minecraft/models/item/diamond.json', { parent: 'minecraft:item/generated', textures: { layer0: 'minecraft:item/diamond' } }),
    json('assets/minecraft/models/block/stone.json', { textures: { all: 'minecraft:block/stone', particle: 'minecraft:block/stone' }, elements: [{ from: [0, 0, 0], to: [16, 16, 16], faces: Object.fromEntries(['up', 'down', 'north', 'south', 'east', 'west'].map((f) => [f, { texture: '#all', cullface: f }])) }] }),
    json('assets/minecraft/models/block/torch.json', { textures: { torch: 'minecraft:block/torch', particle: 'minecraft:block/torch' }, elements: [{ from: [7, 0, 7], to: [9, 10, 9], faces: Object.fromEntries(['up', 'down', 'north', 'south', 'east', 'west'].map((f) => [f, { texture: '#torch' }])) }] }),
    json('assets/minecraft/models/block/chest.json', { textures: { particle: 'minecraft:block/stone' } }),
    json('assets/minecraft/models/item/shield.json', { gui_light: 'front', display: { gui: { rotation: [15, -25, -5], translation: [2, 3, 0], scale: [0.65, 0.65, 0.65] } } }),
    json('assets/minecraft/models/item/template_banner.json', { gui_light: 'front', display: { gui: { rotation: [30, 20, 0], translation: [0, -3.25, 0], scale: [0.53, 0.53, 0.53] } } }),
    json('assets/minecraft/models/item/chest.json', { display: { gui: { rotation: [30, 45, 0], translation: [0, 0, 0], scale: [0.625, 0.625, 0.625] } } }),
    json('assets/minecraft/items/shield.json', special('minecraft:item/shield', { type: 'minecraft:shield' })),
    json('assets/minecraft/items/red_banner.json', special('minecraft:item/template_banner', { type: 'minecraft:banner', color: 'red' })),
    json('assets/minecraft/items/chest.json', special('minecraft:item/chest', { type: 'minecraft:chest', texture: 'minecraft:normal' })),
    json('assets/minecraft/items/diamond.json', { model: { type: 'minecraft:model', model: 'minecraft:item/diamond' } }),
    json('assets/minecraft/items/stone.json', { model: { type: 'minecraft:model', model: 'minecraft:block/stone' } }),
    json('assets/minecraft/items/torch.json', { model: { type: 'minecraft:model', model: 'minecraft:item/diamond' } }),
    json('assets/minecraft/blockstates/stone.json', { variants: { '': { model: 'minecraft:block/stone' } } }),
    json('assets/minecraft/blockstates/torch.json', { variants: { '': { model: 'minecraft:block/torch' } } }),
    json('assets/minecraft/blockstates/chest.json', { variants: { '': { model: 'minecraft:block/chest' } } }),
  ];
  for (let i = 0; i < FILLER_ITEMS; i++) {
    out.push(json(`assets/minecraft/items/filler_${i}.json`, { model: { type: 'minecraft:model', model: 'minecraft:item/diamond' } }));
    lang[`item.minecraft.filler_${i}`] = `Filler Item ${i}`;
  }
  for (let i = 0; i < FILLER_BLOCKS; i++) out.push(json(`assets/minecraft/blockstates/filler_block_${i}.json`, { variants: { '': { model: 'minecraft:block/stone' } } }));
  out.push(json('assets/minecraft/lang/en_us.json', lang));
  return out;
}

async function pickerScenario(run: (page: Page) => Promise<void>) {
  test.setTimeout(150000);
  const dir = makeUserDataDir();
  const appData = join(dir, 'fake-appdata');
  makeCatalogGame(join(appData, '.minecraft'), '26.1.2', '2026-03-01T00:00:00+00:00', gameEntries());
  writeFileSync(join(dir, 'settings.json'), JSON.stringify({ formatVersion: 1, ui: { onboardingCompleted: true }, resources: { vanilla: { consent: true, enabled: true, dir: null }, packs: [] } }));
  const { app, page } = await launchApp(dir, { ALLAY_E2E_GAME_APPDATA: appData, ALLAY_E2E_PROJECT_PATH: join(dir, 'picker.allay') });
  try {
    await expect.poll(() => page.evaluate(() => window.__allayTest!.resourceState()?.detecting === false && window.__allayTest!.resourceState()?.hasAssets === true), { timeout: 30_000 }).toBe(true);
    await ready(page);
    await dispatch(page, 'animNew', { blank: true, duration: 1, output: { width: 216, height: 216, fps: 24 } });
    await run(page);
  } catch (error) {
    await page.screenshot({ path: test.info().outputPath('failure.png') }).catch(() => undefined);
    throw error;
  } finally {
    await app.close();
    removeUserDataDir(dir);
  }
}

const pickerList = (page: Page) => page.getByRole('listbox', { name: /^(物品|Items|方块|Blocks)$/ });
const search = (page: Page) => page.getByRole('textbox', { name: /按名称或 ID 搜索|Search by name or ID/ });

test('T-PICK-E2E-1 物品选择器列出资源栈里的全部物品：名字取语言表（没有时取名称表），盾牌、旗帜有缩略图，按创造物品栏分组', async () => {
  await pickerScenario(async (page) => {
    await dispatch(page, 'animAddLayer', { type: 'item' });
    const trigger = page.getByTestId('anim-layer-item');
    await trigger.click();
    // 第一组是建筑方块（创造物品栏的第一个标签页）
    await expect(pickerList(page).getByText('建筑方块')).toBeVisible({ timeout: 10_000 });
    for (const [q, id, name] of [['盾牌', 'minecraft:shield', '盾牌'], ['红色旗帜', 'minecraft:red_banner', '红色旗帜'], ['Filler Item 1499', 'minecraft:filler_1499', 'Filler Item 1499']] as const) {
      await search(page).fill(q);
      const cell = page.getByTestId(`pick-${id}`);
      await expect(cell).toHaveAttribute('aria-label', name);
      await expect(cell.locator('img')).toHaveCount(1, { timeout: 15_000 });
      if (id === 'minecraft:shield') await expect(pickerList(page).getByText('战斗用品')).toBeVisible();
    }
    await page.getByTestId('pick-minecraft:filler_1499').click();
    await expect(trigger).toHaveText('Filler Item 1499');
    // 英文界面：名字取英文语言表
    await page.evaluate(() => window.allay.settings.set({ language: 'en' }));
    await trigger.click();
    await search(page).fill('shield');
    await expect(page.getByTestId('pick-minecraft:shield')).toHaveAttribute('aria-label', 'Shield');
    await page.getByTestId('pick-minecraft:shield').click();
    await expect(trigger).toHaveText('Shield');
    // 缩略图不是空的：盾牌按实体模型画出来了
    const src = await trigger.locator('img').getAttribute('src');
    expect(src).toMatch(/^blob:/);
    const ink = await page.evaluate(async (url) => {
      const img = new Image();
      img.src = url;
      await img.decode();
      const bmp = await createImageBitmap(img);
      const c = new OffscreenCanvas(bmp.width, bmp.height);
      const g = c.getContext('2d')!;
      g.drawImage(bmp, 0, 0);
      const d = g.getImageData(0, 0, bmp.width, bmp.height).data;
      let n = 0;
      for (let i = 3; i < d.length; i += 4) if (d[i]! > 200) n++;
      return n / (bmp.width * bmp.height);
    }, src!);
    expect(ink).toBeGreaterThan(0.05);
    await page.evaluate(() => window.allay.settings.set({ language: 'zh-CN' }));
  });
});

test('T-PICK-E2E-2 方块选择器列出全部方块：火把按方块模型画，箱子（方块实体）借物品图标，选中后图层用上', async () => {
  await pickerScenario(async (page) => {
    await dispatch(page, 'animAddLayer', { type: 'block' });
    const trigger = page.getByTestId('anim-layer-block');
    await trigger.click();
    for (const [q, id, name] of [['火把', 'minecraft:torch', '火把'], ['箱子', 'minecraft:chest', '箱子'], ['filler_block_1099', 'minecraft:filler_block_1099', 'Filler Block 1099']] as const) {
      await search(page).fill(q);
      const cell = page.getByTestId(`pick-${id}`);
      await expect(cell).toHaveAttribute('aria-label', name);
      await expect(cell.locator('img')).toHaveCount(1, { timeout: 15_000 });
    }
    await search(page).fill('火把');
    await page.getByTestId('pick-minecraft:torch').click();
    await expect(trigger).toHaveText('火把');
    const { text } = (await dispatch(page, 'animGet')) as { text: string };
    expect(JSON.parse(text).layers[0]).toMatchObject({ type: 'block', block: 'minecraft:torch' });
  });
});

test('T-PICK-E2E-3 打开上千项的物品选择器、滚动和搜索：主线程没有超过 50 ms 的长任务', async () => {
  await pickerScenario(async (page) => {
    await dispatch(page, 'animAddLayer', { type: 'item' });
    // 清单和语言表先取好（资源栈稳定后），量的是打开选择器本身
    await page.waitForTimeout(1000);
    await page.evaluate(() => {
      const w = window as unknown as { __longTasks: number[]; __taskLog: string[]; __phase: string };
      w.__longTasks = [];
      w.__taskLog = [];
      w.__phase = 'open';
      new PerformanceObserver((list) => {
        for (const e of list.getEntries()) {
          w.__longTasks.push(Math.round(e.duration));
          w.__taskLog.push(`${w.__phase}:${Math.round(e.duration)}`);
        }
      }).observe({ type: 'longtask' });
    });
    const phase = (name: string) => page.evaluate((n) => ((window as unknown as { __phase: string }).__phase = n), name);
    await page.getByTestId('anim-layer-item').click();
    const list = pickerList(page);
    await expect(list.getByRole('option').first()).toBeVisible();
    await page.waitForTimeout(800);
    await phase('scroll');
    for (let i = 0; i < 10; i++) {
      await list.hover();
      await page.mouse.wheel(0, 600);
      await page.waitForTimeout(50);
    }
    await page.waitForTimeout(800);
    await phase('search');
    await search(page).fill('filler');
    await page.waitForTimeout(800);
    await phase('clear');
    await search(page).fill('');
    await page.waitForTimeout(1500);
    const longTasks = await page.evaluate(() => (window as unknown as { __longTasks: number[] }).__longTasks);
    test.info().annotations.push({ type: 'perf', description: `renderer=${await rendererOf(page)} longTasks=${JSON.stringify(await page.evaluate(() => (window as unknown as { __taskLog: string[] }).__taskLog))}` });
    expect(longTasks.filter((d) => d > 50)).toEqual([]);
  });
});

