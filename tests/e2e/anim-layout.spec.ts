import { expect, test, type Page } from '@playwright/test';
import { launchApp, makeUserDataDir, removeUserDataDir, type Launched } from './helpers';

// 动画编辑器的布局（docs/animation-editor.md 6.24）：工作区、最大化、大纲、属性分页、动作片段。

let dir: string;
let launched: Launched | undefined;
test.beforeEach(() => { dir = makeUserDataDir(); });
test.afterEach(async () => {
  await launched?.app.close().catch(() => undefined);
  launched = undefined;
  removeUserDataDir(dir);
});

// 文档里越靠后越在上面：要点的放在最后，列表里排在最前
const LAYERS = [
  ...Array.from({ length: 120 }, (_, i) => ({ id: `b${i}`, name: `方块 ${i}`, type: 'rect', props: {} })),
  { id: 'title', name: '标题', type: 'text', text: '你好', props: { x: { keys: [{ t: 0, v: 0 }, { t: 1, v: 100 }] } } },
  { id: 'steve', name: '主角', type: 'player', skin: { source: 'default', model: 'wide' }, parent: 'crowd', props: {} },
  { id: 'crowd', name: '人群', type: 'group', props: {} },
];
const DOC = { kind: 'allay-animation', formatVersion: 3, name: '布局', category: 'overlay', duration: 3, cutTime: null, camera: { type: 'ortho' }, layers: LAYERS };

async function open(): Promise<Page> {
  launched = await launchApp(dir);
  const { page } = launched;
  page.setDefaultTimeout(8000);
  const set = await page.evaluate(async (text) => {
    await window.__allayTest!.dispatch('animNew');
    return window.__allayTest!.dispatch('animSetText', { text });
  }, JSON.stringify(DOC));
  expect(set).toMatchObject({ output: { ok: true, issues: [] } });
  await expect(page.getByTestId('panel-outliner')).toBeVisible();
  return page;
}
const doc = async (page: Page) => ((await page.evaluate(() => window.__allayTest!.dispatch('animGet'))) as { output: { text: string } }).output;
const tabs = (page: Page) => page.getByTestId('props-tabs').getByRole('tab').evaluateAll((els) => els.map((e) => (e as HTMLElement).dataset.testid!.replace(/^(props|right)-tab-/, '')));
const row = (page: Page, name: string) => page.locator('[data-anim-layers] [data-testid="anim-layer"]').filter({ hasText: name });

test('T-ANIM-158 换工作区：各记各的布局，重启后还在；恢复默认；区域最大化再还原', async () => {
  let page = await open();
  const tl = async () => Math.round((await page.getByTestId('timeline-slot').boundingBox())!.height);
  await expect.poll(tl).toBe(280);
  await page.getByTestId('anim-ws-animate').click();
  await expect.poll(tl).toBeGreaterThan(330);
  await page.getByTestId('anim-ws-model').click();
  await expect.poll(tl).toBe(48);
  await page.getByTestId('anim-toggle-tracks').click();
  await expect.poll(tl).toBe(280);
  await page.getByTestId('anim-ws-code').click();
  await expect(page.getByTestId('anim-code')).toBeVisible();
  await page.getByTestId('anim-ws-layout').click();
  await expect(page.getByTestId('anim-code')).toHaveCount(0);

  // 最大化：预览占满，别的区域点不到；画布不重建
  await page.evaluate(() => { document.querySelector('canvas')!.dataset.mark = '1'; });
  const before = (await page.getByTestId('params-panel').boundingBox())!;
  await page.getByTestId('area-max-timeline').click();
  await expect.poll(async () => (await page.getByTestId('anim-ruler').boundingBox())!.width).toBeGreaterThan(before.x - 200);
  await page.getByTestId('area-max-timeline').click();
  await expect(page.getByTestId('panel-outliner')).toBeVisible();
  await page.getByTestId('area-max-preview').hover();
  await page.keyboard.press('`');
  await expect(page.getByTestId('area-max-preview')).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('`');
  await expect(page.getByTestId('area-max-preview')).toHaveAttribute('aria-pressed', 'false');
  expect(await page.locator('canvas[data-mark="1"]').count()).toBe(1);

  await page.getByTestId('anim-ws-model').click();
  await expect.poll(() => page.evaluate(() => window.allay.settings.get().then((s) => s.layout.anim.workspace))).toBe('model');
  await launched!.app.close();
  page = await open();
  await expect(page.getByTestId('anim-ws-model')).toHaveAttribute('aria-selected', 'true');
  await expect.poll(tl).toBe(280);
  await page.getByTestId('reset-layout').click();
  await expect.poll(tl).toBe(48);
});

