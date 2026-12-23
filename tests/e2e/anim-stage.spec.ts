import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { launchApp, makeUserDataDir, removeUserDataDir, type Launched } from './helpers';

// 舞台上的直接操作（docs/animation-editor.md 6.10）：T-ANIM-95 选框和实际像素对得上；T-ANIM-96 方向键、右键菜单；
// T-ANIM-97 加图层菜单、方块状态提示、结构名、皮肤库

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
type Json = { layers: { id: string; name: string; type: string; props: Record<string, unknown>; [k: string]: unknown }[] };
const layers = async (page: Page) => (JSON.parse(((await dispatch(page, 'animGet')) as { text: string }).text) as Json).layers;

async function open(docLayers: object[], extra: object = {}): Promise<Page> {
  launched ??= await launchApp(dir);
  const { page } = launched;
  await ready(page);
  await dispatch(page, 'animNew', { name: 'Stage', blank: true });
  await expect(page.getByTestId('timeline-slot')).toHaveAttribute('data-phase', 'idle');
  await load(page, docLayers, extra);
  return page;
}
async function load(page: Page, docLayers: object[], extra: object = {}): Promise<void> {
  const text = JSON.stringify({ kind: 'allay-animation', formatVersion: 2, name: 'Stage', category: 'overlay', duration: 2, layers: docLayers, ...extra });
  const r = (await dispatch(page, 'animSetText', { text })) as { ok: boolean; issues: unknown };
  expect(r.ok, JSON.stringify(r.issues)).toBe(true);
  await page.evaluate(() => window.__allayTest!.setTime(1));
  await ready(page);
}

type Rect = [number, number, number, number];
/** 选框（输出像素，左上右下） */
async function outline(page: Page): Promise<Rect> {
  const points = await page.getByTestId('anim-stage-outline').getAttribute('points');
  const width = (await page.getByTestId('anim-stage-overlay').boundingBox())!.width;
  const { width: out } = await page.evaluate(() => window.__allayTest!.output());
  const xy = points!.split(' ').map((p) => p.split(',').map((n) => (Number(n) * out) / width) as [number, number]);
  const [xs, ys] = [xy.map((p) => p[0]), xy.map((p) => p[1])];
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
}
/** 这一刻实际画出来的像素的边界（输出像素） */
const ink = (page: Page): Promise<Rect> =>
  page.evaluate(async () => {
    const { pngBase64 } = await window.__allayTest!.renderStill(1);
    const bytes = Uint8Array.from(atob(pngBase64), (c) => c.charCodeAt(0));
    const image = await createImageBitmap(new Blob([bytes], { type: 'image/png' }));
    const g = new OffscreenCanvas(image.width, image.height).getContext('2d')!;
    g.drawImage(image, 0, 0);
    const { data, width, height } = g.getImageData(0, 0, image.width, image.height);
    let [x0, y0, x1, y1] = [width, height, 0, 0];
    for (let y = 0; y < height; y++)
      for (let x = 0; x < width; x++)
        if (data[(y * width + x) * 4 + 3]! > 8) {
          x0 = Math.min(x0, x);
          y0 = Math.min(y0, y);
          x1 = Math.max(x1, x + 1);
          y1 = Math.max(y1, y + 1);
        }
    return [x0, y0, x1, y1];
  });
async function expectFit(page: Page, name: string, tolerance: number): Promise<void> {
  const real = await ink(page);
  await expect
    .poll(async () => Math.max(...(await outline(page)).map((n, i) => Math.abs(n - real[i]!))), { message: `${name}：实际 ${real.map(Math.round).join(', ')}`, timeout: 5000 })
    .toBeLessThanOrEqual(tolerance);
}
const select = (page: Page, id: string) => page.locator(`[data-testid="anim-layer"][data-layer="${id}"]`).click();

