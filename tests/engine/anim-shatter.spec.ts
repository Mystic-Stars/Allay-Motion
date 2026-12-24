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
});

test('T-ANIM-108 开光影包时碎块和碎开以前一样由包来画，法线、切线跟着每一块转', async () => {
  test.skip(!rt.stable, rt.summary);
  // 只有几何程序的小光影：方块写绿，物品写蓝；切线和法线不垂直的地方写红
  const vertex = '#version 120\nattribute vec4 at_tangent;\nvarying float skew;\nvoid main(){skew=abs(dot(normalize(at_tangent.xyz),normalize(gl_Normal)));gl_Position=ftransform();}';
  const fragment = (color: string) => `#version 120\nvarying float skew;\nvoid main(){gl_FragData[0]=skew<0.05?vec4(${color},1.):vec4(1.,0.,0.,1.);}`;
  const shader = {
    settings: { enabled: true, packId: 'e'.repeat(64), name: 'Shards', options: {} },
    data: { mcVersion: 12101, textures: {}, files: { 'gbuffers_terrain.vsh': vertex, 'gbuffers_terrain.fsh': fragment('0.,1.,0.'), 'gbuffers_hand.vsh': vertex, 'gbuffers_hand.fsh': fragment('0.,0.,1.') } },
  };
  const points = Array.from({ length: 64 * 36 }, (_, i): [number, number] => [(i % 64) * 10 + 5, Math.floor(i / 64) * 10 + 5]);
  const layers = { cube: { type: 'block', block: 'test:brick' }, gem: { type: 'item', item: 'minecraft:diamond' } };
  for (const [id, color] of [['cube', '0,255,0,255'], ['gem', '0,0,255,255']] as const) {
    const code = await call('animCode', [scene, ...lights, { id, name: id, ...layers[id], size: 400, ...inScene, shatter: { at: 0.2, gravity: 0, lift: 0 }, props: { rotY: 30 } }], extra);
    // 第 3 帧还没碎，第 12 帧已经散开
    const r = await call('compFrames', code, '', OUT, N1, [3, 12], points, [], false, undefined, shader);
    expect(r.phase, r.message).toBe('ok');
    for (const f of r.frames) {
      const solid = f.pixels.filter((p) => p[3] === 255).map(String);
      expect(solid.length, `${id} 第 ${f.index} 帧`).toBeGreaterThan(20);
      expect(solid.filter((p) => p !== color), `${id} 第 ${f.index} 帧`).toEqual([]);
    }
  }
});
