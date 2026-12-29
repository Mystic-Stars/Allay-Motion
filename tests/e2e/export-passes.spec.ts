// 动画通道通过真实导出任务交给 FFmpeg，读回 PNG 核对数值、透明度、选区帧数。
import { mkdirSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { inflateSync } from 'node:zlib';
import { expect, test, type Page } from '@playwright/test';
import { decodePng } from '../../packages/assets/src/png-decode';
import { newAnimationDoc } from '../../apps/desktop/src/shared/animation/schema';
import type { ExportTaskSnapshot } from '../../apps/desktop/src/renderer/features/export/exportTasks';
import type { RenderPassRequest } from '../../packages/template-sdk/src/index';
import { launchApp, makeUserDataDir, removeUserDataDir, requirePinnedFfmpeg } from './helpers';

const output = { width: 192, height: 108, fps: 30 };
const range = { first: 9, last: 11 };
const animation = {
  ...newAnimationDoc('Pass', 'Block', { category: 'transition', duration: 1 }),
  layers: [
    { id: 's', name: 'Scene', type: 'group', composite: true, scene3d: true, props: {} },
    { id: 'back', parent: 's', name: 'Back', type: 'block', block: 'minecraft:stone', size: 400, props: { z: -300, x: -80 } },
    { id: 'front', parent: 's', name: 'Front', type: 'block', block: 'minecraft:stone', size: 300, props: { z: 200, x: 40 } },
    { id: 'fx', parent: 's', name: 'FX', type: 'fx', kind: 'smoke', count: 50, speed: 0, gravity: 0, radius: 0, size: 160, prewarm: true, props: { x: 480 } },
  ],
};
const ready = (page: Page) => page.waitForFunction(() => window.__allayTest!.previewUpToDate(), undefined, { timeout: 30_000 });

async function command<T>(page: Page, id: string, input: unknown): Promise<T> {
  const result = await page.evaluate(({ id, input }) => window.__allayTest!.dispatch(id, input), { id, input });
  if (!result.ok) throw new Error(id + ' failed: ' + result.message);
  return result.output as T;
}

async function readPass(path: string, count: number) {
  const files = readdirSync(path).sort();
  expect(files).toHaveLength(count);
  const frames = [];
  for (const [i, name] of files.entries()) {
    expect(name.endsWith('_' + String(i).padStart(5, '0') + '.png')).toBe(true);
    const image = await decodePng(readFileSync(join(path, name)), async (data) => inflateSync(data));
    expect([image.width, image.height]).toEqual([output.width, output.height]);
    frames.push((x: number) => Array.from(image.data.subarray((54 * image.width + x) * 4, (54 * image.width + x) * 4 + 4)));
  }
  return frames;
}

async function sequence(page: Page, pass: RenderPassRequest) {
  const input = { preset: 'png-sequence', quality: 'draft', output, range, pass };
  const { taskId } = await command<{ taskId: string }>(page, 'exportTask.start', input);
  const get = () => command<ExportTaskSnapshot>(page, 'exportTask.get', { taskId });
  await expect.poll(async () => (await get()).status, { timeout: 30_000 }).toMatch(/^(done|failed|canceled)$/);
  const task = await get();
  expect(task.status, JSON.stringify(task.error)).toBe('done');
  expect(task.settings).toMatchObject({ pass, range, render: 'realtime' });
  expect(task.result).toMatchObject({ frames: 3, audio: false, cutFrame: null, cutMinAlpha: null });
  expect(task.result!.path.endsWith('_' + pass.kind)).toBe(true);
  return readPass(task.result!.path, 3);
}

test('T-EXP-PASS-4 真实 PNG 单帧与区间回读，四个通道可选，已失效的选择不会生成成片', async () => {
  test.setTimeout(120_000);
  const dir = makeUserDataDir();
  const out = join(dir, 'exports');
  mkdirSync(out);
  const { app, page } = await launchApp(dir, { ALLAY_E2E_EXPORT_TARGET: out, ALLAY_FFMPEG: requirePinnedFfmpeg() });
  try {
    await ready(page);
    await command(page, 'animNew', { name: 'Pass', duration: 1, output });
    expect(await command(page, 'animSetText', { text: JSON.stringify(animation) })).toMatchObject({ ok: true });
    await page.evaluate(() => window.__allayTest!.setTime(0.5));
    await ready(page);
    await page.getByTestId('topbar-export').click();
    const png = page.getByTestId('export-preset-png-sequence');
    await expect(png).toHaveAttribute('data-state', 'ok', { timeout: 30_000 });
    await png.click();
    await page.getByTestId('export-range').click();
    await page.getByTestId('export-range-current').click();
    await page.getByTestId('export-pass').click();
    await page.getByTestId('export-pass-depth').click();
    await page.getByTestId('export-quality-draft').click();
    await page.getByTestId('export-pass-preview').click();
    const canvas = page.getByTestId('export-pass-image');
    await expect(canvas).toBeVisible({ timeout: 30_000 });
    const preview = await canvas.evaluate((el) => Array.from((el as HTMLCanvasElement).getContext('2d')!.getImageData(96, 54, 1, 1).data));
    await expect(page.getByTestId('export-filename')).toHaveValue(/_depth_15-15$/);
    await page.getByTestId('export-start').click();
    await expect(page.getByTestId('export-result')).toHaveAttribute('data-kind', 'done', { timeout: 30_000 });
    await expect(page.getByTestId('export-cutpoint')).toHaveCount(0);
    const [at] = await readPass((await page.getByTestId('export-path').textContent())!, 1);
    expect(at!(96)).toEqual(preview);
    expect(Math.abs(at!(96)[0]! - 148)).toBeLessThanOrEqual(1);
    expect(at!(96)[0]).toBeGreaterThan(at!(78)[0]!);
    expect(at!(160)).toEqual([0, 0, 0, 0]);
    await page.getByTestId('export-close').click();
    await ready(page);

    for (const px of await sequence(page, { kind: 'normal', scene: 's' })) {
      expect(Math.abs(px(96)[0]! - 128)).toBeLessThanOrEqual(1);
      expect(px(96).slice(2)).toEqual([255, 255]);
    }
    for (const px of await sequence(page, { kind: 'mask', scene: 's', layers: ['back'] })) {
      expect(px(96)).toEqual([0, 0, 0, 0]);
      expect(px(78)).toEqual([255, 255, 255, 255]);
    }
    for (const px of await sequence(page, { kind: 'fx', scene: 's', layers: ['fx'] })) {
      expect(px(96)).toEqual([0, 0, 0, 0]);
      expect(px(144)[3]).toBeGreaterThan(0);
    }
    for (const invalid of [
      { preset: 'png-sequence', pass: { kind: 'mask', scene: 's', layers: ['gone'] } },
      { preset: 'prores4444', pass: { kind: 'normal', scene: 's' } },
      { preset: 'png-sequence', render: 'high', pass: { kind: 'normal', scene: 's' } },
    ]) {
      const result = await page.evaluate((o) => window.__allayTest!.dispatch('exportTask.start', o), invalid);
      expect(result.ok).toBe(false);
    }
    expect(readdirSync(out)).toHaveLength(4);
  } finally {
    await app.close();
    removeUserDataDir(dir);
  }
});

test('T-EXP-PASS-6 多选物体逐层加入队列，两份遮罩的遮挡区域互补', async () => {
  test.setTimeout(90_000);
  const dir = makeUserDataDir();
  const out = join(dir, 'exports');
  mkdirSync(out);
  const { app, page } = await launchApp(dir, { ALLAY_E2E_EXPORT_TARGET: out, ALLAY_FFMPEG: requirePinnedFfmpeg() });
  try {
    await ready(page);
    await command(page, 'animNew', { name: 'Pass', duration: 1, output });
    expect(await command(page, 'animSetText', { text: JSON.stringify(animation) })).toMatchObject({ ok: true });
    await ready(page);
    await page.getByTestId('topbar-export').click();
    const png = page.getByTestId('export-preset-png-sequence');
    await expect(png).toHaveAttribute('data-state', 'ok', { timeout: 30_000 });
    await png.click();
    await page.getByTestId('export-range').click();
    await page.getByTestId('export-range-current').click();
    await page.getByTestId('export-pass').click();
    await page.getByTestId('export-pass-mask').click();
    await page.getByTestId('export-pass-layers').click();
    await page.getByTestId('export-pass-layer-front').click();
    await page.keyboard.press('Escape');
    await page.getByTestId('export-pass-split').click();
    const rows = page.getByTestId('export-queue-item');
    await expect(rows).toHaveCount(2);
    await expect(rows.nth(0)).toContainText('back_Back');
    await expect(rows.nth(1)).toContainText('front_Front');
    await page.getByTestId('export-start').click();
    await expect(page.getByTestId('export-result')).toHaveAttribute('data-kind', 'done', { timeout: 30_000 });
    const names = readdirSync(out).sort();
    expect(names).toHaveLength(2);
    const [back] = await readPass(join(out, names[0]!), 1);
    const [front] = await readPass(join(out, names[1]!), 1);
    expect([back!(78)[3], back!(96)[3], front!(78)[3], front!(96)[3]]).toEqual([255, 0, 0, 255]);
  } finally {
    await app.close();
    removeUserDataDir(dir);
  }
});
