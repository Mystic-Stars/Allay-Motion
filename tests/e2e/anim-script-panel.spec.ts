import { expect, test, type Page } from '@playwright/test';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { newAnimationDoc } from '../../apps/desktop/src/shared/animation/schema';
import { MAX_SCRIPT_CHARS } from '../../apps/desktop/src/shared/animation/script';
import { launchApp, layoutSettled, makeUserDataDir, removeUserDataDir, ROOT, type Launched } from './helpers';

// T-ANIM-185：代码面板的“脚本”页（docs/animation-editor.md 15.7）。从例子开始、边改边看、调参数、标记、撤销、代码窗口。

let launched: Launched | null = null;
let dir = '';
test.afterEach(async () => {
  await launched?.app.close();
  launched = null;
  removeUserDataDir(dir);
});

const ready = (page: Page) => page.waitForFunction(() => window.__allayTest?.previewUpToDate() === true, undefined, { timeout: 30_000 });
const hash = (page: Page, t: number) => page.evaluate((time) => window.__allayTest!.previewHash(time), t);
const shot = async (page: Page, name: string) => {
  if (process.env.ALLAY_SHOT) await page.screenshot({ path: join(process.env.ALLAY_SHOT, `${name}.png`) });
};
async function dispatch(page: Page, id: string, input?: unknown): Promise<unknown> {
  const r = await page.evaluate(({ id, input }) => window.__allayTest!.dispatch(id, input), { id, input });
  if (!r.ok) throw new Error(`${id}: ${r.message}`);
  return r.output;
}
const doc = {
  ...newAnimationDoc('Scripted', 'B', { blank: true, duration: 2 }),
  layers: [{ id: 'box', name: 'box', type: 'rect', width: 60, height: 60, color: '#33aaff', props: {} }],
};
const script = async (page: Page) => (JSON.parse(((await dispatch(page, 'animGet')) as { text: string }).text) as { script?: { code: string; values?: Record<string, unknown> } }).script;
const write = async (page: Page, editor: ReturnType<Page['locator']>, code: string) => {
  await editor.click();
  await page.keyboard.press('Control+a');
  await page.keyboard.insertText(code);
};

test('T-ANIM-185 脚本超限：停靠面板、独立窗口和普通文本框都明确拒绝整次输入，原稿可保存', async () => {
  dir = makeUserDataDir();
  const file = join(dir, 'draft.allay');
  launched = await launchApp(dir, { ALLAY_E2E_PROJECT_PATH: file });
  const { app, page } = launched;
  await ready(page);
  await page.evaluate(() => window.allay.settings.set({ language: 'en' }));
  await dispatch(page, 'animNew');
  const kept = 'onFrame(() => {});';
  await dispatch(page, 'animSetScript', { code: kept });
  await dispatch(page, 'animOpenScript');
  const before = await dispatch(page, 'animGet');
  const tooLong = 'x'.repeat(MAX_SCRIPT_CHARS + 1);
  if (existsSync(join(ROOT, 'packages/optional/code-editor/package.json'))) {
    const editor = page.getByTestId('anim-script-editor').locator('.cm-content');
    await expect(editor).toHaveText(kept);
    await write(page, editor, tooLong);
    await expect(page.getByTestId('notice')).toContainText(`${MAX_SCRIPT_CHARS} characters`);
    await expect(editor).toHaveText(kept);
    await page.keyboard.press('Control+s');
    expect(await dispatch(page, 'animGet')).toEqual(before);

    const opened = app.waitForEvent('window', { predicate: (p) => p.url().endsWith('/code.html') });
    await dispatch(page, 'animOpenCodeWindow');
    const win = await opened;
    await win.getByTestId('code-window-tab-script').click();
    const other = win.getByTestId('code-window-script').locator('.cm-content');
    await expect(other).toHaveText(kept);
    await write(win, other, tooLong);
    await expect(win.getByTestId('code-window-input-limit')).toContainText(`${MAX_SCRIPT_CHARS} characters`);
    await expect(other).toHaveText(kept);
    await win.keyboard.press('Control+s');
    await win.close();
    expect(await dispatch(page, 'animGet')).toEqual(before);
  }

  // 关闭可选编辑器，直接操作文本框。切换语言也能区分这里的新提醒和此前的提醒。
  await page.evaluate(() => window.allay.settings.set({ language: 'zh-CN', optionalModules: { 'code-editor': false } }));
  const plain = page.getByTestId('anim-code-plain');
  await expect(plain).toHaveValue(kept);
  await plain.fill(tooLong);
  await expect(page.getByTestId('notice')).toContainText(`${MAX_SCRIPT_CHARS} 个字符`);
  await expect(plain).toHaveValue(kept);
  expect(await dispatch(page, 'animGet')).toEqual(before);
  await dispatch(page, 'saveProject');
  await expect(page.getByTestId('project-dirty')).toHaveCount(0);
  expect(JSON.parse(readFileSync(file, 'utf8')).animation.script.code).toBe(kept);
});

