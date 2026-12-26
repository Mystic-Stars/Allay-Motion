// 只用脚本内置场景和临时生成的小图。没有游戏安装或联网授权也可以走完整条交互。
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { inflateSync } from 'node:zlib';
import { expect, test, type Page } from '@playwright/test';
import { AnimationDocSchema } from '../../apps/desktop/src/shared/animation/schema';
import { decodePng } from '../../packages/assets/src/png-decode';
import { solidPng } from '../unit/helpers/resource-fixtures';
import { launchApp, layoutSettled, makeUserDataDir, removeUserDataDir } from './helpers';

const ready = (page: Page) => page.waitForFunction(() => window.__allayTest?.previewUpToDate() === true);
async function dispatch(page: Page, id: string, input?: unknown) {
  const r = await page.evaluate(({ id, input }) => window.__allayTest!.dispatch(id, input), { id, input });
  if (!r.ok) throw new Error(id + ' ' + r.message);
  return r.output;
}
async function current(page: Page) {
  const { text } = await dispatch(page, 'animGet') as { text: string };
  return AnimationDocSchema.parse(JSON.parse(text));
}

test('T-COVER-14 新建、分组搜索、键盘导航、预览、保留背景和皮肤、撤销、保存重开和切回转场库', async () => {
  test.setTimeout(150_000);
  const dir = makeUserDataDir();
  const file = join(dir, 'library.allay');
  const { app, page } = await launchApp(dir, { ALLAY_E2E_PROJECT_PATH: file });
  try {
    const el = (key: string) => page.getByTestId(key);
    await ready(page);
    await el('project-menu').click();
    await el('menu-cover-new').click();
    const dialog = el('cover-new');
    await expect(dialog.getByTestId('cover-count')).toContainText('42');
    await dialog.getByTestId('cover-group').click();
    await el('cover-group-popular').click();
    await expect(dialog.getByTestId('cover-count')).toContainText('18');
    await expect(el('cover-card-end-prison')).toBeVisible();
    await dialog.getByTestId('cover-group').click();
    await el('cover-group-battle').click();
    await expect(dialog.getByTestId('cover-count')).toContainText('7');
    const search = dialog.getByTestId('cover-search');
    await search.fill('ＤＵＥＬ　１ｖ１');
    await expect(dialog.getByTestId('cover-count')).toContainText('1');
    await search.press('ArrowDown');
    await expect(el('cover-card-duel')).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(el('cover-card-duel')).toHaveAttribute('aria-pressed', 'true');
    await page.locator('#cover-new-name').fill('Library');
    await el('cover-new-create').click();
    await ready(page);
    await layoutSettled(page);
    await expect(el('left-tab-templates')).toHaveCount(0);
    await expect(el('left-tab-covers')).toBeVisible();
    await expect(el('cover-library')).toBeVisible();
    await expect(el('cover-assets')).toBeVisible();
    await expect(el('cover-count')).toContainText('42');
    const original = await current(page);
    expect(original.layers.find((l) => l.id === 'background')).toMatchObject({ image: 'cover:scene/clash' });
    await page.keyboard.press('Control+b');
    await expect(el('toggle-library')).toHaveAttribute('aria-pressed', 'false');
    await page.keyboard.press('Control+f');
    await expect(el('cover-search')).toBeFocused();
    await el('cover-search').fill('不存在的构图');
    await expect(el('cover-count')).toContainText('0');
    await page.keyboard.press('Escape');
    await expect(el('cover-count')).toContainText('42');
    await el('cover-search').fill('diamond_pickaxe');
    await expect(el('cover-card-hundred-days')).toBeVisible();
    await el('cover-search').fill('盾牌');
    await expect(el('cover-card-one-block')).toBeVisible();
    await el('cover-search').fill('单方块');
    await el('cover-card-one-block').click();
    await expect(el('cover-layout-preview')).toBeVisible();
    await expect(el('cover-apply')).toBeEnabled({ timeout: 40_000 });
    expect(await current(page)).toEqual(original);
    await el('cover-mode-keep').click();
    await el('cover-keep').click();
    await expect(el('cover-apply')).toBeEnabled({ timeout: 40_000 });
    await el('cover-apply').click();
    await expect(el('cover-edit')).toBeVisible();
    const kept = await current(page);
    expect(kept.name).toBe('Library');
    expect(kept.layers.find((l) => l.id === 'background')).toEqual(original.layers[0]);
    expect(kept.layers.some((l) => l.id === 'background-b')).toBe(false);
    const hero = original.layers.find((l) => l.type === 'player')!;
    expect(kept.layers.filter((l) => l.type === 'player').map((l) => l.skin)).toEqual([hero.skin, hero.skin]);
    await dispatch(page, 'undo');
    expect(await current(page)).toEqual(original);
    await dispatch(page, 'redo');
    expect(await current(page)).toEqual(kept);
    await ready(page);
    await page.evaluate(() => window.__allayTest!.setTime(0.5));
    await dispatch(page, 'coverSetTime');
    await ready(page);
    const hash = await page.evaluate(() => window.__allayTest!.previewHash(0));
    await dispatch(page, 'saveProject');
    await expect(el('project-name')).toHaveText('library');
    await dispatch(page, 'newProject');
    await expect(el('cover-library')).toHaveCount(0);
    await expect(el('left-tab-templates')).toBeVisible();
    await page.evaluate(() => window.__allayTest!.setTime(0));
    await dispatch(page, 'openProject');
    await expect(el('cover-strip')).toBeVisible();
    await expect(el('left-tab-templates')).toHaveCount(0);
    await expect(el('left-tab-covers')).toBeVisible();
    await ready(page);
    expect(await page.evaluate(() => window.__allayTest!.transport().time)).toBeCloseTo(0.5);
    expect(await page.evaluate(() => window.__allayTest!.previewHash(0))).toBe(hash);
  } finally {
    await app.close().catch(() => {});
    removeUserDataDir(dir);
  }
});

