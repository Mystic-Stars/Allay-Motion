// T-MEDIA-7 文件菜单、缺图保留、本机确认、批量重链、定位与撤销。只使用测试目录现做的图片。
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { newAnimationDoc } from '../../apps/desktop/src/shared/animation/schema';
import { ProjectFileSchema } from '../../apps/desktop/src/shared/project';
import { encodePng } from '../../scripts/mascot-bake/png';
import { launchApp, makeUserDataDir, removeUserDataDir } from './helpers';

test('T-MEDIA-7 打开旧工程不会自动读路径，选目录关联两个图层，一步撤销后重做、保存、重开和转模板重编', async () => {
  test.setTimeout(90_000);
  const dir = makeUserDataDir();
  const folder = join(dir, 'originals');
  mkdirSync(folder);
  const logo = join(folder, 'channel.png');
  const file = join(dir, 'channel.allay');
  // 模板和动画的侧栏宽度不同，按原尺寸比较每个像素。
  writeFileSync(join(dir, 'settings.json'), JSON.stringify({ formatVersion: 1, ui: { onboardingCompleted: true, editor: { zoom: '100' } } }));
  writeFileSync(logo, encodePng({ width: 16, height: 16, data: new Uint8Array(16 * 16 * 4).fill(225) }));
  const animation = { ...newAnimationDoc('Media'), layers: ['left', 'right'].map((id, i) => ({ id, name: id, type: 'image', image: '', props: { x: i * 240 - 120 } })) };
  writeFileSync(file, JSON.stringify({
    formatVersion: 1, name: 'Media', template: { id: 'user.media.animation', version: '0.0.0' }, animation,
    animationFiles: { left: logo, right: logo }, output: { width: 640, height: 360, fps: 30 },
  }));
  const { app, page } = await launchApp(dir, { ALLAY_E2E_PROJECT_PATH: file }, { args: [file] });
  const control = (name: string) => page.getByTestId(name);
  const show = async () => {
    await control('project-menu').click();
    await control('menu-project-media').click();
    await expect(control('project-media-dialog')).toBeVisible();
  };
  try {
    await expect(control('anim-layers')).toBeVisible();
    await show();
    const row = control('media-item-image');
    await expect(row).toHaveAttribute('data-status', 'missing');
    await expect(row).toContainText('channel.png');
    await expect(control('media-locate')).toHaveCount(2);
    await app.evaluate(({ dialog }, path) => {
      (dialog as unknown as Record<string, unknown>).showOpenDialog = async () => ({ canceled: false, filePaths: [path] });
    }, folder);
    await control('media-relink-folder').click();
    await expect(control('media-comparison')).toBeVisible();
    await expect(control('media-after').locator('canvas')).toHaveCount(1);
    await control('media-cancel').click();
    await expect(row).toHaveAttribute('data-status', 'missing');
    await expect(control('project-dirty')).toHaveCount(0);
    await control('media-relink-folder').click();
    await control('media-confirm').click();
    await expect(row).toHaveAttribute('data-status', 'ok');
    await control('media-locate').filter({ hasText: 'right' }).click();
    await expect(control('project-media-dialog')).toHaveCount(0);
    await expect(page.locator('[data-testid="anim-layer"][data-layer="right"]')).toHaveAttribute('aria-selected', 'true');
    await expect(control('project-dirty')).toBeVisible();
    await page.keyboard.press('Control+KeyZ');
    await show();
    await expect(row).toHaveAttribute('data-status', 'missing');
    await page.keyboard.press('Escape');
    await expect(control('project-media-dialog')).toHaveCount(0);
    await page.keyboard.press('Control+Shift+KeyZ');
    await show();
    await expect(row).toHaveAttribute('data-status', 'ok');
    await page.keyboard.press('Escape');
    await expect(control('project-media-dialog')).toHaveCount(0);
    await page.evaluate(() => window.__allayTest!.dispatch('saveProject'));
    await expect.poll(() => ProjectFileSchema.parse(JSON.parse(readFileSync(file, 'utf8'))).imageProofs).toBeDefined();
    await expect(control('project-dirty')).toHaveCount(0);
    const result = await page.evaluate(() => window.allay.project.open());
    expect(result).toMatchObject({ ok: true, missingFiles: [] });
    expect(JSON.stringify(result)).not.toContain('channel.png');

    const converted = await page.evaluate(() => window.__allayTest!.dispatch('animConvertToTemplate'));
    if (!converted.ok || !converted.output) throw new Error('转为模板失败');
    const ref = converted.output as { id: string; version: string };
    expect(await page.evaluate((r) => window.__allayTest!.selectTemplate(r.id, r.version), ref)).toBe(true);
    await page.waitForFunction(() => window.__allayTest!.previewUpToDate());
    expect((await page.evaluate(() => window.__allayTest!.previewStats(0.5))).maxAlpha).toBeGreaterThan(0);
    await page.evaluate(() => window.__allayTest!.previewKeep(0.5, 'media-source'));
    expect(await page.evaluate(() => window.__allayTest!.dispatch('animEditTemplate'))).toMatchObject({ ok: true, output: true });
    await expect(control('anim-layers')).toBeVisible();
    await page.waitForFunction(() => window.__allayTest!.previewUpToDate());
    expect(await page.evaluate(() => window.__allayTest!.previewMaxDiff(0.5, 'media-source'))).toBe(0);
    await show();
    await expect(control('media-item-asset')).toHaveAttribute('data-status', 'ok');
    await expect(control('media-locate')).toHaveCount(2);
  } finally {
    await app.close();
    removeUserDataDir(dir);
  }
});
