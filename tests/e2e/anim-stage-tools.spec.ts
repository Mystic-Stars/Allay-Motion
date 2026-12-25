import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { launchApp, makeUserDataDir, removeUserDataDir, type Launched } from './helpers';
import { packMcmeta, solidPng } from '../unit/helpers/resource-fixtures';

// 预览区的操作（docs/animation-editor.md 6.25）：工具条、G / R / S、换角度看、数值栏、添加菜单、缓动面板。

let dir: string;
let launched: Launched | undefined;
test.beforeEach(() => { dir = makeUserDataDir(); });
test.afterEach(async () => {
  await launched?.app.close().catch(() => undefined);
  launched = undefined;
  removeUserDataDir(dir);
});

const DOC = {
  kind: 'allay-animation', formatVersion: 3, name: '画面', category: 'overlay', duration: 2, cutTime: null, camera: { type: 'ortho' },
  layers: [
    { id: 'world', name: '场景', type: 'group', composite: true, scene3d: true, camera: { type: 'perspective', fov: 40 }, props: {} },
    { id: 'cube', name: '方块', type: 'block', block: 'minecraft:stone', size: 200, parent: 'world', props: {} },
    { id: 'card', name: '卡片', type: 'rect', width: 300, height: 200, props: { x: -500, y: 200 } },
    { id: 'line', name: '动的', type: 'rect', width: 80, height: 80, props: { x: { keys: [{ t: 0, v: 400 }, { t: 1, v: 600 }] }, y: 300 } },
  ],
};
type Doc = { layers: { id: string; hidden?: boolean; props: Record<string, number | { keys: { t: number; v: number; ease?: string }[] }> }[] };

async function open(): Promise<Page> {
  // 生成的纯色资源包：没有素材时画面中央会盖着引导卡片，点不到下面
  const pack = join(dir, 'pack');
  mkdirSync(join(pack, 'assets/minecraft/textures/block'), { recursive: true });
  writeFileSync(join(pack, 'pack.mcmeta'), packMcmeta('stage'));
  writeFileSync(join(pack, 'assets/minecraft/textures/block/stone.png'), solidPng('#808080'));
  writeFileSync(join(dir, 'settings.json'), JSON.stringify({ formatVersion: 1, ui: { onboardingCompleted: true }, resources: {
    vanilla: { consent: false, enabled: true, dir: null },
    packs: [{ id: 'folder:6b6b6b6b-0000-4000-8000-000000000002', name: 'stage', source: { kind: 'folder', path: pack }, enabled: true }],
  } }));
  launched = await launchApp(dir);
  const { page } = launched;
  page.setDefaultTimeout(8000);
  const set = await page.evaluate(async (text) => {
    await window.__allayTest!.dispatch('animNew');
    return window.__allayTest!.dispatch('animSetText', { text });
  }, JSON.stringify(DOC));
  expect(set).toMatchObject({ output: { ok: true, issues: [] } });
  await page.locator('[data-testid="anim-layer"][data-layer="card"]').click();
  return page;
}
const doc = async (page: Page) => JSON.parse(((await page.evaluate(() => window.__allayTest!.dispatch('animGet'))) as { output: { text: string } }).output.text) as Doc;
const props = async (page: Page, id: string) => (await doc(page)).layers.find((l) => l.id === id)!.props;
/** 舞台坐标 → 屏幕（1920×1080 的画面） */
async function at(page: Page, x: number, y: number): Promise<[number, number]> {
  const b = (await page.getByTestId('anim-stage-overlay').boundingBox())!;
  return [b.x + b.width * (x / 1920 + 0.5), b.y + b.height * (0.5 - y / 1080)];
}
const undone = (page: Page) => page.evaluate(() => window.__allayTest!.dispatch('undo'));

