import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { encodePng } from '../../scripts/mascot-bake/png';
import { packMcmeta, solidPng, tex, writeFiles } from '../unit/helpers/resource-fixtures';
import { launchApp, makeUserDataDir, removeUserDataDir, type Launched } from './helpers';

// 角色表演（docs/animation-editor.md 6.27 起）在真实界面里走一遍。窗口不显示、不抢焦点。
// 设 ALLAY_ACTING_SHOTS 时把连续几帧的画面存到那个文件夹。

const SHOTS = process.env.ALLAY_ACTING_SHOTS;
let launched: Launched | null = null;
let dir = '';

test.afterEach(async () => {
  await launched?.app.close();
  launched = null;
  removeUserDataDir(dir);
});

const ready = (page: Page) => page.waitForFunction(() => window.__allayTest?.previewUpToDate() === true, undefined, { timeout: 30_000 });
const seek = (page: Page, t: number) => page.evaluate((x) => window.__allayTest!.setTime(x), t);

async function dispatch(page: Page, id: string, input?: unknown): Promise<unknown> {
  const r = await page.evaluate(({ id, input }) => window.__allayTest!.dispatch(id, input), { id, input });
  if (!r.ok) throw new Error(`${id}: ${r.message}`);
  return r.output;
}

type LayerJson = { id: string; type: string; parent?: string; attach?: string; from?: number; to?: number; props: Record<string, unknown> };
const layers = async (page: Page) => (JSON.parse(((await dispatch(page, 'animGet')) as { text: string }).text) as { layers: LayerJson[] }).layers;

/** 脚本画的临时材质包：有五官的皮肤、狐狸、两种方块、一把剑 */
function actorPack(): void {
  const pack = join(dir, 'acting-pack');
  const canvas = (width: number, height: number, fill: number) => {
    const data = new Uint8Array(width * height * 4);
    const rect = (x: number, y: number, w: number, h: number, rgb: number) => {
      for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) data.set([rgb >> 16, (rgb >> 8) & 255, rgb & 255, 255], (j * width + i) * 4);
    };
    rect(0, 0, width, height, fill);
    return { data, rect, png: () => encodePng({ width, height, data }) };
  };
  const skin = canvas(64, 64, 0xd9a07c);
  skin.data.fill(0);
  skin.rect(0, 0, 32, 16, 0x5b3a22); // 头发
  skin.rect(8, 10, 8, 6, 0xd9a07c); // 脸
  skin.rect(8, 10, 1, 2, 0x5b3a22);
  skin.rect(15, 10, 1, 2, 0x5b3a22);
  for (const [x, rgb] of [[9, 0xffffff], [10, 0x2f7a5a], [13, 0x2f7a5a], [14, 0xffffff]] as const) skin.rect(x, 12, 1, 1, rgb);
  skin.rect(11, 14, 2, 1, 0x8a4a3c);
  skin.rect(16, 0, 8, 8, 0xd9a07c);
  skin.rect(16, 16, 24, 16, 0x3f8f6b); // 上衣
  for (const [x, y] of [[40, 16], [32, 48]] as const) {
    skin.rect(x, y, 16, 16, 0xd9a07c);
    skin.rect(x, y + 4, 16, 5, 0x3f8f6b);
  }
  for (const [x, y] of [[0, 16], [16, 48]] as const) {
    skin.rect(x, y, 16, 16, 0x3b4a6b);
    skin.rect(x, y + 13, 16, 3, 0x2c2c30);
  }
  const fox = canvas(48, 32, 0xe07a35);
  const files: Record<string, Uint8Array | string> = {
    'pack.mcmeta': packMcmeta('acting'),
    'assets/minecraft/textures/entity/player/wide/steve.png': skin.png(),
    'assets/minecraft/textures/entity/fox/fox.png': fox.png(),
    [tex('stone')]: solidPng('#8A8A8A'), [tex('dirt')]: solidPng('#7A5638'), [tex('grass_block_top')]: solidPng('#6FA84A'), [tex('grass_block_side')]: solidPng('#7A5638'), [tex('grass_block_side_overlay')]: solidPng('#6FA84A'),
  };
  writeFiles(pack, files);
  writeFileSync(join(dir, 'actor.png'), skin.png());
  writeFileSync(join(dir, 'settings.json'), JSON.stringify({ formatVersion: 1, ui: { onboardingCompleted: true, language: 'zh-CN' }, resources: {
    vanilla: { consent: false, enabled: true, dir: null },
    packs: [{ id: 'folder:6b6b6b6b-0000-4000-8000-000000000002', name: 'acting', source: { kind: 'folder', path: pack }, enabled: true }],
  } }));
}

