// 使用隔离的应用目录和真实 FFmpeg。第一次取消后重启进程，第二次让引擎只画余下区间。
import { mkdirSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { inflateSync } from 'node:zlib';
import { expect, test, type Page } from '@playwright/test';
import { reviewFixtureTaskAudio, startFixtureExport } from './export-audio';
import { decodePng } from '../../packages/assets/src/png-decode';
import type { ExportTaskSnapshot } from '../../apps/desktop/src/renderer/features/export/exportTasks';
import { launchApp, makeUserDataDir, removeUserDataDir, requirePinnedFfmpeg } from './helpers';

async function command<T>(page: Page, id: string, input: unknown): Promise<T> {
  const result = await page.evaluate(({ id, input }) => window.__allayTest!.dispatch(id, input), { id, input });
  if (!result.ok) throw new Error(id + ' failed: ' + result.code);
  return result.output as T;
}

async function waitReady(page: Page) {
  await expect.poll(() => page.evaluate(() => window.__allayTest!.previewUpToDate()), { timeout: 30_000 }).toBe(true);
}

const options = {
  resume: true, fileName: 'render-checkpoint', quality: 'draft', preset: 'png-sequence',
  output: { width: 192, height: 108, fps: 30 },
  range: { first: 14, last: 24 },
};

async function exportSequence(page: Page, resume: boolean) {
  const { taskId } = await command<{ taskId: string }>(page, 'exportTask.start', { ...options, resume });
  await reviewFixtureTaskAudio(page, taskId);
  const get = () => command<ExportTaskSnapshot>(page, 'exportTask.get', { taskId });
  await expect.poll(async () => (await get()).status, { timeout: 30_000 }).toMatch(/^(done|failed|canceled)$/);
  const task = await get();
  expect(task.status, JSON.stringify(task.error)).toBe('done');
  expect(task.result).toMatchObject({ frames: 11, fps: 30 });
  return task;
}

async function pixels(path: string) {
  const files = readdirSync(path).filter((name) => name.endsWith('.png')).sort();
  expect(files).toHaveLength(11);
  const frames: Uint8Array[] = [];
  for (const name of files) {
    const png = await decodePng(readFileSync(join(path, name)), async (data) => inflateSync(data));
    expect([png.width, png.height]).toEqual([192, 108]);
    frames.push(png.data);
  }
  return Buffer.concat(frames);
}

test('T-EXP-RESUME 取消清理输出，重启后恢复前缀，逐像素与整段重画一致', async () => {
  test.setTimeout(120_000);
  const dir = makeUserDataDir();
  const out = join(dir, 'exports');
  mkdirSync(out);
  const env = { ALLAY_E2E_EXPORT_TARGET: out, ALLAY_FFMPEG: requirePinnedFfmpeg() };
  let frames: number;
  try {
    const first = await launchApp(dir, env);
    try {
      const { page } = first;
      await waitReady(page);
      await page.evaluate(() => window.__allayTest!.pauseExportAfter(5));
      const { taskId } = await command<{ taskId: string }>(page, 'exportTask.start', options);
      await reviewFixtureTaskAudio(page, taskId);
      await expect.poll(() => page.evaluate(() => window.__allayTest!.exportPausedAt()), { timeout: 30_000 }).toBe(5);
      expect(await command(page, 'exportTask.cancel', { taskId })).toEqual({ status: 'canceled' });
      expect(readdirSync(out)).toEqual([]);
      const caches = await page.evaluate(() => window.allay.export.listResumes());
      expect(caches).toMatchObject([{ name: options.fileName, total: 11, active: false, settings: { quality: 'draft', range: options.range } }]);
      frames = caches![0]!.frames;
      expect(frames).toBeGreaterThanOrEqual(5);
      expect(frames).toBeLessThanOrEqual(7);
    } finally {
      await first.app.close();
    }

    const next = await launchApp(dir, env);
    try {
      const { page } = next;
      await waitReady(page);
      await page.getByTestId('topbar-export').click();
      await page.getByTestId('export-resume-manage').click();
      await expect(page.getByTestId('export-resume-record')).toContainText(options.fileName);
      await page.getByTestId('export-resume-discard').click();
      await expect(page.getByTestId('export-resume-discard-confirm')).toBeVisible();
      await page.getByTestId('export-dismiss').click();
      await expect(page.getByTestId('export-dialog')).toHaveCount(0);
      const restored = await exportSequence(page, true);
      expect(restored.reused).toBe(frames);
      expect(await page.evaluate(() => window.allay.export.listResumes())).toEqual([]);
      const clean = await exportSequence(page, false);
      expect(clean.reused).toBe(0);
      expect(restored.result!.cutMinAlpha).toBe(clean.result!.cutMinAlpha);
      expect((await pixels(restored.result!.path)).equals(await pixels(clean.result!.path))).toBe(true);
      expect(readdirSync(out).filter((name) => name.includes('.partial'))).toEqual([]);
    } finally {
      await next.app.close();
    }
  } finally {
    removeUserDataDir(dir);
  }
});

test('T-EXP-RESUME 页面重新载入中断任务，历史设置可直接回填并续渲', async () => {
  test.setTimeout(90_000);
  const dir = makeUserDataDir();
  const out = join(dir, 'exports');
  mkdirSync(out);
  const { app, page } = await launchApp(dir, { ALLAY_E2E_EXPORT_TARGET: out, ALLAY_FFMPEG: requirePinnedFfmpeg() });
  try {
    await waitReady(page);
    await page.evaluate(() => window.__allayTest!.pauseExportAfter(5));
    const { taskId } = await command<{ taskId: string }>(page, 'exportTask.start', options);
    await reviewFixtureTaskAudio(page, taskId);
    await expect.poll(() => page.evaluate(() => window.__allayTest!.exportPausedAt()), { timeout: 30_000 }).toBe(5);
    // 不发取消，模拟旧页面无法再应答的情况。主进程必须独立回收编码器和临时文件。
    const loaded = page.waitForEvent('load');
    await page.evaluate(() => void window.allay.window.reload());
    await loaded;
    await page.getByTestId('topbar-export').waitFor();
    await waitReady(page);
    await expect.poll(() => readdirSync(out)).toEqual([]);
    const records = await page.evaluate(() => window.allay.export.listResumes());
    expect(records).toMatchObject([{ name: options.fileName, active: false, total: 11 }]);
    await page.getByTestId('topbar-export').click();
    await page.getByTestId('export-resume-manage').click();
    await page.getByTestId('export-resume-record').scrollIntoViewIfNeeded();
    await page.getByTestId('export-dialog').screenshot({ path: test.info().outputPath('resume.png'), animations: 'disabled' });
    await page.getByTestId('export-resume-restore').click();
    await expect(page.getByTestId('export-filename')).toHaveValue(options.fileName);
    await expect(page.getByTestId('export-range-first')).toHaveValue('14');
    await expect(page.getByTestId('export-range-last')).toHaveValue('24');
    await expect(page.getByTestId('export-resume-switch')).toHaveAttribute('aria-checked', 'true');
    await startFixtureExport(page);
    await expect(page.getByTestId('export-result')).toHaveAttribute('data-kind', 'done', { timeout: 30_000 });
    await expect(page.getByTestId('export-reused')).toContainText(String(records![0]!.frames));
    expect(await page.evaluate(() => window.allay.export.listResumes())).toEqual([]);
    await pixels(join(out, options.fileName));
  } finally {
    await app.close();
    removeUserDataDir(dir);
  }
});
