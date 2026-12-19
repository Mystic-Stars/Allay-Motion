import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { shaderFixture } from '../fixtures/shader-pack';
import { launchApp, makeUserDataDir, removeUserDataDir } from './helpers';

async function ready(page: Page) {
  await expect.poll(() => page.evaluate(() => window.__allayTest!.previewUpToDate()), { timeout: 30_000 }).toBe(true);
}

test('T-ENG-SHADER-PERSIST 轻量调参、重启恢复、文件变更时导出与预览均显示缺包', async () => {
  test.setTimeout(120_000);
  const dir = makeUserDataDir();
  const game = join(dir, 'game');
  const root = join(game, '.minecraft', 'shaderpacks', 'Prism', 'shaders');
  mkdirSync(root, { recursive: true });
  for (const [name, text] of Object.entries(shaderFixture().data.files)) writeFileSync(join(root, name), text);
  const env = { ALLAY_E2E_GAME_APPDATA: game };
  try {
    const first = await launchApp(dir, env);
    try {
      const { page } = first;
      await ready(page);
      await page.getByTestId('shaders-button').click();
      await page.getByTestId('shader-pack').click();
      await ready(page);
      const loads = await page.evaluate(() => window.__allayTest!.previewLoads());
      await page.getByTestId('shader-light').click();
      await page.getByTestId('shader-time-mode').locator('button').last().click();
      await page.getByTestId('shader-enabled').click();
      await ready(page);
      await page.getByTestId('shader-enabled').click();
      await ready(page);
      expect(await page.evaluate(() => window.__allayTest!.previewLoads())).toBe(loads);
      await expect.poll(() => page.evaluate(async () => (await window.allay.settings.get()).shader)).toMatchObject({ enabled: true, name: 'Prism', light: { level: 15 }, worldTime: { speed: 20 } });
    } finally { await first.app.close(); }
    const second = await launchApp(dir, env);
    try {
      const { page } = second;
      await ready(page);
      const button = page.getByTestId('shaders-button');
      await expect(button).toHaveAttribute('data-state-on', 'true');
      await button.click();
      await expect(page.getByTestId('shader-light-level')).toBeVisible();
      await expect(page.getByTestId('shader-time-speed')).toBeVisible();
      await page.keyboard.press('Escape');
      writeFileSync(join(root, 'final.fsh'), '// changed');
      await page.getByTestId('topbar-export').click();
      await expect(page.getByTestId('export-cover')).toHaveAttribute('data-state', 'shader-failed', { timeout: 30_000 });
      await expect(page.getByTestId('export-start')).toBeDisabled();
      await ready(page);
      await expect(button).not.toHaveAttribute('data-state-on', 'true');
      await page.keyboard.press('Escape');
      await button.click();
      await page.getByTestId('shader-rescan').click();
      await expect(page.getByTestId('shader-missing')).toBeVisible();
      await expect(button).not.toHaveAttribute('data-state-on', 'true');
    } finally { await second.app.close(); }
  } finally { removeUserDataDir(dir); }
});
