import { expect, test, type Page } from '@playwright/test';
import { archiveShot, launchApp, makeUserDataDir, removeUserDataDir, type Launched } from './helpers';

// 右键玩家改皮肤（docs/model-editor.md 3，T-MDL-22 至 T-MDL-24）。没有原版素材：从灰色的空白皮肤开始画

let launched: Launched | null = null;
let dir = '';
test.beforeEach(() => {
  dir = makeUserDataDir();
});
test.afterEach(async () => {
  await launched?.app.close();
  launched = null;
  removeUserDataDir(dir);
});

const ready = (page: Page) => page.waitForFunction(() => window.__allayTest?.previewUpToDate() === true, undefined, { timeout: 30_000 });
async function dispatch(page: Page, id: string, input?: unknown): Promise<unknown> {
  const r = await page.evaluate(({ id, input }) => window.__allayTest!.dispatch(id, input), { id, input });
  if (!r.ok) throw new Error(`${id}: ${r.message}`);
  return r.output;
}
type Skin = { source: string; id?: string; model: string };
const skins = async (page: Page) => {
  const doc = JSON.parse(((await dispatch(page, 'animGet')) as { text: string }).text) as { layers: { id: string; skin?: Skin }[] };
  return Object.fromEntries(doc.layers.map((l) => [l.id, l.skin?.source === 'user' ? l.skin.id! : 'default']));
};
/** 展开图上洋红的像素数 */
const magenta = (page: Page) =>
  page.getByTestId('skin-paint-map').evaluate((el) => {
    const { data } = (el as HTMLCanvasElement).getContext('2d')!.getImageData(0, 0, 64, 64);
    let n = 0;
    for (let i = 0; i < data.length; i += 4) if (data[i] === 255 && data[i + 1] === 0 && data[i + 2] === 255) n++;
    return n;
  });

test('T-MDL-22 T-MDL-23 T-MDL-24 右键玩家，在身上画，实时看到；编辑里一笔一步撤销；完成是动画的一步撤销；能一起换', async () => {
  test.setTimeout(90_000);
  launched = await launchApp(dir);
  const { page } = launched;
  await ready(page);
  await dispatch(page, 'animNew', { name: 'Skin', blank: true });
  await expect(page.getByTestId('timeline-slot')).toHaveAttribute('data-phase', 'idle');
  const player = (id: string, x: number) => ({ id, name: id, type: 'player', action: 'still', size: 420, props: { x } });
  const text = JSON.stringify({ kind: 'allay-animation', formatVersion: 2, name: 'Skin', category: 'overlay', duration: 2, layers: [player('a', -400), player('b', 400)] });
  expect(((await dispatch(page, 'animSetText', { text })) as { ok: boolean }).ok).toBe(true);
  await page.evaluate(() => window.__allayTest!.setTime(1));
  await ready(page);

  const box = (await page.getByTestId('anim-stage-overlay').boundingBox())!;
  const at = (x: number, y: number) => [box.x + box.width * (0.5 + x / 1920), box.y + box.height * (0.5 - y / 1080)] as const;
  const edit = async () => {
    await page.mouse.click(...at(-400, 0), { button: 'right' });
    await page.getByTestId('anim-menu-edit-skin').click();
    await expect(page.getByTestId('skin-paint-panel')).toBeVisible();
  };
  await edit();
  await page.getByTestId('skin-paint-color').click();
  const hex = page.getByRole('dialog').getByRole('textbox').first();
  await hex.fill('#FF00FF');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Escape');

  // 在身体上横着画一笔
  await page.mouse.move(...at(-430, 20));
  await page.mouse.down();
  await page.mouse.move(...at(-370, 20), { steps: 6 });
  await page.mouse.up();
  await expect.poll(() => magenta(page)).toBeGreaterThan(1);
  const first = await magenta(page);
  if (process.env.ALLAY_SKIN_SHOT) await archiveShot(page, process.env.ALLAY_SKIN_SHOT);
  await page.mouse.move(...at(-400, -60));
  await page.mouse.down();
  await page.mouse.up();
  await expect.poll(() => magenta(page)).toBeGreaterThan(first);
  await page.keyboard.press('Control+z');
  await expect.poll(() => magenta(page)).toBe(first);
  await page.keyboard.press('Control+Shift+z');
  await expect.poll(() => magenta(page)).toBeGreaterThan(first);
  // 画的过程不碰动画
  expect(await skins(page)).toEqual({ a: 'default', b: 'default' });

  await page.getByTestId('skin-paint-done').click();
  await expect(page.getByTestId('skin-paint-panel')).toHaveCount(0);
  const one = await skins(page);
  expect(one.a).toMatch(/^[0-9a-f]{64}$/);
  expect(one.b).toBe('default');
  await ready(page);
  await dispatch(page, 'undo');
  expect(await skins(page)).toEqual({ a: 'default', b: 'default' });

  // 都换：同一张皮肤的两个玩家一起换，仍是一步
  await edit();
  await page.getByTestId('skin-paint-all').click();
  await page.getByTestId('skin-paint-fill').click();
  await page.getByTestId('skin-paint-map').click({ position: { x: 60, y: 60 } });
  await page.getByTestId('skin-paint-done').click();
  await expect.poll(async () => (await skins(page)).a).not.toBe('default');
  const both = await skins(page);
  expect(both.a).toBe(both.b);
  await dispatch(page, 'undo');
  expect(await skins(page)).toEqual({ a: 'default', b: 'default' });

  // 画过再取消：先问；放弃就什么都不留
  await edit();
  await page.mouse.click(...at(-400, 0));
  await page.getByTestId('skin-paint-cancel').click();
  await page.getByTestId('confirm-ok').click();
  await expect(page.getByTestId('anim-stage-overlay')).toBeVisible();
  expect(await skins(page)).toEqual({ a: 'default', b: 'default' });
});
