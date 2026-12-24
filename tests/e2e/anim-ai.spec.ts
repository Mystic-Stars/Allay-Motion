import { randomUUID } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { launchApp, makeUserDataDir, removeUserDataDir, type Launched } from './helpers';
import { packMcmeta, solidPng } from '../unit/helpers/resource-fixtures';

// 外部客户端改动画时界面上的提示（docs/animation-editor.md 6.26）。命令直接在界面端执行，协议那一段由 local-services.spec.ts 测。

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

test('T-ANIM-164 客户端改动后写着改了几个图层，大纲和画面标出来；点一下撤销只撤它那一步，用户改过就收起', async () => {
  const page = await open();
  const connection = randomUUID();
  const send = async (action: unknown) => ((await page.evaluate((input) => window.__allayTest!.dispatch('local.animation', input), { connection, action })) as { output: Record<string, unknown> }).output;
  const { target } = await send('describe');
  expect(await send({ grant: target })).toEqual({ ok: true });
  const edit = async (operations: object[]) => send({ name: 'edit_layers', args: { revision: (await send({ name: 'get_editor_state', args: {} })).revision, operations } });
  const before = await doc(page);
  const note = page.getByTestId('client-edit');
  await expect(note).toHaveText('');

  await edit([{ op: 'update', id: 'card', fields: { width: 400 } }, { op: 'setKey', id: 'line', prop: 'y', t: 0, v: 0 }]);
  await expect(page.locator('[data-testid="anim-layer"][data-touched]')).toHaveCount(2);
  await expect(page.getByTestId('anim-stage-touched')).toHaveCount(2);
  await expect(page.getByTestId('client-edit-show')).toHaveText('AI 改了 2 个图层');
  await page.getByTestId('client-edit-show').click();
  await expect(page.locator('[data-testid="anim-layer"][data-selected="true"]')).toHaveCount(2);
  await expect(page.locator('[data-testid="anim-layer"][data-touched]')).toHaveCount(0, { timeout: 5000 });
  await page.getByTestId('client-edit-undo').click();
  await expect(note).toHaveText('');
  expect(await doc(page)).toEqual(before);

  // 用户接着改过：提示收起，AI 也撤不动
  await edit([{ op: 'remove', id: 'line' }]);
  await expect(page.getByTestId('client-edit-show')).toHaveText('AI 删了 1 个图层');
  await page.evaluate(() => window.__allayTest!.dispatch('animRenameLayer', { layer: 'card', name: '我的' }));
  await expect(note).toHaveText('');
  const { revision } = await send({ name: 'get_editor_state', args: {} });
  expect(await send({ name: 'undo_last_edit', args: { revision } })).toMatchObject({ error: 'invalid' });

  expect(await send({ name: 'select_layers', args: { ids: ['cube'], workspace: 'light' } })).toMatchObject({ selectedCount: 1 });
  await expect(page.getByTestId('anim-ws-light')).toHaveAttribute('aria-selected', 'true');
  await expect(page.locator('[data-testid="anim-layer"][data-layer="cube"]')).toHaveAttribute('data-selected', 'true');
});

test('T-ANIM-164 用户按住画面还没拖动、按了 G 还没确定时，客户端写不进去，也不能另建动画；松开、取消后能写，改动不会被盖掉', async () => {
  const page = await open();
  const connection = randomUUID();
  const send = async (action: unknown) => ((await page.evaluate((input) => window.__allayTest!.dispatch('local.animation', input), { connection, action })) as { output: Record<string, unknown> }).output;
  expect(await send({ grant: (await send('describe')).target })).toEqual({ ok: true });
  const state = () => send({ name: 'get_editor_state', args: {} });
  const widen = async () => send({ name: 'edit_layers', args: { revision: (await state()).revision, operations: [{ op: 'update', id: 'card', fields: { width: 400 } }] } });
  const refused = async () => {
    expect(await state()).toMatchObject({ busy: true });
    expect(await widen()).toEqual({ error: 'busy' });
    expect(await send({ name: 'create_animation', args: { duration: 1 } })).toEqual({ error: 'busy' });
  };
  // 卡片的正中间（舞台坐标 -500, 200）
  const stage = (await page.getByTestId('anim-stage-overlay').boundingBox())!;
  await page.getByTestId('stage-tool-move').click();
  await page.mouse.move(stage.x + stage.width * (0.5 - 500 / 1920), stage.y + stage.height * (0.5 - 200 / 1080));

  // 用移动工具按住，一点没动：这时还没开始记撤销
  const before = await doc(page);
  await page.mouse.down();
  await expect(page.getByTestId('stage-transform')).toHaveAttribute('data-kind', 'move');
  await refused();
  expect(await doc(page)).toEqual(before);
  await page.mouse.up();
  await expect(page.getByTestId('stage-transform')).toHaveCount(0);

  await page.keyboard.press('g');
  await expect(page.getByTestId('stage-transform')).toHaveAttribute('data-kind', 'move');
  await refused();
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('stage-transform')).toHaveCount(0);
  expect(await doc(page)).toEqual(before);
  expect(await widen()).toHaveProperty('revision');
  // 写进去之后再按 G 移动：两边的改动都在
  await page.keyboard.press('g');
  await page.keyboard.press('x');
  await page.keyboard.type('10');
  await page.keyboard.press('Enter');
  await expect.poll(async () => (await doc(page)).layers.find((l) => l.id === 'card')).toMatchObject({ width: 400, props: { x: -490 } });
});
