import { expect, test } from '@playwright/test';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { IPC } from '../../apps/desktop/src/shared/ipc-channels';
import type { SupporterState } from '../../apps/desktop/src/shared/supporters';
import { launchApp, makeUserDataDir, removeUserDataDir } from './helpers';

test('T-SUP-07/10 新用户无身份，不自动生成设备，错误输入不保存', async () => {
  const dir = makeUserDataDir();
  const { app, page } = await launchApp(dir);
  try {
    await expect(page.getByTestId('support-badge')).toHaveCount(0);
    await page.getByTestId('topbar-settings').click();
    await page.getByTestId('settings-tab-about').click();
    await expect(page.getByTestId('support-section')).toContainText('https://allay.mysticstars.cn/activate/');
    // 测试只替换写剪贴板的最后一步，仍由主进程验证请求并生成网址。
    await app.evaluate(({ clipboard }) => {
      clipboard.writeText = async (value: string) => {
        (globalThis as { copied?: string }).copied = value;
      };
    });
    for (const [target, suffix] of [['url', ''], ['profile', '#profile'], ['creator', '#creator']] as const) {
      await page.getByTestId('support-' + target).click();
      await expect.poll(() => app.evaluate(() => (globalThis as { copied?: string }).copied)).toBe('https://allay.mysticstars.cn/activate/' + suffix);
    }
    await app.evaluate(({ clipboard }) => {
      clipboard.writeText = async () => {
        throw new Error('clipboard unavailable');
      };
    });
    await page.getByTestId('support-url').click();
    await expect(page.getByTestId('support-section')).toContainText(/复制失败|Could not copy/);
    await page.locator('#activation-code').fill('bad');
    await page.getByTestId('support-activate').click();
    await expect(page.locator('#activation-code')).toHaveValue('');
    expect(await page.evaluate(() => window.allay.supporters.get())).toEqual({ available: true, grants: [] });
    expect(existsSync(join(dir, 'supporter-device.json'))).toBe(false);
    expect(existsSync(join(dir, 'supporters.json'))).toBe(false);
    await page.getByTestId('settings-tab-appearance').click();
    await expect(page.getByTestId('support-icon-amber')).toHaveCount(0);
    await page.evaluate(() => window.allay.settings.set({ supporterIcon: 'amber', supporterBadgeStyle: 'creator' }));
    await expect(page.getByTestId('support-badge')).toHaveCount(0);
    await expect(page.getByTestId('topbar').locator('[data-allay="head"]')).toBeVisible();
  } finally {
    await app.close();
    removeUserDataDir(dir);
  }
});

