// T-ANIM-107 特效图层的界面：从图层菜单加、换种类、跟着别的图层、撤销，来回拖时间轴画面不变。
import { expect, test, type Page } from '@playwright/test';
import { FX_COLORS } from '../../apps/desktop/src/shared/animation/fx';
import { AnimationDocSchema } from '../../apps/desktop/src/shared/animation/schema';
import { launchApp, makeUserDataDir, removeUserDataDir } from './helpers';

const ready = (page: Page) => page.waitForFunction(() => window.__allayTest?.previewUpToDate() === true, undefined, { timeout: 30_000 });
const hash = (page: Page, t: number) => page.evaluate((time) => window.__allayTest!.previewHash(time), t);
async function dispatch(page: Page, id: string, input?: unknown): Promise<unknown> {
  const r = await page.evaluate(({ id, input }) => window.__allayTest!.dispatch(id, input), { id, input });
  if (!r.ok) throw new Error(`${id}: ${r.message}`);
  return r.output;
}
const effect = async (page: Page) => {
  const { text } = (await dispatch(page, 'animGet')) as { text: string };
  return AnimationDocSchema.parse(JSON.parse(text)).layers.find((l) => l.type === 'fx');
};

test('T-ANIM-107 加特效、换种类、跟着图层、撤销，画面只由时间决定', async () => {
  test.setTimeout(90_000);
  const dir = makeUserDataDir();
  const { app, page } = await launchApp(dir);
  try {
    await ready(page);
    await dispatch(page, 'animNew', { duration: 2, output: { width: 320, height: 180, fps: 30 } });
    await page.getByTestId('anim-add-layer').click();
    await page.getByTestId('anim-add-fx').click();
    expect(await effect(page)).toMatchObject({ kind: 'explosion', color: FX_COLORS.explosion.color });
    await expect(page.getByTestId('anim-fx-count')).toBeVisible();
    await expect(page.getByTestId('anim-fx-prewarm')).toHaveCount(0);

    await dispatch(page, 'animUpdateLayer', { layer: (await effect(page))!.id, fields: { count: 9 } });
    await page.getByTestId('anim-fx-kind').click();
    await page.getByRole('option', { name: /^(拖尾|Trail)$/ }).click();
    // 换种类：上一种的数值不带过来
    const trail = await effect(page);
    expect(trail).toMatchObject({ kind: 'trail', color: FX_COLORS.trail.color });
    expect(trail).not.toHaveProperty('count');
    // 只有一个能选的图层时是一排按钮
    await page.getByTestId('anim-fx-target').getByRole('button', { name: /^(方块|Block)$/ }).click();
    expect((await effect(page))!.target).toBeTruthy();
    await dispatch(page, 'undo');
    expect((await effect(page))!.target).toBeUndefined();

    await ready(page);
    const [a, b] = [await hash(page, 0.5), await hash(page, 1.5)];
    expect(a).not.toBe(b);
    expect([await hash(page, 1.5), await hash(page, 0.5)]).toEqual([b, a]);
  } finally {
    await app.close();
    removeUserDataDir(dir);
  }
});
