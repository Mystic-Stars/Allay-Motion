// 不连接游戏素材也能从打开走到导出；导出目标是临时目录，不弹对话框。
import { mkdirSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { AnimationDocSchema } from '../../apps/desktop/src/shared/animation/schema';
import { launchApp, makeUserDataDir, removeUserDataDir } from './helpers';

test('T-COVER-28 大片画风：打开就有图，改选项立即更新，直接导出，继续编辑进工作区', async () => {
  test.setTimeout(150_000);
  const dir = makeUserDataDir();
  const out = join(dir, 'out');
  mkdirSync(out, { recursive: true });
  const { app, page } = await launchApp(dir, { ALLAY_E2E_EXPORT_TARGET: out });
  try {
    const el = (key: string) => page.getByTestId(key);
    const shown = () => expect(el('cinematic-preview')).toHaveAttribute('data-state', 'ready', { timeout: 30_000 });
    const pixels = () => el('cinematic-preview').locator('canvas').evaluate((c: HTMLCanvasElement) => c.toDataURL('image/jpeg', 0.5));
    await page.waitForFunction(() => window.__allayTest?.previewUpToDate() === true);
    await el('project-menu').click();
    await el('menu-cover-cinematic').click();
    await shown();
    await expect(el('cinematic-offline')).toBeVisible();
    // 画风和场景的缩略图都是真渲染
    await expect(el('cinematic-options').locator('canvas[data-ready="true"]')).toHaveCount(6, { timeout: 30_000 });

    let before = await pixels();
    const changed = async () => {
      await expect.poll(pixels, { timeout: 30_000 }).not.toBe(before);
      await shown();
      before = await pixels();
    };
    await el('cinematic-next').click();
    await expect(el('cinematic-shot')).toHaveText('2 / 4');
    await changed();
    await el('cinematic-pose').click();
    await changed();
    for (let i = 0; i < 3; i++) await el('cinematic-add').click();
    await expect(el('cinematic-add')).toHaveCount(0);
    await changed();
    await el('cinematic-remove').click();
    await expect(el('cinematic-person-3')).toHaveCount(0);
    await el('cinematic-title').fill('一百天');
    await changed();
    await el('cinematic-style-studio').click();
    await changed();
    await expect(el('cinematic-title')).toHaveValue('一百天');
    await expect(el('cinematic-person-2')).toBeVisible();

    await el('cinematic-export').click();
    await expect(el('cinematic-done')).toBeVisible({ timeout: 90_000 });
    const files = readdirSync(out).filter((f) => f.endsWith('.png'));
    expect(files).toHaveLength(1);
    const png = readFileSync(join(out, files[0]!));
    expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([1920, 1080]);

    await el('cinematic-format-tall').click();
    await changed();
    await el('cinematic-edit').click();
    await expect(el('cover-cinematic')).toHaveCount(0);
    await expect.poll(async () => {
      const r = await page.evaluate(() => window.__allayTest!.dispatch('animGet', undefined));
      const doc = r.ok ? AnimationDocSchema.parse(JSON.parse((r.output as { text: string }).text)) : null;
      return doc?.layers.filter((l) => l.type === 'player').length;
    }, { timeout: 30_000 }).toBe(3);
  } finally {
    await app.close();
    removeUserDataDir(dir);
  }
});
