// T-COVER-25–27 版本、校对、批量与实时光影。测试只读写临时工程、脚本生成的小图和自制光影包。
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { inflateSync } from 'node:zlib';
import { expect, test, type Page } from '@playwright/test';
import { AnimationDocSchema } from '../../apps/desktop/src/shared/animation/schema';
import { decodePng } from '../../packages/assets/src/png-decode';
import { shaderFixture } from '../fixtures/shader-pack';
import { solidPng } from '../unit/helpers/resource-fixtures';
import { launchApp, makeUserDataDir, removeUserDataDir } from './helpers';

const ready = (page: Page) => page.waitForFunction(() => window.__allayTest?.previewUpToDate() === true, undefined, { timeout: 30_000 });
const read = (file: string) => decodePng(new Uint8Array(readFileSync(file)), async (z) => new Uint8Array(inflateSync(z)));
async function dispatch(page: Page, id: string, input?: unknown) {
  const result = await page.evaluate(({ id, input }) => window.__allayTest!.dispatch(id, input), { id, input });
  if (!result.ok) throw new Error(id + ' ' + result.message);
  return result.output;
}
async function current(page: Page) {
  const { text } = await dispatch(page, 'animGet') as { text: string };
  return AnimationDocSchema.parse(JSON.parse(text));
}

test('T-COVER-25/26 横竖稿保存重开、对比切换、校对原尺寸、批量导出同一套分层', async () => {
  test.setTimeout(180_000);
  const dir = makeUserDataDir();
  const out = join(dir, 'out'), image = join(dir, 'photo.png');
  writeFileSync(image, solidPng('#0376AF', 9));
  const { app, page } = await launchApp(dir, { ALLAY_E2E_PROJECT_PATH: join(dir, 'Version.allay'), ALLAY_E2E_EXPORT_TARGET: out });
  const el = (key: string) => page.getByTestId(key);
  try {
    await ready(page);
    await dispatch(page, 'coverNew', { blank: true, name: 'Version', width: 320, height: 180 });
    await ready(page);
    await el('left-tab-coverEdit').click();
    await app.evaluate(({ dialog }, path) => {
      (dialog as unknown as Record<string, unknown>).showOpenDialog = async () => ({ canceled: false, filePaths: [path] });
    }, image);
    await el('cover-change-background').click();
    await expect.poll(async () => (await current(page)).layers[0]).toMatchObject({ type: 'image', image: expect.stringMatching(/^file:/) });
    const layer = await dispatch(page, 'animAddLayer', { type: 'ellipse' });
    await dispatch(page, 'animUpdateLayer', { layer, fields: { color: '#FF0000' } });
    await el('cover-versions-toggle').click();
    await el('cover-version-size').click();
    await page.getByRole('option', { name: /9:16/ }).click();
    await el('cover-version-save').click();
    await expect(el('cover-current-version')).toContainText('B');
    expect(await page.evaluate(() => window.__allayTest!.output())).toMatchObject({ width: 1080, height: 1920 });
    await dispatch(page, 'animUpdateLayer', { layer, fields: { color: '#00FF00' } });
    await expect(el('project-dirty')).toBeVisible();
    await dispatch(page, 'saveProject');
    // 这些命令发起异步操作后就返回。工程名与文件名相同，必须等保存真正完成再新建。
    await expect(el('project-dirty')).toHaveCount(0);
    await expect(el('project-name')).toHaveText('Version');
    await dispatch(page, 'newProject');
    await expect(el('left-tab-templates')).toBeVisible();
    await dispatch(page, 'openProject');
    await expect(el('left-tab-covers')).toBeVisible();
    await ready(page);
    const reopened = await current(page);
    expect(reopened.cover?.label).toBe('B');
    expect(reopened.layers[0]).toMatchObject({ image: expect.stringMatching(/^file:/) });
    expect(reopened.cover?.versions?.[0]?.doc.layers[0]).toMatchObject({ image: expect.stringMatching(/^file:/) });
    await el('left-tab-coverEdit').click();
    await el('cover-versions-toggle').click();
    await el('cover-compare-v1').click();
    await expect(el('cover-proof-image')).toHaveCount(2, { timeout: 45_000 });
    await expect.poll(() => el('cover-proof-image').evaluateAll((imgs: HTMLImageElement[]) => imgs.map((img) => [img.naturalWidth, img.naturalHeight]))).toEqual([[1080, 1920], [320, 180]]);
    await el('cover-compare-activate').click();
    await expect(el('cover-current-version')).toContainText('A');
    await dispatch(page, 'undo');
    expect((await current(page)).cover?.label).toBe('B');
    expect(await page.evaluate(() => window.__allayTest!.output())).toMatchObject({ width: 1080, height: 1920 });
    await dispatch(page, 'redo');
    await ready(page);
    const before = await current(page);
    expect(before.cover?.label).toBe('A');
    await el('topbar-export').click();
    await el('cover-batch-toggle').click();
    await el('cover-batch-v1').check();
    await el('cover-batch-size-native').uncheck();
    await el('cover-batch-size-chosen').check();
    await page.locator('#cover-export-width').fill('192');
    await page.locator('#cover-export-height').fill('108');
    await el('cover-batch-layers').click();
    await el('cover-proof-safe').click();
    await el('cover-proof-badge').click();
    await expect(el('cover-proof-guides')).toBeVisible({ timeout: 30_000 });
    await expect.poll(() => el('cover-proof-image').evaluate((img: HTMLImageElement) => [img.naturalWidth, img.naturalHeight])).toEqual([192, 108]);
    await el('cover-export-start').click();
    await expect(el('cover-export-done')).toContainText('6', { timeout: 60_000 });
    await page.keyboard.press('Escape');
    const names = readdirSync(out).sort();
    expect(names).toHaveLength(6);
    for (const name of names) {
      const { width, height, data } = await read(join(out, name));
      expect([width, height]).toEqual([192, 108]);
      const center = 4 * (54 * width + 96);
      if (name.endsWith('_foreground.png')) expect(data[3]).toBe(0);
      else expect(data[3]).toBe(255);
      const color = name.endsWith('_background.png') ? [3, 118, 175] : name.includes('_A_') ? [255, 0, 0] : [0, 255, 0];
      expect([...data.slice(center, center + 3)]).toEqual(color);
    }
    expect(await current(page)).toEqual(before);
    expect(await page.evaluate(() => window.__allayTest!.output())).toMatchObject({ width: 320, height: 180 });
    await el('topbar-export').click();
    await el('cover-batch-toggle').click();
    await el('cover-batch-size-chosen').check();
    await page.locator('#cover-export-width').fill('144');
    await page.locator('#cover-export-height').fill('144');
    await el('cover-export-start').click();
    await expect(el('cover-export-done')).toContainText('2', { timeout: 30_000 });
    const more = readdirSync(out).filter((name) => !names.includes(name));
    expect(more).toHaveLength(2);
    expect(more.some((name) => name.includes('144x144'))).toBe(true);
    expect(more.some((name) => name.includes('320x180'))).toBe(true);
  } finally {
    await app.close().catch(() => {});
    removeUserDataDir(dir);
  }
});

