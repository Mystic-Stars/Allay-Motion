// T-ANIM-PERF：实际的预览 Worker、选框和导出 Worker。两次标准画质导出都重新画，用 FFmpeg 解开每张 PNG 比较 RGBA。
import { mkdirSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { decodeAllRgba } from '../export/ffmpeg';
import { archiveShot, launchApp, layoutSettled, makeUserDataDir, removeUserDataDir, requirePinnedFfmpeg } from './helpers';

const output = { width: 320, height: 180, fps: 24 };
const time = 0.125;
const ready = (page: Page) => page.waitForFunction(() => window.__allayTest?.previewUpToDate() === true, undefined, { timeout: 30_000 });
const snapshot = (page: Page) => page.evaluate(() => ({ project: window.__allayTest!.project(), history: window.__allayTest!.history() }));
async function dispatch(page: Page, id: string, input?: unknown) {
  const r = await page.evaluate(({ id, input }) => window.__allayTest!.dispatch(id, input), { id, input });
  if (!r.ok) throw new Error(id + ': ' + r.message);
  return r.output;
}

/** 分层预览不修改工程 revision，因此等实际装载次数变化。 */
async function changeView(page: Page, testId: string) {
  const before = await page.evaluate(() => window.__allayTest!.previewLoads());
  await page.getByTestId(testId).click();
  await page.waitForFunction((before) => window.__allayTest!.previewLoads() > before, before);
  await ready(page);
}

async function exportFrames(page: Page, fileName: string) {
  const { taskId } = await dispatch(page, 'exportTask.start', { fileName, preset: 'png-sequence', quality: 'standard', shutterAngle: 180, resume: false }) as { taskId: string };
  const get = async () => await dispatch(page, 'exportTask.get', { taskId }) as { status: string; error?: unknown; result: { path: string; frames: number } };
  await expect.poll(async () => (await get()).status, { timeout: 60_000 }).toMatch(/^(done|failed|canceled)$/);
  const task = await get();
  expect(task, JSON.stringify(task.error)).toMatchObject({ status: 'done', reused: 0, result: { frames: 7 }, settings: { quality: 'standard', shutterAngle: 180 } });
  const files = readdirSync(task.result.path).filter((name) => name.endsWith('.png')).sort();
  expect(files).toHaveLength(7);
  const frames: Buffer[] = [];
  for (const name of files) {
    const n = await decodeAllRgba(join(task.result.path, name), output.width * output.height * 4, (rgba) => void frames.push(Buffer.from(rgba)));
    expect(n).toBe(1);
  }
  return frames;
}

test('T-ANIM-PERF 分层预览、命中测试、一键恢复，不弄脏工程，导出的每一帧不变', async () => {
  test.setTimeout(180_000);
  const dir = makeUserDataDir();
  const target = join(dir, 'exports');
  const path = join(dir, 'layers.allay');
  mkdirSync(target);
  const { app, page } = await launchApp(dir, { ALLAY_E2E_PROJECT_PATH: path, ALLAY_E2E_EXPORT_TARGET: target, ALLAY_FFMPEG: requirePinnedFfmpeg() });
  try {
    await ready(page);
    await dispatch(page, 'animNew', { blank: true, duration: 0.25, output });
    const structure = await page.evaluate(async () => {
      const r = await window.allay.structures.save({ name: 'Blocks', size: [3, 1, 2], palette: ['minecraft:air', 'minecraft:stone'], blocks: new Uint16Array([1, 1, 0, 0, 1, 1]), order: null, dataVersion: null });
      if (!r.ok) throw new Error(r.error);
      return r.structure.id;
    });
    const text = JSON.stringify({
      kind: 'allay-animation', formatVersion: 3, name: 'Layers', category: 'overlay', duration: 0.25,
      layers: [
        { id: 'blocks', name: 'Blocks', type: 'structure', structure, props: { x: -600 } },
        { id: 'subject', name: 'Subject', type: 'rect', width: 600, height: 300, color: '#FF6600', props: { x: { keys: [{ t: 0, v: -90 }, { t: 0.25, v: 90 }] } } },
        { id: 'wall', name: 'Wall', type: 'rect', width: 100, height: 100, color: '#33FF22', repeat: { mode: 'grid', cols: 7, rows: 3, spacing: { x: 134, y: 134 } }, props: {} },
      ],
    });
    expect(await dispatch(page, 'animSetText', { text })).toMatchObject({ ok: true });
    await page.evaluate((t) => window.__allayTest!.setTime(t), time);
    await ready(page);
    await layoutSettled(page);
    await dispatch(page, 'saveProject');
    await expect(page.getByTestId('project-dirty')).toHaveCount(0);
    const saved = readFileSync(path);
    const base = await snapshot(page);
    const first = await exportFrames(page, 'normal');
    expect(first[0]!.equals(first[6]!)).toBe(false);
    await page.evaluate((t) => window.__allayTest!.previewKeep(t, 'base'), time);
    const pixel = () => page.evaluate((t) => window.__allayTest!.previewPixel(t, 0.5, 0.5), time);
    expect((await pixel())[1]).toBeGreaterThan(245);
    await page.getByTestId('stage-performance').click();
    await expect(page.getByTestId('perf-layers')).toHaveText('3 / 3');
    await expect(page.getByTestId('perf-copies')).toHaveText('21');
    await expect(page.getByTestId('perf-timing')).toContainText(/\d+\.\d/);
    await page.getByTestId('perf-blocks').click();
    await expect(page.getByTestId('perf-blocks-result')).toContainText('4');
    await changeView(page, 'perf-hide-repeat');
    await expect(page.getByTestId('perf-layers')).toHaveText('2 / 3');
    await expect(page.getByTestId('perf-copies')).toHaveText('0');
    await archiveShot(page, test.info().outputPath('preview-performance.png'));
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('stage-proxy-note')).toBeVisible();
    expect((await pixel())[0]).toBeGreaterThan(245);
    await page.getByTestId('anim-stage-overlay').click();
    await expect(page.locator('[data-testid="anim-layer"][data-layer="subject"]')).toHaveAttribute('data-selected', 'true');
    await page.getByTestId('stage-performance').click();
    await changeView(page, 'perf-focus');
    await expect(page.getByTestId('perf-layers')).toHaveText('1 / 3');
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('project-dirty')).toHaveCount(0);
    expect(await snapshot(page)).toEqual(base);
    const second = await exportFrames(page, 'filtered');
    for (let i = 0; i < first.length; i++) expect(first[i]!.equals(second[i]!), 'frame ' + i).toBe(true);
    expect(readFileSync(path).equals(saved)).toBe(true);
    await changeView(page, 'stage-proxy-restore');
    await expect(page.getByTestId('stage-proxy-note')).toHaveCount(0);
    expect(await page.evaluate((t) => window.__allayTest!.previewMaxDiff(t, 'base'), time)).toBe(0);
    expect(await snapshot(page)).toEqual(base);
    await expect(page.getByTestId('project-dirty')).toHaveCount(0);
    expect(await page.evaluate(() => window.__allayTest!.missingKeys().filter((k) => k.startsWith('perfFlow.')))).toEqual([]);
  } finally {
    await app.close();
    removeUserDataDir(dir);
  }
});
