import { expect, type Page } from '@playwright/test';

// 没装游戏的夹具可能用到原版音效和内置模板的 allay:whoosh。先断言声音事件、确认文案和预检中明确允许的提示，
// 不点击其他风险、用户素材缺失、磁盘不足或模板错误的确认框。
const fixtureNotice = /^[1-5] (?:个声音无法播放，导出时将静音。|unavailable sound events? will be muted\.) (?:minecraft:[a-z0-9_./-]+|allay:whoosh)(?: · (?:minecraft:[a-z0-9_./-]+|allay:whoosh)){0,4}$/;
const ignoreLabel = /^(?:忽略缺失声音并导出|Ignore missing audio and export)$/;

/** 已明确断言缺少原版音效的设置页。其他风险不自动接受。 */
export async function startFixtureExport(page: Page): Promise<void> {
  const start = page.getByTestId('export-start');
  await expect(start).toBeEnabled({ timeout: 30000 });
  const missing = page.getByTestId('export-sounds-missing');
  if (!await missing.count()) {
    await start.click();
    return;
  }
  await expect(missing).toHaveText(fixtureNotice);
  await expect(page.getByTestId('export-media-issues')).toHaveCount(0);
  await expect(page.getByTestId('export-structure-issues')).toHaveCount(0);
  await expect(page.getByTestId('export-sounds-remote')).toHaveCount(0);
  await expect(page.locator('[data-testid="export-cover"][data-state="warn"]')).toHaveCount(0);
  const notices = [
    await missing.innerText(),
    ...await page.getByTestId('export-fallback-texture').allTextContents(),
    // 不可写路径的旧用例会在正式创建文件时失败，容量可能不可读。
    ...await page.locator('[data-testid="export-space-risk"][data-risk="unknown"]').allTextContents(),
  ];
  await start.click();
  const dialog = page.getByTestId('confirm-dialog');
  await expect(dialog.getByText(notices.join(' '), { exact: true })).toBeVisible();
  const confirm = dialog.getByTestId('delivery-confirm');
  await expect(confirm).toHaveText(ignoreLabel);
  await confirm.click();
  await expect(confirm).toHaveCount(0);
}

/** 直接调用命令不经过设置页。只有本次任务确实停在缺声确认时才能同意。 */
export async function reviewFixtureTaskAudio(page: Page, taskId: string): Promise<void> {
  const button = page.getByTestId('delivery-ignore-sounds');
  await expect.poll(async () => {
    const state = await page.evaluate(async (taskId) => {
      const r = await window.__allayTest!.dispatch('exportTask.get', { taskId });
      if (!r.ok) throw new Error('cannot read export task');
      return (r.output as { status: string }).status;
    }, taskId);
    return state !== 'preparing' || await button.isVisible();
  }, { timeout: 30000, intervals: [50, 100, 200] }).toBe(true);
  if (!await button.isVisible()) return;
  await expect(page.getByTestId('confirm-dialog').getByText(fixtureNotice)).toBeVisible();
  await expect(button).toHaveText(ignoreLabel);
  await button.click();
  await expect(button).toHaveCount(0);
}