async function start(): Promise<Page> {
  dir = makeUserDataDir();
  actorPack();
  launched = await launchApp(dir);
  const { page } = launched;
  await ready(page);
  await dispatch(page, 'animNew', { name: 'Acting', blank: true });
  await expect(page.getByTestId('anim-timeline')).toBeVisible();
  await expect(page.getByTestId('timeline-slot')).toHaveAttribute('data-phase', 'idle');
  await ready(page);
  return page;
}

/** 连着几帧，和预览、导出同一条渲染路径。窗口不显示时截不了画布 */
async function film(page: Page, name: string, times: readonly number[]): Promise<void> {
  if (!SHOTS) return;
  mkdirSync(SHOTS, { recursive: true });
  const { frames, error } = await page.evaluate((list) => window.__allayTest!.reviewFrames(list, 640), [...times]);
  expect(error).toBeNull();
  for (const [i, f] of frames.entries()) writeFileSync(join(SHOTS, `${name}-${String(i).padStart(2, '0')}.png`), Buffer.from(f.pngBase64, 'base64'));
}

async function pick(page: Page, testId: string, name: string): Promise<void> {
  await page.getByTestId(testId).click();
  await page.getByRole('option', { name, exact: true }).and(page.locator(':not([data-testid="anim-layer"])')).click();
}

test('T-ANIM-200 挂在部位上：检查器里挂上、换部位、对准、拿起、取下，每一步都能撤销', async () => {
  const page = await start();
  const me = String(await dispatch(page, 'animAddLayer', { type: 'player' }));
  await dispatch(page, 'animUpdateLayer', { layer: me, fields: { name: '小明', action: 'walk', size: 260 } });
  await dispatch(page, 'animSetPropValues', { layer: me, values: { x: -300, rotY: 40, rightElbow: 50 } });
  await dispatch(page, 'animSetKeyframe', { layer: me, prop: 'x', t: 0, v: -300 });
  await dispatch(page, 'animSetKeyframe', { layer: me, prop: 'x', t: 1.8, v: 300 });
  const lamp = String(await dispatch(page, 'animAddLayer', { type: 'block' }));
  await dispatch(page, 'animUpdateLayer', { layer: lamp, fields: { size: 70 } });
  await dispatch(page, 'animSetPropValues', { layer: lamp, values: { x: 100, y: -60 } });
  const own = async (id = lamp) => (await layers(page)).find((l) => l.id === id)!;
  await seek(page, 0.6);
  await ready(page);

  // 挂上：画面不动，所以位置换算成了手掌坐标里的
  await pick(page, 'anim-attach-to', '小明');
  await expect.poll(async () => (await own()).attach).toBe('rightHand');
  expect(await own()).toMatchObject({ parent: me });
  expect((await own()).props.x).not.toBe(100);
  await ready(page);
  await page.getByTestId('anim-attach-part').scrollIntoViewIfNeeded();
  await page.screenshot({ path: test.info().outputPath('attach-panel.png') });
  await pick(page, 'anim-attach-part', '头部');
  await expect.poll(async () => (await own()).attach).toBe('head');
  await dispatch(page, 'undo');
  expect((await own()).attach).toBe('rightHand');
  // 取下来，回到原来的地方
  await ready(page);
  await pick(page, 'anim-attach-to', '无');
  await expect.poll(async () => (await own()).attach).toBeUndefined();
  expect(Math.abs(Number((await own()).props.x) - 100)).toBeLessThan(0.1);
  expect(Math.abs(Number((await own()).props.y) + 60)).toBeLessThan(0.1);
  await dispatch(page, 'undo');
  await dispatch(page, 'undo');
  expect((await own()).props).toMatchObject({ x: 100, y: -60 });

  // 只改播放头以后：切成两段，后一段挂在手上并选中它，再对准
  await ready(page);
  await page.getByTestId('anim-attach-later').click();
  await pick(page, 'anim-attach-to', '小明');
  await expect.poll(async () => (await layers(page)).length).toBe(3);
  const later = (await layers(page)).find((l) => l.attach === 'rightHand')!;
  expect(later).toMatchObject({ parent: me, from: 0.6 });
  expect(await own()).toMatchObject({ to: 0.6 });
  expect((await own()).attach).toBeUndefined();
  await ready(page);
  await film(page, 'attach-pickup', [0, 0.3, 0.55, 0.6, 0.65, 0.9, 1.2, 1.5]);
  await seek(page, 0.8);
  await ready(page);
  await page.getByTestId('anim-attach-snap').click();
  await expect.poll(async () => (await own(later.id)).props).not.toHaveProperty('x');
  await film(page, 'attach-snap', [0.6, 0.75, 0.9, 1.05, 1.2, 1.35, 1.5, 1.65]);
  await dispatch(page, 'undo');
  await dispatch(page, 'undo');
  expect(await layers(page)).toHaveLength(2);
});

