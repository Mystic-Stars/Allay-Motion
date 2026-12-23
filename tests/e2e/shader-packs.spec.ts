import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { shaderFixture } from '../fixtures/shader-pack';
import { nativeFixture } from '../fixtures/native-pack';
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
    // 只有一个空的计算着色器，独立的 OpenGL 进程也画不出东西
    await expect(page.locator('[data-testid="shader-issue"][data-code="load"]')).toBeVisible({ timeout: 30_000 });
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

test('T-ENG-SHADER-10 要计算着色器的包由独立的 OpenGL 进程画：预览、重复渲染、进程崩溃后回退并能重新启用', async () => {
  test.skip(process.platform !== 'win32' || process.arch !== 'x64', '原生 OpenGL 后端只在 64 位 Windows 上有');
  test.setTimeout(120_000);
  const dir = makeUserDataDir();
  const root = join(dir, 'game', '.minecraft', 'shaderpacks', 'Counter', 'shaders');
  mkdirSync(root, { recursive: true });
  const { data } = nativeFixture();
  for (const [name, content] of [...Object.entries(data.files), ...Object.entries(data.textures)]) writeFileSync(join(root, name), content);
  const { app, page } = await launchApp(dir, { ALLAY_E2E_GAME_APPDATA: join(dir, 'game') });
  const ready = () => expect.poll(() => page.evaluate(() => window.__allayTest!.previewUpToDate()), { timeout: 30_000 }).toBe(true);
  const covered = () => page.evaluate(async () => {
    const h = window.__allayTest!, { cutTime, duration } = h.transport();
    const t = cutTime ?? duration / 2;
    return { pixel: await h.previewPixel(t, 0.5, 0.5), hashes: [await h.previewHash(t), await h.previewHash(t)] };
  });
  try {
    await ready();
    const entry = (await page.evaluate(() => window.__allayTest!.templates()) as { id: string; version: string }[]).find((t) => t.id === 'allay.builtin.block-wipe')!;
    await page.evaluate((t) => window.__allayTest!.selectTemplate(t.id, t.version), entry);
    await ready();
    const plain = await covered();
    const button = page.getByTestId('shaders-button');
    await button.click();
    await page.getByTestId('shader-pack').click();
    await expect(button).toHaveAttribute('data-state-on', 'true', { timeout: 60_000 });
    await expect(page.getByTestId('shader-issue')).toHaveCount(0);
    await ready();
    // 绿来自三维贴图，蓝来自计算着色器写的图像
    const shaded = await covered();
    expect(shaded.pixel.slice(1)).toEqual([255, 255, 255]);
    expect(shaded.hashes[0]).toBe(shaded.hashes[1]);
    expect(shaded.hashes[0]).not.toBe(plain.hashes[0]);

    // 从外面结束渲染进程：画面退回普通渲染并说明原因，应用照常
    const pid = await app.evaluate(({ app }) => app.getAppMetrics().find((m) => m.serviceName === 'shader-renderer' || m.name === 'shader-renderer')?.pid);
    expect(pid).toBeGreaterThan(0);
    process.kill(pid!);
    await expect.poll(async () => (await covered()).hashes[0], { timeout: 30_000 }).toBe(plain.hashes[0]);
    await page.evaluate(() => window.__allayTest!.setTime(0.3));
    await expect(page.locator('[data-testid="shader-issue"][data-code="draw"]')).toBeVisible();
    await page.getByTestId('shader-enabled').click();
    await expect(page.getByTestId('shader-enabled')).toHaveAttribute('aria-checked', 'false');
    await ready();
    await page.getByTestId('shader-enabled').click();
    await expect(button).toHaveAttribute('data-state-on', 'true', { timeout: 60_000 });
    await expect(page.getByTestId('shader-issue')).toHaveCount(0);
    await ready();
    expect((await covered()).hashes[0]).toBe(shaded.hashes[0]);
  } finally { await app.close(); removeUserDataDir(dir); }
});

test('T-ENG-SHADER-11 独立进程画的包由主进程直接给：改选项、换包都画的是用户现在选的那个', async () => {
  test.skip(process.platform !== 'win32' || process.arch !== 'x64', '原生 OpenGL 后端只在 64 位 Windows 上有');
  test.setTimeout(120_000);
  const dir = makeUserDataDir();
  // 两个包只差蓝色通道；MODE 选项关掉绿色
  for (const [name, blue] of [['Alpha', '1.0'], ['Beta', '0.0']] as const) {
    const root = join(dir, 'game', '.minecraft', 'shaderpacks', name, 'shaders');
    mkdirSync(root, { recursive: true });
    const { data } = nativeFixture();
    data.files['composite.fsh'] = data.files['composite.fsh']!.replace('\n', '\n#define MODE 1 // [1 2]\n').replace(/\n\}$/, `\n  color.b *= ${blue};\n#if MODE == 2\n  color.g = 0.0;\n#endif\n}`);
    for (const [file, content] of [...Object.entries(data.files), ...Object.entries(data.textures)]) writeFileSync(join(root, file), content);
  }
  const { app, page } = await launchApp(dir, { ALLAY_E2E_GAME_APPDATA: join(dir, 'game') });
  const pixel = async () => {
    await expect(page.getByTestId('shaders-button')).toHaveAttribute('data-state-on', 'true', { timeout: 60_000 });
    await expect.poll(() => page.evaluate(() => window.__allayTest!.previewUpToDate()), { timeout: 30_000 }).toBe(true);
    return (await page.evaluate(() => { const h = window.__allayTest!, { cutTime, duration } = h.transport(); return h.previewPixel(cutTime ?? duration / 2, 0.5, 0.5); })).slice(1);
  };
  const mode = async (value: string) => {
    // 换包后选项区是收起的
    const toggle = page.getByTestId('shader-options-toggle');
    if ((await toggle.getAttribute('aria-expanded')) !== 'true') await toggle.click();
    await page.locator('[data-option="MODE"]').getByRole('combobox').click();
    await page.getByRole('option', { name: value, exact: true }).click();
  };
  try {
    const entry = (await page.evaluate(() => window.__allayTest!.templates()) as { id: string; version: string }[]).find((t) => t.id === 'allay.builtin.block-wipe')!;
    await page.evaluate((t) => window.__allayTest!.selectTemplate(t.id, t.version), entry);
    await page.getByTestId('shaders-button').click();
    await expect(page.getByTestId('shader-trust')).toBeVisible();
    await page.getByRole('radio', { name: 'Alpha' }).click();
    await expect.poll(pixel).toEqual([255, 255, 255]);
    await mode('2');
    await expect.poll(pixel).toEqual([0, 255, 255]);
    // 换包保留改过的选项
    await page.getByRole('radio', { name: 'Beta' }).click();
    await expect.poll(pixel).toEqual([0, 0, 255]);
    await mode('1');
    await expect.poll(pixel).toEqual([255, 0, 255]);
    await page.getByRole('radio', { name: 'Alpha' }).click();
    await expect.poll(pixel).toEqual([255, 255, 255]);
    await expect(page.getByTestId('shader-issue')).toHaveCount(0);
  } finally { await app.close(); removeUserDataDir(dir); }
});