test('T-ANIM-160 G / R / S：锁方向、打数字、确定算一步撤销、Esc 取消不留痕迹', async () => {
  const page = await open();
  await page.mouse.move(...(await at(page, -500, 200)));
  await page.keyboard.press('g');
  await expect(page.getByTestId('stage-transform')).toHaveAttribute('data-kind', 'move');
  await page.keyboard.press('x');
  await page.keyboard.type('120');
  await expect(page.getByTestId('stage-transform-typed')).toHaveText('120');
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('stage-transform')).toHaveCount(0);
  expect(await props(page, 'card')).toMatchObject({ x: -380, y: 200 });
  await undone(page);
  expect(await props(page, 'card')).toMatchObject({ x: -500, y: 200 });

  // 鼠标拖出来的位移跟着指针；左键确定
  await page.keyboard.press('g');
  await page.mouse.move(...(await at(page, -400, 100)), { steps: 4 });
  await page.mouse.down();
  await page.mouse.up();
  const moved = await props(page, 'card');
  expect(Math.abs(Number(moved.x) + 400)).toBeLessThan(5);
  expect(Math.abs(Number(moved.y) - 100)).toBeLessThan(5);

  // 取消：内容和撤销历史都像没发生过
  const before = await doc(page);
  await page.keyboard.press('r');
  await page.keyboard.type('45');
  await expect.poll(async () => (await props(page, 'card')).rotZ).toBe(45);
  await page.keyboard.press('Escape');
  expect(await doc(page)).toEqual(before);
  await undone(page);
  expect(await props(page, 'card')).toMatchObject({ x: -500, y: 200 });

  // 右键取消，不弹菜单
  await page.keyboard.press('g');
  await page.mouse.move(...(await at(page, -300, 0)), { steps: 3 });
  await page.mouse.click(...(await at(page, -300, 0)), { button: 'right' });
  await expect(page.getByTestId('stage-transform')).toHaveCount(0);
  await expect(page.getByRole('menu')).toHaveCount(0);
  expect(await props(page, 'card')).toMatchObject({ x: -500, y: 200 });

  // 半路换成缩放；进行中的字母不触发别的快捷键（S 以外还有 B、L）
  await page.keyboard.press('g');
  await page.keyboard.press('s');
  await page.keyboard.press('b');
  await page.keyboard.type('.5');
  await page.keyboard.press('Enter');
  expect(await props(page, 'card')).toMatchObject({ x: -500, y: 200, scale: 0.5 });
});

test('T-ANIM-160 工具条：换成移动后按在哪里拖都动选中的；有关键帧的落在当前时刻', async () => {
  const page = await open();
  await page.locator('[data-testid="anim-layer"][data-layer="line"]').click();
  await expect.poll(() => page.evaluate(() => window.__allayTest!.transport().duration)).toBe(2);
  await page.evaluate(() => window.__allayTest!.setTime(0.5));
  await page.getByTestId('stage-tool-move').click();
  // “布局”工作区条上的是同一组
  await expect(page.getByTestId('ws-tool-move')).toHaveAttribute('aria-pressed', 'true');
  await page.mouse.move(...(await at(page, 0, -400)));
  await page.mouse.down();
  await page.mouse.move(...(await at(page, 100, -400)), { steps: 5 });
  await page.mouse.up();
  const x = (await props(page, 'line')).x as { keys: { t: number; v: number }[] };
  expect(x.keys.map((k) => k.t)).toEqual([0, 0.5, 1]);
  expect(Math.abs(x.keys[1]!.v - 600)).toBeLessThan(6);
  // 在空白处点一下不拖：取消选择
  await page.mouse.click(...(await at(page, 0, -400)));
  await expect(page.getByTestId('anim-stage-outline')).toHaveCount(0);
});

test('T-ANIM-161 换角度看：只换预览，右面看时左右拖是远近；工程和撤销历史不变', async () => {
  const page = await open();
  await page.locator('[data-testid="anim-layer"][data-layer="cube"]').click();
  const before = await doc(page);
  await page.keyboard.press('3');
  await expect(page.getByTestId('stage-view-note')).toBeVisible();
  await expect(page.getByTestId('stage-view-right')).toHaveAttribute('aria-pressed', 'true');
  expect(await doc(page)).toEqual(before);
  await expect.poll(() => page.evaluate(() => window.__allayTest!.previewUpToDate())).toBe(true);
  const c = await at(page, 0, 0);
  await page.mouse.move(...c);
  await page.mouse.down();
  await page.mouse.move(c[0] + 60, c[1], { steps: 5 });
  await page.mouse.up();
  const p = await props(page, 'cube');
  expect(Number(p.z)).toBeLessThan(-10);
  expect(p.x ?? 0).toBe(0);
  await page.keyboard.press('0');
  await expect(page.getByTestId('stage-view-note')).toHaveCount(0);
  await undone(page);
  expect(await doc(page)).toEqual(before);
});

test('T-ANIM-160 数值栏、选框开关、指针处的添加菜单、打关键帧、显隐、F3', async () => {
  const page = await open();
  await page.getByTestId('stage-numbers-toggle').click();
  const input = page.getByTestId('stage-numbers').getByTestId('anim-prop-value-x').getByRole('textbox').or(page.getByTestId('stage-numbers').locator('input[data-testid="anim-prop-value-x"]')).first();
  await input.fill('77');
  await input.press('Enter');
  await expect.poll(async () => (await props(page, 'card')).x).toBe(77);
  await page.getByTestId('stage-overlays').click();
  await expect(page.getByTestId('anim-stage-outline')).toHaveCount(0);
  await page.getByTestId('stage-overlays').click();
  await page.getByTestId('anim-stage-overlay').focus();
  await page.keyboard.press('i');
  expect((await props(page, 'card')).x).toMatchObject({ keys: [{ t: 0, v: 77 }] });
  await page.keyboard.press('h');
  expect((await doc(page)).layers.find((l) => l.id === 'card')!.hidden).toBe(true);
  await page.keyboard.press('Shift+A');
  await page.getByTestId('stage-add-menu').getByTestId('anim-add-ellipse').click();
  expect((await doc(page)).layers).toHaveLength(5);
  await page.keyboard.press('F3');
  await expect(page.getByRole('dialog')).toBeVisible();
});