test('T-COVER-15 快速换图、换皮肤、镜像动作、预览自定义文案、套字效和插入整组元素', async () => {
  test.setTimeout(160_000);
  const dir = makeUserDataDir();
  const file = join(dir, 'custom.png');
  writeFileSync(file, solidPng('#03CCAF', 9));
  const { app, page } = await launchApp(dir);
  try {
    await app.evaluate(({ dialog }, path) => {
      (dialog as unknown as Record<string, unknown>).showOpenDialog = async () => ({ canceled: false, filePaths: [path] });
    }, file);
    const el = (key: string) => page.getByTestId(key);
    await ready(page);
    await dispatch(page, 'coverNew', { layout: 'one-block', width: 960, height: 540 });
    await ready(page);
    const original = await current(page);
    await el('left-tab-coverEdit').click();
    const right = el('cover-edit-background-b');
    await right.getByTestId('cover-backdrops').click();
    const sunset = right.getByTestId('cover-backdrop-sunset');
    await expect(sunset.locator('img')).toBeVisible();
    await sunset.click();
    const swapped = await current(page);
    expect(swapped.layers[1]).toMatchObject({ image: 'cover:scene/sunset' });
    expect(swapped.layers.find((l) => l.id === 'environment-b')?.hidden).toBeFalsy();
    await dispatch(page, 'undo');
    expect(await current(page)).toEqual(original);
    await el('cover-change-background-b').click();
    await expect.poll(async () => (await current(page)).layers[1]).toMatchObject({ width: 16, height: 9, image: expect.stringMatching(/^file:/) });
    const replaced = await current(page);
    expect(replaced.layers[0]).toEqual(original.layers[0]);
    expect(replaced.layers[1]).toMatchObject({ props: { x: 480, y: 0, scale: 120 }, mask: { shape: 'rect', width: 50 } });
    expect(replaced.layers.find((l) => l.id === 'environment-b')?.hidden).toBe(true);
    await el('cover-scene-background-b').click();
    expect((await current(page)).layers.find((l) => l.id === 'environment-b')?.hidden).toBeFalsy();
    await dispatch(page, 'undo');
    expect(await current(page)).toEqual(replaced);
    await dispatch(page, 'undo');
    expect(await current(page)).toEqual(original);
    // 复用脚本生成的 64 × 64 PNG 走一次真正的用户皮肤导入，再用它试姿势。
    await app.evaluate(({ dialog }, path) => {
      (dialog as unknown as Record<string, unknown>).showOpenDialog = async () => ({ canceled: false, filePaths: [path] });
    }, join(process.cwd(), 'resources/builtin-pack/assets/cover/textures/skin/dusk.png'));
    await el('cover-skin-hero-select').click();
    await el('cover-skin-hero-import').click();
    await expect.poll(async () => (await current(page)).layers.find((l) => l.type === 'player')!.skin)
      .toMatchObject({ source: 'user', id: expect.stringMatching(/^[0-9a-f]{64}$/) });
    await el('cover-skin-hero-arms-slim').click();
    const before = await current(page);
    const actor = before.layers.find((l) => l.type === 'player')!;
    expect(actor.skin).toMatchObject({ source: 'user', model: 'slim' });
    await el('cover-pose-gallery-hero').click();
    await el('cover-pose-guard').click();
    await el('cover-pose-mirror').click();
    await el('cover-pose-view-side').click();
    expect(await current(page)).toEqual(before);
    await el('cover-pose-apply').click();
    const changed = (await current(page)).layers.find((l) => l.type === 'player')!;
    expect(changed.skin).toEqual(actor.skin);
    expect(changed.props).not.toEqual(actor.props);
    expect(changed.props.x).toEqual(actor.props.x);
    await dispatch(page, 'undo');
    expect(await current(page)).toEqual(before);
    await el('cover-type-title').click();
    await el('cover-try-type').fill('100 DAYS · 生存');
    await expect(el('cover-style-lava').locator('[aria-busy=false] canvas')).toBeVisible({ timeout: 30_000 });
    expect(await current(page)).toEqual(before);
    await el('cover-style-lava').click();
    const styled = await current(page);
    expect(styled.layers.find((l) => l.id === 'title')).toMatchObject({ text: '100 DAYS · 生存', font: { family: 'embedded:bangers' }, titleStyle: { bottom: '#FF2B07' } });
    await el('cover-type-open').click();
    await el('cover-type-stacks').click();
    await el('cover-style-score').click();
    expect((await current(page)).layers).toHaveLength(styled.layers.length + 3);
    await dispatch(page, 'undo');
    expect(await current(page)).toEqual(styled);
    await el('cover-elements-open').click();
    await el('cover-element-arrow-red').click();
    expect((await current(page)).layers.length).toBeGreaterThan(styled.layers.length);
    await dispatch(page, 'undo');
    expect(await current(page)).toEqual(styled);
    await ready(page);
  } finally {
    await app.close().catch(() => {});
    removeUserDataDir(dir);
  }
});