test('T-ANIM-158 大纲：搜索留下上级、折叠、长列表只画看得见的行、选中的行滚到眼前', async () => {
  const page = await open();
  expect(await page.locator('[data-anim-layers] [data-testid="anim-layer"]').count()).toBeLessThan(60);
  await page.getByTestId('outliner-search').fill('主角');
  await expect(row(page, '主角')).toBeVisible();
  await expect(row(page, '人群')).toBeVisible();
  await expect(row(page, '标题')).toHaveCount(0);
  await page.getByTestId('outliner-search-clear').click();
  await row(page, '人群').getByTestId('anim-layer-fold').click();
  await expect(row(page, '主角')).toHaveCount(0);
  // 在时间轴里选末尾的图层：大纲自己滚过去
  await page.getByTestId('area-max-timeline').click();
  await page.locator('#anim-tracks').evaluate((el) => { let p: HTMLElement | null = el; while (p && p.scrollHeight <= p.clientHeight) p = p.parentElement; p!.scrollTop = 1e6; });
  await page.locator('#anim-tracks').getByText('方块 0', { exact: true }).click();
  await page.getByTestId('area-max-timeline').click();
  await expect(row(page, '方块 0')).toBeInViewport();
});

test('T-ANIM-158 属性按类别分页：只列有的类别，搜索跨页，换对象回到各自的页', async () => {
  const page = await open();
  await page.getByTestId('props-tab-document').click();
  expect(await tabs(page)).toEqual(['all', 'document', 'camera', 'params', 'output']);
  await row(page, '标题').click();
  expect(await tabs(page)).not.toContain('action');
  await page.getByTestId('props-tab-transform').click();
  await expect(page.getByTestId('anim-props')).toHaveAttribute('data-tab', 'transform');
  await row(page, '主角').click();
  expect(await tabs(page)).toContain('action');
  await expect(page.getByTestId('anim-props')).toHaveAttribute('data-tab', 'transform');
  await page.getByTestId('outliner-camera').click();
  await expect(page.getByTestId('anim-props')).toHaveAttribute('data-tab', 'camera');
  await row(page, '标题').click();
  await expect(page.getByTestId('anim-props')).toHaveAttribute('data-tab', 'transform');
  await page.getByTestId('props-search').fill('字号');
  await expect(page.getByTestId('anim-props').locator('[data-row]')).toHaveCount(1);
  await page.getByTestId('props-search').fill('');
  // 选中关键帧自动到关键帧页
  await page.locator('#anim-tracks').getByRole('button', { name: /处的关键帧/ }).first().click();
  await expect(page.getByTestId('anim-props')).toHaveAttribute('data-tab', 'keys');
});

test('T-ANIM-158 动作片段：只列角色；点一下放到播放头，拖到轨道上从松手处开始；一步撤销', async () => {
  const page = await open();
  await page.getByTestId('anim-view-clips').click();
  await expect(page.locator('#anim-tracks').getByText('标题', { exact: true })).toHaveCount(0);
  await row(page, '主角').click();
  const before = (await doc(page)).text;
  await page.getByTestId('clip-item-wave').click();
  await expect.poll(async () => (await doc(page)).text).not.toBe(before);
  await page.keyboard.press('Control+KeyZ');
  await expect.poll(async () => (await doc(page)).text).toBe(before);
  const from = (await page.getByTestId('clip-item-wave').boundingBox())!;
  const lane = (await page.locator('#anim-tracks').getByText('主角', { exact: true }).boundingBox())!;
  const ruler = (await page.getByTestId('anim-ruler').boundingBox())!;
  await page.mouse.move(from.x + 20, from.y + 10);
  await page.mouse.down();
  await page.mouse.move(ruler.x + ruler.width / 2, lane.y + lane.height / 2, { steps: 6 });
  await expect(page.getByTestId('clip-drag')).toHaveAttribute('data-ok', 'true');
  await page.mouse.up();
  await expect.poll(async () => Math.min(...[...(await doc(page)).text.matchAll(/"t":\s*([\d.]+)/g)].map((m) => Number(m[1])).filter((t) => t > 1.01))).toBeGreaterThan(1.4);
});

test('T-ANIM-158 最小窗口（1120×700）里每个工作区都不溢出，工作区条的按钮够得到', async () => {
  const page = await open();
  await launched!.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.setContentSize(1120, 700));
  await expect.poll(() => page.evaluate(() => innerWidth)).toBe(1120);
  for (const ws of ['layout', 'animate', 'model', 'light', 'code']) {
    await page.getByTestId(`anim-ws-${ws}`).click();
    const area = page.getByTestId('area-max-preview');
    await expect(area).toBeInViewport({ ratio: 1 });
    await expect(page.getByTestId('area-max-properties')).toBeInViewport({ ratio: 1 });
    await expect(page.getByTestId('reset-layout')).toBeInViewport({ ratio: 1 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  }
});