test('T-SUP-08/09 双重身份、礼物、徽章和图标，移除资格后立即回退', async () => {
  const dir = makeUserDataDir();
  const { app, page } = await launchApp(dir);
  try {
    const state: SupporterState = {
      available: true,
      grants: [
        { grantId: 'c835b746-5f96-45d6-968d-7b5ef6fde58a', roles: ['creator', 'supporter'], frame: 27 },
        { grantId: '74308598-a0ee-468c-84f2-e1ec82a8fb8e', roles: ['gift'] },
      ],
    };
    // 仅在这次隔离进程模拟主进程验签后的展示数据。实际验签与凭证读写另由 T-SUP-01/02/07 覆盖。
    await app.evaluate(({ ipcMain }, { channels, state }) => {
      ipcMain.removeHandler(channels.activate);
      ipcMain.handle(channels.activate, () => ({ ok: true, state }));
      ipcMain.removeHandler(channels.removeLocal);
      ipcMain.handle(channels.removeLocal, (_event, id: string) => {
        state.grants = state.grants.filter((g) => g.grantId !== id);
        return { ok: true, state };
      });
    }, { channels: IPC.supporters, state });
    await page.evaluate(() => window.allay.settings.set({ language: 'en' }));
    await page.getByTestId('topbar-settings').click();
    await page.getByTestId('settings-tab-about').click();
    await page.locator('#activation-code').fill('AM-K1.example');
    await page.getByTestId('support-activate').click();
    await expect(page.getByTestId('support-section')).toContainText('This is a grant key');
    await expect(page.getByTestId('support-grant')).toHaveCount(0);
    await page.locator('#activation-code').fill('AM-A1.example');
    await page.locator('#activation-code').press('Enter');
    const grants = page.getByTestId('support-grant');
    const badge = page.getByTestId('support-badge');
    await expect(grants).toHaveCount(2);
    await expect(grants.first()).toContainText('Creator');
    await expect(grants.first()).toContainText('Supporter');
    await expect(page.getByTestId('support-frame')).toContainText('Frame 0027');
    await expect(page.getByTestId('support-frame')).toContainText('First second');
    await expect(grants.last()).toContainText('Gift recipient');
    await expect(grants.last()).not.toContainText('Supporter');
    await expect(badge).toHaveText('Pro');
    await page.getByTestId('support-customize').click();
    const choose = async (style: string, expected: string) => {
      await page.getByTestId('support-badge-style').click();
      await page.getByTestId('support-style-' + style).click();
      await expect(badge).toHaveText(expected);
    };
    await choose('creator', 'Creator');
    await choose('27', '#0027');
    const toggle = page.getByTestId('settings-dialog').getByRole('switch');
    await toggle.click();
    await expect(badge).toHaveCount(0);
    await toggle.click();
    await expect(badge).toHaveText('#0027');
    await page.getByTestId('support-icon-aurora').click();
    await page.getByTestId('support-icon-aurora').press('ArrowRight');
    await expect(page.getByTestId('support-icon-amber')).toHaveAttribute('aria-checked', 'true');
    await expect.poll(() => page.evaluate(() => window.allay.settings.get())).toMatchObject({ supporterBadge: true, supporterBadgeStyle: 27, supporterIcon: 'amber' });
    await page.keyboard.press('Escape');
    await badge.click();
    await expect(page.getByTestId('support-badge-style')).toHaveText('#0027');
    await page.evaluate(() => window.allay.settings.set({ language: 'zh-CN', theme: 'light' }));
    await page.getByTestId('support-tab-colors').click();
    await page.getByTestId('support-palette-oled').click();
    await expect(page.locator('html')).toHaveAttribute('data-supporter-palette', 'oled');
    await page.getByTestId('support-palette-custom').click();
    await page.locator('#support-accent').fill('#D49CF8');
    await expect.poll(() => page.evaluate(() => window.allay.settings.get())).toMatchObject({ supporterAccent: '#D49CF8' });
    await page.getByTestId('support-tab-welcome').click();
    await page.getByTestId('settings-dialog').getByRole('switch').click();
    await page.locator('#support-name').fill('小星');
    await page.locator('#support-greeting').fill('你好，{name} · #{frame}');
    await page.getByTestId('support-scene-night').click();
    await expect(page.getByTestId('support-greeting-preview')).toHaveText('你好，小星 · #0027');
    await expect(page.locator('.splash-scenery')).toHaveAttribute('data-splash', 'night');
    await page.keyboard.press('Escape');
    await page.getByTestId('topbar-new').click();
    await expect(page.getByTestId('start-heading')).toHaveText('你好，小星 · #0027');
    await page.keyboard.press('Escape');
    await badge.click();
    await page.getByTestId('settings-tab-about').click();
    await expect(grants.first()).toContainText('合作创作者');
    await expect(grants.last()).toContainText('获赠资格');
    const remove = page.getByTestId('support-remove').first();
    await remove.click();
    await expect(grants.first()).toContainText('线上名额仍然保留');
    await remove.click();
    await expect(grants).toHaveCount(1);
    await expect(badge).toHaveText('Pro');
    await page.getByTestId('support-customize').click();
    await page.getByTestId('support-badge-style').click();
    await expect(page.getByTestId('support-style-creator')).toHaveCount(0);
    await expect(page.getByTestId('support-style-27')).toHaveCount(0);
    await page.getByTestId('support-style-gift').click();
    await expect(badge).toHaveText('礼物');
    await page.getByTestId('settings-tab-about').click();
    await remove.click();
    await remove.click();
    await expect(badge).toHaveCount(0);
    await expect(page.locator('html')).not.toHaveAttribute('data-supporter-palette', 'custom');
    await expect(page.getByTestId('topbar').locator('[data-allay="head"]')).toBeVisible();
    await page.getByTestId('settings-tab-appearance').click();
    await expect(page.getByTestId('support-badge-style')).toHaveCount(0);
  } finally {
    await app.close();
    removeUserDataDir(dir);
  }
});
