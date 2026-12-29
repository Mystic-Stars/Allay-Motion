// 在真实动画编辑器里插入内置转场。无游戏资源，用纯色像素模板检查取帧、编辑、重开和缺失时的保护。
import { expect, test, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { AnimationDocSchema } from '../../apps/desktop/src/shared/animation/schema';
import { decodePng } from '../../scripts/mascot-bake/png';
import { launchApp, layoutSettled, makeUserDataDir, removeUserDataDir } from './helpers';

const ready = (page: Page) => page.waitForFunction(() => window.__allayTest?.previewUpToDate() === true, undefined, { timeout: 30_000 });
const ref = { id: 'allay.builtin.pixel-dissolve', version: '1.0.0' };
async function dispatch(page: Page, id: string, input?: unknown) {
  const result = await page.evaluate(({ id, input }) => window.__allayTest!.dispatch(id, input), { id, input });
  if (!result.ok) throw new Error(`${id}: ${result.message}`);
  return result.output;
}

async function documentOf(page: Page) {
  const result = await dispatch(page, 'animGet') as { text: string; valid: boolean };
  expect(result.valid).toBe(true);
  return AnimationDocSchema.parse(JSON.parse(result.text));
}

test('T-ANIM-LAYERS-4 卡片插入、改参数/绑定/时长、撤销、保存重开、独立取帧、缺失重链及时间轴拖放', async () => {
  test.setTimeout(150_000);
  const dir = makeUserDataDir();
  const path = join(dir, 'clips.allay');
  const { page, app } = await launchApp(dir, { ALLAY_E2E_PROJECT_PATH: path });
  try {
    await ready(page);
    await dispatch(page, 'animNew', { name: 'Clip test', blank: true, duration: 4, output: { width: 192, height: 108, fps: 30 } });
    await expect(page.getByTestId('anim-timeline')).toBeVisible();
    await ready(page);
    await layoutSettled(page);
    const library = async () => {
      await page.getByTestId('anim-add-layer').click();
      await page.getByTestId('anim-add-template').click();
      await page.getByTestId('gallery-search').fill(ref.id);
      await layoutSettled(page);
      const card = page.getByTestId(`template-${ref.id}`);
      await expect(card).toBeVisible();
      return card;
    };
    await page.evaluate(() => window.__allayTest!.setTime(1));
    await (await library()).click();
    await expect(page.getByTestId('anim-layer')).toHaveCount(1);
    await expect(page.getByTestId('confirm-dialog')).toHaveCount(0);
    await ready(page);
    const layer = (await documentOf(page)).layers[0]!;
    expect(layer).toMatchObject({ type: 'template', template: ref, from: 1, params: { outReverse: false, color: '#0B0F13' } });
    expect(layer.to).toBeCloseTo(1.9);
    await page.getByTestId('param-outReverse').click();
    expect((await documentOf(page)).layers[0]).toMatchObject({ params: { outReverse: true } });
    await dispatch(page, 'undo');
    expect((await documentOf(page)).layers[0]).toMatchObject({ params: { outReverse: false } });
    await dispatch(page, 'redo');
    await page.getByTestId('anim-bind-template-color').click();
    await page.getByTestId('anim-bind-template-color-expose').click();
    await expect(page.getByTestId('anim-bind-template-color')).toHaveAttribute('data-bound', 'color');
    await dispatch(page, 'animUpdateParam', { key: 'color', patch: { default: '#C45A3A' } });
    await dispatch(page, 'animSetLayerInterval', { layer: layer.id, from: 1, to: 2 });
    await dispatch(page, 'animSetPropValues', { layer: layer.id, values: { scale: 0.5, x: 80 } });
    await ready(page);
    const expected = await documentOf(page);
    expect(expected.layers[0]).toMatchObject({ params: { color: { $param: 'color' }, outReverse: true }, props: { scale: 0.5, x: 80 }, to: 2 });
    const hash = await page.evaluate(() => window.__allayTest!.previewHash(1.5));
    await dispatch(page, 'saveProject');
    await expect(page.getByTestId('project-name')).toHaveText('clips');
    const saved = JSON.parse(readFileSync(path, 'utf8')) as { animation: unknown };
    expect(AnimationDocSchema.parse(saved.animation)).toEqual(expected);
    await dispatch(page, 'newProject');
    await dispatch(page, 'openProject');
    await expect(page.getByTestId('anim-layer')).toHaveCount(1);
    await ready(page);
    expect(await documentOf(page)).toEqual(expected);
    expect(await page.evaluate(() => window.__allayTest!.previewHash(1.5))).toBe(hash);
    const batch = await page.evaluate(() => window.__allayTest!.reviewFrames([0, 1.5, 2], 192));
    if (batch.error) throw new Error(batch.error.message);
    const pixels = batch.frames.map((frame) => {
      const { width, height, data } = decodePng(Buffer.from(frame.pngBase64, 'base64'));
      const start = ((height / 2) * width + width / 2) * 4;
      return { center: Array.from(data.slice(start, start + 4)), edge: data[3] };
    });
    expect(pixels.map((p) => p.center[3])).toEqual([0, 255, 0]);
    expect(pixels[1]).toEqual({ center: [196, 90, 58, 255], edge: 0 });

    await page.getByTestId('anim-layer').click();
    await dispatch(page, 'animUpdateLayer', { layer: layer.id, fields: { template: { ...ref, version: '99.0.0' } } });
    await expect(page.getByTestId('layer-template-missing')).toContainText('99.0.0');
    await ready(page);
    const missing = await page.evaluate(() => window.__allayTest!.reviewFrames([1.5], 192));
    expect(missing.error).toBeTruthy();
    await page.getByTestId('layer-template-picker').click();
    await page.getByTestId('layer-template-filter').fill(ref.id);
    await page.getByTestId(`layer-replace-${ref.id}@${ref.version}`).click();
    await expect(page.getByTestId('layer-template-missing')).toHaveCount(0);
    await ready(page);
    expect(await documentOf(page)).toEqual(expected);
    const card = await library();
    const ruler = page.getByTestId('anim-ruler');
    const bounds = (await ruler.boundingBox())!;
    await card.dragTo(ruler, { targetPosition: { x: bounds.width * 0.75, y: bounds.height / 2 } });
    await expect(page.getByTestId('anim-layer')).toHaveCount(2);
    await ready(page);
    const second = (await documentOf(page)).layers[1]!;
    expect(second).toMatchObject({ type: 'template', template: ref, params: { outReverse: false, color: '#0B0F13' } });
    expect(Math.abs(second.from! - 3)).toBeLessThanOrEqual(1 / 30);
    await dispatch(page, 'undo');
    expect(await documentOf(page)).toEqual(expected);
  } finally {
    await app.close();
    removeUserDataDir(dir);
  }
});

test('T-ANIM-LAYERS-5 双击只叠一层，保留原工程、片尾时长和顺序，最小窗口与折叠时间轴也可用键盘操作', async () => {
  test.setTimeout(150_000);
  const dir = makeUserDataDir();
  const path = join(dir, 'original.allay');
  const { page, app } = await launchApp(dir, { ALLAY_E2E_PROJECT_PATH: path });
  try {
    await ready(page);
    await dispatch(page, 'animNew', { name: 'Original', blank: true, duration: 4, output: { width: 192, height: 108, fps: 30 } });
    await dispatch(page, 'animAddLayer', { type: 'rect' });
    await dispatch(page, 'animAddLayer', { type: 'ellipse' });
    await dispatch(page, 'saveProject');
    await expect(page.getByTestId('project-name')).toHaveText('original');
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.setContentSize(1120, 700));
    // Windows 在高分屏上会把最小内容区向上取整。交互验收仍固定为精确的最小 CSS 视口。
    await page.setViewportSize({ width: 1120, height: 700 });
    await expect.poll(() => page.evaluate(() => [innerWidth, innerHeight])).toEqual([1120, 700]);
    const before = await documentOf(page);
    const original = readFileSync(path);
    const projectRef = () => page.evaluate(() => window.__allayTest!.project().ref);
    const beforeRef = await projectRef();
    const library = page.getByTestId('toggle-library');
    const search = page.getByTestId('gallery-search');
    const card = page.getByTestId(`template-${ref.id}`);
    const target = page.getByTestId('gallery-layer-target');
    for (const [lng, label] of [['zh-CN', '添加模板'], ['en', 'Add template']] as const) {
      await page.evaluate((language: 'zh-CN' | 'en') => window.allay.settings.set({ language }), lng);
      await expect(library).toContainText(label);
      for (const ws of ['layout', 'animate', 'light', 'code', 'model']) {
        await page.getByTestId(`anim-ws-${ws}`).click();
        await expect(library).toBeInViewport({ ratio: 1 });
        await expect(page.getByTestId('reset-layout')).toBeInViewport({ ratio: 1 });
      }
    }
    await expect(page.getByTestId('anim-toggle-tracks')).toHaveAttribute('aria-expanded', 'false');
    await library.click();
    await expect(search).toBeFocused();
    await search.fill(ref.id);
    await layoutSettled(page);
    await ready(page);
    await page.evaluate(() => window.__allayTest!.setTime(3.95));
    await card.hover();
    await expect(card.locator('canvas')).toBeVisible({ timeout: 60_000 });
    await expect(target).toHaveAttribute('data-to', '4');
    expect(Number(await target.getAttribute('data-from'))).toBeCloseTo(3.1);
    await expect(target).toBeInViewport({ ratio: 1 });
    await dispatch(page, 'animToggleFrames');
    await expect(target).toContainText('93f–120f');
    await page.screenshot({ path: test.info().outputPath('insert-at-end.png') });
    await dispatch(page, 'animToggleFrames');
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await card.dblclick();
    await expect(page.getByTestId('anim-layer')).toHaveCount(3);
    await ready(page);
    await expect(page.getByTestId('confirm-dialog')).toHaveCount(0);
    await expect(page.getByTestId('layer-template-picker')).toBeVisible();
    const inserted = await documentOf(page);
    await page.screenshot({ path: test.info().outputPath('inserted-layer.png') });
    expect(inserted.layers).toHaveLength(3);
    expect(inserted.layers.slice(0, 2)).toEqual(before.layers);
    expect(inserted.layers[2]).toMatchObject({ type: 'template', template: ref, to: 4 });
    expect(inserted.layers[2]!.from).toBeCloseTo(3.1);
    expect(await projectRef()).toEqual(beforeRef);
    await page.getByTestId(`gallery-more-${ref.id}`).click();
    await page.getByTestId('pick-new-project').click();
    await page.getByTestId('confirm-cancel').click();
    expect(await documentOf(page)).toEqual(inserted);
    expect(readFileSync(path).equals(original)).toBe(true);
    await dispatch(page, 'undo');
    expect(await documentOf(page)).toEqual(before);
    await page.evaluate(() => window.__allayTest!.setTime(1));
    await search.press('ArrowDown');
    await expect(card).toBeFocused();
    await card.press('Alt+Enter');
    await expect(page.getByTestId('pick-new-project')).toBeVisible();
    await page.keyboard.press('Escape');
    await card.press('Enter');
    await expect(page.getByTestId('anim-layer')).toHaveCount(3);
    expect((await documentOf(page)).layers[2]).toMatchObject({ type: 'template', from: 1 });
    await dispatch(page, 'undo');
    await card.press('Space');
    await expect(page.getByTestId('anim-layer')).toHaveCount(3);
    // 菜单命令启动异步保存。已有文件的名字不会变，等本次写盘回执清除修改标记后再读原路径。
    await expect(page.getByTestId('project-dirty')).toBeVisible();
    const final = await documentOf(page);
    await dispatch(page, 'saveProject');
    await expect(page.getByTestId('project-dirty')).toHaveCount(0);
    expect(AnimationDocSchema.parse((JSON.parse(readFileSync(path, 'utf8')) as { animation: unknown }).animation)).toEqual(final);
    expect(await documentOf(page)).toEqual(final);
    expect(await projectRef()).toEqual(beforeRef);
  } finally {
    await app.close();
    removeUserDataDir(dir);
  }
});