test('T-COVER-27 实时光影与视频预览像素一致，路径追踪冲突和失效的光影包不写文件', async () => {
  test.setTimeout(120_000);
  const dir = makeUserDataDir();
  const out = join(dir, 'out'), game = join(dir, 'game'), root = join(game, '.minecraft', 'shaderpacks', 'Prism', 'shaders');
  mkdirSync(root, { recursive: true });
  const { data } = shaderFixture();
  data.files['final.fsh'] = '#version 120\nvoid main(){gl_FragColor=vec4(1.0,0.0,1.0,1.0);}';
  for (const [name, source] of Object.entries(data.files)) writeFileSync(join(root, name), source);
  const { app, page } = await launchApp(dir, { ALLAY_E2E_GAME_APPDATA: game, ALLAY_E2E_EXPORT_TARGET: out });
  const el = (key: string) => page.getByTestId(key);
  try {
    await ready(page);
    await dispatch(page, 'coverNew', { blank: true, name: 'Prism', width: 320, height: 180 });
    const doc = await current(page);
    await dispatch(page, 'animSetText', { text: JSON.stringify({ ...doc, layers: [{ id: 'block', type: 'block', name: 'Box', size: 500, block: 'cover:stage', state: { finish: 'turf' }, props: {} }] }) });
    await ready(page);
    await el('shaders-button').click();
    await el('shader-pack').click();
    await expect(el('shaders-button')).toHaveAttribute('data-state-on', 'true', { timeout: 30_000 });
    await page.keyboard.press('Escape');
    await ready(page);
    const preview = await page.evaluate(() => window.__allayTest!.previewPixel(0, 0.5, 0.5));
    expect(preview).toEqual([255, 0, 255, 255]);
    await el('topbar-export').click();
    await expect(el('cover-shader-status')).toContainText('Prism');
    await el('cover-export-render').click();
    await page.getByRole('option', { name: '64' }).click();
    await expect(el('cover-shader-conflict')).toBeVisible();
    await expect(el('cover-export-start')).toBeDisabled();
    await page.keyboard.press('Escape');
    await el('topbar-export').click();
    await el('cover-export-start').click();
    await expect(el('cover-export-done')).toBeVisible({ timeout: 30_000 });
    const file = await read(join(out, 'Prism.png'));
    const p = (90 * 320 + 160) * 4;
    expect([...file.data.slice(p, p + 4)]).toEqual(preview);
    await page.keyboard.press('Escape');
    writeFileSync(join(root, 'final.fsh'), '// changed');
    await el('topbar-export').click();
    await el('cover-export-start').click();
    await expect(el('cover-export-error')).toHaveText(/光影|shader/i, { timeout: 30_000 });
    expect(readdirSync(out)).toEqual(['Prism.png']);
  } finally {
    await app.close().catch(() => {});
    removeUserDataDir(dir);
  }
});
