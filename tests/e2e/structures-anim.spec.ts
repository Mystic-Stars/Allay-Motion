// S6 自建动画的端到端测试（docs/structures.md 13.4、13.5）：
// - T-STR-ANIM-4、T-STR-ANIM-5：在结构编辑器里搭几块 → 保存 → “用在动画里” → 工程切到结构登场、选中这个结构、按搭建顺序搭；
//   可撤销、可重做 → 透明 ProRes 导出，文件可回读、首末帧全透明、中间有画面。“合格”的标准里那条全流程（13.1 第 1 条）。
// - T-STR-ANIM-6：工程里的结构在这台电脑上没有：打开时提示一次、回到默认值。
// 没有原版素材（方块面板退到方块目录，默认选中的是石头）；窗口不显示、不抢焦点；产物写在测试自己的临时目录里，用完即删。
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { reviewFixtureTaskAudio } from './export-audio';
import { decodeAllRgba } from '../export/ffmpeg';
import { isSoftwareRenderer } from '../engine/software';
import { SOFTWARE_TIMEOUT_FACTOR, launchApp, makeUserDataDir, removeUserDataDir, rendererOf, requirePinnedFfmpeg } from './helpers';

const REVEAL = 'allay.builtin.structure-reveal';

type Snapshot = { status: string; result: { path: string; frames: number } | null; error: { code: string } | null };

async function command<T>(page: Page, id: string, input?: unknown): Promise<T> {
  const r = await page.evaluate(({ id, input }) => window.__allayTest!.dispatch(id, input), { id, input });
  return (r.ok ? r.output : { error: r.code }) as T;
}

/** 点视口里某一格地面（格坐标的地面中心），用测试钩子把世界坐标换成屏幕坐标 */
async function clickFloor(page: Page, x: number, z: number): Promise<void> {
  const at = await page.evaluate(([x, z]) => window.__allayTest!.structureEditor.project(x + 0.5, 0, z + 0.5), [x, z] as const);
  expect(at, `floor ${x},${z} on screen`).not.toBeNull();
  await page.mouse.move(at!.clientX, at!.clientY);
  await page.mouse.down();
  await page.mouse.up();
}

