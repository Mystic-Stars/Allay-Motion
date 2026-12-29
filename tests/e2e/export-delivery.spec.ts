import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { newAnimationDoc } from '../../apps/desktop/src/shared/animation/schema';
import { encodePng } from '../../scripts/mascot-bake/png';
import { launchApp, makeUserDataDir, removeUserDataDir, requirePinnedFfmpeg } from './helpers';

async function invoke<T>(page: Page, id: string, input: unknown): Promise<T> {
  const r = await page.evaluate(({ id, input }) => window.__allayTest!.dispatch(id, input), { id, input });
  if (!r.ok) throw new Error(id + ' ' + r.code);
  return r.output as T;
}

async function fixture(page: Page, category: 'overlay' | 'transition') {
  await expect.poll(() => page.evaluate(() => window.__allayTest!.previewUpToDate()), { timeout: 30000 }).toBe(true);
  const output = { width: 192, height: 108, fps: 24 };
  expect(await invoke(page, 'animNew', { blank: true, category, duration: 1, output })).toBe(true);
  const layer = await invoke<string>(page, 'animAddLayer', { type: 'rect' });
  for (const [t, v] of [[0, -500], [1, 500]]) {
    await invoke(page, 'animSetKeyframe', { layer, prop: 'x', t, v });
  }
  expect(await invoke(page, 'animSetWorkArea', { from: 0.25, to: 0.5 })).toBe(true);
  await expect.poll(() => page.evaluate(() => window.__allayTest!.previewUpToDate()), { timeout: 30000 }).toBe(true);
  await page.getByTestId('topbar-export').click();
  await page.getByTestId('export-preset-png-sequence').click();
  await page.getByTestId('export-quality-draft').click();
}

test('T-EXP-QUEUE 工作区和单帧排队，暂停后继续，两份输出在同一源帧逐字节相同', async () => {
  test.setTimeout(100000);
  const dir = makeUserDataDir();
  const out = join(dir, 'exports');
  mkdirSync(out);
  const { app, page } = await launchApp(dir, { ALLAY_E2E_EXPORT_TARGET: out, ALLAY_FFMPEG: requirePinnedFfmpeg() });
  try {
    await fixture(page, 'overlay');
    await expect(page.getByTestId('export-space')).not.toBeEmpty();
    await expect(page.getByTestId('delivery-tested-prores')).toContainText('6.0.1.11779');
    await page.getByTestId('export-range').click();
    await page.getByTestId('export-range-work').click();
    await expect(page.getByTestId('export-range-hint')).toContainText('6–12');
    await page.getByTestId('export-filename').fill('work');
    await page.getByTestId('export-queue-add').click();
    await page.getByTestId('export-range').click();
    await page.getByTestId('export-range-custom').click();
    await page.getByTestId('export-range-first').fill('13');
    await expect(page.getByTestId('export-range-invalid')).toBeVisible();
    await expect(page.getByTestId('export-queue-add')).toBeDisabled();
    await page.getByTestId('export-range-first').fill('9');
    await page.getByTestId('export-range-last').fill('9');
    await page.getByTestId('export-filename').fill('single');
    await page.getByTestId('export-queue-add').click();
    await expect(page.getByTestId('export-queue-item')).toHaveCount(2);
    await expect(page.getByTestId('export-start')).toBeEnabled({ timeout: 30000 });
    await page.getByTestId('export-dialog').screenshot({ path: test.info().outputPath('queue.png'), animations: 'disabled' });
    await page.evaluate(() => window.__allayTest!.pauseExportAfter(1));
    await page.getByTestId('export-start').click();
    await expect.poll(() => page.evaluate(() => window.__allayTest!.exportPausedAt()), { timeout: 30000 }).toBe(1);
    await page.getByTestId('export-pause').click();
    await page.evaluate(() => { window.__allayTest!.pauseExportAfter(null); window.__allayTest!.resumeExport(); });
    await expect(page.getByTestId('export-pause')).toHaveAttribute('aria-pressed', 'true');
    await page.getByTestId('export-pause').click();
    await expect(page.getByTestId('export-result')).toHaveAttribute('data-kind', 'done', { timeout: 30000 });
    await expect(page.getByTestId('export-batch-item')).toHaveCount(2);
    await expect(page.getByTestId('export-import-hint')).toContainText('24');
    const work = readdirSync(join(out, 'work')).sort();
    const single = readdirSync(join(out, 'single'));
    expect(work).toHaveLength(7);
    expect(single).toHaveLength(1);
    const frame = readFileSync(join(out, 'single', single[0]!));
    expect(readFileSync(join(out, 'work', work[3]!)).equals(frame)).toBe(true);
    expect(readFileSync(join(out, 'work', work[0]!)).equals(frame)).toBe(false);
  } finally {
    await app.close();
    removeUserDataDir(dir);
  }
});

