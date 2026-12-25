import { expect, test, type Page } from '@playwright/test';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { launchApp, layoutSettled, makeUserDataDir, removeUserDataDir, rendererOf, ROOT, type Launched } from './helpers';
import { isSoftwareRenderer } from '../engine/software';

// 动画代码面板（docs/animation-editor.md 6.11）：不需要开发模式；打字的手感——光标不跳、组字不被打断、写错保留画面、停手很快生效。

/** 看构建时的目录里有没有编辑器模块，不看应用自己报的结果（pnpm check:removable 会把它拆掉再跑） */
const HAS_CODE_EDITOR = existsSync(join(ROOT, 'packages/optional/code-editor/package.json'));

let launched: Launched | null = null;
let dir = '';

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

const stored = async (page: Page) => (await dispatch(page, 'animGet')) as { text: string; valid: boolean };
const duration = (page: Page, d: number) => page.waitForFunction((x) => window.__allayTest!.transport().duration === x, d, { timeout: 10_000 });

async function open(): Promise<Page> {
  dir = makeUserDataDir();
  launched = await launchApp(dir);
  const { page } = launched;
  await ready(page);
  await dispatch(page, 'animNew', { name: 'Code' });
  await ready(page);
  await page.getByTestId('anim-ws-code').click();
  await expect(page.getByTestId('anim-code')).toBeVisible();
  return page;
}

/** 编辑区里能打字的元素 */
const area = (page: Page) => (HAS_CODE_EDITOR ? page.getByTestId('anim-code-editor').locator('.cm-content') : page.getByTestId('anim-code-plain'));

/** 把光标放到 needle 后面 */
async function caretAfter(page: Page, needle: string): Promise<void> {
  await area(page).focus();
  if (!HAS_CODE_EDITOR) {
    await area(page).evaluate((el, n) => {
      const a = el as HTMLTextAreaElement;
      const at = a.value.indexOf(n) + n.length;
      a.setSelectionRange(at, at);
    }, needle);
    return;
  }
  await area(page).evaluate((el, n) => {
    const walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    const line = [...el.querySelectorAll('.cm-line')].find((l) => l.textContent.includes(n))!;
    let left = line.textContent.indexOf(n) + n.length;
    walk.currentNode = line;
    for (let node = walk.nextNode(); node; node = walk.nextNode()) {
      const len = node.textContent!.length;
      if (left <= len) {
        getSelection()!.setBaseAndExtent(node, left, node, left);
        return;
      }
      left -= len;
    }
  }, needle);
  await page.waitForTimeout(50);
}

/** 光标前面的几个字 */
const beforeCaret = (page: Page, n: number) =>
  page.evaluate((n) => {
    const el = document.activeElement;
    if (el instanceof HTMLTextAreaElement) return el.value.slice(el.selectionStart - n, el.selectionStart);
    const s = getSelection()!;
    const line = (s.focusNode instanceof Element ? s.focusNode : s.focusNode!.parentElement)!.closest('.cm-line')!;
    const r = document.createRange();
    r.setStart(line, 0);
    r.setEnd(s.focusNode!, s.focusOffset);
    return r.toString().slice(-n);
  }, n);

test('T-ANIM-98 不开开发模式也能改动画代码：有“代码”工作区，打开就是完整的编辑器；写错标出位置、画面不变；连着打字算一步撤销', async () => {
  const page = await open();
  await expect(page.getByTestId('anim-ws-code')).toContainText(/代码|Code/);
  await expect(page.getByTestId('anim-ws-code')).toHaveAttribute('aria-selected', 'true');
  // 开发模式仍关着：写模板用的东西没有跟着出来
  await expect(page.getByTestId('status-dev-mode')).toHaveCount(0);
  await expect(page.getByTestId('left-tab-dev')).toHaveCount(0);
  expect((await page.evaluate(() => window.__allayTest!.optionalModules())).active).toEqual([]);
  if (HAS_CODE_EDITOR) {
    await expect(area(page)).toBeVisible();
    await expect(page.getByTestId('anim-code-plain')).toHaveCount(0);
    await expect(page.getByTestId('anim-code-editor').locator('.cm-lineNumbers')).toBeVisible();
    // 高亮：字符串、数字和标点不是一个颜色
    const colors = await area(page).evaluate((el) => new Set([...el.querySelectorAll('.cm-line span')].map((s) => getComputedStyle(s).color)).size);
    expect(colors).toBeGreaterThan(2);
  } else await expect(page.getByTestId('anim-code-plain')).toBeVisible();

  // 一个字一个字地打，中间停几次：时长变成 2.75，光标还在打的地方，撤销一次就全回去
  const start = await stored(page);
  await caretAfter(page, '"duration": 2');
  for (const c of '.75') {
    await page.keyboard.type(c);
    await page.waitForTimeout(150);
  }
  await duration(page, 2.75);
  expect(await beforeCaret(page, 4)).toBe('2.75');
  await page.keyboard.press('Control+z');
  await duration(page, 2);
  expect((await stored(page)).text).toBe(start.text);
  await page.keyboard.press('Control+Shift+Z');
  await duration(page, 2.75);

  // 写错：说出哪里错，画面还是上一份；改对了错误就没了
  await ready(page);
  await layoutSettled(page);
  const good = await page.evaluate(() => window.__allayTest!.previewHash(0.5));
  await caretAfter(page, '"duration": 2.75');
  await page.keyboard.type(' oops');
  await expect(page.getByTestId('anim-code-issues')).toBeVisible();
  if (HAS_CODE_EDITOR) await expect(page.getByTestId('anim-code-editor').locator('.cm-lintRange-error, .cm-lint-marker-error').first()).toBeVisible();
  expect((await stored(page)).valid).toBe(false);
  expect(await page.evaluate(() => window.__allayTest!.previewHash(0.5))).toBe(good);
  for (let i = 0; i < 5; i++) await page.keyboard.press('Backspace');
  await expect(page.getByTestId('anim-code-issues')).toHaveCount(0);

  // 在画面那边改：代码换上新的，光标留在原处
  await dispatch(page, 'animAddLayer', { type: 'text' });
  await expect.poll(async () => (await stored(page)).text.includes('"type": "text"')).toBe(true);
  expect(await beforeCaret(page, 4)).toBe('2.75');

  // 回到别的工作区就收起
  await page.getByTestId('anim-ws-layout').click();
  await expect(page.getByTestId('anim-code')).toHaveCount(0);
});