test('T-ANIM-95 文字的选框和实际像素边界相差不超过 2 像素：中文、英文、混排、多行、对齐、描边、矢量字、逐字', async () => {
  test.setTimeout(120_000);
  const text = (t: string, more: object = {}) => [{ id: 't', name: 'T', type: 'text', text: t, size: 9, props: { x: 40, y: -30 }, ...more }];
  const page = await open(text('Hello world'));
  await select(page, 't');
  const cases: [string, object[]][] = [
    ['英文', text('Hello world')],
    ['中文', text('封面标题很长')],
    ['混排', text('第 12 集 Redstone')],
    ['多行左对齐', text('第一行\nsecond line\n三', { align: 'left' })],
    ['右对齐', text('靠右的字', { align: 'right' })],
    ['细描边', text('描边 abc', { outline: '#000000' })],
    ['粗描边', text('粗描边 abc', { outline: '#000000', outlineWidth: 3 })],
    ['缩放旋转前的矢量字', text('无衬线 Sans', { font: { family: 'embedded:sans' } })],
    ['逐字', text('一个字一个字', { chars: {} })],
  ];
  for (const [name, doc] of cases) {
    await load(page, doc);
    await expectFit(page, name, 2);
  }
});

test('T-ANIM-95 三维场景里的结构和方块：选框罩住整个内容；缺省、透视、会动的镜头、转过角度都对得上；点内容能选中', async () => {
  test.setTimeout(120_000);
  const page = await open([{ id: 'r', name: 'R', type: 'rect', width: 10, height: 10, props: {} }]);
  const id = await page.evaluate(async () => {
    const [X, Y, Z] = [6, 9, 4];
    const r = await window.allay.structures.save({ name: 'E2E tower', size: [X, Y, Z], palette: ['minecraft:air', 'minecraft:stone'], blocks: new Uint16Array(X * Y * Z).fill(1), order: null, dataVersion: null });
    if (!r.ok) throw new Error(r.error);
    return r.structure.id;
  });
  const scene = { id: 'scene', name: 'Scene', type: 'group', composite: true, scene3d: true, props: {} };
  const sun = { id: 'sun', name: 'Sun', type: 'light', kind: 'ambient', parent: 'scene', props: {} };
  const tower = (props: object) => [scene, sun, { id: 's', name: 'S', type: 'structure', structure: id, size: 40, parent: 'scene', props }];
  const block = (props: object) => [scene, sun, { id: 's', name: 'S', type: 'block', block: 'minecraft:stone', size: 160, parent: 'scene', props }];
  const turned = { x: 60, y: -180, rotX: 20, rotY: 41 };
  const still = { camera: { type: 'perspective', fov: 40 } };
  const moving = { camera: { type: 'perspective', fov: 40, motion: { keys: [{ t: 0, x: 200, y: 120, z: 1400, yaw: 10, pitch: -5, roll: 0, orbit: 0, fov: 40 }] } } };
  const cases: [string, object[], object][] = [
    ['结构，正交', tower(turned), {}],
    ['结构，透视', tower(turned), still],
    ['结构，会动的镜头', tower(turned), moving],
    ['方块，正交', block(turned), {}],
    ['方块，透视', block({ rotX: 20, rotY: 45 }), still],
  ];
  for (const [name, doc, extra] of cases) {
    await load(page, doc, extra);
    await select(page, 's');
    await expectFit(page, name, 3);
  }
  // 点结构的上半截（离原点远）也能选中
  await load(page, tower(turned), {});
  await page.keyboard.press('Escape');
  const box = (await page.getByTestId('anim-stage-overlay').boundingBox())!;
  await select(page, 'sun');
  await page.mouse.click(box.x + box.width * (0.5 + 60 / 1920), box.y + box.height * (0.5 - 60 / 1080));
  await expect(page.locator('[data-testid="anim-layer"][data-layer="s"]')).toHaveAttribute('data-selected', 'true');
});