test('T-STR-ANIM-4/5 搭几块 → 保存 → 用在动画里 → 可撤销 → 透明导出', async () => {
  const dir = makeUserDataDir();
  const out = join(dir, 'exports');
  mkdirSync(out);
  const { app, page } = await launchApp(dir, { ALLAY_E2E_EXPORT_TARGET: out, ALLAY_FFMPEG: requirePinnedFfmpeg() });
  const slow = isSoftwareRenderer(await rendererOf(page)) ? SOFTWARE_TIMEOUT_FACTOR : 1;
  test.setTimeout(180_000 * slow);
  try {
    const before = await page.evaluate(() => window.__allayTest!.project().ref);
    // 打开编辑器（新建的空结构），等视口准备好
    await page.evaluate(() => window.__allayTest!.dispatch('structureEditor'));
    await expect(page.getByTestId('structure-editor-viewport')).toBeVisible();
    await expect.poll(() => page.evaluate(() => window.__allayTest!.structureEditor.project(8, 0, 8) !== null), { timeout: 30_000 }).toBe(true);
    // 搭三块（默认选中的是石头），每块一步
    for (const [x, z] of [[6, 8], [7, 8], [8, 8]] as const) {
      await clickFloor(page, x, z);
      await expect.poll(() => page.evaluate(([x, z]) => window.__allayTest!.structureEditor.cellState(x, 0, z), [x, z] as const)).toBe('minecraft:stone');
    }
    await page.getByTestId('structure-editor-name').fill('E2E 小屋');
    await page.getByTestId('structure-editor-use').click();
    // 编辑器关掉，工程切到结构登场，参数是这个结构、一块块搭、按搭建时的顺序
    await expect(page.getByTestId('structure-editor')).toBeHidden({ timeout: 30_000 });
    const after = await page.evaluate(() => window.__allayTest!.project());
    expect(after.ref?.id).toBe(REVEAL);
    const id = after.params.structure as string;
    expect(id).toMatch(/^user:[0-9a-f]{32}$/);
    expect(after.params).toMatchObject({ entrance: 'build', buildOrder: 'build' });
    // 存进了用户结构，名字和方块数对
    const user = await page.evaluate(() => window.allay.structures.list().then((l) => l.user));
    expect(user).toEqual([expect.objectContaining({ id, name: 'E2E 小屋', solid: 3 })]);
    // 读回来有搭建顺序：三块三步
    const order = await page.evaluate((id) => window.allay.structures.read(id).then((d) => (d?.order ? [...d.order].filter((s) => s > 0).sort() : null)), id);
    expect(order).toEqual([1, 2, 3]);

    // 可撤销、可重做（T-STR-ANIM-4）
    await command(page, 'undo');
    await expect.poll(() => page.evaluate(() => window.__allayTest!.project().ref?.id)).toBe(before?.id);
    await command(page, 'redo');
    await expect.poll(() => page.evaluate(() => window.__allayTest!.project().params.structure)).toBe(id);

    // 透明导出（T-STR-ANIM-5）
    await expect.poll(() => page.evaluate(() => window.__allayTest!.previewUpToDate()), { timeout: 60_000 * slow }).toBe(true);
    const { taskId } = await command<{ taskId: string }>(page, 'exportTask.start', { preset: 'prores4444', quality: 'standard' });
    await reviewFixtureTaskAudio(page, taskId);
    await expect.poll(async () => (await command<Snapshot | null>(page, 'exportTask.get', { taskId }))?.status, { timeout: 120_000 * slow }).toMatch(/^(done|failed|canceled)$/);
    const task = (await command<Snapshot>(page, 'exportTask.get', { taskId }))!;
    expect(task.status, JSON.stringify(task.error)).toBe('done');
    const r = task.result!;
    const maxima: number[] = [];
    await decodeAllRgba(r.path, 1920 * 1080 * 4, (frame) => {
      let max = 0;
      for (let i = 3; i < frame.length; i += 4) if (frame[i]! > max) max = frame[i]!;
      maxima.push(max);
    });
    expect(maxima).toHaveLength(r.frames);
    expect(maxima[0], 'first frame').toBe(0);
    expect(maxima[r.frames - 1], 'last frame').toBe(0);
    expect(Math.max(...maxima), 'something drawn').toBeGreaterThan(0);
    rmSync(r.path, { force: true });
  } finally {
    await app.close();
    removeUserDataDir(dir);
  }
});

test('T-STR-ANIM-6 工程里的结构在这台电脑上没有：提示一次、回到默认值', async () => {
  const dir = makeUserDataDir();
  const files = join(dir, 'files');
  mkdirSync(files);
  const file = join(files, 'missing.allay');
  writeFileSync(
    file,
    JSON.stringify({
      formatVersion: 1,
      appVersion: '0.1.0',
      name: 'missing',
      template: { id: REVEAL, version: '1.0.0' },
      params: { structure: `user:${'a'.repeat(32)}`, entrance: 'build', buildOrder: 'build' },
      output: { width: 1920, height: 1080, fps: 60 },
      export: { preset: 'prores4444', quality: 'standard', shutterAngle: 180 },
      preview: { background: 'checker' },
      files: {},
      resourceHint: [],
    }),
  );
  const { app, page } = await launchApp(dir, {}, { args: [file] });
  try {
    await expect.poll(() => page.evaluate(() => window.__allayTest!.project().ref?.id), { timeout: 30_000 }).toBe(REVEAL);
    const p = await page.evaluate(() => window.__allayTest!.project());
    // 结构回到默认值，别的参数保留
    expect(p.params.structure).not.toBe(`user:${'a'.repeat(32)}`);
    expect(p.params).toMatchObject({ entrance: 'build', buildOrder: 'build' });
    // 提示一次
    await expect(page.getByText(/这个结构不在这台电脑上|isn't on this computer/).first()).toBeVisible({ timeout: 10_000 });
  } finally {
    await app.close();
    removeUserDataDir(dir);
  }
});
