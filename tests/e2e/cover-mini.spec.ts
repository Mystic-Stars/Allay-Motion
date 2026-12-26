// T-COVER-16：从 Worker 接管的实际画布取缩略图，特意在播放头静止时改最后一帧。
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { inflateSync } from 'node:zlib';
import { expect, test, type Page } from '@playwright/test';
import { decodePng } from '../../packages/assets/src/png-decode';
import { launchApp, layoutSettled, makeUserDataDir, removeUserDataDir } from './helpers';

async function dispatch(page: Page, id: string, input?: unknown) {
  const result = await page.evaluate(({ id, input }) => window.__allayTest!.dispatch(id, input), { id, input });
  if (!result.ok) throw new Error(`${id}: ${result.message}`);
  return result.output;
}

test('T-COVER-16 缩略图跟随画面，收起再展开不会停在旧帧，模拟视频时长不导出', async () => {
  test.setTimeout(120_000);
  const dir = makeUserDataDir();
  const out = join(dir, 'out');
  const { app, page } = await launchApp(dir, { ALLAY_E2E_EXPORT_TARGET: out });
  try {
    const ready = () => page.waitForFunction(() => window.__allayTest?.previewUpToDate());
    await ready();
    const mini = page.getByTestId('cover-mini');
    const canvas = page.getByTestId('cover-mini-canvas');
    const badge = page.getByTestId('cover-mini-badge');
    const toggle = page.getByTestId('cover-mini-toggle');
    const duration = page.getByTestId('cover-mini-duration');
    const center = () => canvas.evaluate((el: HTMLCanvasElement) =>
      Array.from(el.getContext('2d')!.getImageData(Math.floor(el.width / 2), Math.floor(el.height / 2), 1, 1).data));
    await expect(mini).toHaveCount(0);
    await dispatch(page, 'animNew', { blank: true });
    await layoutSettled(page);
    await expect(mini).toHaveCount(0);

    await dispatch(page, 'coverNew', { name: 'Mini', blank: true });
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.setContentSize(1120, 700));
    await layoutSettled(page);
    await expect(mini).toBeInViewport({ ratio: 1 });
    expect(await canvas.boundingBox()).toMatchObject({ width: 160, height: 90 });
    await expect(badge).toHaveText('12:34');
    const layer = await dispatch(page, 'animAddLayer', { type: 'rect' });
    const color = (value: string) => dispatch(page, 'animUpdateLayer', { layer, fields: { color: value } });
    await color('#FF0000');
    await expect.poll(center, { timeout: 30_000 }).toEqual([255, 0, 0, 255]);
    await color('#00FF00');
    await expect.poll(center, { timeout: 30_000 }).toEqual([0, 255, 0, 255]);

    await duration.click();
    await expect(badge).toHaveCount(0);
    await toggle.click();
    await expect(canvas).toHaveCount(0);
    await color('#0000FF');
    await ready();
    await toggle.click();
    await expect.poll(center, { timeout: 30_000 }).toEqual([0, 0, 255, 255]);
    await expect(badge).toHaveCount(0);
    await duration.click();
    await expect(badge).toBeVisible();

    await dispatch(page, 'animSetCanvas', { width: 360, height: 640, fps: 30 });
    await expect(canvas).toHaveAttribute('width', '51');
    await expect(canvas).toHaveAttribute('height', '90');
    await expect.poll(center, { timeout: 30_000 }).toEqual([0, 0, 255, 255]);
    await dispatch(page, 'animSetLayerFlags', { layer, hidden: true });
    await expect.poll(center, { timeout: 30_000 }).toEqual([0, 0, 0, 0]);
    await expect(badge).toBeVisible();

    // 空白透明封面只在界面上能看见角标，导出的整张图都应透明。
    await page.getByTestId('topbar-export').click();
    const transparent = page.getByTestId('cover-export-transparent');
    if ((await transparent.getAttribute('aria-checked')) !== 'true') await transparent.click();
    await page.getByTestId('cover-export-start').click();
    await expect(page.getByTestId('cover-export-done')).toBeVisible({ timeout: 30_000 });
    const png = await decodePng(new Uint8Array(readFileSync(join(out, 'Mini.png'))), async (z) => new Uint8Array(inflateSync(z)));
    expect(png.data.some((v, i) => i % 4 === 3 && v > 0)).toBe(false);
  } finally {
    await app.close();
    removeUserDataDir(dir);
  }
});