test('T-COVER-24 从热门构图建竖版封面，快速编辑切换原版 Steve 和 Mystic_Stars，手臂与渲染同步', async () => {
  test.setTimeout(120_000);
  const dir = makeUserDataDir();
  const { app, page } = await launchApp(dir);
  try {
    const el = (key: string) => page.getByTestId(key);
    const hero = async () => (await current(page)).layers.filter((l) => l.type === 'player').find((l) => l.id === 'hero');
    await ready(page);
    await dispatch(page, 'coverNew', { layout: 'parkour', width: 540, height: 960 });
    await ready(page);
    await el('cover-group').click();
    await el('cover-group-popular').click();
    await el('cover-search').fill('sky chest 单箱');
    await expect(el('cover-list').getByRole('button')).toHaveCount(1);
    await el('cover-card-sky-chest').click();
    await expect(el('cover-apply')).toBeEnabled({ timeout: 40_000 });
    await el('cover-apply').click();
    await ready(page);
    const original = await hero();
    expect(original?.skin).toEqual({ source: 'preset', texture: 'cover:skin/mystic_stars', model: 'slim' });
    const hash = await page.evaluate(() => window.__allayTest!.previewHash(0));
    const select = el('cover-skin-hero-select');
    await select.click();
    await page.getByRole('option', { name: /史蒂夫|Steve/ }).click();
    await ready(page);
    expect(await hero()).toMatchObject({ skin: { source: 'preset', texture: 'cover:skin/steve', model: 'wide' }, props: original?.props });
    await expect(el('cover-skin-hero-arms-wide')).toHaveAttribute('aria-pressed', 'true');
    expect(await page.evaluate(() => window.__allayTest!.previewHash(0))).not.toBe(hash);
    const result = await page.evaluate(() => window.__allayTest!.reviewFrames([0], 480));
    expect(result.warnings).toEqual([]);
    expect(result.resources).toContainEqual(expect.objectContaining({ id: 'cover:skin/steve', found: true }));
    expect([result.width, result.height]).toEqual([270, 480]);
    await select.click();
    await page.getByRole('option', { name: 'Mystic_Stars' }).click();
    await ready(page);
    await expect(el('cover-skin-hero-arms-slim')).toHaveAttribute('aria-pressed', 'true');
    expect(await hero()).toEqual(original);
    expect(await page.evaluate(() => window.__allayTest!.previewHash(0))).toBe(hash);
  } finally {
    await app.close().catch(() => {});
    removeUserDataDir(dir);
  }
});

