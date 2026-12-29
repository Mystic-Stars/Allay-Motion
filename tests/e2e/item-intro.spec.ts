import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { decodePng } from '../../scripts/mascot-bake/png';
import { launchApp, makeUserDataDir, removeUserDataDir, requirePinnedFfmpeg } from './helpers';

// 不使用真实游戏文件。默认包的图标可以在空白用户目录下经过完整的选择、渲染和交付流程。
const localItem = 'allay:dungeons/icons/enchant_point';
const ready = (page: Page) => page.waitForFunction(() => window.__allayTest!.previewUpToDate(), undefined, { timeout: 30_000 });
const project = (page: Page) => page.evaluate(() => window.__allayTest!.project());
async function chooseItem(page: Page) {
  await page.getByTestId('item-intro-picker').click();
  await page.getByRole('textbox', { name: /按名称或 ID 搜索|Search by name or ID/ }).fill(localItem);
  const cell = page.getByTestId(`pick-${localItem}`);
  await expect(cell.locator('img')).toHaveCount(1, { timeout: 15_000 });
  const name = await cell.getAttribute('aria-label');
  await cell.click();
  return name;
}

test('T-TPL-ITEM-INTRO-3 新建页选择本机物品，确认可取消，重新生成并另存不会覆盖原文件', async () => {
  const dir = makeUserDataDir();
  const original = join(dir, 'original.allay');
  const next = join(dir, 'introduction.allay');
  writeFileSync(join(dir, 'settings.json'), JSON.stringify({ formatVersion: 1, ui: { onboardingCompleted: true, tourCompleted: true, reducedMotion: 'on' } }));
  const { app, page } = await launchApp(dir);
  try {
    await app.evaluate(({ dialog }, files) => {
      dialog.showSaveDialog = (() => Promise.resolve({ canceled: false, filePath: files.shift()! })) as typeof dialog.showSaveDialog;
    }, [original, next]);
    await ready(page);
    await page.evaluate(() => window.__allayTest!.selectTemplate('allay.builtin.nameplate', '1.0.0', { name: 'Original' }));
    await ready(page);
    await page.keyboard.press('Control+KeyS');
    await expect(page.getByTestId('project-name')).toHaveText('original');
    const saved = readFileSync(original, 'utf8');
    await page.evaluate(() => window.__allayTest!.setParams({ name: 'Unpublished' }));
    await ready(page);
    const before = await project(page);
    await page.keyboard.press('Control+KeyN');
    await page.getByTestId('start-item-intro').click();
    const label = await chooseItem(page);
    const description = page.getByTestId('item-intro-description');
    await description.fill('First line\nSecond line');
    await page.getByTestId('item-intro-toast').click();
    await expect(description).toHaveAttribute('aria-invalid', 'true');
    await expect(page.getByTestId('item-intro-edit')).toBeDisabled();
    await page.getByTestId('item-intro-specimen').click();
    await expect(page.getByTestId('style-preview')).toBeVisible({ timeout: 30_000 });
    await page.getByTestId('item-intro-dialog').screenshot({ path: test.info().outputPath('item-intro.png'), animations: 'disabled' });
    expect(await project(page)).toEqual(before);
    await page.getByTestId('item-intro-edit').click();
    await page.getByTestId('confirm-cancel').click();
    await expect(description).toHaveValue('First line\nSecond line');
    expect(await project(page)).toEqual(before);
    await page.getByTestId('item-intro-edit').click();
    await page.getByTestId('confirm-discard').click();
    await expect(page.getByTestId('item-intro-dialog')).toHaveCount(0);
    await expect(page.getByTestId('start-page')).toHaveCount(0);
    await ready(page);
    const generated = await project(page);
    expect(generated.ref?.id).toBe('allay.builtin.captioned-specimen');
    expect(generated.params).toMatchObject({ item: localItem, title: label, first: 'First line', second: 'Second line' });
    await expect(page.getByTestId('project-dirty')).toBeVisible();
    expect(await page.evaluate(() => window.__allayTest!.history())).toEqual({ past: 0, future: 0 });
    await expect.poll(() => page.evaluate(() => window.__allayTest!.transport().time)).toBeGreaterThan(0);
    await page.keyboard.press('Control+KeyS');
    await expect(page.getByTestId('project-name')).toHaveText('introduction');
    expect(readFileSync(original, 'utf8')).toBe(saved);
    expect(JSON.parse(readFileSync(next, 'utf8'))).toMatchObject({ params: { item: localItem, first: 'First line' } });
  } finally {
    await app.close();
    removeUserDataDir(dir);
  }
});

