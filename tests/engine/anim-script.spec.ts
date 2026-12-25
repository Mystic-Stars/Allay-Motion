// 动画脚本（docs/animation-editor.md 第 15 节，T-ANIM-182）：文档 → 生成的模板 → 引擎 Worker。
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';
import { _electron as electron, expect, test, type ElectronApplication, type Page } from '@playwright/test';
import type { Harness } from './harness/harness';
import { probeRenderTargets, type RtProbeVerdict } from './rt-probe';

const ROOT = resolve(import.meta.dirname, '../..');
const ELECTRON = createRequire(join(ROOT, 'apps/desktop/package.json'))('electron') as string;
const N1 = { subframes: 1, shutterAngle: 180 };
const N8 = { subframes: 8, shutterAngle: 180 };
const OUT = { width: 640, height: 360, fps: 30 };

let app: ElectronApplication;
let page: Page;
let rt: RtProbeVerdict;

test.beforeAll(async () => {
  const env: Record<string, string> = {};
  for (const [k, v] of Object.entries(process.env)) if (v !== undefined && k !== 'ELECTRON_RUN_AS_NODE' && k !== 'NODE_OPTIONS') env[k] = v;
  app = await electron.launch({ executablePath: ELECTRON, args: [join(import.meta.dirname, 'electron-main.mjs')], env });
  page = await app.firstWindow();
  await page.waitForFunction(() => window.harnessReady === true);
  rt = await probeRenderTargets(app, page);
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

const camera = { type: 'perspective', fov: 40 };
const code = (layers: object[], script?: string, extra: object = {}) => call('animCode', layers, { camera, ...(script !== undefined && { script: { code: script } }), ...extra });
const cube = (id: string, props: object = {}) => ({ id, name: id, type: 'block', block: 'test:brick', size: 60, props });
const FLY = `
const speed = param('speed', 1);
const cubes = copies('a', 100);
onFrame((t) => {
  for (const c of cubes) {
    const a = t * speed * 2 + c.index * 0.4;
    c.x = Math.cos(a) * (150 + c.index * 4);
    c.y = Math.sin(a * 1.3) * 300;
    c.rotY = t * 90 + random(c.index) * 360;
    c.opacity = 0.4 + 0.6 * random('o', c.index);
  }
  camera.x = Math.sin(t) * 200;
  camera.lookAt(0, 0, 0);
});`;

test('T-ANIM-182 100 个方块按脚本飞：乱序逐字节一致，预览与导出一致，运动模糊按子帧算', async () => {
  test.skip(!rt.stable, rt.summary);
  const c = await code([cube('a')], FLY);
  const r = await call('compFrames', c, '', OUT, N8, [3, 24, 12, 3, 12, 24], []);
  expect(r.phase, r.message).toBe('ok');
  const h = r.frames.map((x) => x.hash);
  expect(new Set(h).size).toBe(3);
  expect([h[3], h[4], h[5]]).toEqual([h[0], h[2], h[1]]);
  for (const p of await call('compPreviewVsExport', c, '', OUT, [12])) expect(Math.max(p.alpha, p.premul)).toBeLessThanOrEqual(1);
});

test('T-ANIM-182 脚本写的和关键帧写的是同一张画；没用到的脚本不改变画面', async () => {
  test.skip(!rt.stable, rt.summary);
  const ramp = { keys: [{ t: 0, v: -300, ease: 'linear' }, { t: 1, v: 300 }] };
  const keys = await code([cube('a', { x: ramp }), cube('b', { y: 100 })]);
  for (const script of [`onFrame((t) => { layer('a').x = -300 + 600 * Math.min(1, t); });`, 'onFrame(() => {});']) {
    const props = script.includes('layer') ? {} : { x: ramp };
    for (const f of await call('compCompareCode', keys, await code([cube('a', props), cube('b', { y: 100 })], script), OUT, N1, [0, 7, 20])) expect(f.differing, `${script} 第 ${f.index} 帧`).toBe(0);
  }
});

test('T-ANIM-182 文字的副本各走各的；死循环停下后引擎还能用', async () => {
  test.skip(!rt.stable, rt.summary);
  const stuck = await code([cube('a')], 'onFrame((t) => {\n  while (t > 0.9 && t < 0.95) {}\n});').then((c) => call('compFrames', c, '', OUT, N1, [0, 28, 3], [], [], true));
  expect(stuck.phase).toBe('ok');
  expect(stuck.frames.map((f) => f.error ?? '')).toEqual(['', expect.stringContaining('line 2'), '']);
  const text = { id: 't', name: 't', type: 'text', text: 'A', size: 8, props: {} };
  const many = await call('compFrames', await code([text], `const c = copies('t', 4, { delay: 0.1 }); onFrame((t) => { c.forEach((k, i) => { k.x = i * 120 - 180; k.scale = 1 + t * i; }); });`), '', OUT, N1, [2, 20, 2], []);
  expect(many.phase, many.message).toBe('ok');
  expect(many.frames[0]!.hash).toBe(many.frames[2]!.hash);
  expect(many.frames[0]!.hash).not.toBe(many.frames[1]!.hash);
});