test('T-ANIM-162 选中关键帧按 T 出缓动面板，点一条就换上；一键到曲线视图', async () => {
  const page = await open();
  await page.locator('[data-key-layer="line"]').first().click();
  await page.keyboard.press('t');
  await page.getByTestId('anim-ease-pick-expoOut').click();
  await expect(page.getByTestId('anim-ease-panel')).toHaveCount(0);
  expect((await props(page, 'line')).x).toMatchObject({ keys: [{ t: 0, ease: 'expoOut' }, { t: 1 }] });
  await page.getByTestId('anim-ease-menu').click();
  await expect(page.getByTestId('anim-ease-pick-expoOut')).toHaveAttribute('aria-pressed', 'true');
  await page.getByTestId('anim-ease-graph').click();
  await expect(page.getByTestId('anim-view-graph')).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('Control+Tab');
  await expect(page.getByTestId('anim-view-keys')).toHaveAttribute('aria-pressed', 'true');
});

test('T-ANIM-ONION 洋葱皮：选中角色时画出前后姿势的残影，换选中就没有；工程和撤销历史不变', async () => {
  const page = await open();
  const player = { type: 'player', action: 'still', skin: { source: 'default', model: 'wide' } };
  const move = (from: number) => ({ x: { keys: [0, 0.5, 1, 1.5, 2].map((t, i) => ({ t, v: from + i * 130 })) }, rightArmX: { keys: [{ t: 0, v: 0 }, { t: 0.5, v: -50 }, { t: 1, v: -100 }, { t: 1.5, v: -140 }, { t: 2, v: -170 }] } });
  const text = JSON.stringify({ ...DOC, layers: [DOC.layers[0], { ...player, id: 'inside', name: '场景里的', size: 160, parent: 'world', props: { ...move(-700), rotY: 40 } }, { ...player, id: 'flat', name: '外面的', size: 160, props: { ...move(100), rotY: 40 } }, DOC.layers[2]] });
  expect(await page.evaluate((text) => window.__allayTest!.dispatch('animSetText', { text }), text)).toMatchObject({ output: { ok: true } });
  const before = await doc(page);
  const ready = () => expect.poll(() => page.evaluate(() => window.__allayTest!.previewUpToDate())).toBe(true);
  // 从屏幕上那块画布里读（隐藏的窗口不一定出截图）；连着两次一样才算画好了
  const read = () => page.evaluate(async () => {
    const canvas = document.querySelector<HTMLCanvasElement>('[data-testid="preview-canvas"]')!;
    const copy = new OffscreenCanvas(canvas.width, canvas.height);
    copy.getContext('2d')!.drawImage(canvas, 0, 0);
    let text = '';
    for (const b of new Uint8Array(await (await copy.convertToBlob({ type: 'image/png' })).arrayBuffer())) text += String.fromCharCode(b);
    return btoa(text);
  });
  const shot = async (name: string) => {
    await ready();
    let last = await read();
    for (;;) {
      await page.waitForTimeout(300);
      const now = await read();
      if (now === last) break;
      last = now;
    }
    writeFileSync(test.info().outputPath(`${name}.png`), Buffer.from(last, 'base64'));
    return last;
  };
  const pick = (id: string) => page.locator(`[data-testid="anim-layer"][data-layer="${id}"]`).click();
  await page.getByTestId('stage-overlays').click();
  await pick('inside');
  await ready();
  const old = await read();
  await page.evaluate(() => window.__allayTest!.setTime(1));
  await expect.poll(async () => (await read()) === old).toBe(false);
  const plain = await shot('off');
  await page.getByTestId('stage-onion').click();
  await expect(page.getByTestId('stage-onion')).toHaveAttribute('aria-pressed', 'true');
  expect(await shot('scene') === plain).toBe(false);
  await pick('flat');
  await shot('flat');
  // 选中的不是角色：和关着时一样
  await pick('card');
  expect(await shot('card') === plain).toBe(true);
  await page.getByTestId('stage-onion-settings').click();
  await expect(page.getByTestId('stage-onion-menu')).toBeVisible();
  expect(await doc(page)).toEqual(before);
});
