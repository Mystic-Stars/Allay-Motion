import { expect, test, type Page } from '@playwright/test';
import { launchApp, makeUserDataDir, removeUserDataDir, type Launched } from './helpers';

// T-ANIM-CELL 在界面上给结构里的一个方块做动画（docs/animation-editor.md 12.12）：在画面上挑一格、一键打开、改数值、换方块、撤销，删结构时一起删。
// 没有原版素材（占位方块不开合），所以“打开”用应用自带目录里有状态的方块走命令，看写进文档的关键帧；画面由引擎测试核对。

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
type L = { id: string; name: string; type: string; at?: number[]; props: Record<string, unknown>; [k: string]: unknown };
const layers = async (page: Page) => (JSON.parse(((await dispatch(page, 'animGet')) as { text: string }).text) as { layers: L[] }).layers;
const cells = async (page: Page) => (await layers(page)).filter((l) => l.type === 'cell');
const DOOR = (half: string) => `minecraft:oak_door[facing=south,half=${half},hinge=left,open=false,powered=false]`;

test('T-ANIM-CELL 在画面上挑一个方块、一键打开、改位置、换方块、撤销；双击也能挑；删结构时一起删', async () => {
  test.setTimeout(120_000);
  launched = await launchApp(dir);
  const { page } = launched;
  await ready(page);
  await dispatch(page, 'animNew', { name: 'Cells', blank: true });
  // 3 × 2 × 1：左边两块石头，中间一扇门，右边两块石头
  const id = await page.evaluate(async (palette) => {
    const r = await window.allay.structures.save({ name: 'E2E door', size: [3, 2, 1], palette, blocks: new Uint16Array([1, 2, 1, 1, 3, 1]), order: null, dataVersion: null });
    if (!r.ok) throw new Error(r.error);
    return r.structure.id;
  }, ['minecraft:air', 'minecraft:stone', DOOR('lower'), DOOR('upper')]);
  const text = JSON.stringify({ kind: 'allay-animation', formatVersion: 3, name: 'Cells', category: 'overlay', duration: 4, layers: [{ id: 'wall', name: 'wall', type: 'structure', structure: id, size: 300, props: { y: -300 } }] });
  expect(((await dispatch(page, 'animSetText', { text })) as { ok: boolean }).ok).toBe(true);
  await page.evaluate(() => window.__allayTest!.setTime(1));
  await ready(page);
  await page.locator('[data-testid="anim-layer"][data-layer="wall"]').click();

  // 挑方块：点空的地方留在挑的状态，点门的下半就加上
  await page.getByTestId('anim-pick-cell').click();
  await expect(page.getByTestId('anim-stage-picking')).toBeVisible();
  const box = (await page.getByTestId('anim-stage-overlay').boundingBox())!;
  const point = (x: number, y: number) => [box.x + box.width * (0.5 + x / 1920), box.y + box.height * (0.5 - y / 1080)] as const;
  await page.mouse.click(...point(800, 0));
  await expect(page.getByTestId('anim-stage-picking')).toBeVisible();
  await page.mouse.click(...point(0, -150));
  await expect.poll(async () => (await cells(page)).map((l) => l.at)).toEqual([[1, 0, 0]]);
  await expect(page.getByTestId('anim-stage-picking')).toBeHidden();
  await expect(page.getByTestId('anim-stage-cell')).toBeVisible();
  await expect(page.getByTestId('anim-cell-block')).not.toBeEmpty();

  // 一键打开：从播放头开始，一步撤销
  await ready(page);
  await page.getByTestId('anim-cell-open').click();
  await expect.poll(async () => (await cells(page))[0]!.props.open).toMatchObject({ keys: [{ t: 1, v: 0 }, {}, {}, { v: 1 }] });
  await dispatch(page, 'undo');
  await expect.poll(async () => (await cells(page))[0]!.props.open).toBeUndefined();
  await dispatch(page, 'redo');
  await page.evaluate(() => window.__allayTest!.setTime(3));
  await page.getByTestId('anim-cell-close').click();
  await expect.poll(async () => ((await cells(page))[0]!.props.open as { keys: { v: number }[] }).keys.at(-1)!.v).toBe(0);
  await page.getByTestId('anim-cell-hide').click();
  await expect.poll(async () => (await cells(page))[0]!.props.opacity).toMatchObject({ keys: [{ t: 0, v: 1 }, { t: 3, v: 0 }] });

  // 换成别的方块再换回来
  await page.getByTestId('anim-cell-replace').click();
  await expect.poll(async () => (await cells(page))[0]!.block).toBe('minecraft:oak_door');
  await page.getByTestId('anim-cell-replace').click();
  await expect.poll(async () => (await cells(page))[0]!.block).toBeUndefined();

  // 双击另一格；同一格再双击不会多出一个
  for (let i = 0; i < 2; i++) {
    await ready(page);
    await page.mouse.dblclick(...point(-300, -150));
    await expect.poll(async () => (await cells(page)).map((l) => l.at)).toEqual([[1, 0, 0], [0, 0, 0]]);
  }
  // 石头不能开合：只有隐藏和出现
  await expect(page.getByTestId('anim-cell-hide')).toBeVisible();
  await expect(page.getByTestId('anim-cell-open')).toHaveCount(0);

  await dispatch(page, 'animRemoveLayer', { layer: 'wall' });
  expect(await layers(page)).toEqual([]);
  await dispatch(page, 'undo');
  expect(await cells(page)).toHaveLength(2);
});
