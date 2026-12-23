import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { shaderFixture } from '../fixtures/shader-pack';
import { launchApp, makeUserDataDir, removeUserDataDir } from './helpers';

test('T-ENG-SHADER-UI 无包灯光、键盘选包、分组与预设、跨模板保留和关闭', async () => {
  test.setTimeout(120_000);
  const dir = makeUserDataDir();
  const packs = join(dir, 'game', '.minecraft', 'shaderpacks');
  const root = join(packs, 'Prism', 'shaders');
  mkdirSync(join(root, 'lang'), { recursive: true });
  const advanced = join(packs, 'Future', 'shaders');
  mkdirSync(advanced, { recursive: true });
  writeFileSync(join(advanced, 'setup.csh'), 'void main(){}');
  // 名称排序后夹在两个可选的包之间，方向键应该跳过。
  writeFileSync(join(packs, 'Invalid.zip'), 'broken');
  const files = shaderFixture().data.files;
  files['composite.fsh'] = files['composite.fsh']!.replace('#version 120', `#version 120
#define GAIN 1.0 // [0.5 1.0 1.5]
#define LEVEL 2 // [1 2 3]
#define DETAIL 1 // [0 1]`);
  files['shaders.properties'] += `
screen = <profile> [LIGHT] <empty> *
screen.LIGHT = GAIN [FINE]
screen.FINE = LEVEL
sliders = LEVEL
profile.BASE = GAIN:1.0 LEVEL:2
profile.VIVID = GAIN:1.5 LEVEL:1`;
  files['lang/en_us.lang'] = `screen.LIGHT=Lighting
screen.FINE=Fine tuning
option.GAIN=Exposure
option.GAIN.comment=Ambient response
option.LEVEL=Strength
value.LEVEL.3=High
value.GAIN.1.5=Bright
profile.VIVID=Vivid`;
  files['lang/zh_cn.lang'] = `screen.LIGHT=灯光
screen.FINE=微调
option.GAIN=曝光
option.LEVEL=强度
value.LEVEL.3=高
value.GAIN.1.5=明亮
profile.VIVID=鲜明`;
  for (const [name, content] of Object.entries(files)) writeFileSync(join(root, name), content);
  const { app, page } = await launchApp(dir, { ALLAY_E2E_GAME_APPDATA: join(dir, 'game') });
  try {
    const button = page.getByTestId('shaders-button');
    await button.click();
    const enabled = page.getByTestId('shader-enabled');
    await expect(enabled).toBeDisabled();
    await expect(page.getByTestId('shader-needs-pack')).toBeVisible();
    await page.getByTestId('shader-light').click();
    await expect(page.getByTestId('shader-light-level')).toBeVisible();
    await expect(page.getByTestId('shader-missing')).toHaveCount(0);
    await expect(page.getByTestId('shader-options-toggle')).toHaveCount(0);
    const day = page.getByTestId('shader-day-strip');
    await expect(day).toHaveAttribute('aria-valuenow', '6000');
    await day.press('ArrowRight');
    await expect(day).toHaveAttribute('aria-valuenow', '6100');
    await expect(day).toHaveAttribute('aria-valuetext', /12:06/);
    await expect(enabled).toBeDisabled();
    const group = page.getByRole('radiogroup').and(page.getByTestId('shader-pack-list'));
    const future = group.getByRole('radio', { name: 'Future' });
    const invalid = group.getByRole('radio', { name: 'Invalid.zip' });
    const pack = group.getByRole('radio', { name: 'Prism' });
    await expect(invalid).toBeDisabled();
    await expect(invalid).toHaveAttribute('tabindex', '-1');
    await expect(future).toBeEnabled();
    await expect(group.locator('[tabindex="0"]')).toHaveCount(1);
    await future.press('Space');
    await expect(future).toBeChecked();
    await expect(page.locator('[data-testid="shader-issue"][data-code="compute"]')).toBeVisible({ timeout: 30_000 });
    await expect(button).not.toHaveAttribute('data-state-on', 'true');
    await future.press('ArrowDown');
    await expect(pack).toBeFocused();
    await expect(pack).toBeChecked();
    await expect(pack).toHaveAttribute('tabindex', '0');
    await expect(future).toHaveAttribute('tabindex', '-1');
    await expect(button).toHaveAttribute('data-state-on', 'true', { timeout: 30_000 });
    await expect(page.getByTestId('shader-issue')).toHaveCount(0);
    await expect(day).toHaveAttribute('aria-valuenow', '6100');
    await expect(page.getByTestId('shader-light-level')).toBeVisible();
    await expect(page.getByTestId('shader-interval-mode')).toBeVisible();
    // 光影天空缺省关，导出才有透明背景
    const sky = page.getByTestId('shader-sky');
    await expect(sky).toHaveAttribute('aria-checked', 'false');
    await sky.click();
    await expect(sky).toHaveAttribute('aria-checked', 'true');
    await expect(page.getByTestId('shader-issue')).toHaveCount(0);

    const toggle = page.getByTestId('shader-options-toggle');
    await toggle.click();
    const lighting = page.locator('[data-screen="LIGHT"] > button');
    const fine = page.locator('[data-screen="FINE"] > button');
    const gain = page.getByRole('combobox', { name: /曝光|Exposure/ });
    const level = page.locator('[data-option="LEVEL"]');
    await expect(lighting).toContainText(/灯光|Lighting/);
    await expect(lighting).toHaveAttribute('aria-expanded', 'false');
    await expect(page.locator('[data-option="DETAIL"]')).toBeVisible();
    await expect(gain).toHaveCount(0);
    await lighting.press('Enter');
    await expect(gain).toHaveAccessibleDescription('Ambient response');
    await expect(fine).toContainText(/微调|Fine tuning/);
    await fine.click();
    const profile = page.getByTestId('shader-profile');
    await profile.click();
    await page.getByRole('option', { name: /鲜明|Vivid/ }).click();
    await expect(gain).toHaveText(/明亮|Bright/);
    await expect(level.getByTestId('shader-option-value')).toHaveText('1');
    const slider = level.getByRole('slider', { name: /强度|Strength/ });
    await slider.press('End');
    await expect(slider).toHaveAttribute('aria-valuetext', /高|High/);
    await expect(level.getByTestId('shader-option-value')).toHaveText(/高|High/);
    await expect(profile).toHaveText(/自定|Custom/i);
    await page.getByTestId('shader-options-reset').click();
    await expect(gain).toHaveText('1.0');
    await expect(level.getByTestId('shader-option-value')).toHaveText('2');
    await lighting.click();
    const search = page.getByTestId('shader-options-search');
    await search.fill('gain ambient');
    await expect(page.getByTestId('shader-option')).toHaveCount(1);
    await expect(gain).toBeVisible();
    await search.fill(await gain.getAttribute('aria-label') ?? 'GAIN');
    await expect(gain).toBeVisible();
    await gain.click();
    await page.getByRole('option', { name: /明亮|Bright/ }).click();
    await expect(gain).toHaveText(/明亮|Bright/);
    await search.fill('');
    await expect(lighting).toHaveAttribute('aria-expanded', 'false');
    await lighting.click();
    await page.getByTestId('shader-time-mode').locator('button').last().click();
    await expect(page.getByTestId('shader-time-speed')).toBeVisible();
    await page.getByTestId('shader-interval-mode').locator('button').last().click();
    await expect(page.getByTestId('shader-interval-to')).toBeVisible();
    const gradients = new Set<string>();
    for (const theme of ['light', 'dark'] as const) {
      await page.evaluate(theme => window.allay.settings.set({ theme }), theme);
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
      await day.scrollIntoViewIfNeeded();
      const gradient = await day.evaluate(el => getComputedStyle(el).backgroundImage);
      expect(gradient).toContain('linear-gradient');
      gradients.add(gradient);
      await expect(day.locator('.shader-sky-thumb')).toHaveCSS('background-color', 'rgb(255, 255, 255)');
      await expect(day.locator('.shader-sky-thumb')).not.toHaveCSS('box-shadow', 'none');
      const path = process.env.ALLAY_SHADER_SCREENSHOT;
      if (path) await page.screenshot({ path: theme === 'light' ? path.replace(/\.png$/, '-light.png') : path });
    }
    expect(gradients.size).toBe(2);
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('shader-panel')).toBeHidden();
    const templates = await page.evaluate(() => window.__allayTest!.templates()) as { id: string; version: string }[];
    for (const id of ['allay.builtin.block-wipe', 'allay.builtin.block-fall']) {
      const entry = templates.find(t => t.id === id)!;
      expect(await page.evaluate(t => window.__allayTest!.selectTemplate(t.id, t.version), entry)).toBe(true);
      await expect.poll(() => page.evaluate(() => window.__allayTest!.previewUpToDate()), { timeout: 30_000 }).toBe(true);
      await expect(button).toHaveAttribute('data-state-on', 'true');
    }
    await button.click();
    await expect(pack).toBeChecked();
    await expect(page.getByTestId('shader-light-level')).toBeVisible();
    await expect(page.getByTestId('shader-time-speed')).toBeVisible();
    await expect(page.getByTestId('shader-interval-to')).toBeVisible();
    await toggle.click();
    await lighting.click();
    await expect(gain).toHaveText(/明亮|Bright/);
    await enabled.click();
    await expect(button).not.toHaveAttribute('data-state-on', 'true');
    await expect(page.getByTestId('shader-needs-pack')).toBeVisible();
    await expect(page.getByTestId('shader-light')).toHaveAttribute('aria-checked', 'true');
  } finally { await app.close(); removeUserDataDir(dir); }
});