test('T-EXP-PREFLIGHT 剪辑点未遮满须明确确认，取消后不写文件，完成页仍显示实际帧风险', async () => {
  const dir = makeUserDataDir();
  const out = join(dir, 'exports');
  mkdirSync(out);
  const { app, page } = await launchApp(dir, { ALLAY_E2E_EXPORT_TARGET: out, ALLAY_FFMPEG: requirePinnedFfmpeg() });
  try {
    await fixture(page, 'transition');
    await page.getByTestId('export-range').click();
    await page.getByTestId('export-range-work').click();
    await expect(page.getByTestId('export-cover')).toHaveAttribute('data-state', 'warn', { timeout: 30000 });
    await page.getByTestId('export-start').click();
    await page.getByTestId('confirm-cancel').click();
    expect(readdirSync(out)).toHaveLength(0);
    await page.getByTestId('export-start').click();
    await page.getByTestId('delivery-confirm').click();
    await expect(page.getByTestId('export-result')).toHaveAttribute('data-kind', 'done', { timeout: 30000 });
    await expect(page.getByTestId('export-cut-warning')).toContainText('6');
    await expect(page.getByTestId('export-cut-warning')).toContainText('0 / 255');
    await page.getByTestId('export-dialog').screenshot({ path: test.info().outputPath('seam.png'), animations: 'disabled' });
  } finally {
    await app.close();
    removeUserDataDir(dir);
  }
});

test('T-EXP-MEDIA 从预检修复失联图片后返回导出，保留队列与草稿，定位图层时退出', async () => {
  test.setTimeout(90_000);
  const dir = makeUserDataDir();
  const folder = join(dir, 'source');
  const out = join(dir, 'exports');
  mkdirSync(folder);
  mkdirSync(out);
  const logo = join(folder, 'channel.png');
  const file = join(dir, 'channel.allay');
  writeFileSync(logo, encodePng({ width: 16, height: 16, data: new Uint8Array(16 * 16 * 4).fill(225) }));
  const animation = { ...newAnimationDoc('Channel'), layers: [{ id: 'logo', name: 'Logo', type: 'image', image: '', props: {} }] };
  writeFileSync(file, JSON.stringify({
    formatVersion: 1, name: 'Channel', template: { id: 'user.channel.animation', version: '0.0.0' }, animation, animationFiles: { logo },
    output: { width: 320, height: 180, fps: 24 }, export: { preset: 'png-sequence', quality: 'draft', shutterAngle: 0, key: '#00FF00' },
  }));
  const { app, page } = await launchApp(dir, { ALLAY_E2E_PROJECT_PATH: file, ALLAY_E2E_EXPORT_TARGET: out, ALLAY_FFMPEG: requirePinnedFfmpeg() }, { args: [file] });
  const control = (name: string) => page.getByTestId(name);
  try {
    await expect(control('anim-layers')).toBeVisible();
    await page.waitForFunction(() => window.__allayTest!.previewUpToDate());
    await control('topbar-export').click();
    await control('export-media-item').click();
    await control('media-locate').click();
    await expect(control('project-media-dialog')).toHaveCount(0);
    await expect(control('export-dialog')).toHaveCount(0);
    await expect(page.locator('[data-testid="anim-layer"][data-layer="logo"]')).toHaveAttribute('aria-selected', 'true');
    await control('topbar-export').click();
    await control('export-range').click();
    await control('export-range-custom').click();
    for (const [name, frame] of [['first', 1], ['next', 2]] as const) {
      await control('export-range-first').fill(String(frame));
      await control('export-range-last').fill(String(frame));
      await control('export-filename').fill(name);
      await control('export-queue-add').click();
    }
    await control('export-resume-switch').click();
    await control('export-filename').fill('draft');
    await control('export-relink').click();
    await expect(control('media-item-image')).toHaveAttribute('data-status', 'missing');
    await page.keyboard.press('Escape');
    await expect(control('project-media-dialog')).toHaveCount(0);
    await expect(control('export-queue-item')).toHaveCount(2);
    await control('export-media-item').click();
    await app.evaluate(({ dialog }, path) => {
      (dialog as unknown as Record<string, unknown>).showOpenDialog = async () => ({ canceled: false, filePaths: [path] });
    }, folder);
    await control('media-relink-folder').click();
    await expect(control('media-item-image')).toHaveAttribute('data-status', 'ok');
    await control('media-close').click();
    await expect(control('project-media-dialog')).toHaveCount(0);
    await expect(control('export-start')).toBeEnabled({ timeout: 30_000 });
    await expect(control('export-media-issues')).toHaveCount(0);
    await expect(control('export-queue-item')).toHaveCount(2);
    await expect(control('export-range-first')).toHaveValue('2');
    await expect(control('export-range-last')).toHaveValue('2');
    await expect(control('export-filename')).toHaveValue('draft');
    await expect(control('export-resume-switch')).toHaveAttribute('aria-checked', 'true');
    await control('export-start').click();
    await expect(control('export-result')).toHaveAttribute('data-kind', 'done', { timeout: 30_000 });
    expect(readdirSync(out).sort()).toEqual(['first', 'next']);
  } finally {
    await app.close();
    removeUserDataDir(dir);
  }
});

