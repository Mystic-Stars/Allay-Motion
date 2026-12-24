// T-ANIM-108 碎裂的界面：打开、落到地面、撤销，和复制器互斥，来回拖时间轴画面不变。
import { expect, test, type Page } from '@playwright/test';
import { AnimationDocSchema } from '../../apps/desktop/src/shared/animation/schema';
import { launchApp, makeUserDataDir, removeUserDataDir } from './helpers';

const ready = (page: Page) => page.waitForFunction(() => window.__allayTest?.previewUpToDate() === true, undefined, { timeout: 30_000 });
const hash = (page: Page, t: number) => page.evaluate((time) => window.__allayTest!.previewHash(time), t);
async function dispatch(page: Page, id: string, input?: unknown): Promise<unknown> {
  const r = await page.evaluate(({ id, input }) => window.__allayTest!.dispatch(id, input), { id, input });
  if (!r.ok) throw new Error(`${id}: ${r.message}`);
  return r.output;
}
const block = async (page: Page) => {
  const { text } = (await dispatch(page, 'animGet')) as { text: string };
  return AnimationDocSchema.parse(JSON.parse(text)).layers.find((l) => l.type === 'block');
};

test('T-ANIM-108 打开碎裂、落地、撤销，画面只由时间决定', async () => {
  test.setTimeout(90_000);
  const dir = makeUserDataDir();
  const { app, page } = await launchApp(dir);
  try {
    await ready(page);
    await dispatch(page, 'animNew', { duration: 3, output: { width: 320, height: 180, fps: 30 } });
    await ready(page);
    const whole = [await hash(page, 0.5), await hash(page, 1.5)];
    await page.getByTestId('anim-layer').first().click();
    await page.getByTestId('anim-shatter').click();
    expect(await block(page)).toMatchObject({ shatter: { at: 1, pieces: 4 } });
    expect((await block(page))!.shatter).not.toHaveProperty('ground');
    await expect(page.getByTestId('anim-repeat-on')).toBeDisabled();

    // 地面先放在方块的底边
    await page.getByTestId('anim-shatter-ground-on').click();
    const layer = (await block(page))!;
    expect(layer.shatter!.ground).toBe(-Number(layer.size) / 2);
    await expect(page.getByTestId('anim-shatter-bounce')).toBeVisible();

    await ready(page);
    const [a, b] = [await hash(page, 0.5), await hash(page, 1.5)];
    expect(b).not.toBe(whole[1]);
    expect([await hash(page, 1.5), await hash(page, 0.5)]).toEqual([b, a]);

    await dispatch(page, 'undo');
    await dispatch(page, 'undo');
    expect(await block(page)).not.toHaveProperty('shatter');
    await ready(page);
    expect([await hash(page, 0.5), await hash(page, 1.5)]).toEqual(whole);
  } finally {
    await app.close();
    removeUserDataDir(dir);
  }
});