test('T-ANIM-96 焦点在画面上时方向键挪图层：1 像素、Shift 10 像素、按住算一步撤销；焦点在别处照旧走播放头', async () => {
  const rect = (id: string, x: number, more: object = {}) => ({ id, name: id.toUpperCase(), type: 'rect', width: 120, height: 120, color: '#3CB7F4', props: { x, y: 0 }, ...more });
  const page = await open([rect('a', -200), rect('b', 200), rect('c', 0, { locked: true })]);
  const xy = async (id: string) => {
    const { props } = (await layers(page)).find((l) => l.id === id)!;
    return [props.x, props.y];
  };
  const time = () => page.evaluate(() => window.__allayTest!.transport().time);
  const box = (await page.getByTestId('anim-stage-overlay').boundingBox())!;
  const at = (x: number, y: number): [number, number] => [box.x + box.width * (0.5 + x / 1920), box.y + box.height * (0.5 - y / 1080)];
  await page.mouse.click(...at(-200, 0));
  await expect(page.getByTestId('anim-stage-overlay')).toBeFocused();
  const t0 = await time();
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowUp');
  expect(await xy('a')).toEqual([-199, 1]);
  await page.keyboard.press('Shift+ArrowDown');
  expect(await xy('a')).toEqual([-199, -9]);
  expect(await time()).toBe(t0);
  await dispatch(page, 'undo');
  expect(await xy('a')).toEqual([-199, 1]);

  // 按住不放：一步撤销
  const past = async () => (await page.evaluate(() => window.__allayTest!.history())).past;
  const n = await past();
  for (let i = 0; i < 6; i++) await page.keyboard.down('ArrowLeft');
  await page.keyboard.up('ArrowLeft');
  expect(await xy('a')).toEqual([-205, 1]);
  expect(await past()).toBe(n + 1);

  // 多选一起动，锁定的不动
  await page.keyboard.down('Control');
  await page.mouse.click(...at(200, 0));
  await page.keyboard.up('Control');
  await page.keyboard.press('ArrowRight');
  expect([await xy('a'), await xy('b'), await xy('c')]).toEqual([[-204, 1], [201, 0], [0, 0]]);

  // 什么都没选：左右键还是逐帧走
  await page.mouse.click(...at(0, 400));
  await page.keyboard.press('ArrowRight');
  expect(await time()).toBeGreaterThan(t0);
  // 焦点在图层面板：走播放头，图层不动
  await select(page, 'a');
  const t1 = await time();
  await page.keyboard.press('ArrowRight');
  expect(await time()).toBeGreaterThan(t1);
  expect(await xy('a')).toEqual([-204, 1]);
});

test('T-ANIM-96 画面上的右键菜单：和图层面板同一份；重命名、对齐到画面中心各是一步撤销；空白处只有新建模型', async () => {
  const page = await open([
    { id: 'p', name: 'P', type: 'group', props: { x: 100, rotZ: 30 } },
    { id: 'a', name: 'A', type: 'rect', width: 200, height: 160, color: '#3CB7F4', parent: 'p', props: { x: 90, y: 50 } },
  ]);
  const box = (await page.getByTestId('anim-stage-overlay').boundingBox())!;
  await page.mouse.click(box.x + 6, box.y + 6, { button: 'right' });
  await expect(page.getByTestId('anim-context-menu')).toHaveAttribute('data-kind', 'stage');
  await expect(page.getByTestId('anim-context-menu').getByRole('menuitem')).toHaveCount(1);
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('anim-context-menu')).toHaveCount(0);
  await select(page, 'a');
  const [x0, y0, x1, y1] = await outline(page);
  const scale = box.width / 1920;
  await page.mouse.click(box.x + ((x0 + x1) / 2) * scale, box.y + ((y0 + y1) / 2) * scale, { button: 'right' });
  await expect(page.getByTestId('anim-context-menu')).toHaveAttribute('data-kind', 'layer');
  await expect(page.getByTestId('anim-menu-precompose')).toBeVisible();
  await page.getByTestId('anim-menu-center').click();
  await expect
    .poll(async () => {
      const r = await outline(page);
      return Math.max(Math.abs((r[0] + r[2]) / 2 - 960), Math.abs((r[1] + r[3]) / 2 - 540));
    })
    .toBeLessThan(1);
  await dispatch(page, 'undo');
  expect((await layers(page)).find((l) => l.id === 'a')!.props).toMatchObject({ x: 90, y: 50 });

  await page.locator('[data-testid="anim-layer"][data-layer="a"]').click({ button: 'right' });
  await page.getByTestId('anim-menu-rename').click();
  const field = page.getByTestId('anim-rename-layer').getByRole('textbox');
  await expect(field).toHaveValue('A');
  await field.fill('主标题');
  await page.keyboard.press('Enter');
  await expect.poll(async () => (await layers(page)).find((l) => l.id === 'a')!.name).toBe('主标题');
});

