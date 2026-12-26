import { expect, test } from '@playwright/test';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { launchApp, makeUserDataDir, removeUserDataDir } from './helpers';

test('T-SUP-07/10 新用户无身份，不自动生成设备，错误输入不保存', async () => {
  const dir = makeUserDataDir();
  const { app, page } = await launchApp(dir);
  try {
    await expect(page.getByTestId('support-badge')).toHaveCount(0);
    await page.getByTestId('topbar-settings').click();
    await page.getByTestId('settings-tab-about').click();
    await expect(page.getByTestId('support-section')).toContainText('https://allay.mysticstars.cn/activate/');
    await page.locator('#activation-code').fill('bad');
    await page.getByTestId('support-activate').click();
    await expect(page.locator('#activation-code')).toHaveValue('');
    expect(await page.evaluate(() => window.allay.supporters.get())).toEqual({ available: true, grants: [] });
    expect(existsSync(join(dir, 'supporter-device.json'))).toBe(false);
    expect(existsSync(join(dir, 'supporters.json'))).toBe(false);
    await page.getByTestId('settings-tab-appearance').click();
    await expect(page.getByTestId('support-icon-amber')).toHaveCount(0);
  } finally {
    await app.close();
    removeUserDataDir(dir);
  }
});
