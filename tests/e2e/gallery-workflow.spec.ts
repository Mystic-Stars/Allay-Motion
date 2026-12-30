// T-UX-12 无素材首作和 T-GAL-15 模板筛选。全程使用测试空目录，不读取用户游戏。
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { frameCount } from '../../packages/engine/src/frames';
import { decodeFrame, probe } from '../export/ffmpeg';
import { isSoftwareRenderer } from '../engine/software';
import { launchApp, makeUserDataDir, removeUserDataDir, renderBoundTimeout, rendererOf, requirePinnedFfmpeg } from './helpers';

const ice = 'allay.builtin.ice-shatter';
const wipe = 'allay.builtin.block-wipe';
const ready = (page: Page) => page.waitForFunction(() => window.__allayTest?.previewUpToDate() === true, undefined, { timeout: 30_000 });

test('T-UX-12 新装无游戏，跳过引导、试做示例、导出透明 MOV 并回读剪辑帧', async () => {
  test.setTimeout(150_000);
  const dir = makeUserDataDir();
  const out = join(dir, 'exports');
  mkdirSync(out);
  const started = Date.now();
  const { app, page } = await launchApp(dir, { ALLAY_E2E_START_PAGE: '1', ALLAY_E2E_EXPORT_TARGET: out, ALLAY_FFMPEG: requirePinnedFfmpeg() }, { firstRun: true, waitFor: '[data-testid="onboarding"]' });
  try {
    await page.getByTestId('onboarding-skip-all').click();
    await page.getByTestId('tour-skip').click();
    await expect(page.getByTestId('start-template')).toBeVisible();
    await page.getByTestId('start-try-example').click();
    await expect(page.getByTestId('start-page')).toHaveCount(0);
    await ready(page);
    expect(await page.evaluate(() => window.__allayTest!.resourceState()?.hasAssets)).toBe(false);
    expect(await page.evaluate(() => window.__allayTest!.project())).toMatchObject({
      ref: { id: ice }, params: { freezeSound: null, crackSound: null, shatterSound: null },
    });
    expect(await page.evaluate(() => window.__allayTest!.status())).toMatchObject({ kind: 'ready', warnings: [] });
    await expect(page.getByTestId('resources-onboarding')).toHaveCount(0);
    await expect(page.getByTestId('project-dirty')).toHaveCount(0);
    const { cutTime, duration } = await page.evaluate(() => window.__allayTest!.transport());
    expect(cutTime).not.toBeNull();
    const frames = frameCount(duration, 60);
    const cut = Math.round(cutTime! * 60);
    await page.getByTestId('topbar-export').click();
    await expect(page.getByTestId('export-cover')).toHaveAttribute('data-state', 'ok', { timeout: 30_000 });
    await page.getByTestId('export-start').click();
    await expect(page.getByTestId('export-result')).toHaveAttribute('data-kind', 'done', { timeout: await renderBoundTimeout(page, 90_000) });
    const elapsed = Date.now() - started;
    test.info().annotations.push({ type: 'T-UX-12 first MOV ms', description: String(elapsed) });
    await expect(page.getByTestId('export-result-missing-sounds')).toHaveCount(0);
    await expect(page.getByTestId('export-cut-warning')).toHaveCount(0);
    await expect(page.getByTestId('export-missing-assets')).toHaveCount(0);
    const path = (await page.getByTestId('export-path').textContent())!;
    expect(probe(path, 'stream=codec_name,width,height,r_frame_rate,nb_read_frames:format_tags=comment')).toMatchObject({
      codec_name: 'prores', width: '1920', height: '1080', r_frame_rate: '60/1', nb_read_frames: String(frames), 'TAG:comment': `cut_frame=${cut}`,
    });
    for (const [index, alpha] of [[0, 0], [cut, 255], [frames - 1, 0]] as const) {
      const rgba = decodeFrame(path, 'rgba', index);
      expect(rgba.length).toBe(1920 * 1080 * 4);
      let different = 0;
      for (let p = 3; p < rgba.length; p += 4) if (rgba[p] !== alpha) different++;
      expect(different, `alpha at frame ${index}`).toBe(0);
    }
    // 参考显卡按首作目标判定。软件渲染只记录实测耗时，帧内容按相同标准检查。
    if (!isSoftwareRenderer(await rendererOf(page))) expect(elapsed).toBeLessThanOrEqual(30_000);
  } finally {
    await app.close();
    removeUserDataDir(dir);
  }
});

