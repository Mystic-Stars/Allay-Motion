// 大动画用到才装（docs/02-engine.md 2.14）：720 个图层、180 个模型，分在 36 段里。动画和模型都用脚本生成。
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';
import { _electron as electron, expect, test, type ElectronApplication, type Page } from '@playwright/test';
import { robotModel } from '../unit/helpers/bbmodel-fixtures';
import type { Harness } from './harness/harness';

const ROOT = resolve(import.meta.dirname, '../..');
const ELECTRON = createRequire(join(ROOT, 'apps/desktop/package.json'))('electron') as string;
const OUT = { width: 320, height: 180, fps: 30 };
const SCENES = 36;
const LAYERS = 20;
const MODELS = 5;

let app: ElectronApplication;
let page: Page;

type Fn = { [K in keyof Harness]: Harness[K] extends (...a: infer A) => infer R ? (...a: A) => R : never };
function call<K extends keyof Harness>(name: K, ...args: Parameters<Fn[K]>): Promise<Awaited<ReturnType<Fn[K]>>> {
  return page.evaluate(
    ([n, a]) => (window.harness[n as keyof Harness] as (...x: unknown[]) => unknown)(...(a as unknown[])),
    [name, args] as const,
  ) as Promise<Awaited<ReturnType<Fn[K]>>>;
}

/** 第 s 段的第 m 个模型 */
const modelId = (s: number, m: number): string => (s * MODELS + m + 1).toString(16).padStart(64, '0');
const layers = Array.from({ length: SCENES }, (_, s) => [
  { id: `s${s}`, name: `s${s}`, type: 'group', composite: true, scene3d: true, from: s * 2, to: s * 2 + 2, props: {} },
  { id: `l${s}`, name: `l${s}`, type: 'light', kind: 'ambient', parent: `s${s}`, props: { intensity: 1 } },
  // 同一处叠着几个：谁盖住谁不能取决于谁先装好
  ...Array.from({ length: LAYERS - 2 }, (_, i) => ({ id: `m${s}-${i}`, name: `m${s}-${i}`, type: 'model', model: modelId(s, i % MODELS), size: 120, parent: `s${s}`, props: { x: (i % 6) * 160 - 400, y: -100 } })),
]).flat();
const doc = { duration: SCENES * 2, camera: { type: 'perspective', fov: 40 } };
/** 第 s 段中间的那一帧 */
const at = (s: number): number => (s * 2 + 1) * OUT.fps;
const used = (s: number): string[] => Array.from({ length: MODELS }, (_, m) => modelId(s, m));

let code: string;
test.beforeAll(async () => {
  const env: Record<string, string> = {};
  for (const [k, v] of Object.entries(process.env)) if (v !== undefined && k !== 'ELECTRON_RUN_AS_NODE' && k !== 'NODE_OPTIONS') env[k] = v;
  app = await electron.launch({ executablePath: ELECTRON, args: [join(import.meta.dirname, 'electron-main.mjs')], env });
  page = await app.firstWindow();
  await page.waitForFunction(() => window.harnessReady === true);
  const models: Record<string, string> = {};
  for (let s = 0; s < SCENES; s++) for (let m = 0; m < MODELS; m++) models[modelId(s, m)] = JSON.stringify(robotModel({ body: [40 + s * 5, 60 + m * 35, 200 - s * 4] }));
  await call('setFakeModels', models);
  expect(layers).toHaveLength(720);
  code = await call('animCode', layers, doc);
});
test.afterAll(async () => { await app?.close(); });

test('T-ENG-LAZY-1 装载时一个模型也不取，画到哪一段才取哪一段的；画面和先看过哪一段无关', async () => {
  const forward = await call('lazyFrames', code, OUT, [at(2), at(20), at(35), at(2)]);
  expect(forward.atLoad).toBe(0);
  expect(forward.steps.map((s) => [s.code, [...s.asked].sort()])).toEqual([[null, used(2)], [null, used(20)], [null, used(35)], [null, []]]);
  const [a, b, c, again] = forward.steps.map((s) => s.hash);
  expect(new Set([a, b, c]).size).toBe(3);
  expect(again).toBe(a);
  const back = await call('lazyFrames', code, OUT, [at(35), at(20), at(2)]);
  expect(back.steps.map((s) => s.hash)).toEqual([c, b, a]);
});

test('T-ENG-LAZY-2 取素材花的时间超过时限也不算卡死', async () => {
  const slow = await call('lazyFrames', code, OUT, [at(5)], { delay: 700 }, { exportFrame: 1500 });
  const plain = await call('lazyFrames', code, OUT, [at(5)]);
  expect(slow.steps[0]!.code).toBeNull();
  expect(slow.steps[0]!.hash).toBe(plain.steps[0]!.hash);
});

test('T-ENG-LAZY-3 有模型读的时候出错：那一帧报错，不画缺东西的画面；恢复以后画得和平常一样', async () => {
  const r = await call('lazyFrames', code, OUT, [at(7), at(8), at(7)], { broken: [modelId(7, 3)], heal: 2 });
  expect(r.steps.map((s) => s.code)).toEqual(['asset-failed', null, null]);
  const plain = await call('lazyFrames', code, OUT, [at(7)]);
  expect(r.steps[2]!.hash).toBe(plain.steps[0]!.hash);
});

test('T-ENG-LAZY-4 库里没有的模型不画，画到时给出警告', async () => {
  const lost = layers.map((l) => (l.id === 'm3-0' ? { ...l, model: 'f'.repeat(64) } : l));
  const r = await call('lazyFrames', await call('animCode', lost, doc), OUT, [at(2), at(3)]);
  expect(r.steps.map((s) => s.warnings)).toEqual([[], [`model ${'f'.repeat(64)} is not available`]]);
});