test('T-TPL-ITEM-INTRO-4 命令面板把物品弹窗插入当前动画，参数可改，一次撤销恢复原稿', async () => {
  const dir = makeUserDataDir();
  const { app, page } = await launchApp(dir);
  try {
    await ready(page);
    await page.evaluate(() => window.__allayTest!.dispatch('animNew', { blank: true, duration: 8, output: { width: 320, height: 180, fps: 24 } }));
    await ready(page);
    const before = await project(page);
    const history = await page.evaluate(() => window.__allayTest!.history());
    await page.evaluate(() => window.__allayTest!.setTime(1));
    await page.keyboard.press('Control+KeyK');
    await page.getByTestId('command-palette').locator('input').fill('itemIntro');
    await page.getByTestId('command-itemIntro').click();
    const label = await chooseItem(page);
    await page.getByTestId('item-intro-toast').click();
    await page.getByTestId('item-intro-description').fill('Use at the forge');
    await page.getByTestId('item-intro-insert').click();
    await expect(page.getByTestId('item-intro-dialog')).toHaveCount(0);
    await expect(page.getByTestId('anim-layer')).toHaveCount(1);
    await ready(page);
    expect((await project(page)).ref).toEqual(before.ref);
    expect((await page.evaluate(() => window.__allayTest!.history())).past).toBe(history.past + 1);
    const read = async () => {
      const result = await page.evaluate(() => window.__allayTest!.dispatch('animGet'));
      if (!result.ok) throw new Error(result.message);
      return JSON.parse((result.output as { text: string }).text) as { layers: unknown[] };
    };
    expect((await read()).layers).toMatchObject([{
      type: 'template', from: 1, template: { id: 'allay.builtin.advancement-toast' },
      params: { icon: localItem, header: label, title: 'Use at the forge' },
    }]);
    await page.evaluate(() => window.__allayTest!.dispatch('undo'));
    await ready(page);
    expect((await project(page)).params).toEqual(before.params);
    await page.evaluate(() => window.__allayTest!.dispatch('redo'));
    await page.getByTestId('anim-layer').dblclick();
    await page.getByTestId('param-title').fill('A new description');
    await page.getByTestId('param-title').blur();
    expect((await read()).layers[0]).toMatchObject({ params: { title: 'A new description' } });
  } finally {
    await app.close();
    removeUserDataDir(dir);
  }
});

test('T-TPL-ITEM-INTRO-5 从文件菜单生成物品提示框，经现有导出流程回读一帧 PNG', async () => {
  test.setTimeout(90_000);
  const dir = makeUserDataDir();
  const out = join(dir, 'exports');
  mkdirSync(out);
  const { app, page } = await launchApp(dir, { ALLAY_E2E_EXPORT_TARGET: out, ALLAY_FFMPEG: requirePinnedFfmpeg() });
  try {
    await ready(page);
    await page.getByTestId('project-menu').click();
    await page.getByTestId('menu-item-intro').click();
    const label = await chooseItem(page);
    await page.getByTestId('item-intro-description').fill('Level up');
    await page.getByTestId('item-intro-export').click();
    await expect(page.getByTestId('export-dialog')).toBeVisible();
    expect((await project(page)).params).toMatchObject({ item: localItem, name: label, lore: 'Level up' });
    await page.getByTestId('export-preset-png-sequence').click();
    await page.getByTestId('export-quality-draft').click();
    await page.getByTestId('export-range').click();
    await page.getByTestId('export-range-custom').click();
    await page.getByTestId('export-range-first').fill('30');
    await page.getByTestId('export-range-last').fill('30');
    await page.getByTestId('export-filename').fill('intro');
    await expect(page.getByTestId('export-start')).toBeEnabled({ timeout: 30_000 });
    await page.getByTestId('export-start').click();
    await expect(page.getByTestId('export-result')).toHaveAttribute('data-kind', 'done', { timeout: 30_000 });
    const frames = readdirSync(join(out, 'intro'));
    expect(frames).toHaveLength(1);
    const image = decodePng(readFileSync(join(out, 'intro', frames[0]!)));
    expect(image.data.some((v, i) => i % 4 === 3 && v > 0)).toBe(true);
    expect(image.data[3]).toBe(0);
  } finally {
    await app.close();
    removeUserDataDir(dir);
  }
});
