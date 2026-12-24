// 碎裂在真的引擎里画出来（docs/animation-editor.md 第 14 节，T-ANIM-108）：文档 → 生成的模板 → 引擎 Worker。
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
const lights = [
  { id: 'sky', name: 'sky', type: 'light', kind: 'ambient', ...inScene, props: { intensity: 0.4 } },
  { id: 'sun', name: 'sun', type: 'light', kind: 'directional', castShadow: true, ...inScene, props: { rotX: 30, rotZ: 20 } },
];
const extra = { camera: { type: 'perspective', fov: 40 } };
/** 四种能碎的图层，都在 at 秒碎开；at 为 null 时不碎 */
const all = (at: number | null, where: object) => {
  const broken = at === null ? {} : { shatter: { at, ground: -400 } };
  return [
    { id: 'cube', name: 'cube', type: 'block', block: 'test:brick', size: 260, ...where, ...broken, props: { x: -550, rotY: 30 } },
    { id: 'gem', name: 'gem', type: 'item', item: 'minecraft:diamond', size: 260, ...where, ...broken, props: { x: -150 } },
    { id: 'word', name: 'word', type: 'text', text: 'AB', size: 24, ...where, ...broken, props: { x: 200 } },
    { id: 'row', name: 'row', type: 'structure', structure: 'minecraft:test/row', size: 90, ...where, ...broken, props: { x: 600, rotY: 20 } },
  ];
};

for (const [where, base, parent] of [['平面上', [], {}], ['三维场景里', [scene, ...lights], inScene]] as const) {
  test(`T-ANIM-108 ${where}碎裂：乱序、单独一帧逐字节一致，预览与导出一致，碎开以前和不碎时一样`, async () => {
    test.info().annotations.push({ type: 'rt-probe', description: rt.summary });
    test.skip(!rt.stable, rt.summary);
    const code = await call('animCode', [...base, ...all(0.2, parent)], extra);
    const r = await call('compFrames', code, '', OUT, N8, [3, 24, 12, 3, 12, 24], []);
    expect(r.phase, r.message).toBe('ok');
    const h = r.frames.map((x) => x.hash);
    expect(new Set(h).size).toBe(3);
    expect([h[3], h[4], h[5]]).toEqual([h[0], h[2], h[1]]);
    expect((await call('compFrames', code, '', OUT, N8, [24], [])).frames[0]!.hash, '单独画一帧').toBe(h[1]);
    for (const p of await call('compPreviewVsExport', code, '', OUT, [12])) {
      expect(p.nonEmpty).toBeGreaterThan(5000);
      expect(p.alpha).toBeLessThanOrEqual(1);
      expect(p.premul).toBeLessThanOrEqual(1);
    }
    // 第 3 帧还没碎；第 6 帧正好碎开，拼起来和没碎的只差切口上的取整
    const whole = await call('animCode', [...base, ...all(null, parent)], extra);
    const [before, moment] = await call('compCompareCode', code, whole, OUT, N1, [3, 6]);
    expect(before!.maxDiff, '碎开以前').toBeLessThanOrEqual(1);
    expect(moment!.differing / moment!.nonEmpty, '碎开那一刻').toBeLessThan(0.02);
  });
}

test('T-ANIM-114 场景里的立体字碎开：碎块有厚度、受光、投影子', async () => {
  test.skip(!rt.stable, rt.summary);
  await call('setFakeVanillaFont', true);
  try {
    const grid = Array.from({ length: 160 * 90 }, (_, i): [number, number] => [(i % 160) * 4 + 2, Math.floor(i / 160) * 4 + 2]);
    const wall = { id: 'wall', name: 'wall', type: 'block', block: 'test:brick', size: 1400, ...inScene, props: { z: -900 } };
    const shot = async (layers: object[]) => {
      const r = await call('compFrames', await call('animCode', [scene, ...layers], extra), '', OUT, N1, [15], grid);
      expect(r.phase, r.message).toBe('ok');
      expect(r.warnings).toEqual([]);
      return r.frames[0]!.pixels;
    };
    // 不往外飞、不转、不掉：碎了还在原地，侧着看才分得出厚薄
    const word = (depth: number, props: object = {}, shatter: object = {}) => ({ id: 'word', name: 'word', type: 'text', text: 'ABCD', size: 40, depth, ...inScene, shatter: { at: 0.1, speed: 0, lift: 0, gravity: 0, spin: 0, ...shatter }, props: { z: 200, ...props } });
    const inked = (px: number[][]) => px.filter((p) => p[3]! > 128).length;
    const [flat, thick] = [await shot([...lights, word(0, { rotY: 60 })]), await shot([...lights, word(6, { rotY: 60 })])];
    expect(inked(flat)).toBeGreaterThan(100);
    expect(inked(thick), '厚度').toBeGreaterThan(inked(flat) * 1.15);
    // 炸开的样子：和没碎时不同，灯暗了跟着暗
    const flying = (sun: number) => shot([{ id: 'sun', name: 'sun', type: 'light', kind: 'directional', ...inScene, props: { rotX: 90, intensity: sun } }, word(4, {}, { speed: 500, spin: 360 })]);
    const [bright, dim] = [await flying(1), await flying(0.2)];
    const total = (px: number[][]) => px.reduce((a, p) => a + (p[3]! > 128 ? p[1]! : 0), 0);
    expect(inked(bright)).toBeGreaterThan(100);
    expect(total(bright), '受光').toBeGreaterThan(total(dim) * 1.5);
    // 影子落在后面的墙上，字没盖住的地方变暗
    const alone = await shot([...lights, word(4, {}, { speed: 300 })]);
    const [bare, shaded] = [await shot([...lights, wall]), await shot([...lights, wall, word(4, {}, { speed: 300 })])];
    expect(bare.filter((p, i) => alone[i]![3] === 0 && p[1]! - shaded[i]![1]! > 8).length, '影子').toBeGreaterThan(20);
  } finally {
    await call('setFakeVanillaFont', false);
  }
});

test('T-ANIM-108 反光面里有碎块和特效的倒影', async () => {
  test.skip(!rt.stable, rt.summary);
  const water = { ...scene, look: { sky: {}, reflect: { kind: 'water', height: -200, ripple: 0 } } };
  // 画面最下面一截只有水面：东西都在它上方，这里变了就是倒影
  const points = Array.from({ length: 200 }, (_, i): [number, number] => [220 + (i % 20) * 10, 262 + Math.floor(i / 20) * 9]);
  const shown = async (layers: object[]) => {
    const r = await call('compFrames', await call('animCode', [water, ...lights, ...layers], extra), '', OUT, N1, [9], points);
    expect(r.phase, r.message).toBe('ok');
    return r.frames[0]!.pixels.map(String);
  };
  const empty = await shown([]);
  const reflected = async (layer: object) => (await shown([{ name: 'x', ...inScene, ...layer }])).filter((p, i) => p !== empty[i]).length;
  expect(await reflected({ id: 'cube', type: 'block', block: 'test:brick', size: 220, shatter: { at: 0.2, gravity: 0, lift: 0 }, props: {} }), '碎块').toBeGreaterThan(20);
  expect(await reflected({ id: 'smoke', type: 'fx', kind: 'smoke', speed: 0, gravity: 0, radius: 60, size: 120, prewarm: true, props: {} }), '烟').toBeGreaterThan(20);
  expect(await reflected({ id: 'beam', type: 'fx', kind: 'beam', size: 80, reach: 200, props: { x: -100, rotZ: -90 } }), '光束').toBeGreaterThan(10);
});