test('T-UX-12 已编辑的工程从新建页试做示例时可取消，保留原有参数与撤销记录', async () => {
  const dir = makeUserDataDir();
  const { app, page } = await launchApp(dir);
  try {
    await ready(page);
    await page.evaluate(() => window.__allayTest!.setParams({ cols: 31 }));
    await page.keyboard.press('Control+KeyN');
    await page.getByTestId('start-try-example').click();
    await page.getByTestId('confirm-cancel').click();
    await expect(page.getByTestId('start-page')).toBeVisible();
    await page.getByTestId('start-close').click();
    expect(await page.evaluate(() => window.__allayTest!.project())).toMatchObject({ ref: { id: wipe }, params: { cols: 31 } });
    await page.keyboard.press('Control+KeyZ');
    await expect.poll(() => page.evaluate(() => window.__allayTest!.project().params.cols)).toBe(12);
  } finally {
    await app.close();
    removeUserDataDir(dir);
  }
});

test('T-GAL-15 按 F 收藏，重启后按收藏、时长和画面筛选，最近使用跨组排序', async () => {
  test.setTimeout(120_000);
  const dir = makeUserDataDir();
  let run = await launchApp(dir);
  try {
    const first = run.page;
    await ready(first);
    await first.keyboard.press('Control+KeyF');
    for (const id of [ice, wipe]) {
      await first.getByTestId('gallery-search').fill(id);
      const card = first.getByTestId(`template-${id}`);
      const star = first.getByTestId(`gallery-favorite-${id}`);
      await card.focus();
      await expect(star).toHaveAttribute('data-availability', id === ice ? 'ready' : 'review', { timeout: 30_000 });
      if (id === ice) {
        await first.keyboard.press('KeyF');
        await expect(star).toHaveAttribute('aria-pressed', 'true');
      }
      await card.click();
      await expect.poll(() => first.evaluate(() => window.__allayTest!.project().ref?.id)).toBe(id);
      await ready(first);
    }
    await expect.poll(() => first.evaluate(() => window.allay.settings.get().then((s) => s.editor))).toMatchObject({ favoriteTemplates: [ice], recentTemplates: [wipe, ice] });
    await run.app.close();
    run = await launchApp(dir);
    const { page } = run;
    await ready(page);
    const cards = page.locator('[data-testid="template-list"] [data-card-key]');
    await page.getByTestId('gallery-filters').click();
    await page.getByTestId('gallery-filter-collection-favorites').click();
    await page.getByTestId('gallery-filter-duration-short').click();
    await expect(cards).toHaveCount(1);
    await page.getByTestId('gallery-filter-availability-ready').click();
    const check = page.getByTestId('gallery-check');
    if (await check.isEnabled()) await check.click();
    await expect(page.getByTestId(`gallery-favorite-${ice}`)).toHaveAttribute('data-availability', 'ready', { timeout: 30_000 });
    await page.getByTestId('gallery-filter-duration-long').click();
    await expect(cards).toHaveCount(0);
    await page.getByTestId('gallery-filter-reset').click();
    await page.getByTestId('gallery-filter-collection-recent').click();
    await expect(cards).toHaveCount(2);
    await expect(cards.nth(0)).toHaveAttribute('data-card-key', `${wipe}@1.0.0`);
    await expect(cards.nth(1)).toHaveAttribute('data-card-key', `${ice}@1.0.0`);
    await page.keyboard.press('Escape');
    await page.getByTestId('gallery-filter-summary').click();
    await expect(page.getByTestId('gallery-filter-summary')).toHaveCount(0);
  } finally {
    await run.app.close();
    removeUserDataDir(dir);
  }
});
