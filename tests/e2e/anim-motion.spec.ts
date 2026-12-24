import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { launchApp, makeUserDataDir, removeUserDataDir, type Launched } from './helpers';

// 手持漂移（docs/animation-editor.md 6.20）、整条平滑（6.6）、整幅合成满了以后加图层（6.15）。

let dir: string;
let launched: Launched | undefined;
test.beforeEach(() => { dir = makeUserDataDir(); });
test.afterEach(async () => {
  await launched?.app.close().catch(() => undefined);
  launched = undefined;
  removeUserDataDir(dir);
});

const pose = { x: 0, y: 0, z: 0, pitch: 0, yaw: 0, roll: 0, orbit: 0, fov: 40 };
const DOC = {
  kind: 'allay-animation', formatVersion: 3, name: '画面', category: 'overlay', duration: 4, cutTime: null,
  camera: { type: 'perspective', fov: 40, motion: { keys: [{ ...pose, t: 0 }] } },
  layers: [
    ...Array.from({ length: 14 }, (_, i) => ({ id: `s${i}`, name: `场景 ${i}`, type: 'group', composite: true, scene3d: true, from: i === 0 ? 0 : 1, props: {} })),
    { id: 'line', name: '动的', type: 'rect', width: 80, height: 80, props: { x: { keys: [{ t: 0, v: 0 }, { t: 1, v: 100 }, { t: 2, v: 400 }, { t: 3, v: 400 }] } } },
  ],
};
type Doc = { camera: { motion: { drift?: Record<string, number>; keys: { t: number; drift?: number }[] } }; layers: { id: string; type: string; parent?: string; to?: number; props: { x?: { keys: { ease?: unknown }[] } } }[] };
const doc = async (page: Page) => JSON.parse(((await page.evaluate(() => window.__allayTest!.dispatch('animGet'))) as { output: { text: string } }).output.text) as Doc;
const run = (page: Page, id: string, input?: unknown) => page.evaluate(([i, v]) => window.__allayTest!.dispatch(i as string, v), [id, input] as const);

async function open(): Promise<Page> {
  writeFileSync(join(dir, 'settings.json'), JSON.stringify({ formatVersion: 1, ui: { onboardingCompleted: true } }));
  launched = await launchApp(dir);
  const { page } = launched;
  page.setDefaultTimeout(8000);
  await run(page, 'animNew');
  expect(await run(page, 'animSetText', { text: JSON.stringify(DOC) })).toMatchObject({ output: { ok: true, issues: [] } });
  return page;
}
async function fill(page: Page, id: string, value: string) {
  const input = page.getByTestId(id).locator('input').or(page.locator(`input[data-testid="${id}"]`)).first();
  await input.fill(value);
  await input.press('Enter');
}

test('T-ANIM-165 / 166 / 167 界面：开漂移调幅度和淡出、强度落在镜头键上；右键整条平滑；合成满了时新图层放进场景或空的一段', async () => {
  const page = await open();
  await page.getByTestId('anim-camera-drift').click();
  expect((await doc(page)).camera.motion.drift).toMatchObject({ amount: 8, angle: 0.6, speed: 0.3 });
  await fill(page, 'anim-camera-drift-speed', '0.5');
  await fill(page, 'anim-camera-drift-fadeOut', '1');
  expect((await doc(page)).camera.motion.drift).toMatchObject({ speed: 0.5, fadeOut: 1, to: 4 });
  await fill(page, 'anim-camera-drift-strength', '0.25');
  expect((await doc(page)).camera.motion.keys).toMatchObject([{ t: 0, drift: 0.25 }]);
  await page.getByTestId('anim-camera-drift').click();
  expect((await doc(page)).camera.motion).not.toHaveProperty('drift');
  expect((await doc(page)).camera.motion.keys[0]).not.toHaveProperty('drift');
  await expect(page.getByTestId('anim-camera-drift-speed')).toHaveCount(0);

  await page.locator('[data-testid="anim-layer"][data-layer="line"]').click();
  await page.locator('[data-key-layer="line"]').first().click({ button: 'right' });
  await page.getByTestId('anim-menu-smooth-stop').click();
  const eases = (await doc(page)).layers.find((l) => l.id === 'line')!.props.x!.keys.map((k) => Array.isArray(k.ease));
  expect(eases).toEqual([true, true, false, false]);
  await run(page, 'undo');
  await page.locator('[data-key-layer="line"]').first().click();
  await page.keyboard.press('t');
  await page.getByTestId('anim-ease-smooth-keep').click();
  await expect(page.getByTestId('anim-ease-panel')).toHaveCount(0);
  expect((await doc(page)).layers.find((l) => l.id === 'line')!.props.x!.keys[1]).toHaveProperty('ease');

  // 0 秒有空位：只在 1 秒以前出现。2 秒已经满了：放进最上面的场景
  await page.locator('[data-testid="anim-layer"][data-layer="line"]').click();
  await page.evaluate(() => window.__allayTest!.setTime(0));
  await run(page, 'animAddLayer', { type: 'player' });
  await page.locator('[data-testid="anim-layer"][data-layer="line"]').click();
  await page.evaluate(() => window.__allayTest!.setTime(2));
  await run(page, 'animAddLayer', { type: 'player' });
  const [early, full] = (await doc(page)).layers.filter((l) => l.type === 'player');
  expect(early).toMatchObject({ to: 1 });
  expect(full).toMatchObject({ parent: 's13' });
  await expect(page.getByTestId('notice')).toContainText('场景 13');
});