const steps = (from: number, to: number, n: number) => Array.from({ length: n }, (_, i) => from + ((to - from) * i) / (n - 1));
const near = async (page: Page, id: string) => (await layers(page)).find((l) => l.id === id)! as LayerJson & Record<string, unknown>;

/** 一个正面朝镜头的玩家，选中它 */
async function actor(page: Page, fields: Record<string, unknown> = {}, values: Record<string, number> = {}): Promise<string> {
  const id = String(await dispatch(page, 'animAddLayer', { type: 'player' }));
  await dispatch(page, 'animUpdateLayer', { layer: id, fields: { name: '小明', action: 'idle', size: 300, ...fields } });
  await dispatch(page, 'animSetPropValues', { layer: id, values });
  await ready(page);
  return id;
}
const keys = async (page: Page, layer: string, prop: string, list: readonly (readonly [number, number])[]) => {
  for (const [t, v] of list) await dispatch(page, 'animSetKeyframe', { layer, prop, t, v });
};

test('T-ANIM-201 头看向目标：检查器里打开、换目标、改限制，能撤销', async () => {
  const page = await start();
  const ball = String(await dispatch(page, 'animAddLayer', { type: 'block' }));
  await dispatch(page, 'animUpdateLayer', { layer: ball, fields: { name: '球', size: 60 } });
  await dispatch(page, 'animSetPropValues', { layer: ball, values: { x: -420, y: 180, z: 260 } });
  await keys(page, ball, 'x', [[0.2, -420], [0.9, 420]]);
  const me = await actor(page);
  await page.getByTestId('anim-gaze-on').click();
  await expect.poll(async () => (await near(page, me)).gaze).toMatchObject({ limit: 75, body: 0.2, delay: 0.15 });
  await ready(page);
  await pick(page, 'anim-gaze-target', '球');
  await expect.poll(async () => (await near(page, me)).gaze).toMatchObject({ target: ball });
  expect((await near(page, me)).props).not.toHaveProperty('gazeX');
  await page.getByTestId('anim-gaze-limit').scrollIntoViewIfNeeded();
  await page.screenshot({ path: test.info().outputPath('gaze-panel.png') });
  await film(page, 'gaze', steps(0.2, 1.4, 12));
  await dispatch(page, 'undo');
  expect((await near(page, me)).gaze).not.toHaveProperty('target');
  await dispatch(page, 'undo');
  expect(await near(page, me)).not.toHaveProperty('gaze');
});

test('T-ANIM-202 表情：打开、快速表情、框五官、改颜色，能撤销', async () => {
  const page = await start();
  const me = await actor(page, { size: 620 }, { y: -330 });
  // 导入自己的皮肤：只替代系统的选文件窗口
  await launched!.app.evaluate(({ dialog }, path) => {
    (dialog as unknown as Record<string, unknown>).showOpenDialog = async () => ({ canceled: false, filePaths: [path] });
  }, join(dir, 'actor.png'));
  await page.getByTestId('anim-player-skin-select').click();
  await page.getByTestId('anim-player-skin-import').click();
  await expect.poll(async () => (await near(page, me)).skin).toMatchObject({ source: 'user' });
  const face = async () => (await near(page, me)).expression as Record<string, unknown> | undefined;
  await page.getByTestId('anim-face-on').click();
  await expect.poll(face).toEqual({ blink: { every: 3.5 } });
  await ready(page);
  await page.getByTestId('anim-face-happy').click();
  await expect.poll(async () => (await near(page, me)).props.smile).toBe(1);
  // 在脸上拖出一只大眼睛
  const map = page.getByTestId('anim-face-map');
  await expect(map.locator('img')).toBeVisible();
  await map.scrollIntoViewIfNeeded();
  const box = (await map.boundingBox())!;
  const at = (x: number, y: number) => [box.x + ((x + 0.5) * box.width) / 8, box.y + ((y + 0.5) * box.height) / 8] as const;
  await page.mouse.move(...at(0, 3));
  await page.mouse.down();
  await page.mouse.move(...at(1, 4));
  await page.mouse.move(...at(2, 4));
  await page.mouse.up();
  await expect.poll(face).toMatchObject({ rightEye: [0, 3, 3, 2] });
  await map.focus();
  await page.keyboard.press('Shift+ArrowLeft');
  await expect.poll(face).toMatchObject({ rightEye: [0, 3, 2, 2] });
  await page.screenshot({ path: test.info().outputPath('face-panel.png') });
  await page.getByTestId('anim-face-reset').click();
  await expect.poll(face).toEqual({ blink: { every: 3.5 } });
  await ready(page);
  await page.getByTestId('anim-face-iris-add').click();
  await expect.poll(face).toMatchObject({ colors: { iris: '#3B6FD4' } });
  await dispatch(page, 'undo');
  expect(await face()).not.toHaveProperty('colors');
  await dispatch(page, 'animSetPropValues', { layer: me, values: { smile: 0, mouthWide: 0, browRight: 0, browLeft: 0, lidRight: 0, lidLeft: 0 } });
  await keys(page, me, 'mouthOpen', [[0, 0], [0.12, 0.8], [0.26, 0.2], [0.4, 0.6], [0.55, 0]]);
  await keys(page, me, 'mouthWide', [[0, 0], [0.12, 0], [0.26, 0.7], [0.4, -0.6], [0.55, 0]]);
  await keys(page, me, 'eyeX', [[0.6, 0], [0.75, -1], [1, 1], [1.2, 0]]);
  await keys(page, me, 'smile', [[1.2, 0], [1.45, 1]]);
  await film(page, 'face', steps(0, 1.5, 16));
  await film(page, 'blink', steps(0.5, 3.5, 91).slice(0, 48));
});

