import { expect, test, type Page } from '@playwright/test';
import { launchApp, makeUserDataDir, removeUserDataDir, type Launched } from './helpers';

// 时间轴图层条（docs/animation-editor.md 6.4）：T-ANIM-92 按下选中、拖动整条平移；T-ANIM-94 时间轴高度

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
type Json = { layers: { id: string; from?: number; to?: number; offset?: number; props: { x?: { keys: { t: number }[] } } }[] };
const layers = async (page: Page) => Object.fromEntries((JSON.parse(((await dispatch(page, 'animGet')) as { text: string }).text) as Json).layers.map((l) => [l.id, l]));

/** 4 秒、60 fps：a 在 0.5–1.5 秒，b 在 2–3 秒，g 是带偏移的整组合成，inner 在它里面 */
const DOC = {
  kind: 'allay-animation', formatVersion: 2, name: 'Bars', category: 'overlay', duration: 4,
  layers: [
    { id: 'a', name: 'A', type: 'rect', width: 80, height: 80, color: '#3CB7F4', from: 0.5, to: 1.5, props: { x: { keys: [{ t: 0.5, v: 0 }, { t: 1.25, v: 100 }] } } },
    { id: 'b', name: 'B', type: 'rect', width: 80, height: 80, color: '#F4B73C', from: 2, to: 3, props: { x: { keys: [{ t: 2, v: 0 }, { t: 2.5, v: 100 }] } } },
    { id: 'g', name: 'G', type: 'group', composite: true, offset: 0.5, from: 1, to: 2, props: {} },
    { id: 'inner', name: 'Inner', type: 'rect', width: 40, height: 40, color: '#ffffff', parent: 'g', props: { x: { keys: [{ t: 0.5, v: 0 }, { t: 1, v: 50 }] } } },
  ],
};

async function open(): Promise<Page> {
  launched = await launchApp(dir);
  const { page } = launched;
  await ready(page);
  await dispatch(page, 'animNew', { name: 'Bars' });
  await expect(page.getByTestId('timeline-slot')).toHaveAttribute('data-phase', 'idle');
  expect(((await dispatch(page, 'animSetText', { text: JSON.stringify(DOC) })) as { ok: boolean }).ok).toBe(true);
  await page.evaluate(() => window.__allayTest!.setTime(0));
  await page.waitForTimeout(200);
  await ready(page);
  return page;
}
const bar = (page: Page, id: string) => page.locator(`[data-testid="anim-interval"][data-layer="${id}"]`);
const playhead = async (page: Page) => Number(await page.getByTestId('anim-ruler').getAttribute('aria-valuenow'));
/** 从条上 0.3 处按住，拖 seconds 秒；mods 在按下之后才按住 */
async function drag(page: Page, id: string, seconds: number, { hold, release = true }: { hold?: string; release?: boolean } = {}): Promise<void> {
  const b = (await bar(page, id).boundingBox())!;
  const ruler = (await page.getByTestId('anim-ruler').boundingBox())!;
  const [x, y] = [b.x + b.width * 0.3, b.y + b.height / 2];
  await page.mouse.move(x, y);
  await page.mouse.down();
  if (hold) await page.keyboard.down(hold);
  await page.mouse.move(x + (seconds / 4) * ruler.width, y, { steps: 6 });
  if (release) {
    await page.mouse.up();
    if (hold) await page.keyboard.up(hold);
  }
}
/** 点一下条上没有关键帧的地方 */
async function press(page: Page, id: string, modifiers?: 'Control'[]): Promise<void> {
  const b = (await bar(page, id).boundingBox())!;
  await bar(page, id).click({ position: { x: b.width * 0.3, y: b.height / 2 }, ...(modifiers && { modifiers }) });
}
const near = (n: number | undefined, to: number) => expect(Math.abs((n ?? 0) - to)).toBeLessThan(0.04);

test('T-ANIM-92 图层条：按下选中、播放头不动；拖动带着关键帧平移，撤销一步复原；Ctrl 只移区间；多选一起动；吸附；到头停住', async () => {
  const page = await open();
  await page.evaluate(() => window.__allayTest!.setTime(3.5));
  const before = await layers(page);
  await press(page, 'b');
  await expect(page.locator('[data-testid="anim-layer"][data-layer="b"]')).toHaveAttribute('data-selected', 'true');
  expect(await playhead(page)).toBeCloseTo(3.5);

  // Alt 不吸附：起止和关键帧移动同样多，落在整帧上
  await drag(page, 'a', 0.4, { hold: 'Alt' });
  let a = (await layers(page)).a!;
  near(a.from, 0.9);
  const by = a.from! - 0.5;
  expect(a.to! - 1.5).toBeCloseTo(by);
  expect(a.props.x!.keys.map((k) => k.t - by)).toEqual([expect.closeTo(0.5), expect.closeTo(1.25)]);
  expect(Math.abs(a.from! * 60 - Math.round(a.from! * 60))).toBeLessThan(1e-6);
  await expect(page.locator('[data-testid="anim-layer"][data-layer="a"]')).toHaveAttribute('data-selected', 'true');
  await dispatch(page, 'undo');
  expect(await layers(page)).toEqual(before);

  // 吸附：终点差一点到 b 的起点 2 秒，就贴上去
  await drag(page, 'a', 0.49);
  a = (await layers(page)).a!;
  expect(a.to).toBeCloseTo(2);
  await dispatch(page, 'undo');

  // Ctrl：关键帧留在原处
  await drag(page, 'a', 0.4, { hold: 'Control' });
  a = (await layers(page)).a!;
  near(a.from, 0.9);
  expect(a.props).toEqual(before.a!.props);
  await dispatch(page, 'undo');

  // 多选一起动，间隔不变；一次撤销都复原；往左到头停住
  await press(page, 'a');
  await press(page, 'b', ['Control']);
  await drag(page, 'b', -3);
  const both = await layers(page);
  expect(both.a!.from ?? 0).toBeCloseTo(0);
  expect(both.b!.from).toBeCloseTo(1.5);
  await dispatch(page, 'undo');
  expect(await layers(page)).toEqual(before);

  // 已经多选时在其中一条上点一下：只留它；Ctrl 点一下取消
  await press(page, 'a');
  await expect(page.locator('[data-testid="anim-layer"][data-selected="true"]')).toHaveCount(1);
  await press(page, 'a', ['Control']);
  await expect(page.locator('[data-testid="anim-layer"][data-selected="true"]')).toHaveCount(0);
  expect(await layers(page)).toEqual(before);
});

