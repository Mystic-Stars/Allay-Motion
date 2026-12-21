import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { BACKFILL_BATCH, INITIAL_CARDS } from '../../apps/desktop/src/renderer/features/gallery/card-mount';
import { launchApp, makeUserDataDir, removeUserDataDir, ROOT } from './helpers';

// 性能第三轮（docs/decisions.md“性能第三轮”）在真的渲染进程里的回归测试：
// T-PERF-1 贴图 PNG 在解码 Worker 里解，和主线程直接 decodePng 逐字节一致；
// T-PERF-3 打开模板库时只同步挂上第一屏的完整卡片，其余空闲时分批补齐，最后每张都是完整卡片。
// 量数（长任务、耗时）写进注释，判定只看确定的东西（像素、张数）。

const ready = (page: Page) => page.waitForFunction(() => window.__allayTest?.previewUpToDate() === true, undefined, { timeout: 60_000 });

/** 内置层（生成脚本的产物）里的全部贴图 ID */
function builtinTextureIds(): string[] {
  const root = join(ROOT, 'resources/builtin-pack/assets/allay/textures');
  const walk = (dir: string, rel: string): string[] =>
    readdirSync(dir, { withFileTypes: true }).flatMap((d) => (d.isDirectory() ? walk(join(dir, d.name), `${rel}${d.name}/`) : d.name.endsWith('.png') ? [`allay:${rel}${d.name.slice(0, -4)}`] : []));
  return walk(root, '');
}

test('T-PERF-1 贴图 PNG 在解码 Worker 里解，像素和主线程 decodePng 逐字节一致', async () => {
  const dir = makeUserDataDir();
  const { app, page } = await launchApp(dir);
  try {
    await ready(page);
    const ids = builtinTextureIds();
    expect(ids.length).toBeGreaterThan(10);
    // 第一遍连带建 Worker、装载模块，先跑一遍热身，量数用后面那遍
    await page.evaluate((list) => window.__allayTest!.pngDecodeCheck(list, 1), ids);
    const r = await page.evaluate((list) => window.__allayTest!.pngDecodeCheck(list, 3), ids);
    const numbers = { count: r.results.length, workerMs: Math.round(r.workerMs), mainMs: Math.round(r.mainMs), workerMaxGap: Math.round(r.workerMaxGap), mainMaxGap: Math.round(r.mainMaxGap) };
    test.info().annotations.push({ type: 'decode', description: JSON.stringify(numbers) });
    console.log(`[T-PERF-1] ${JSON.stringify(numbers)}`);
    expect(r.results.length).toBe(ids.length);
    for (const x of r.results) expect(x.equal, x.id).toBe(true);
    // 引擎 Worker 之外多了一个解码 Worker；预览照常可用
    expect(await page.evaluate(() => window.__allayTest!.status().kind)).toBe('ready');
  } finally {
    await app.close();
    removeUserDataDir(dir);
  }
});

test('T-PERF-2 内嵌字体载荷交给引擎不再复制，@font-face 解析结果缓存命中', async () => {
  const dir = makeUserDataDir();
  const { app, page } = await launchApp(dir);
  try {
    await ready(page);
    const r = await page.evaluate(() => window.__allayTest!.embeddedSansCost(5));
    console.log(`[T-PERF-2] ${JSON.stringify(r)}`);
    test.info().annotations.push({ type: 'font', description: JSON.stringify(r) });
    expect(r).not.toBeNull();
    expect(r!.faces).toBeGreaterThan(100);
    expect(r!.copyMs).toBeLessThan(r!.cloneMs);
    expect(r!.parseCachedMs).toBeLessThan(r!.parseMs);
  } finally {
    await app.close();
    removeUserDataDir(dir);
  }
});

test('T-PERF-3 打开模板库：只同步挂上第一屏的完整卡片，其余分批补齐', async () => {
  const dir = makeUserDataDir();
  const { app, page } = await launchApp(dir);
  try {
    await ready(page);
    const total = (await page.evaluate(() => window.__allayTest!.templates())).length;
    const cards = page.locator('[data-testid="template-list"] [data-card-key] [data-testid^="template-"]');
    await expect(cards).toHaveCount(total, { timeout: 30_000 });
    await page.getByTestId('left-tab-presets').click();
    await expect(cards).toHaveCount(0);
    await page.waitForTimeout(300);
    // 点“模板”标签：点击那个任务结束时（React 同步提交以后、下一个任务之前）数完整卡片和占位
    const atClick = await page.evaluate(async () => {
      const obs: number[] = [];
      const po = new PerformanceObserver((l) => {
        for (const e of l.getEntries()) obs.push(Math.round(e.duration));
      });
      po.observe({ type: 'longtask' });
      const tab = document.querySelector<HTMLElement>('[data-testid="left-tab-templates"]')!;
      const t0 = performance.now();
      tab.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
      tab.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
      tab.dispatchEvent(new PointerEvent('pointerup', { bubbles: true }));
      tab.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
      tab.click();
      await Promise.resolve();
      const handlerMs = performance.now() - t0;
      const full = document.querySelectorAll('[data-testid="template-list"] [data-card-key] [data-testid^="template-"]').length;
      const wrappers = document.querySelectorAll('[data-testid="template-list"] [data-card-key]').length;
      await new Promise((r) => setTimeout(r, 1500));
      po.disconnect();
      return { full, wrappers, handlerMs: Math.round(handlerMs), longTasks: obs };
    });
    test.info().annotations.push({ type: 'open', description: JSON.stringify({ total, ...atClick }) });
    console.log(`[T-PERF-3] ${JSON.stringify({ total, ...atClick })}`);
    // 每张卡片的外层都在（占位撑着滚动高度），完整卡片只有第一屏
    expect(atClick.wrappers).toBe(total);
    expect(atClick.full).toBeGreaterThan(0);
    expect(atClick.full).toBeLessThanOrEqual(INITIAL_CARDS + 1);
    // 补齐以后每张都是完整卡片，占位都没了
    await expect(cards).toHaveCount(total, { timeout: 30_000 });
    await expect(page.locator('[data-card-placeholder]')).toHaveCount(0);
    expect(BACKFILL_BATCH).toBeLessThanOrEqual(40);

    // 键盘：从第一张一路 End 到最后一张，焦点落在挂上的完整卡片上
    await page.getByTestId('left-tab-presets').click();
    await page.getByTestId('left-tab-templates').click();
    const first = page.locator('[data-testid="template-list"] [data-card-key] button:not([disabled])').first();
    await first.focus();
    await page.keyboard.press('End');
    const lastKey = await page.evaluate(() => [...document.querySelectorAll<HTMLElement>('[data-testid="template-list"] [data-card-key]')].filter((el) => !el.querySelector('button[disabled]')).at(-1)!.dataset.cardKey);
    await expect.poll(() => page.evaluate(() => document.activeElement?.closest<HTMLElement>('[data-card-key]')?.dataset.cardKey ?? null)).toBe(lastKey);
  } finally {
    await app.close();
    removeUserDataDir(dir);
  }
});
