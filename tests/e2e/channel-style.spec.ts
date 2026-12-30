import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { solidPng } from '../unit/helpers/resource-fixtures';
import { launchApp, makeUserDataDir, removeUserDataDir, requirePinnedFfmpeg } from './helpers';

const ready = (page: Page) => page.waitForFunction(() => window.__allayTest?.previewUpToDate() === true, undefined, { timeout: 30_000 });
const snapshot = (page: Page) => page.evaluate(() => ({
  ref: window.__allayTest!.project().ref, params: window.__allayTest!.project().params, history: window.__allayTest!.history(),
}));
async function openStyles(page: Page) {
  await page.getByTestId('project-menu').click();
  await page.getByTestId('menu-channel-style').click();
  await expect(page.getByTestId('channel-style-dialog')).toBeVisible();
  await expect(page.getByTestId('channel-style-dialog').locator('[aria-busy="false"]')).toHaveCount(1);
}

test('T-TPL-STYLE 静帧不改工程，跨模板风格可撤销，表格批量导出取消后回到原稿', async () => {
  const dir = makeUserDataDir();
  const { app, page } = await launchApp(dir);
  try {
    await ready(page);
    expect(await page.evaluate(() => window.__allayTest!.selectTemplate('allay.builtin.nameplate', '1.0.0', { name: 'Original', role: 'Artist' }))).toBe(true);
    await ready(page);
    const initial = await snapshot(page);
    await openStyles(page);
    await page.getByTestId('style-name').fill('Series');
    await page.getByTestId('style-channel').fill('Channel');
    await page.getByTestId('style-tagline').fill('Host');
    await page.getByTestId('style-outro').click();
    await page.getByRole('option', { name: /片尾画面|End Screen/i }).click();
    await page.getByTestId('style-save').click();
    await expect.poll(() => page.evaluate(() => window.allay.channelStyles.list())).toMatchObject([{ name: 'Series' }]);
    await expect(page.getByTestId('style-preview')).toBeVisible({ timeout: 30_000 });
    expect(await page.getByTestId('style-preview').evaluate((canvas: HTMLCanvasElement) =>
      canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height).data.some((v, n) => n % 4 === 3 && v > 0))).toBe(true);
    await page.getByTestId('channel-style-dialog').screenshot({ path: test.info().outputPath('channel-style.png'), animations: 'disabled' });
    expect(await snapshot(page)).toEqual(initial);
    await page.getByTestId('style-apply').click();
    await expect(page.getByTestId('channel-style-dialog')).toHaveCount(0);
    await ready(page);
    const updated = await snapshot(page);
    expect(updated.params).toMatchObject({ name: 'Channel', role: 'Host' });
    expect(updated.history.past).toBe(initial.history.past + 1);
    await openStyles(page);
    await page.getByTestId('style-open-outro').click();
    await expect(page.getByTestId('channel-style-dialog')).toHaveCount(0);
    await ready(page);
    const ending = await snapshot(page);
    expect(ending.ref?.id).toBe('allay.builtin.end-screen');
    expect(ending.history.past).toBe(updated.history.past + 1);
    await page.evaluate(() => window.__allayTest!.dispatch('undo'));
    await ready(page);
    expect((await snapshot(page)).params).toEqual(updated.params);
    await page.evaluate(() => window.__allayTest!.dispatch('undo'));
    await ready(page);
    const restored = await snapshot(page);
    expect(restored.params).toEqual(initial.params);

    await openStyles(page);
    await page.getByTestId('style-tab-batch').click();
    await page.getByTestId('style-paste').fill('Ada\tBuilder\nLin\tDesigner');
    await page.getByTestId('style-add-text').click();
    await page.getByTestId('style-row-1').click();
    await expect(page.getByTestId('variant-params').getByTestId('param-name')).toHaveValue('Lin');
    await page.getByTestId('style-edit-all').click();
    await page.getByTestId('variant-params').getByTestId('param-role').fill('Creator');
    await page.getByTestId('variant-params').getByTestId('param-role').press('Enter');
    await page.getByTestId('style-row-0').click();
    await expect(page.getByTestId('variant-params').getByTestId('param-role')).toHaveValue('Creator');
    await page.getByTestId('style-version-save').click();
    await expect.poll(() => page.evaluate(() => window.allay.presets.list())).toMatchObject([{ params: { name: 'Ada', role: 'Creator' } }]);
    await expect(page.getByTestId('style-preview')).toBeVisible({ timeout: 30_000 });
    await page.getByTestId('channel-style-dialog').screenshot({ path: test.info().outputPath('variants.png'), animations: 'disabled' });
    await page.getByTestId('style-export').click();
    const queue = page.getByTestId('export-queue-item');
    await expect(queue).toHaveCount(2);
    await expect(queue.nth(0)).toContainText('01_Ada');
    await expect(queue.nth(1)).toContainText('02_Lin');
    await page.getByTestId('export-dismiss').click();
    await expect(page.getByTestId('export-dialog')).toHaveCount(0);
    expect(await snapshot(page)).toEqual(restored);
    await openStyles(page);
    await page.getByTestId('style-tab-batch').click();
    await expect(page.getByTestId('style-row-1')).toContainText('02_Lin');
    await page.keyboard.press('Escape');
    expect((await page.evaluate(() => window.__allayTest!.missingKeys())).filter((key) => key.includes('styleFlow'))).toEqual([]);
  } finally {
    await app.close();
    removeUserDataDir(dir);
  }
});

