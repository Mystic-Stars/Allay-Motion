import { mkdirSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { reviewFixtureTaskAudio } from './export-audio';
import { EXPORT_PRESETS, estimateBytes } from '../../apps/desktop/src/shared/export';
import { extendTimeoutPerTemplate, launchApp, makeUserDataDir, removeUserDataDir, requirePinnedFfmpeg } from './helpers';

// 点选模板后看得见东西（T-GAL-14）、导出预估的区间（T-EXP-10）

const upToDate = (page: Page) => expect.poll(() => page.evaluate(() => window.__allayTest!.previewUpToDate()), { timeout: 30_000 }).toBe(true);
const transport = (page: Page) => page.evaluate(() => window.__allayTest!.transport());
const builtins = async (page: Page) => (await page.evaluate(() => window.__allayTest!.templates())).filter((e) => e.source === 'builtin' && !e.baseMissing);

test('T-GAL-14 遍历内置模板：点选后停下的那一帧不是全透明', async () => {
  const dir = makeUserDataDir();
  writeFileSync(join(dir, 'settings.json'), JSON.stringify({ formatVersion: 1, ui: { onboardingCompleted: true, reducedMotion: 'on' } }));
  const { app, page } = await launchApp(dir);
  try {
    const list = await builtins(page);
    extendTimeoutPerTemplate(list.length, 6_000);
    const blank: string[] = [];
    for (const e of list) {
      expect(await page.evaluate((r) => window.__allayTest!.pickTemplate(r.id, r.version), { id: e.id, version: e.version })).toBe(true);
      await upToDate(page);
      const t = await transport(page);
      expect(t.playing, `${e.id}：减少动效时不自动播放`).toBe(false);
      expect(t.time, e.id).toBeGreaterThan(0);
      if ((await page.evaluate((at) => window.__allayTest!.previewStats(at), t.time)).maxAlpha === 0) blank.push(`${e.id}@${t.time.toFixed(2)}`);
    }
    expect(blank).toEqual([]);
  } finally {
    await app.close();
    removeUserDataDir(dir);
  }
});

test('T-GAL-14 点卡片：开着循环一直播；关了循环播一遍，停在封面那一帧；连点只播最后一个；启动时不自动播', async () => {
  const dir = makeUserDataDir();
  writeFileSync(join(dir, 'settings.json'), JSON.stringify({ formatVersion: 1, ui: { onboardingCompleted: true, reducedMotion: 'off' } }));
  const { app, page } = await launchApp(dir);
  try {
    await upToDate(page);
    expect(await transport(page)).toMatchObject({ playing: false, time: 0 });
    const cards = page.locator('[data-testid="template-list"] [data-card-key] [data-testid^="template-"]');
    await cards.nth(1).click();
    await expect.poll(async () => (await transport(page)).playing).toBe(true);
    // 这里没有原版音效：自动播的这一遍只记下缺什么，不弹提示；自己按播放才提示
    await expect.poll(() => page.evaluate(() => window.__allayTest!.audioState().missing.length)).toBeGreaterThan(0);
    await page.waitForTimeout(300);
    await expect(page.getByTestId('notice')).toHaveCount(0);
    await page.evaluate(() => window.__allayTest!.setPlaying(false));
    await page.evaluate(() => window.__allayTest!.setPlaying(true));
    await expect(page.getByTestId('notice').first()).toBeVisible();
    await cards.nth(0).click();
    await cards.nth(1).click();
    await expect.poll(async () => (await transport(page)).playing).toBe(true);
    await page.getByTestId('transport-loop').click();
    // 等它播完
    await expect.poll(async () => (await transport(page)).playing, { timeout: 30_000 }).toBe(false);
    const rest = await transport(page);
    expect(rest.time).toBeGreaterThan(0);
    expect(rest.time).toBeLessThan(rest.duration);
    expect((await page.evaluate((at) => window.__allayTest!.previewStats(at), rest.time)).maxAlpha).toBeGreaterThan(0);
    // 连点五个
    for (const i of [0, 1, 2, 3, 2]) await cards.nth(i).click();
    const want = (await cards.nth(2).getAttribute('data-testid'))!.slice('template-'.length);
    await upToDate(page);
    expect(await page.evaluate(() => window.__allayTest!.project().ref?.id)).toBe(want);
    await expect.poll(async () => (await transport(page)).playing).toBe(true);
  } finally {
    await app.close();
    removeUserDataDir(dir);
  }
});

/** 画面差别大的十个：满屏颗粒、满屏方块、小块叠加、纯文字、着色器、长的短的都有 */
const TEN = ['block-wipe', 'item-stinger', 'loading-screen', 'pixel-dissolve', 'advancement-toast', 'portal-gate', 'corner-badge', 'fire-burn', 'sound-subtitles', 'glitch-blocks'];
const sizeOf = (path: string): number => (statSync(path).isDirectory() ? readdirSync(path).reduce((n, f) => n + statSync(join(path, f)).size, 0) : statSync(path).size);

test('T-EXP-10 十个差别大的模板：各预设导出的大小都落在对话框写的区间里', async () => {
  test.setTimeout(TEN.length * 90_000);
  const dir = makeUserDataDir();
  const out = join(dir, 'exports');
  mkdirSync(out);
  const { app, page } = await launchApp(dir, { ALLAY_E2E_EXPORT_TARGET: out, ALLAY_FFMPEG: requirePinnedFfmpeg() });
  const outside: string[] = [];
  try {
    const list = await builtins(page);
    for (const id of TEN) {
      const e = list.find((x) => x.id === `allay.builtin.${id}`);
      expect(e, id).toBeTruthy();
      await page.evaluate((r) => window.__allayTest!.selectTemplate(r.id, r.version), { id: e!.id, version: e!.version });
      await upToDate(page);
      for (const preset of EXPORT_PRESETS) {
        const run = async <T>(command: string, input: unknown) => {
          const r = await page.evaluate(({ command, input }) => window.__allayTest!.dispatch(command, input), { command, input });
          expect(r.ok, JSON.stringify(r)).toBe(true);
          return (r as { output: T }).output;
        };
        const { taskId } = await run<{ taskId: string }>('exportTask.start', { preset, quality: 'standard' });
        await reviewFixtureTaskAudio(page, taskId);
        type Task = { status: string; error: unknown; result: { path: string; frames: number } | null };
        await expect.poll(async () => (await run<Task>('exportTask.get', { taskId })).status, { timeout: 80_000 }).toMatch(/^(done|failed|canceled)$/);
        const task = await run<Task>('exportTask.get', { taskId });
        expect(task.status, `${id} ${preset} ${JSON.stringify(task.error)}`).toBe('done');
        const { path, frames } = task.result!;
        const bytes = sizeOf(path);
        const range = estimateBytes(preset, 1920, 1080, frames);
        if (bytes < range.min || bytes > range.max) outside.push(`${id} ${preset}：${(bytes / 1e6).toFixed(1)} MB 不在 ${(range.min / 1e6).toFixed(1)}–${(range.max / 1e6).toFixed(1)}`);
        rmSync(path, { recursive: true, force: true });
      }
    }
  } finally {
    await app.close();
    removeUserDataDir(dir);
  }
  expect(outside).toEqual([]);
});