test('T-ANIM-LAYERS-8 从三处双击编辑正确实例，右栏收起或区域最大化时能定位，不影响改名与撤销', async () => {
  test.setTimeout(120_000);
  const dir = makeUserDataDir();
  const { page, app } = await launchApp(dir);
  try {
    await ready(page);
    await dispatch(page, 'animNew', { name: 'Edit clips', blank: true, duration: 5, output: { width: 320, height: 180, fps: 30 } });
    await layoutSettled(page);
    await ready(page);
    await page.getByTestId('toggle-library').click();
    await page.getByTestId('gallery-search').fill(ref.id);
    const card = page.getByTestId(`template-${ref.id}`);
    const time = (seconds: number) => page.evaluate((t) => window.__allayTest!.setTime(t), seconds);
    const currentTime = () => page.evaluate(() => window.__allayTest!.transport().time);
    const inspect = async (id: string) => {
      await expect(page.getByTestId('anim-props')).toHaveAttribute('data-tab', 'content');
      await expect(page.getByTestId('layer-template-params')).toHaveAttribute('data-template-instance', id);
      await expect.poll(() => page.evaluate(() => document.activeElement?.closest('[data-template-control]')?.getAttribute('data-template-control'))).toBe('cellSize');
      await expect(page.getByTestId('param-cellSize')).toBeInViewport();
      await expect(page.getByTestId('anim-layer-rename')).toHaveCount(0);
    };
    const layer = (id: string) => page.locator(`[data-testid="anim-layer"][data-layer="${id}"]`);
    await time(1);
    await card.click();
    await expect(page.getByTestId('anim-layer')).toHaveCount(1);
    await ready(page);
    expect(await currentTime()).toBeCloseTo(1.45);
    await time(3);
    await card.click();
    await expect(page.getByTestId('anim-layer')).toHaveCount(2);
    await ready(page);
    expect(await currentTime()).toBeCloseTo(3.45);
    const initial = await documentOf(page);
    const a = initial.layers[0]!.id;
    const b = initial.layers[1]!.id;
    await page.getByTestId('props-tab-transform').click();
    await page.getByTestId('props-search').fill('does-not-match');
    const width = () => page.getByTestId('panel-right').evaluate((el) => el.getBoundingClientRect().width);
    await page.getByTestId('handle-right').press('End');
    await expect.poll(width).toBeLessThan(2);
    await expect.poll(() => page.evaluate(() => window.allay.settings.get().then((settings) => settings.layout.anim.areas.layout.side))).toBe(false);
    await page.getByTestId('area-max-timeline').click();
    await page.locator(`[data-testid="anim-interval"][data-layer="${a}"]`).dblclick();
    await expect(page.getByTestId('area-max-timeline')).toHaveAttribute('aria-pressed', 'false');
    await expect.poll(width).toBeGreaterThan(240);
    await expect(page.getByTestId('props-search')).toHaveValue('');
    await inspect(a);
    expect(await currentTime()).toBeCloseTo(1.45);
    expect(await documentOf(page)).toEqual(initial);
    await page.getByTestId('param-outReverse').click();
    expect((await documentOf(page)).layers).toMatchObject([{ params: { outReverse: true } }, { params: { outReverse: false } }]);
    await page.getByTestId('area-max-outliner').click();
    await layer(b).dblclick();
    await expect(page.getByTestId('area-max-outliner')).toHaveAttribute('aria-pressed', 'false');
    await inspect(b);
    expect(await currentTime()).toBeCloseTo(3.45);
    await layer(b).press('F2');
    const rename = page.getByTestId('anim-layer-rename');
    await expect(rename).toBeFocused();
    await rename.press('Escape');
    await page.getByTestId('area-max-preview').click();
    await time(1.5);
    await layoutSettled(page);
    await page.getByTestId('anim-stage-overlay').dblclick();
    await expect(page.getByTestId('area-max-preview')).toHaveAttribute('aria-pressed', 'false');
    await inspect(a);
    expect(await currentTime()).toBeCloseTo(1.5);
    await layer(b).press('Alt+Enter');
    await inspect(b);
    await dispatch(page, 'undo');
    expect(await documentOf(page)).toEqual(initial);
    await dispatch(page, 'undo');
    expect((await documentOf(page)).layers).toEqual([initial.layers[0]]);
  } finally {
    await app.close();
    removeUserDataDir(dir);
  }
});

