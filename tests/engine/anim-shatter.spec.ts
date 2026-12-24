// 碎裂在真的引擎里画出来（docs/animation-editor.md 第 14 节，T-ANIM-108）：文档 → 生成的模板 → 引擎 Worker。
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';
import { _electron as electron, expect, test, type ElectronApplication, type Page } from '@playwright/test';
import { robotModel } from '../unit/helpers/bbmodel-fixtures';
import type { Harness } from './harness/harness';
import { probeRenderTargets, type RtProbeVerdict } from './rt-probe';

const ROOT = resolve(import.meta.dirname, '../..');
const ELECTRON = createRequire(join(ROOT, 'apps/desktop/package.json'))('electron') as string;
const N1 = { subframes: 1, shutterAngle: 180 };
const N8 = { subframes: 8, shutterAngle: 180 };
const OUT = { width: 640, height: 360, fps: 30 };

const BOT = 'a'.repeat(64);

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
  await call('setFakeModels', { [BOT]: JSON.stringify(robotModel()) });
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
    // 三维场景里不能放文字
    ...('parent' in where ? [] : [{ id: 'word', name: 'word', type: 'text', text: 'AB', size: 24, ...broken, props: { x: 200 } }]),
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
  expect(await reflected({ id: 'bot', type: 'model', model: BOT, size: 140, shatter: { at: 0.2, gravity: 0, lift: 0 }, props: { y: -110 } }), '模型').toBeGreaterThan(20);
});

const bot = (shatter: object | null, where: object) => [
  { id: 'bot', name: 'bot', type: 'model', model: BOT, size: 260, animation: 'walk', ...where, ...(shatter && { shatter }), props: { y: -220, rotY: 25 } },
  { id: 'arm', name: 'arm', type: 'bone', bone: 'armR', parent: 'bot', props: { rotZ: { keys: [{ t: 0, v: 0 }, { t: 0.4, v: 160 }] } } },
];
const floor = { id: 'floor', name: 'floor', type: 'block', block: 'test:brick', size: 1600, ...inScene, props: { y: -1020 } };
const drawn = { ...scene, look: { lines: {} } };

for (const [where, base, parent] of [['平面上', [], {}], ['三维场景里带影子和描边', [drawn, ...lights, floor], inScene]] as const) {
  test(`T-ANIM-108 模型在${where}碎裂：那一刻和没碎的一样（姿势、受光），乱序逐字节一致，预览与导出一致`, async () => {
    test.skip(!rt.stable, rt.summary);
    const code = await call('animCode', [...base, ...bot({ at: 0.2, ground: -220 }, parent)], extra);
    const r = await call('compFrames', code, '', OUT, N8, [3, 24, 12, 3, 12, 24], []);
    expect(r.phase, r.message).toBe('ok');
    const h = r.frames.map((x) => x.hash);
    expect(new Set(h).size).toBe(3);
    expect([h[3], h[4], h[5]]).toEqual([h[0], h[2], h[1]]);
    for (const p of await call('compPreviewVsExport', code, '', OUT, [12])) expect(Math.max(p.alpha, p.premul)).toBeLessThanOrEqual(1);
    const [before, moment, after] = await call('compCompareCode', code, await call('animCode', [...base, ...bot(null, parent)], extra), OUT, N1, [3, 6, 12]);
    expect(before!.differing, '碎开以前').toBe(0);
    expect(moment!.differing, '碎开那一刻').toBeLessThan(200);
    expect(after!.differing, '碎开以后').toBeGreaterThan(5000);
  });
}

test('T-ANIM-108 高质量渲染里模型的碎块照常：碎开那一刻和没碎的一样，之后散开', async () => {
  test.setTimeout(120_000);
  test.skip(!rt.stable, rt.summary);
  const points = Array.from({ length: 80 }, (_, i): [number, number] => [265 + (i % 10) * 12, 95 + Math.floor(i / 10) * 18]);
  const traced = async (shatter: object | null, index: number) => {
    const [f] = await call('tracedFrames', await call('animCode', [scene, ...lights, floor, ...bot(shatter, inScene)], extra), '', OUT, [index], 16, points);
    expect(f!.reason, f!.message).toBeNull();
    return f!.traced;
  };
  const far = (a: number[][], b: number[][]) => a.filter((p, i) => Math.max(...p.map((v, k) => Math.abs(v - b[i]![k]!))) > 40).length;
  const [whole, moment, later] = [await traced(null, 6), await traced({ at: 0.2 }, 6), await traced({ at: 0.2 }, 15)];
  expect(far(moment, whole)).toBeLessThan(5);
  expect(far(later, whole)).toBeGreaterThan(20);
});