test('T-ANIM-203 披风和延迟跟随：检查器里打开，改幅度，能撤销', async () => {
  const page = await start();
  const me = await actor(page, {}, { rotY: 245, y: 0 });
  await page.getByTestId('anim-cape-on').click();
  await expect.poll(async () => (await near(page, me)).cape).toEqual({ texture: '', color: '#A12722', amount: 1 });
  await ready(page);
  await page.getByTestId('anim-cape-amount').scrollIntoViewIfNeeded();
  await page.screenshot({ path: test.info().outputPath('cape-panel.png') });
  await dispatch(page, 'animUpdateLayer', { layer: me, fields: { size: 420, action: 'run' } });
  await keys(page, me, 'x', [[0.2, 620], [1.1, -420]]);
  await keys(page, me, 'stride', [[0.15, 0], [0.3, 1], [1, 1], [1.2, 0]]);
  await film(page, 'cape', steps(0.1, 2.2, 20));
  await page.getByTestId('anim-sway-on').click();
  await expect.poll(async () => (await near(page, me)).sway).toMatchObject({ head: { amount: 1, lag: 0.15 } });
  await dispatch(page, 'undo');
  expect(await near(page, me)).not.toHaveProperty('sway');
  const wolf = String(await dispatch(page, 'animAddLayer', { type: 'entity' }));
  await dispatch(page, 'animUpdateLayer', { layer: wolf, fields: { entity: 'minecraft:fox', size: 300, action: 'still', sway: { tail: { amount: 1.5, bounce: 0.8 } } } });
  await dispatch(page, 'animSetPropValues', { layer: wolf, values: { rotY: 100, y: -200 } });
  await keys(page, wolf, 'x', [[0.2, -500], [0.8, 200]]);
  await film(page, 'tail', steps(0.1, 1.9, 16));
});

test('T-ANIM-204 受击和死亡：按钮从播放头起写关键帧，能撤销', async () => {
  const page = await start();
  const me = await actor(page, { size: 260 }, { rotY: 25 });
  await dispatch(page, 'animUpdateLayer', { layer: me, fields: { armor: { chest: 'iron' }, items: { mainHand: 'minecraft:iron_sword' } } });
  await seek(page, 0.2);
  await ready(page);
  await page.getByTestId('anim-strike-hit').click();
  await expect.poll(async () => ((await near(page, me)).props.hurt as { keys: { t: number; v: number }[] } | undefined)?.keys.filter((k) => k.t >= 0.2).map((k) => [k.t, k.v])).toEqual([[0.2, 0], [0.23, 1], [0.55, 1], [0.7, 0]]);
  await seek(page, 1);
  await ready(page);
  await page.getByTestId('anim-strike-death').click();
  await expect.poll(async () => ((await near(page, me)).props.fall as { keys: { t: number }[] } | undefined)?.keys.at(-1)).toMatchObject({ t: 1.76, v: 1 });
  await page.getByTestId('anim-fall-to').scrollIntoViewIfNeeded();
  await page.screenshot({ path: test.info().outputPath('strike-panel.png') });
  await film(page, 'strike', [0.15, 0.25, 0.4, 0.6, 0.75, ...steps(0.98, 1.9, 13)]);
  await dispatch(page, 'undo');
  expect((await near(page, me)).props).not.toHaveProperty('fall');
});