test('T-ANIM-185 从例子开始写脚本：边改边看，参数在检查器里调，被控制的属性有标记，撤销回得去；代码窗口里也能改', async () => {
  test.setTimeout(120_000);
  dir = makeUserDataDir();
  launched = await launchApp(dir);
  const { app, page } = launched;
  await ready(page);
  await dispatch(page, 'animNew');
  await dispatch(page, 'animSetText', { text: JSON.stringify(doc) });
  await ready(page);
  await dispatch(page, 'animOpenScript');
  await expect(page.getByTestId('anim-code-tab-script')).toHaveAttribute('aria-selected', 'true');
  // 面板打开后预览变小：基准在这之后取
  await expect(page.getByTestId('script-examples')).toBeVisible();
  await ready(page);
  await layoutSettled(page);
  const plain = await hash(page, 1);
  await expect(page.getByTestId('script-example-orbit')).toBeDisabled();
  await page.getByTestId('script-example-swarm').click();
  await expect(page.getByTestId('script-examples')).toHaveCount(0);
  await ready(page);
  const swarm = await hash(page, 1);
  expect(swarm).not.toBe(plain);

  // 参数：改值不动脚本的文字，能恢复默认
  await page.getByTestId('props-tab-params').click();
  const speed = page.getByTestId('script-param-speed');
  await expect(speed).toBeVisible();
  await shot(page, 'panel-swarm');
  await dispatch(page, 'animSetScriptValue', { key: 'speed', value: 3 });
  await ready(page);
  expect(await hash(page, 1)).not.toBe(swarm);
  await page.getByTestId('script-param-reset-speed').click();
  await ready(page);
  expect(await hash(page, 1)).toBe(swarm);
  expect((await script(page))!.values).toBeUndefined();

  // 打字：停手就生效；写错了标出行列，画面留着
  const editor = page.getByTestId('anim-script-editor').locator('.cm-content');
  await write(page, editor, `const all = copies('box', 9);\nlog('nine');\nonFrame((t) => { for (const c of all) c.x = (c.index - 4) * 100; });`);
  await expect.poll(async () => (await script(page))?.code).toContain('nine');
  await expect(page.getByTestId('anim-script-log')).toHaveText('nine');
  await ready(page);
  const row = await hash(page, 1);
  expect(row).not.toBe(swarm);
  await write(page, editor, `const all = copies('box', 9);\nonFrame((t) => { for (const c of all) c.xx = 1; });`);
  await expect(page.getByTestId('anim-script-issue')).toContainText('2');
  await shot(page, 'panel-issue');
  expect(await hash(page, 1)).toBe(row);
  await write(page, editor, `onFrame((t) => { layer('box').x = 200; });`);
  await expect(page.getByTestId('anim-script-issue')).toHaveCount(0);

  // 标记：检查器里点它能回到脚本
  await page.getByTestId('anim-code-tab-doc').click();
  await page.getByTestId('anim-layer').first().click();
  await page.getByTestId('props-tab-all').click();
  await page.getByTestId('script-mark-x').first().click();
  await expect(page.getByTestId('anim-code-tab-script')).toHaveAttribute('aria-selected', 'true');
  await shot(page, 'panel-mark');

  // 代码窗口
  const opened = app.waitForEvent('window');
  await dispatch(page, 'animOpenCodeWindow');
  const win = await opened;
  await win.getByTestId('code-window-tab-script').click();
  const other = win.getByTestId('code-window-script').locator('.cm-content');
  await expect(other).toContainText("layer('box').x = 200");
  await write(win, other, `onFrame((t) => { layer('box').x = -200; });`);
  await expect.poll(async () => (await script(page))?.code).toContain('-200');
  await expect(editor).toContainText('-200');
  await shot(win, 'window-script');

  // 撤销一步步回到没有脚本
  await expect(async () => {
    await dispatch(page, 'undo');
    expect(await script(page)).toBeUndefined();
  }).toPass({ timeout: 20_000, intervals: [50] });
  await ready(page);
  expect(await hash(page, 1)).toBe(plain);
});

test('T-ANIM-187 100 份副本转成关键帧：换成普通图层，能手调，一步撤销回到脚本', async () => {
  test.setTimeout(120_000);
  dir = makeUserDataDir();
  launched = await launchApp(dir);
  const { page } = launched;
  await ready(page);
  await dispatch(page, 'animNew');
  const code = `const all = copies('box', 100);\nonFrame((t) => { for (const c of all) { const a = t * 2 + c.index * 0.4; c.x = Math.cos(a) * (200 + c.index * 6); c.y = Math.sin(a * 1.3) * 400; c.rotZ = t * 90; } });`;
  await dispatch(page, 'animSetText', { text: JSON.stringify({ ...doc, script: { code } }) });
  await dispatch(page, 'animOpenScript');
  await ready(page);
  await layoutSettled(page);
  const scripted = await hash(page, 1);
  await shot(page, 'bake-before');
  await page.getByTestId('script-bake').click();
  await shot(page, 'bake-dialog');
  await page.getByTestId('script-bake-run').click();
  await expect.poll(() => script(page), { timeout: 20_000 }).toBeUndefined();
  await expect(page.getByTestId('notice')).toContainText('100');
  await ready(page);
  await hash(page, 1);
  await shot(page, 'bake-after');
  const read = async () => JSON.parse(((await dispatch(page, 'animGet')) as { text: string }).text) as { layers: { id: string; type: string; props: Record<string, { keys: { t: number; v: number }[] }> }[] };
  const { layers } = await read();
  expect(layers).toHaveLength(101);
  const one = layers.find((l) => l.type === 'rect')!;
  // 手调一个关键帧：画面跟着变
  const before = await hash(page, 0);
  await dispatch(page, 'animSetText', { text: JSON.stringify({ ...(await read()), layers: layers.map((l) => (l === one ? { ...l, props: { ...l.props, x: { keys: l.props.x!.keys.map((k, i) => (i === 0 ? { ...k, v: k.v + 300 } : k)) } } } : l)) }) });
  await ready(page);
  expect(await hash(page, 0)).not.toBe(before);
  await dispatch(page, 'undo');
  await dispatch(page, 'undo');
  expect((await script(page))!.code).toBe(code);
  await ready(page);
  expect(await hash(page, 1)).toBe(scripted);
});
