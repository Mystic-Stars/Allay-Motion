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
    await page.getByTestId('pick-insert-layer').click();
    await expect(page.getByTestId('anim-layer')).toHaveCount(1);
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