test('T-COVER-20 分别导出背景、透明前景和透明玩家，PNG 含对应内容且不改工程或历史', async () => {
  test.setTimeout(120_000);
  const dir = makeUserDataDir();
  const out = join(dir, 'out');
  const { app, page } = await launchApp(dir, { ALLAY_E2E_EXPORT_TARGET: out });
  try {
    await ready(page);
    await dispatch(page, 'coverNew', { layout: 'hundred-days', width: 640, height: 360 });
    await ready(page);
    const before = await current(page);
    const save = async (name: string, option: RegExp, transparent: boolean) => {
      await page.getByTestId('topbar-export').click();
      const dialog = page.getByTestId('cover-export');
      await dialog.getByTestId('cover-export-part').click();
      await page.getByRole('option', { name: option }).click();
      await expect(dialog.getByTestId('cover-export-transparent')).toHaveAttribute('aria-checked', String(transparent));
      await dialog.locator('#cover-export-name').fill(name);
      await dialog.getByTestId('cover-export-start').click();
      await expect(dialog.getByTestId('cover-export-done')).toBeVisible({ timeout: 30_000 });
      await page.keyboard.press('Escape');
      const image = await decodePng(new Uint8Array(readFileSync(join(out, name + '.png'))), async (data) => new Uint8Array(inflateSync(data)));
      expect([image.width, image.height]).toEqual([640, 360]);
      expect(image.data.some((v, i) => i % 4 === 3 && v === 0)).toBe(transparent);
      return image.data.filter((_, i) => i % 4 === 3 && image.data[i] === 255).length;
    };
    const background = await save('background', /仅背景|^Background and scenery/i, false);
    const foreground = await save('foreground', /^前景|^Foreground/i, true);
    const players = await save('players', /仅玩家|^Players/i, true);
    expect(background).toEqual(640 * 360);
    expect(foreground).toBeLessThan(background);
    expect(players).toBeGreaterThan(0);
    expect(foreground).toBeGreaterThan(players);
    expect(await current(page)).toEqual(before);
    await expect(page.getByTestId('status-changed')).toHaveCount(0);
  } finally {
    await app.close().catch(() => {});
    removeUserDataDir(dir);
  }
});
