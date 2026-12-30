// T-ANIM-PERF-MODEL 两个相同的本机模型，一个代理、另一个保持原件。用真实的静帧、授权取帧和标准画质导出检查隔离。
import { randomUUID } from 'node:crypto';
import { mkdirSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { z } from 'zod';
import { decodeAllRgba } from '../export/ffmpeg';
import { robotModel } from '../unit/helpers/bbmodel-fixtures';
import { archiveShot, launchApp, layoutSettled, makeUserDataDir, removeUserDataDir, requirePinnedFfmpeg } from './helpers';

const output = { width: 320, height: 180, fps: 24 };
const time = 0.125;
const ready = (page: Page) => page.waitForFunction(() => window.__allayTest?.previewUpToDate(), undefined, { timeout: 30_000 });
async function run(page: Page, id: string, input?: unknown) {
  const answer = await page.evaluate(({ id, input }) => window.__allayTest!.dispatch(id, input), { id, input });
  if (!answer.ok) throw new Error(answer.message);
  return answer.output;
}

async function change(page: Page, id: string) {
  const n = await page.evaluate(() => window.__allayTest!.previewLoads());
  await page.getByTestId(id).click();
  await page.waitForFunction((before) => window.__allayTest!.previewLoads() > before, n);
  await ready(page);
}

async function officialFrames(page: Page) {
  const still = await page.evaluate((t) => window.__allayTest!.renderStill(t, 320), time);
  const connection = randomUUID();
  const request = (action: unknown) => run(page, 'local.animation', { connection, action });
  const { target } = z.object({ target: z.string() }).parse(await request('describe'));
  expect(await request({ grant: target })).toEqual({ ok: true });
  try {
    const answer = await request({ name: 'render_frames', args: { times: [0, time, 0.25], maxEdge: 320 } });
    const { frames } = z.object({ frames: z.array(z.object({ data: z.string().min(1) })).length(3) }).parse(answer);
    return [still.pngBase64, ...frames.map((f) => f.data)];
  } finally {
    await request('revoke');
  }
}

async function exportSequence(page: Page, fileName: string) {
  const { taskId } = z.object({ taskId: z.string() }).parse(await run(page, 'exportTask.start', {
    fileName, preset: 'png-sequence', quality: 'standard', shutterAngle: 180, resume: false,
  }));
  const get = () => run(page, 'exportTask.get', { taskId });
  await expect.poll(async () => z.object({ status: z.string() }).parse(await get()).status, { timeout: 60_000 }).toMatch(/^(done|failed|canceled)$/);
  const task = await get();
  expect(task).toMatchObject({ status: 'done', reused: 0, result: { frames: 7 }, settings: { quality: 'standard', shutterAngle: 180 } });
  const { result } = z.object({ result: z.object({ path: z.string() }) }).parse(task);
  const files = readdirSync(result.path).filter((name) => name.endsWith('.png')).sort();
  const frames: Buffer[] = [];
  for (const file of files) await decodeAllRgba(join(result.path, file), output.width * output.height * 4, (bytes) => void frames.push(Buffer.from(bytes)));
  expect(frames).toHaveLength(7);
  return frames;
}

test('T-ANIM-PERF-MODEL 选择单个模型替换为三维代理，正式取帧和导出保持原样，一键还原', async () => {
  test.setTimeout(180_000);
  const dir = makeUserDataDir();
  const target = join(dir, 'exports');
  mkdirSync(target);
  const file = join(dir, 'preview.allay');
  const { app, page } = await launchApp(dir, { ALLAY_E2E_PROJECT_PATH: file, ALLAY_E2E_EXPORT_TARGET: target, ALLAY_FFMPEG: requirePinnedFfmpeg() });
  try {
    await ready(page);
    const model = await page.evaluate(async (text) => {
      const saved = await window.allay.models!.save('Robot', new TextEncoder().encode(text));
      if (!('model' in saved)) throw new Error('Could not save the generated fixture');
      return saved.model.id;
    }, JSON.stringify(robotModel({ body: [220, 65, 45] })));
    await run(page, 'animNew', { blank: true, duration: 0.25, output });
    const robot = (id: string, x: number) => ({ id, name: id, type: 'model', model, parent: 'scene', size: 330, animation: 'walk', props: { x, y: -260, rotY: 14 } });
    const text = JSON.stringify({
      kind: 'allay-animation', formatVersion: 3, name: 'Proxy', duration: 0.25,
      layers: [
        { id: 'scene', name: 'Scene', type: 'group', composite: true, scene3d: true },
        robot('left', -400), robot('right', 400),
      ],
    });
    expect(await run(page, 'animSetText', { text })).toMatchObject({ ok: true });
    await page.evaluate((t) => window.__allayTest!.setTime(t), time);
    await ready(page);
    await layoutSettled(page);
    await run(page, 'saveProject');
    await expect(page.getByTestId('project-dirty')).toHaveCount(0);
    const snapshot = () => page.evaluate(() => ({ project: window.__allayTest!.project(), history: window.__allayTest!.history() }));
    const pixel = (x: number) => page.evaluate(({ x, time }) => window.__allayTest!.previewPixel(time, 0.5 + x / 1920, 0.5), { x, time });
    const original = await snapshot();
    const saved = readFileSync(file);
    const full = await officialFrames(page);
    const first = await exportSequence(page, 'original');
    expect(first[0]!.equals(first[6]!)).toBe(false);
    const left = await pixel(-400);
    const right = await pixel(400);
    expect(left[3]).toBe(255);
    expect(right[3]).toBe(255);
    await page.evaluate((t) => window.__allayTest!.previewKeep(t, 'original'), time);
    await page.locator('[data-testid="anim-layer"][data-layer="left"]').click();
    await page.getByTestId('stage-performance').click();
    await change(page, 'perf-box-selected');
    await expect(page.getByTestId('perf-box-count')).toContainText('1');
    await expect(page.getByTestId('perf-box-fallback')).toHaveCount(0);
    await expect(page.getByTestId('perf-box-selected')).toHaveAttribute('aria-pressed', 'true');
    await archiveShot(page, test.info().outputPath('mixed-proxies.png'));
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('stage-proxy-note')).toBeVisible();
    const changed = await pixel(-400);
    expect(changed[3]).toBe(255);
    expect(changed).not.toEqual(left);
    expect(await pixel(400)).toEqual(right);
    expect(await snapshot()).toEqual(original);
    const actual = await officialFrames(page);
    for (const [i, frame] of full.entries()) expect(actual[i] === frame, 'still / MCP ' + i).toBe(true);
    const second = await exportSequence(page, 'proxy-on');
    for (const [i, bytes] of first.entries()) expect(second[i]!.equals(bytes), 'frame ' + i).toBe(true);
    await page.getByTestId('stage-performance').click();
    await change(page, 'perf-box-model');
    await expect(page.getByTestId('perf-box-count')).toContainText('2');
    await change(page, 'perf-original-selected');
    await expect(page.getByTestId('perf-box-count')).toContainText('1');
    await page.keyboard.press('Escape');
    expect(await pixel(-400)).toEqual(left);
    expect(await pixel(400)).not.toEqual(right);
    await change(page, 'stage-proxy-restore');
    await expect(page.getByTestId('stage-proxy-note')).toHaveCount(0);
    expect(await page.evaluate((t) => window.__allayTest!.previewMaxDiff(t, 'original'), time)).toBe(0);
    expect(await snapshot()).toEqual(original);
    expect(readFileSync(file).equals(saved)).toBe(true);
    await expect(page.getByTestId('project-dirty')).toHaveCount(0);
  } finally {
    await app.close();
    removeUserDataDir(dir);
  }
});
