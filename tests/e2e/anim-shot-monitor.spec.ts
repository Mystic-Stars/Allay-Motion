// 对照窗必须真的从第二台相机画出画面，主画布、保存内容、历史和导出都不能跟着它变。
import { mkdirSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { decodeAllRgba } from '../export/ffmpeg';
import { archiveShot, launchApp, layoutSettled, makeUserDataDir, removeUserDataDir, requirePinnedFfmpeg } from './helpers';

const output = { width: 192, height: 108, fps: 24 };
const camera = { type: 'perspective', fov: 40 };
const shots = {
  main: 'Front',
  cameras: [{ id: 'b', name: 'Side', camera: { ...camera, motion: { keys: [{ t: 0, x: 500, fov: 40 }] } } }],
  cuts: [{ t: 0, camera: 'main' }, { t: 0.125, camera: 'b' }],
};
const animation = {
  kind: 'allay-animation', formatVersion: 3, name: 'Monitor', category: 'overlay', duration: 0.25,
  layers: [
    { id: 'stage', name: 'Stage', type: 'group', composite: true, scene3d: true, camera, shots, props: {} },
    { id: 'subject', name: 'Box', type: 'block', block: 'minecraft:stone', parent: 'stage', size: 320,
      props: { x: { keys: [{ t: 0, v: 0 }, { t: 0.125, v: 500 }] } } },
  ],
};
const ready = (page: Page) => page.waitForFunction(() => window.__allayTest?.previewUpToDate(), undefined, { timeout: 30_000 });
const snapshot = (page: Page) => page.evaluate(() => ({ project: window.__allayTest!.project(), history: window.__allayTest!.history() }));
const seek = (page: Page, t: number) => page.evaluate((time) => window.__allayTest!.setTime(time), t);
const mainAlpha = (page: Page, t: number) => page.evaluate(async (time) => (await window.__allayTest!.previewPixel(time, 0.5, 0.5))[3], t);

async function dispatch(page: Page, id: string, input?: unknown) {
  const result = await page.evaluate(({ id, input }) => window.__allayTest!.dispatch(id, input), { id, input });
  if (!result.ok) throw new Error(id + ' ' + result.message);
  return result.output;
}

/** 读对照窗自身的画布。渲染由隔离的 Worker 完成，这里只查已经显示的像素。 */
const monitorAlpha = (page: Page) => page.getByTestId('shot-monitor-canvas').evaluate((node) => {
  const canvas = node as HTMLCanvasElement;
  const ctx = new OffscreenCanvas(canvas.width, canvas.height).getContext('2d')!;
  ctx.drawImage(canvas, 0, 0);
  return [0.24, 0.5, 0.76].map((x) => ctx.getImageData(Math.round(canvas.width * x), Math.round(canvas.height / 2), 1, 1).data[3]);
});

test('T-ANIM-SHOTS-MONITOR 两台相机同时取景，选层和拖动后跟随播放头，关闭不改工程或导出', async () => {
  test.setTimeout(100_000);
  const dir = makeUserDataDir();
  const file = join(dir, 'monitor.allay');
  const out = join(dir, 'exports');
  mkdirSync(out);
  const { app, page } = await launchApp(dir, { ALLAY_E2E_PROJECT_PATH: file, ALLAY_E2E_EXPORT_TARGET: out, ALLAY_FFMPEG: requirePinnedFfmpeg() });
  try {
    await ready(page);
    await dispatch(page, 'animNew', { blank: true, duration: 0.25, output });
    expect(await dispatch(page, 'animSetText', { text: JSON.stringify(animation) })).toMatchObject({ ok: true });
    await seek(page, 0);
    await ready(page);
    await layoutSettled(page);
    await dispatch(page, 'saveProject');
    await expect(page.getByTestId('project-dirty')).toHaveCount(0);
    const saved = readFileSync(file);
    const before = await snapshot(page);
    const monitor = page.getByTestId('shot-monitor');
    const picture = page.getByTestId('shot-monitor-picture');
    const scene = page.locator('[data-testid="anim-layer"][data-layer="stage"]');
    await scene.click();
    await expect(monitor).toHaveCount(0);
    await page.getByTestId('anim-shot-monitor').click();
    await expect(monitor).toHaveAttribute('data-camera', 'b');
    await expect(picture).toHaveAttribute('data-time', '0', { timeout: 30_000 });
    await expect.poll(() => monitorAlpha(page)).toEqual([255, 0, 0]);
    expect(await mainAlpha(page, 0)).toBe(255);
    await archiveShot(page, test.info().outputPath('camera-monitor.png'));

    // 改选主体，原来的分镜面板已卸载，画布上的小窗仍然存在。
    await page.locator('[data-testid="anim-layer"][data-layer="subject"]').click();
    await expect(page.getByTestId('anim-shot-monitor')).toHaveCount(0);
    const pos = (await monitor.boundingBox())!;
    await page.getByTestId('shot-monitor-drag').press('ArrowLeft');
    await expect.poll(async () => (await monitor.boundingBox())!.x).toBeLessThan(pos.x);
    await seek(page, 0.125);
    await expect(picture).toHaveAttribute('data-time', '0.125');
    await expect.poll(() => monitorAlpha(page)).toEqual([0, 255, 0]);
    await page.getByTestId('shot-monitor-camera').click();
    await page.getByRole('option', { name: 'Front', exact: true }).click();
    await expect.poll(() => monitorAlpha(page)).toEqual([0, 0, 255]);
    expect(await mainAlpha(page, 0.125)).toBe(255);
    expect(await snapshot(page)).toEqual(before);

    // 小窗此时看不见画面中心的方块。导出的该帧仍应采用正式分镜 B，中心有方块。
    const { taskId } = await dispatch(page, 'exportTask.start', {
      preset: 'png-sequence', quality: 'draft', resume: false, fileName: 'actual-shot', range: { first: 3, last: 3 },
    }) as { taskId: string };
    const get = async () => await dispatch(page, 'exportTask.get', { taskId }) as { status: string; result?: { path: string } };
    await expect.poll(async () => (await get()).status, { timeout: 40_000 }).toMatch(/^(done|failed|canceled)$/);
    const completed = await get();
    expect(completed.status).toBe('done');
    const frames = readdirSync(completed.result!.path).filter((name) => name.endsWith('.png'));
    expect(frames).toHaveLength(1);
    const pixels = output.width * output.height;
    const alphas: number[] = [];
    await decodeAllRgba(join(completed.result!.path, frames[0]!), pixels * 4, (rgba) => void alphas.push(rgba[(54 * output.width + 96) * 4 + 3]!));
    expect(alphas).toEqual([255]);
    await expect.poll(() => monitorAlpha(page), { timeout: 30_000 }).toEqual([0, 0, 255]);
    await page.getByTestId('shot-monitor-camera').click();
    await page.getByRole('option', { name: /^(跟随分镜|Follow cuts)$/ }).click();
    await expect(page.getByTestId('shot-monitor-live-camera')).toHaveText('Side');
    await seek(page, 0);
    await expect(page.getByTestId('shot-monitor-live-camera')).toHaveText('Front');
    await page.getByTestId('shot-monitor-close').click();
    await expect(monitor).toHaveCount(0);
    expect(await snapshot(page)).toEqual(before);
    expect(readFileSync(file).equals(saved)).toBe(true);
    await expect(page.getByTestId('project-dirty')).toHaveCount(0);
  } finally {
    await app.close();
    removeUserDataDir(dir);
  }
});