test('T-TPL-STYLE 批量分配头像可排序，按行保存预设，原稿未被修改', async () => {
  const dir = makeUserDataDir();
  const photos = ['red.png', 'blue.png'].map((name) => join(dir, name));
  const png = [solidPng('#E13131'), solidPng('#2222DD')];
  photos.forEach((path, n) => writeFileSync(path, png[n]!));
  const { app, page } = await launchApp(dir);
  try {
    await ready(page);
    expect(await page.evaluate(() => window.__allayTest!.selectTemplate('allay.builtin.end-screen', '1.0.0'))).toBe(true);
    await ready(page);
    const original = await snapshot(page);
    await app.evaluate(({ dialog }, files) => {
      dialog.showOpenDialog = (() => Promise.resolve({ canceled: false, filePaths: files })) as typeof dialog.showOpenDialog;
    }, photos);
    await openStyles(page);
    await page.getByTestId('style-tab-batch').click();
    await page.getByTestId('style-paste').fill('North\nSouth');
    await page.getByTestId('style-add-text').click();
    await page.getByTestId('style-assign').click();
    await page.getByTestId('variant-pick-images').click();
    const media = page.getByTestId('variant-media-row');
    await expect(media).toHaveCount(2);
    await expect(media.first()).toContainText('red.png');
    await media.first().getByRole('button').nth(1).click();
    await expect(media.first()).toContainText('blue.png');
    await page.getByTestId('variant-assign-media').click();
    await expect(page.getByTestId('variant-media-dialog')).toHaveCount(0);
    const avatar = page.getByTestId('variant-params').getByTestId('param-avatar');
    await expect(avatar).toContainText('blue.png');
    await page.getByTestId('style-paste').fill('Top\nBottom');
    await page.getByTestId('style-update-text').click();
    const title = page.getByTestId('variant-params').getByTestId('param-title');
    await expect(title).toHaveValue('Top');
    await page.getByTestId('style-batch-undo').click();
    await expect(title).toHaveValue('North');
    await page.getByTestId('style-batch-redo').click();
    await expect(title).toHaveValue('Top');
    await expect(avatar).toContainText('blue.png');
    await page.getByTestId('style-version-save').click();
    await expect.poll(() => page.evaluate(() => window.allay.presets.list())).toHaveLength(1);
    const bytes = await page.evaluate(async () => {
      const [saved] = await window.allay.presets.list();
      const value = saved?.params.avatar;
      if (typeof value !== 'string' || !value.startsWith('file:')) return [];
      return Array.from((await window.allay.files.read(value.slice(5))) ?? []);
    });
    expect(bytes).toEqual(Array.from(png[1]!));
    await page.getByTestId('style-row-1').click();
    await expect(avatar).toContainText('red.png');
    await expect(title).toHaveValue('Bottom');
    expect(await snapshot(page)).toEqual(original);
  } finally {
    await app.close();
    removeUserDataDir(dir);
  }
});

test('T-TPL-STYLE 两套文字经真实队列和 FFmpeg 导出为不同画面，不改原文件', async () => {
  test.setTimeout(90_000);
  const dir = makeUserDataDir();
  const out = join(dir, 'exports');
  mkdirSync(out);
  const project = join(dir, 'original.allay');
  const json = JSON.stringify({
    formatVersion: 1, appVersion: '0.3.0', name: 'original', template: { id: 'allay.builtin.nameplate', version: '1.0.0' },
    output: { width: 320, height: 180, fps: 24 }, export: { preset: 'png-sequence', quality: 'draft', shutterAngle: 0, key: '#00FF00' },
    params: { name: 'Original', role: '', inDuration: 0.2, hold: 0.4, outDuration: 0.1, sound: null },
    preview: { background: 'checker' }, audio: { spatial: false }, files: {}, resourceHint: [],
  });
  writeFileSync(project, json);
  const { app, page } = await launchApp(dir, {
    ALLAY_E2E_PROJECT_PATH: project, ALLAY_E2E_EXPORT_TARGET: out, ALLAY_FFMPEG: requirePinnedFfmpeg(),
  });
  try {
    await ready(page);
    await page.keyboard.press('Control+KeyO');
    await expect.poll(() => page.evaluate(() => window.__allayTest!.project().params.name)).toBe('Original');
    await ready(page);
    const before = await snapshot(page);
    await openStyles(page);
    await page.getByTestId('style-tab-batch').click();
    await page.getByTestId('style-paste').fill('A\nWinterFestival');
    await page.getByTestId('style-add-text').click();
    await page.getByTestId('style-export').click();
    await expect(page.getByTestId('export-queue-item')).toHaveCount(2);
    await expect(page.getByTestId('export-start')).toBeEnabled({ timeout: 30_000 });
    await page.getByTestId('export-start').click();
    const confirm = page.getByTestId('delivery-confirm');
    await expect(confirm.or(page.getByTestId('export-batch')).first()).toBeVisible({ timeout: 30_000 });
    if (await confirm.isVisible()) await confirm.click();
    await expect(page.getByTestId('export-result')).toHaveAttribute('data-kind', 'done', { timeout: 30_000 });
    await expect(page.getByTestId('export-batch-item')).toHaveCount(2);
    const files = (name: string) => readdirSync(join(out, name)).sort().map((file) => join(out, name, file));
    const first = files('01_A');
    const second = files('02_WinterFestival');
    expect(first.length).toBeGreaterThan(3);
    expect(second.length).toBe(first.length);
    const middle = Math.floor(first.length / 2);
    expect(readFileSync(first[0]!)).toEqual(readFileSync(second[0]!));
    expect(readFileSync(first[middle]!).equals(readFileSync(second[middle]!))).toBe(false);
    expect(readFileSync(project, 'utf8')).toBe(json);
    expect(await snapshot(page)).toEqual(before);
  } finally {
    await app.close();
    removeUserDataDir(dir);
  }
});