test('T-ANIM-97 加图层菜单分四组、写明灯光要场景；方块状态提示随方块变；皮肤库能改名、删除', async () => {
  const page = await open([{ id: 'b', name: 'B', type: 'block', block: 'minecraft:chest', props: {} }]);
  await page.getByTestId('anim-add-layer').click();
  const menu = page.getByTestId('anim-add-menu');
  await expect(menu.getByRole('group')).toHaveCount(4);
  // 每种图层都在菜单里（灯按种类分成三项）
  for (const type of ['block', 'item', 'player', 'entity', 'structure', 'image', 'text', 'rect', 'ellipse', 'line', 'shape', 'group', 'null', 'adjust', 'scene', 'light-ambient', 'light-directional', 'light-point']) await expect(menu.getByTestId(`anim-add-${type}`)).toBeVisible();
  await expect(menu.getByTestId('anim-add-light-hint')).toBeVisible();
  await page.getByTestId('anim-add-scene').click();
  await page.getByTestId('anim-add-layer').click();
  await expect(menu.getByTestId('anim-add-light-hint')).toHaveCount(0);
  await expect(menu.getByTestId('anim-add-light-point')).not.toHaveAttribute('data-disabled');
  await page.keyboard.press('Escape');

  await select(page, 'b');
  await expect(page.getByTestId('anim-block-state')).toHaveAttribute('placeholder', /^facing=north, type=single, waterlogged=false$/);

  // 皮肤库：导入两张脚本画的皮肤（纯色），改名、删除
  const files = await page.evaluate(async () => {
    const make = async (color: string) => {
      const c = new OffscreenCanvas(64, 64);
      const g = c.getContext('2d')!;
      g.fillStyle = color;
      g.fillRect(0, 0, 64, 64);
      return [...new Uint8Array(await (await c.convertToBlob({ type: 'image/png' })).arrayBuffer())];
    };
    return [await make('#cc3333'), await make('#3333cc')];
  });
  const scene = (await layers(page)).find((l) => l.scene3d)!;
  await dispatch(page, 'animAddLayer', { type: 'player', parent: scene.id });
  const pick = async (item: string) => {
    const box = page.getByTestId('anim-player-skin-select');
    await expect(box).toHaveAttribute('aria-expanded', 'false');
    await box.click();
    await page.getByTestId(`anim-player-skin-${item}`).click();
  };
  await page.getByTestId('anim-player-skin-select').click();
  await expect(page.getByTestId('anim-player-skin-import')).toBeVisible();
  await expect(page.getByTestId('anim-player-skin-manage')).toHaveCount(0);
  // 刚弹出来的一瞬间焦点还没进下拉，这时按 Esc 收不起来
  await expect(async () => {
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('anim-player-skin-select')).toHaveAttribute('aria-expanded', 'false', { timeout: 500 });
  }).toPass({ timeout: 10_000 });
  for (const [i, bytes] of files.entries()) {
    const file = join(dir, `skin-${i}.png`);
    writeFileSync(file, Buffer.from(bytes));
    await launched!.app.evaluate(({ dialog }, file) => {
      dialog.showOpenDialog = () => Promise.resolve({ canceled: false, filePaths: [file] });
    }, file);
    await pick('import');
    await expect(page.getByTestId('anim-player-skin-select')).toContainText(`skin-${i}`);
  }
  await pick('manage');
  const rows = page.getByTestId('skin-library-row');
  await expect(rows).toHaveCount(2);
  const second = rows.filter({ hasText: 'skin-1' });
  await second.getByTestId('skin-rename').click();
  // Esc 只取消改名，对话框还在
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('skin-library')).toBeVisible();
  await second.getByTestId('skin-rename').click();
  await page.getByTestId('skin-rename-field').fill('主角');
  await page.keyboard.press('Enter');
  await expect(rows.filter({ hasText: '主角' })).toHaveCount(1);
  await rows.filter({ hasText: '主角' }).getByTestId('skin-remove').click();
  await expect(rows).toHaveCount(2);
  await expect(page.getByTestId('skin-library')).toContainText(/默认皮肤|default skin/);
  await page.getByTestId('skin-remove-confirm').click();
  await expect(rows).toHaveCount(1);
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('anim-player-skin-select')).toContainText(/找不到这个皮肤|not found|missing/i);
});
