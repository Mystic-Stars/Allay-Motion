// pnpm test:engine：结构（docs/structures.md 11 的 T-STR-ENG）。假资源栈里的结构 minecraft:test/row 和虚构的模型
// （tests/engine/harness/fake-resources.ts），测试模板 m2-features 的 structure、structure-setblock 场景。
// 4 格沿 x 排开、每格 200 像素，正交相机看南面（面明暗 0.8）：格心在屏幕 x = 660、860、1060、1260，y = 540。
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';
import { _electron as electron, expect, test, type ElectronApplication, type Page } from '@playwright/test';
import type { Harness } from './harness/harness';

const ROOT = resolve(import.meta.dirname, '../..');
const ELECTRON = createRequire(join(ROOT, 'apps/desktop/package.json'))('electron') as string;

let app: ElectronApplication;
let page: Page;

test.beforeAll(async () => {
  const env: Record<string, string> = {};
  for (const [k, v] of Object.entries(process.env)) if (v !== undefined && k !== 'ELECTRON_RUN_AS_NODE' && k !== 'NODE_OPTIONS') env[k] = v;
  app = await electron.launch({ executablePath: ELECTRON, args: [join(import.meta.dirname, 'electron-main.mjs')], env });
  page = await app.firstWindow();
  await page.waitForFunction(() => window.harnessReady === true);
});

test.afterAll(async () => {
  await app?.close();
});

type Fn = { [K in keyof Harness]: Harness[K] extends (...a: infer A) => infer R ? (...a: A) => R : never };
function call<K extends keyof Harness>(name: K, ...args: Parameters<Fn[K]>): Promise<Awaited<ReturnType<Fn[K]>>> {
  return page.evaluate(
    ([n, a]) => (window.harness[n as keyof Harness] as (...x: unknown[]) => unknown)(...(a as unknown[])),
    [name, args] as const,
  ) as Promise<Awaited<ReturnType<Fn[K]>>>;
}

const HD = { width: 1920, height: 1080, fps: 20 };

function near(actual: number[], expected: number[], tol: number): void {
  expect(actual.length).toBe(expected.length);
  actual.forEach((v, i) => expect(Math.abs(v - expected[i]!), `channel ${i}: ${actual.join(',')} vs ${expected.join(',')}`).toBeLessThanOrEqual(tol));
}
/** 和引擎里一样：sRGB 系数先换到线性空间再乘，近似等于 sRGB 里直接乘 */
const shade = (c: [number, number, number], k: number) => c.map((v) => Math.round(v * k));
/** 南面的面明暗 0.8；容差 3 留给线性空间相乘的取整差（同 T-ITEM-GUI-ENG 的口径） */
const TOL = 3;

const POINTS: [number, number][] = [
  [660, 540], // 0 cube_a
  [860, 540], // 1 cube_b
  [1060, 600], // 2 下半砖的下半
  [1060, 480], // 2 下半砖上面：空
  [1260, 540], // 3 cube_a
  [860, 340], // 1 往上挪一格之后的位置
];

test('T-STR-ENG-1 结构按模型画：整方块、半砖、可选结构为 null、方块信息', async () => {
  const a = await call('fakeColor', 'test:block/cube_a');
  const b = await call('fakeColor', 'test:block/cube_b');
  const r = await call('scenario', 'structure', {}, HD, [0], POINTS);
  expect(r.warnings).toContain('structure:4x1x1:4:test:half');
  expect(r.warnings.some((w) => w.includes('should be null'))).toBe(false);
  const f = r.frames[0]!;
  near(f[0]!, [...shade(a, 0.8), 255], TOL);
  near(f[1]!, [...shade(b, 0.8), 255], TOL);
  near(f[2]!, [...shade(b, 0.8), 255], TOL);
  expect(f[3]![3]).toBe(0);
  near(f[4]!, [...shade(a, 0.8), 255], TOL);
  expect(f[5]![3]).toBe(0);
});

test('T-STR-ENG-2 同一帧画两次逐字节相同', async () => {
  const one = await call('scenario', 'structure-setblock', {}, HD, [0], POINTS);
  const two = await call('scenario', 'structure-setblock', {}, HD, [0], POINTS);
  expect(two.frames).toEqual(one.frames);
});

test('T-STR-ENG-3 逐方块变换：平移、看不见、半透明抖动', async () => {
  const a = await call('fakeColor', 'test:block/cube_a');
  const b = await call('fakeColor', 'test:block/cube_b');
  const dither: [number, number][] = Array.from({ length: 16 }, (_, i) => [600 + (i % 4), 500 + Math.floor(i / 4)]);
  const r = await call('scenario', 'structure-setblock', {}, HD, [0], [...POINTS, ...dither]);
  const f = r.frames[0]!;
  // 第 1 格挪到上面一格
  expect(f[1]![3]).toBe(0);
  near(f[5]!, [...shade(b, 0.8), 255], TOL);
  // 第 3 格看不见
  expect(f[4]![3]).toBe(0);
  // 第 0 格不透明度 0.5：4×4 的格子里一半像素被抖动丢掉（导出若有超采样，丢掉的会被平均成半透明），平均 alpha 约一半
  const block = f.slice(POINTS.length);
  const meanAlpha = block.reduce((s, px) => s + px[3]!, 0) / block.length;
  expect(meanAlpha).toBeGreaterThan(80);
  expect(meanAlpha).toBeLessThan(176);
  // 留下的像素颜色还是 cube_a（直通 alpha）
  for (const px of block.filter((p) => p[3]! > 200)) near(px.slice(0, 3), shade(a, 0.8), TOL);
});
