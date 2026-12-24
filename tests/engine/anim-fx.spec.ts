// 特效图层在真的引擎里画出来（docs/animation-editor.md 第 13 节，T-ANIM-107）：文档 → 生成的模板 → 引擎 Worker。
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

const scene = { id: 's', name: 'S', type: 'group', composite: true, scene3d: true, props: {} };
const inScene = { parent: 's' };
const mover = { id: 'm', name: 'm', type: 'null', props: { x: { keys: [{ t: 0, v: -500 }, { t: 1, v: 500 }] } } };
const fx = (id: string, kind: string, props: object = {}, extra: object = {}) => ({ id, name: id, type: 'fx', kind, props, ...extra });
/** 五种特效一起，放在 parent 里（不写时在平面上） */
const all = (extra: object) => [
  { ...mover, ...extra },
  fx('boom', 'explosion', { x: -300 }, extra),
  fx('smoke', 'smoke', { x: 250, y: -300 }, extra),
  fx('spark', 'sparks', { y: -200 }, { prewarm: true, ...extra }),
  fx('trail', 'trail', {}, { target: 'm', ...extra }),
  fx('beam', 'beam', { x: 500, y: -500, draw: { keys: [{ t: 0, v: 0 }, { t: 0.5, v: 1 }] } }, { target: 'm', ...extra }),
];

for (const [where, layers] of [
  ['平面上', all({})],
  ['三维场景里', [scene, { id: 'sky', name: 'sky', type: 'light', kind: 'ambient', ...inScene, props: { intensity: 0.8 } }, { id: 'sun', name: 'sun', type: 'light', kind: 'directional', castShadow: true, ...inScene, props: { rotX: 30 } }, { id: 'wall', name: 'wall', type: 'block', block: 'test:brick', size: 300, ...inScene, props: { z: -200 } }, ...all(inScene)]],
] as const) {
  test(`T-ANIM-107 五种特效在${where}：乱序、重复画逐字节一致，预览与导出一致`, async () => {
    test.info().annotations.push({ type: 'rt-probe', description: rt.summary });
    test.skip(!rt.stable, rt.summary);
    const code = await call('animCode', [...layers], { camera: { type: 'perspective', fov: 40 } });
    const r = await call('compFrames', code, '', OUT, N8, [4, 20, 10, 4, 10, 20], []);
    expect(r.phase, r.message).toBe('ok');
    const h = r.frames.map((x) => x.hash);
    expect(new Set(h).size).toBe(3);
    expect([h[3], h[4], h[5]]).toEqual([h[0], h[2], h[1]]);
    const alone = await call('compFrames', code, '', OUT, N8, [20], []);
    expect(alone.frames[0]!.hash, '单独画一帧').toBe(h[1]);
    for (const p of await call('compPreviewVsExport', code, '', OUT, [10])) {
      expect(p.nonEmpty).toBeGreaterThan(5000);
      expect(p.alpha).toBeLessThanOrEqual(1);
      expect(p.premul).toBeLessThanOrEqual(1);
    }
  });
}

test('T-ANIM-107 场景里近处的方块挡住特效，特效不投影子', async () => {
  test.skip(!rt.stable, rt.summary);
  const sky = { id: 'sky', name: 'sky', type: 'light', kind: 'ambient', ...inScene, props: { intensity: 0.4 } };
  const sun = { id: 'sun', name: 'sun', type: 'light', kind: 'directional', castShadow: true, ...inScene, props: { rotX: 20 } };
  const block = (z: number, size: number) => ({ id: 'wall', name: 'wall', type: 'block', block: 'test:brick', size, ...inScene, props: { z } });
  const smoke = (y: number) => fx('smoke', 'smoke', { y }, { ...inScene, speed: 0, gravity: 0, radius: 40, size: 80, prewarm: true });
  const code = (layers: unknown[]) => call('animCode', layers, { camera: { type: 'perspective', fov: 40 } });
  const differing = async (wall: object, puff: object) => (await call('compCompareCode', await code([scene, sky, sun, wall]), await code([scene, sky, sun, wall, puff]), OUT, N1, [10]))[0]!.differing;
  expect(await differing(block(300, 500), smoke(0)), '躲在方块后面').toBe(0);
  expect(await differing(block(-600, 500), smoke(0)), '在方块前面').toBeGreaterThan(500);
  // 烟在画面上方以外，正好挡在太阳和方块之间：影子没有变
  expect(await differing(block(0, 300), smoke(900)), '头顶的烟').toBe(0);
});