test('T-ANIM-LAYERS-9 从模板参数菜单直接共用动画文字，一步撤销保留文字和模板两份原值', async () => {
  test.setTimeout(90_000);
  const dir = makeUserDataDir();
  const { page, app } = await launchApp(dir);
  try {
    await ready(page);
    await dispatch(page, 'animNew', { name: 'Shared', blank: true, duration: 6, output: { width: 192, height: 108, fps: 30 } });
    const label = await dispatch(page, 'animAddLayer', { type: 'text' }) as string;
    await dispatch(page, 'animUpdateLayer', { layer: label, fields: { text: 'Captain' } });
    await layoutSettled(page);
    await page.getByTestId('toggle-library').click();
    await page.getByTestId('gallery-search').fill('allay.builtin.boss-bar');
    await page.getByTestId('template-allay.builtin.boss-bar').click();
    await expect(page.getByTestId('anim-layer')).toHaveCount(2);
    const before = await documentOf(page);
    const bind = page.getByTestId('anim-bind-template-names');
    await bind.click();
    await page.getByTestId('template-bind-source-names').hover();
    await page.getByTestId(`template-bind-from-${label}`).click();
    await expect(bind).toHaveAttribute('data-bound', 'names');
    const linked = await documentOf(page);
    expect(linked.params).toMatchObject([{ key: 'names', type: 'text', default: 'Captain' }]);
    expect(linked.layers).toMatchObject([{ text: { $param: 'names' } }, { params: { names: { $param: 'names' } } }]);
    const names = page.getByTestId('param-names');
    await expect(names).toHaveValue('Captain');
    await names.fill('Scout');
    await names.blur();
    await expect.poll(async () => (await documentOf(page)).params[0]?.default).toBe('Scout');
    await dispatch(page, 'undo');
    expect(await documentOf(page)).toEqual(linked);
    await dispatch(page, 'undo');
    expect(await documentOf(page)).toEqual(before);
  } finally {
    await app.close();
    removeUserDataDir(dir);
  }
});