test('T-EXP-QUEUE-STORE 手动保存两种范围，第二份取消后重启只恢复余下项，不覆盖成品', async () => {
  test.setTimeout(120000);
  const dir = makeUserDataDir();
  const out = join(dir, 'exports');
  mkdirSync(out);
  const env = { ALLAY_E2E_EXPORT_TARGET: out, ALLAY_FFMPEG: requirePinnedFfmpeg() };
  try {
    const first = await launchApp(dir, env);
    try {
      const { page } = first;
      await expect.poll(() => page.evaluate(() => window.__allayTest!.previewUpToDate()), { timeout: 30000 }).toBe(true);
      await page.getByTestId('topbar-export').click();
      await page.getByTestId('export-preset-png-sequence').click();
      await page.getByTestId('export-quality-draft').click();
      await page.getByTestId('export-range').click();
      await page.getByTestId('export-range-custom').click();
      for (const [name, from, to] of [['finished', 0, 4], ['pending', 6, 11]] as const) {
        await page.getByTestId('export-range-first').fill(String(from));
        await page.getByTestId('export-range-last').fill(String(to));
        await page.getByTestId('export-filename').fill(name);
        await page.getByTestId('export-queue-add').click();
      }
      await page.getByTestId('export-queue-save').click();
      await expect(page.getByTestId('export-queue-save')).toHaveCount(0);
      await page.evaluate(() => window.__allayTest!.pauseExportAfter(2));
      await page.getByTestId('export-start').click();
      await expect.poll(() => page.evaluate(() => window.__allayTest!.exportPausedAt()), { timeout: 30000 }).toBe(2);
      await page.evaluate(() => window.__allayTest!.resumeExport());
      await expect.poll(() => readdirSync(out)).toContain('finished');
      await expect.poll(() => page.evaluate(() => window.__allayTest!.exportPausedAt()), { timeout: 30000 }).toBe(2);
      await page.getByTestId('export-cancel').click();
      await expect(page.getByTestId('export-result')).toHaveAttribute('data-kind', 'canceled', { timeout: 30000 });
      expect(readdirSync(out)).toEqual(['finished']);
    } finally {
      await first.app.close();
    }
    const second = await launchApp(dir, env);
    try {
      const { page } = second;
      await expect.poll(() => page.evaluate(() => window.__allayTest!.previewUpToDate()), { timeout: 30000 }).toBe(true);
      await page.getByTestId('topbar-export').click();
      await page.getByTestId('export-queue-restore').click();
      await expect(page.getByTestId('export-queue-item')).toHaveCount(1);
      await expect(page.getByTestId('export-queue-item')).toContainText('pending');
      expect(readdirSync(out)).toEqual(['finished']);
      await page.getByTestId('export-start').click();
      await expect(page.getByTestId('export-result')).toHaveAttribute('data-kind', 'done', { timeout: 30000 });
      expect(readdirSync(out).sort()).toEqual(['finished', 'pending']);
      expect(readdirSync(join(out, 'finished'))).toHaveLength(5);
      expect(readdirSync(join(out, 'pending'))).toHaveLength(6);
    } finally {
      await second.app.close();
    }
  } finally {
    removeUserDataDir(dir);
  }
});