test('T-ANIM-92 整组合成带着里面的一起走；进到里面拖按组内时刻算；锁定的不动；空白处仍是框选和定位', async () => {
  const page = await open();
  const before = await layers(page);
  await drag(page, 'g', 0.5, { hold: 'Alt' });
  const after = await layers(page);
  near(after.g!.from, 1.5);
  expect(after.g!.offset! - 0.5).toBeCloseTo(after.g!.from! - 1);
  expect(after.inner).toEqual(before.inner);
  await dispatch(page, 'undo');

  await press(page, 'g');
  await dispatch(page, 'animEnterComposition');
  await expect(bar(page, 'inner')).toBeVisible();
  await page.waitForTimeout(200);
  await drag(page, 'inner', 0.5, { hold: 'Alt' });
  const inner = (await layers(page)).inner!;
  near(inner.from, 0.5);
  expect(inner.props.x!.keys[0]!.t - 0.5).toBeCloseTo(inner.from!);
  await dispatch(page, 'undo');
  await page.getByTestId('anim-comp-exit').click();

  await press(page, 'a');
  await dispatch(page, 'animSetLayerFlags', { layer: 'a', locked: true });
  const locked = await layers(page);
  await drag(page, 'a', 0.5);
  expect(await layers(page)).toEqual(locked);

  // 同一行条外面的空白：点一下定位
  const b = (await bar(page, 'a').boundingBox())!;
  const ruler = (await page.getByTestId('anim-ruler').boundingBox())!;
  await page.mouse.click(ruler.x + ruler.width * 0.8, b.y + b.height / 2);
  near(await playhead(page), 3.2);
});

test('T-ANIM-94 时间轴上沿能拖、能用键盘调高度，双击恢复；重启后保留；窗口变矮时收小、变高恢复', async () => {
  let page = await open();
  const height = async () => Math.round((await page.getByTestId('timeline-slot').boundingBox())!.height);
  const handle = page.getByTestId('handle-timeline');
  expect(await height()).toBe(280);
  const b = (await handle.boundingBox())!;
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
  await page.mouse.down();
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2 - 60, { steps: 5 });
  await page.mouse.up();
  await expect.poll(height).toBe(340);
  await handle.focus();
  const t0 = await playhead(page);
  await page.keyboard.press('ArrowUp');
  await expect.poll(height).toBe(350);
  expect(await playhead(page)).toBe(t0);
  await expect.poll(() => page.evaluate(() => window.allay.settings.get().then((s) => s.layout.timeline))).toBe(350);
  await launched!.app.close();

  page = await open();
  await expect.poll(height).toBe(350);
  const size = (h: number) => launched!.app.evaluate(({ BrowserWindow }, h) => BrowserWindow.getAllWindows()[0]!.setContentSize(1120, h), h);
  await size(900);
  await expect(page.getByTestId('handle-timeline')).toHaveAttribute('aria-valuemax', '560');
  await page.getByTestId('handle-timeline').press('End');
  await expect.poll(height).toBe(560);
  await size(700);
  // Windows 的最小外框在 150% 缩放下会让内容区高 701 或 702。先验证系统实际给的高度，
  // 再固定 CSS 视口单独验收精确的 700 像素边界，不把系统取整误差算进时间轴。
  await page.waitForFunction(() => innerHeight < 900);
  const actual = await page.evaluate(() => innerHeight);
  expect(actual).toBeGreaterThanOrEqual(700);
  await expect.poll(height).toBe(actual - 340);
  await size(900);
  await expect.poll(height).toBe(560);
  await page.setViewportSize({ width: 1120, height: 700 });
  expect(await page.evaluate(() => innerHeight)).toBe(700);
  await expect.poll(height).toBe(360);
  await page.setViewportSize({ width: 1120, height: 900 });
  expect(await page.evaluate(() => innerHeight)).toBe(900);
  await expect.poll(height).toBe(560);
  await page.getByTestId('handle-timeline').dblclick();
  await expect.poll(height).toBe(280);
  await page.getByTestId('handle-timeline').press('Home');
  await expect.poll(height).toBe(180);
});
