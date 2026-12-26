// T-COVER-18：对照图只盖在封面的预览上，不改变工程、缩略图或导出的透明像素。
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { inflateSync } from 'node:zlib';
import { expect, test, type Page } from '@playwright/test';
import { decodePng } from '../../packages/assets/src/png-decode';
import { solidPng } from '../unit/helpers/resource-fixtures';
import { launchApp, layoutSettled, makeUserDataDir, removeUserDataDir } from './helpers';

async function dispatch(page: Page, id: string, input?: unknown) {
  const result = await page.evaluate(({ id, input }) => window.__allayTest!.dispatch(id, input), { id, input });
  if (!result.ok) throw new Error(`${id}: ${result.message}`);
  return result.output;
}

test('T-COVER-18 本机对照图可拖动、调透明度，跟随缩放滚动，不进工程与导出，换工程清空', async () => {
  test.setTimeout(120_000);
  const dir = makeUserDataDir();
  const file = join(dir, 'reference.png');
  const out = join(dir, 'out');
  writeFileSync(file, solidPng('#FF0000', 9));
  // 100% 显示时让画布比视口宽，在高分屏上也能实际滚动。
  const { app, page } = await launchApp(dir, { ALLAY_E2E_EXPORT_TARGET: out }, { args: ['--force-device-scale-factor=1'] });
  try {
    // 只替换原生文件对话框，授权、读取和显示都用实际代码。
    await app.evaluate(({ dialog }, path) => {
      (dialog as unknown as Record<string, unknown>).showOpenDialog = async () => ({ canceled: false, filePaths: [path] });
    }, file);
    const button = page.getByTestId('cover-reference-button');
    const comparison = page.getByTestId('cover-reference');
    const divider = page.getByTestId('cover-reference-divider');
    const frame = page.getByTestId('preview-frame');
    const aligned = async () => {
      const a = await frame.boundingBox();
      const b = await comparison.boundingBox();
      return a && b && Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y), Math.abs(a.width - b.width), Math.abs(a.height - b.height)) <= 1;
    };
    await page.waitForFunction(() => window.__allayTest?.previewUpToDate());
    await expect(button).toHaveCount(0);
    await dispatch(page, 'animNew', { blank: true });
    await layoutSettled(page);
    await expect(button).toHaveCount(0);
    await dispatch(page, 'coverNew', { name: 'Compare', blank: true });
    await layoutSettled(page);
    const before = await dispatch(page, 'animGet');
    await button.click();
    await expect(divider).toHaveAttribute('aria-valuenow', '50');
    await expect.poll(aligned).toBe(true);
    await expect(comparison.locator('img')).toHaveJSProperty('naturalWidth', 16);
    const rect = (await frame.boundingBox())!;
    const y = rect.y + rect.height / 2;
    await page.mouse.move(rect.x + rect.width / 2, y);
    await page.mouse.down();
    await page.mouse.move(rect.x + rect.width * 0.75, y, { steps: 6 });
    await page.mouse.up();
    await expect(divider).toHaveAttribute('aria-valuenow', '75');
    await divider.press('Shift+ArrowLeft');
    await expect(divider).toHaveAttribute('aria-valuenow', '65');
    await divider.dblclick();
    await expect(divider).toHaveAttribute('aria-valuenow', '50');
    // 鼠标在参考图覆盖的区域依然点到画布编辑层。
    expect(await page.evaluate(([x, y]) => !!document.elementFromPoint(x!, y!)?.closest('[data-testid="anim-stage-overlay"]'), [rect.x + rect.width * 0.25, y])).toBe(true);

    await button.click();
    writeFileSync(file, solidPng('#00FF00', 12));
    await page.getByTestId('cover-reference-replace').click();
    await expect(comparison.locator('img')).toHaveJSProperty('naturalHeight', 12);
    const opacity = page.getByTestId('cover-reference-opacity').getByRole('slider');
    await opacity.press('ArrowLeft');
    await expect(comparison.locator('img')).toHaveCSS('opacity', '0.99');
    await page.keyboard.press('Escape');
    await page.getByTestId('preview-zoom').click();
    await page.getByRole('menuitemradio', { name: /100%/ }).click();
    await page.keyboard.press('Escape');
    await layoutSettled(page);
    await frame.evaluate((el) => el.parentElement!.scrollTo(80, 40));
    await expect.poll(() => frame.evaluate((el) => el.parentElement!.scrollLeft)).toBeGreaterThan(0);
    await expect.poll(aligned).toBe(true);
    expect(await dispatch(page, 'animGet')).toEqual(before);
    expect(await page.getByTestId('cover-mini-canvas').evaluate((c: HTMLCanvasElement) => c.getContext('2d')!.getImageData(20, 45, 1, 1).data[3])).toBe(0);

    await page.getByTestId('topbar-export').click();
    const transparent = page.getByTestId('cover-export-transparent');
    if ((await transparent.getAttribute('aria-checked')) !== 'true') await transparent.click();
    await page.getByTestId('cover-export-start').click();
    await expect(page.getByTestId('cover-export-done')).toBeVisible({ timeout: 30_000 });
    const png = await decodePng(new Uint8Array(readFileSync(join(out, 'Compare.png'))), async (z) => new Uint8Array(inflateSync(z)));
    expect(png.data.some((v, i) => i % 4 === 3 && v > 0)).toBe(false);
    await page.keyboard.press('Escape');
    await page.getByTestId('cover-reference-close').click();
    await expect(comparison).toHaveCount(0);
    await button.click();
    await expect(divider).toBeVisible();
    await dispatch(page, 'coverNew', { name: 'Next', blank: true });
    await expect(comparison).toHaveCount(0);
    await expect(page.getByTestId('cover-reference-close')).toHaveCount(0);
  } finally {
    await app.close();
    removeUserDataDir(dir);
  }
});
