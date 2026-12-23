import { expect, test, type Page } from '@playwright/test';
import { archiveShot, launchApp, makeUserDataDir, removeUserDataDir, type Launched } from './helpers';

// 右键物品、方块改纹理（docs/model-editor.md 3，T-MDL-33）。没有原版素材：从占位的方格开始画，界面和存取的路是同一条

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
const hash = (page: Page) => page.evaluate(() => window.__allayTest!.previewHash(1));
async function dispatch(page: Page, id: string, input?: unknown): Promise<unknown> {
  const r = await page.evaluate(({ id, input }) => window.__allayTest!.dispatch(id, input), { id, input });
  if (!r.ok) throw new Error(`${id}: ${r.message}`);
  return r.output;
}
const textures = async (page: Page) => {
  const doc = JSON.parse(((await dispatch(page, 'animGet')) as { text: string }).text) as { layers: { id: string; textures?: Record<string, string> }[] };
  return Object.fromEntries(doc.layers.map((l) => [l.id, l.textures ?? null]));
};

test('T-MDL-33 右键方块改纹理：完成后画面变、是动画的一步撤销；能一起换；能用回原来的；物品和手里的东西也有入口', async () => {
  test.setTimeout(90_000);
  launched = await launchApp(dir);
  const { page } = launched;
  await ready(page);
  await dispatch(page, 'animNew', { name: 'Tex', blank: true });
  await expect(page.getByTestId('timeline-slot')).toHaveAttribute('data-phase', 'idle');
  const block = (id: string, x: number) => ({ id, name: id, type: 'block', block: 'minecraft:stone', size: 300, props: { x } });
  const layers = [
    block('a', -500),
    block('b', 0),
    { id: 'gem', name: 'gem', type: 'item', item: 'minecraft:diamond', size: 300, props: { x: 500, y: 200 } },
    { id: 'man', name: 'man', type: 'player', action: 'still', size: 150, items: { mainHand: 'minecraft:iron_sword' }, props: { x: 500, y: -250 } },
  ];
  const text = JSON.stringify({ kind: 'allay-animation', formatVersion: 2, name: 'Tex', category: 'overlay', duration: 2, layers });
  expect(((await dispatch(page, 'animSetText', { text })) as { ok: boolean }).ok).toBe(true);
  await page.evaluate(() => window.__allayTest!.setTime(1));
  await ready(page);
  const before = await hash(page);

  const box = (await page.getByTestId('anim-stage-overlay').boundingBox())!;
  const at = (x: number, y: number) => [box.x + box.width * (0.5 + x / 1920), box.y + box.height * (0.5 - y / 1080)] as const;
  const edit = async (x: number, y: number) => {
    await page.mouse.click(...at(x, y), { button: 'right' });
    await page.getByTestId('anim-menu-edit-textures').click();
    await expect(page.getByTestId('skin-paint-panel')).toBeVisible();
  };
  await edit(-500, 0);
  await page.getByTestId('skin-paint-fill').click();
  await page.mouse.click(...at(-500, 0));
  await expect(page.getByTestId('skin-paint-undo')).toBeEnabled();
  if (process.env.ALLAY_TEXTURE_SHOT) await archiveShot(page, process.env.ALLAY_TEXTURE_SHOT);
  // 画的过程不碰动画
  expect((await textures(page)).a).toBeNull();
  await page.getByTestId('skin-paint-done').click();
  await expect(page.getByTestId('skin-paint-panel')).toHaveCount(0);
  const one = await textures(page);
  expect(Object.values(one.a!)).toEqual([expect.stringMatching(/^user-texture:[0-9a-f]{64}$/)]);
  expect(one.b).toBeNull();
  await ready(page);
  expect(await hash(page)).not.toBe(before);
  await dispatch(page, 'undo');
  await ready(page);
  expect(await textures(page)).toEqual({ a: null, b: null, gem: null, man: null });
  expect(await hash(page)).toBe(before);

  // 都换，再把其中一个用回原来的
  await edit(-500, 0);
  await page.getByTestId('skin-paint-all').click();
  await page.getByTestId('skin-paint-map').click({ position: { x: 20, y: 20 } });
  await page.getByTestId('skin-paint-done').click();
  await expect.poll(async () => (await textures(page)).a).not.toBeNull();
  const both = await textures(page);
  expect(both.a).toEqual(both.b);
  await page.getByTestId('anim-restore-textures').click();
  await expect.poll(async () => (await textures(page)).a).toBeNull();
  expect((await textures(page)).b).toEqual(both.b);

  // 物品读得到纹理；角色手里有东西时也有入口（没有素材时手里的东西画不出来，引擎测试里核对）
  await edit(500, 200);
  await page.getByTestId('skin-paint-cancel').click();
  await expect(page.getByTestId('anim-stage-overlay')).toBeVisible();
  await page.mouse.click(...at(500, -250), { button: 'right' });
  await expect(page.getByTestId('anim-menu-edit-textures')).toBeVisible();
});