test('T-ANIM-99 输入法组字时不交半截内容，画面那边改了也不打断；组完一次生效', async () => {
  const page = await open();
  const name = '"name": "Code';
  await caretAfter(page, name);
  const cdp = await page.context().newCDPSession(page);
  const before = (await stored(page)).text;
  for (const s of ['f', 'fa', 'fang', 'fang kuai']) {
    await cdp.send('Input.imeSetComposition', { text: s, selectionStart: s.length, selectionEnd: s.length });
    await page.waitForTimeout(120);
  }
  // 停得比生效的时间久，工程里仍是原来的
  await page.waitForTimeout(600);
  expect((await stored(page)).text).toBe(before);
  // 组字途中别处改了文档：组字还在
  await dispatch(page, 'animAddLayer', { type: 'rect' });
  await page.waitForTimeout(200);
  expect(await beforeCaret(page, 9)).toBe('fang kuai');
  await cdp.send('Input.insertText', { text: '方块' });
  await expect.poll(async () => (await stored(page)).text.includes(`${name}方块"`)).toBe(true);
  expect(await beforeCaret(page, 2)).toBe('方块');
});

test('T-ANIM-100 从停手到画面变化很快；大工程里连着打字不卡', async () => {
  test.setTimeout(240_000);
  const page = await open();
  const software = isSoftwareRenderer(await rendererOf(page));
  const layers = Array.from({ length: 64 }, (_, i) => ({ id: `l${i}`, name: `L${i}`, type: 'rect', width: 60, height: 40, color: '#3CB7F4', props: { x: { keys: Array.from({ length: 12 }, (_, k) => ({ t: k * 0.15, v: i * 10 + (k % 2) * 50 })) }, y: (i % 8) * 60 } }));
  const measure = async (label: string) => {
    const waits: number[] = [];
    const gaps: number[] = [];
    for (let round = 0; round < 8; round++) {
      await caretAfter(page, '"duration": 2');
      await page.evaluate(() => {
        const w = window as unknown as { __m: { key: number; gaps: number[]; on: boolean } };
        w.__m = { key: 0, gaps: [], on: true };
        window.addEventListener('keydown', () => (w.__m.key = performance.now()), true);
        let last = performance.now();
        const tick = () => {
          const now = performance.now();
          w.__m.gaps.push(now - last);
          last = now;
          if (w.__m.on) requestAnimationFrame(tick);
        };
        requestAnimationFrame(tick);
      });
      await page.keyboard.type(`.${round + 1}25`, { delay: 60 });
      const r = await page.evaluate(async (target) => {
        const w = window as unknown as { __m: { key: number; gaps: number[]; on: boolean } };
        while (window.__allayTest!.transport().duration !== target || !window.__allayTest!.previewUpToDate()) await new Promise((r) => requestAnimationFrame(r));
        w.__m.on = false;
        return { wait: performance.now() - w.__m.key, gaps: w.__m.gaps };
      }, Number(`2.${round + 1}25`));
      waits.push(r.wait);
      gaps.push(...r.gaps);
      await page.keyboard.press('Control+z');
      await duration(page, 2);
      await ready(page);
    }
    waits.sort((a, b) => a - b);
    gaps.sort((a, b) => a - b);
    const out = { wait: Math.round(waits[waits.length >> 1]!), worst: Math.round(waits.at(-1)!), gapMax: Math.round(gaps.at(-1)!) };
    console.log(`[anim-code] ${label}: 停手到画面 ${out.wait} ms（最慢 ${out.worst}），打字期间界面最长停顿 ${out.gapMax} ms`);
    return out;
  };
  const small = await measure('示例动画');
  const doc = JSON.parse((await stored(page)).text) as Record<string, unknown>;
  await dispatch(page, 'animSetText', { text: JSON.stringify({ ...doc, layers }, null, 2) });
  await ready(page);
  const big = await measure('64 层 × 12 键');
  if (software) return;
  expect(small.wait).toBeLessThan(300);
  expect(big.wait).toBeLessThan(700);
});
