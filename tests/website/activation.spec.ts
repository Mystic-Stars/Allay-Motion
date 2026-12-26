import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { _electron as electron, expect, test } from '@playwright/test';

// 复用官网的离屏窗口。这里只验证壳、链接和输入错误，绝不向线上提交测试资格码。
const root = resolve(import.meta.dirname, '../..');
const exe = createRequire(join(root, 'apps/desktop/package.json'))('electron') as string;

test('T-SUP-10 官网激活页使用同一导航、页脚和图标，错误输入不发请求', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'allay-activate-'));
  const env: Record<string, string> = { ALLAY_SITE_USERDATA: dir, ALLAY_SITE_URL: 'http://localhost:4180/activate/' };
  for (const [name, value] of Object.entries(process.env)) {
    if (value !== undefined && !name.startsWith('ALLAY_SITE_') && !['ELECTRON_RUN_AS_NODE', 'NODE_OPTIONS'].includes(name)) env[name] = value;
  }
  const app = await electron.launch({ executablePath: exe, args: [join(import.meta.dirname, 'electron-main.mjs')], env });
  try {
    const page = await app.firstWindow();
    await expect(page.getByTestId('site-nav')).toBeVisible();
    await expect(page.getByTestId('site-footer')).toBeAttached();
    await expect(page.locator('[data-clip-link]')).toHaveCount(6);
    expect(await page.locator('link[rel="icon"]').evaluate((e) => (e as HTMLLinkElement).href)).toBe('http://localhost:4180/mascot/icon.ico');
    expect(
      await page
        .locator('a[data-clip-link]')
        .first()
        .evaluate((e) => (e as HTMLAnchorElement).href),
    ).toBe('http://localhost:4180/#top');
    await page.locator('#grant').fill('bad');
    await page.locator('form button[type=submit], form .ac-button').click();
    await expect(page.getByRole('alert')).toContainText('AM-K1');
    const before = await page.locator('html').getAttribute('lang');
    await page.getByTestId('toggle-language').click();
    await expect(page.locator('html')).not.toHaveAttribute('lang', before!);
    expect(await app.evaluate(() => (globalThis as unknown as { externalRequests: string[] }).externalRequests)).toEqual([]);
  } finally {
    await app.close();
    rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  }
});
