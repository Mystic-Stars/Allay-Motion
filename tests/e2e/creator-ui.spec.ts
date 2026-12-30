import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { launchApp, makeUserDataDir, removeUserDataDir } from './helpers';

// 这些功能分布在文件菜单、动画工具栏和命令面板。按同一窗口依次打开，防止残留弹窗和快捷键冲突。
for (const language of ['zh-CN', 'en']) {
  test(`T-UI-10 ${language} 最小窗口下创作工具可见、可用 Esc 返回，打开检查面板不改工程`, async () => {
    test.setTimeout(90_000);
    const dir = makeUserDataDir();
    writeFileSync(join(dir, 'settings.json'), JSON.stringify({
      formatVersion: 1, ui: { language, onboardingCompleted: true, theme: language === 'en' ? 'light' : 'dark' },
    }));
    const { app, page } = await launchApp(dir);
    try {
      await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.setContentSize(1120, 700));
      await expect.poll(() => page.evaluate(() => window.innerWidth)).toBe(1120);
      await expect(page.locator('html')).toHaveAttribute('lang', language);
      const ready = () => page.waitForFunction(() => window.__allayTest!.previewUpToDate());
      await ready();
      const revision = () => page.evaluate(() => window.__allayTest!.project().revision);
      const check = async (command: string, id: string) => {
        const before = await revision();
        const action = await page.evaluate((name) => window.__allayTest!.dispatch(name), command);
        expect(action.ok, command).toBe(true);
        const dialog = page.getByTestId(id);
        await expect(dialog).toBeVisible();
        await expect.poll(() => dialog.evaluate((node) => {
          const box = node.getBoundingClientRect();
          return box.top >= -1 && box.left >= -1 && box.right <= innerWidth + 1 && box.bottom <= innerHeight + 1
            && node.scrollWidth <= node.clientWidth + 1;
        }), { message: command }).toBe(true);
        await expect(page.getByTestId('error-boundary')).toHaveCount(0);
        await page.keyboard.press('Escape');
        await expect(dialog).toHaveCount(0);
        expect(await revision(), command).toBe(before);
        expect(await page.evaluate(() => window.__allayTest!.missingKeys()), command).toEqual([]);
      };
      await check('saveHistory', 'project-history');
      await check('editorDrafts', 'editor-drafts');
      await check('projectMedia', 'project-media-dialog');
      await check('projectArchive', 'project-archive');
      await check('channelStyle', 'channel-style-dialog');
      await page.evaluate(() => window.__allayTest!.dispatch('animNew', { blank: true, name: 'Studio' }));
      await expect(page.getByTestId('anim-timeline')).toBeVisible();
      await ready();
      await check('animOpenDialogue', 'dialogue-dialog');
      await check('animQualityCheck', 'quality-dialog');
      await check('animEventComposer', 'event-composer');
      await check('export', 'export-dialog');
    } finally {
      await app.close();
      removeUserDataDir(dir);
    }
  });
}
