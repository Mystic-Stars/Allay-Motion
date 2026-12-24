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
  expect(await reflected({ id: 'bot', type: 'model', model: BOT, size: 140, shatter: { at: 0.2, gravity: 0, lift: 0 }, props: { y: -110 } }), '模型').toBeGreaterThan(20);
});

/** 右手跟着一个会动的目标（goalSpeed 是一秒走多远），左手由骨骼图层直接转 */
const bot = (shatter: object | null, where: object, goalSpeed = 1500) => [
  { id: 'goal', name: 'goal', type: 'null', ...where, props: { x: 150, y: { keys: [{ t: 0, v: -200, ease: 'linear' }, { t: 1, v: goalSpeed - 200 }] }, z: 60 } },
  { id: 'bot', name: 'bot', type: 'model', model: BOT, size: 260, animation: 'walk', ...where, ...(shatter && { shatter }), props: { y: -220, rotY: 25 } },
  { id: 'reach', name: 'reach', type: 'bone', bone: 'armR', parent: 'bot', ik: { target: 'goal' }, props: {} },
  { id: 'arm', name: 'arm', type: 'bone', bone: 'armL', parent: 'bot', props: { rotZ: { keys: [{ t: 0, v: 0 }, { t: 0.4, v: 160 }] } } },
];
const floor = { id: 'floor', name: 'floor', type: 'block', block: 'test:brick', size: 1600, ...inScene, props: { y: -1020 } };
const drawn = { ...scene, look: { lines: {} } };

for (const [where, base, parent] of [['平面上', [], {}], ['三维场景里带影子和描边', [drawn, ...lights, floor], inScene]] as const) {
  test(`T-ANIM-108 模型在${where}碎裂：那一刻和没碎的一样（动作、骨骼、手脚目标、受光），乱序逐字节一致，预览与导出一致`, async () => {
    test.skip(!rt.stable, rt.summary);
    const code = await call('animCode', [...base, ...bot({ at: 0.2, ground: -220 }, parent)], extra);
    const r = await call('compFrames', code, '', OUT, N8, [3, 24, 12, 3, 12, 24], []);
    expect(r.phase, r.message).toBe('ok');
    const h = r.frames.map((x) => x.hash);
    expect(new Set(h).size).toBe(3);
    expect([h[3], h[4], h[5]]).toEqual([h[0], h[2], h[1]]);
    for (const p of await call('compPreviewVsExport', code, '', OUT, [12])) expect(Math.max(p.alpha, p.premul)).toBeLessThanOrEqual(1);
    const still = await call('compCompareCode', code, await call('animCode', [...base, ...bot(null, parent, 0)], extra), OUT, N1, [6]);
    expect(still[0]!.differing, '目标不动时手在别的地方').toBeGreaterThan(400);
    const [before, moment, after] = await call('compCompareCode', code, await call('animCode', [...base, ...bot(null, parent)], extra), OUT, N1, [3, 6, 12]);
    expect(before!.differing, '碎开以前').toBe(0);
    expect(moment!.differing, '碎开那一刻').toBeLessThan(200);
    expect(after!.differing, '碎开以后').toBeGreaterThan(5000);
  });
}

test('T-ANIM-153 分轴缩放、挤压拉伸过的（父级拉伸、自己转着，还有镜像）：碎开那一刻和没碎的一样', async () => {
  test.skip(!rt.stable, rt.summary);
  const group = { id: 'g', name: 'g', type: 'group', ...inScene, props: { scaleX: 1.3, stretch: 1.4 } };
  const layers = (shatter: object | null) => {
    const own = { parent: 'g', ...(shatter && { shatter }) };
    return [scene, ...lights, group,
      { id: 'cube', name: 'cube', type: 'block', block: 'test:brick', size: 160, ...own, props: { x: -300, rotY: 30, rotZ: 25, scaleY: 0.6 } },
      { id: 'flip', name: 'flip', type: 'block', block: 'test:brick', size: 160, ...own, props: { x: 0, y: -120, rotY: 30, scaleX: -1.4 } },
      { id: 'bot', name: 'bot', type: 'model', model: BOT, size: 160, ...own, props: { x: 0, y: 0, rotZ: 20, stretch: 0.7 } },
      { id: 'row', name: 'row', type: 'structure', structure: 'minecraft:test/row', size: 70, ...own, props: { x: 300, rotY: 20, scaleZ: 2 } },
    ];
  };
  const [moment, after] = await call('compCompareCode', await call('animCode', layers({ at: 0.2 }), extra), await call('animCode', layers(null), extra), OUT, N1, [6, 12]);
  expect(moment!.differing, '碎开那一刻').toBeLessThan(200);
  expect(after!.differing, '碎开以后').toBeGreaterThan(5000);
});

test('T-ANIM-117 T-ANIM-108 骨骼和目标由算式驱动、来源在别的子合成里：碎开那一刻和没碎的一样，乱序逐字节一致', async () => {
  test.skip(!rt.stable, rt.summary);
  const driven = (shatter: object | null, delay = 0.1) => [
    { id: 'late', name: 'late', type: 'group', composite: true, offset: 0.05, props: {} },
    { id: 'clock', name: 'clock', type: 'null', parent: 'late', props: { x: { keys: [{ t: 0, v: 0, ease: 'linear' }, { t: 1, v: 1500 }] } } },
    ...bot(shatter, {}).map((l) => (l.id === 'goal' ? { ...l, links: { y: { formula: `delay(a, ${delay}) - 200`, inputs: { a: { source: 'clock', prop: 'x' } } } } }
      : l.id === 'arm' ? { ...l, links: { rotZ: { formula: 'clamp(a * 0.4, 0, 160) + sin(t) * 20', inputs: { a: { source: 'clock', prop: 'x' } } } } } : l)),
  ];
  const code = await call('animCode', driven({ at: 0.2, ground: -220 }), extra);
  const r = await call('compFrames', code, '', OUT, N1, [12, 6, 3, 12], []);
  expect(r.phase, r.message).toBe('ok');
  expect(r.frames[3]!.hash).toBe(r.frames[0]!.hash);
  const whole = await call('animCode', driven(null), extra);
  const [before, moment, after] = await call('compCompareCode', code, whole, OUT, N1, [3, 6, 12]);
  expect(before!.differing, '碎开以前').toBe(0);
  expect(moment!.differing, '碎开那一刻').toBeLessThan(200);
  expect(after!.differing, '碎开以后').toBeGreaterThan(5000);
  const other = await call('compCompareCode', code, await call('animCode', driven(null, 0), extra), OUT, N1, [6]);
  expect(other[0]!.differing, '不延迟时手在别的地方').toBeGreaterThan(400);
});

test('T-ANIM-108 高质量渲染里模型的碎块照常：碎开那一刻和没碎的一样，散开以后和实时画的一致', async () => {
  test.setTimeout(120_000);
  test.skip(!rt.stable, rt.summary);
  const points = Array.from({ length: 80 }, (_, i): [number, number] => [265 + (i % 10) * 12, 95 + Math.floor(i / 10) * 18]);
  const traced = async (shatter: object | null, index: number) => {
    const [f] = await call('tracedFrames', await call('animCode', [scene, ...lights, floor, ...bot(shatter, inScene)], extra), '', OUT, [index], 16, points);
    expect(f!.reason, f!.message).toBeNull();
    return f!;
  };
  const far = (a: number[][], b: number[][]) => a.filter((p, i) => Math.max(...p.map((v, k) => Math.abs(v - b[i]![k]!))) > 40).length;
  const [whole, moment, later] = [await traced(null, 6), await traced({ at: 0.2 }, 6), await traced({ at: 0.2 }, 15)];
  expect(far(moment.traced, whole.traced), '碎开那一刻').toBeLessThan(5);
  expect(far(later.traced, later.realtime), '散开以后和实时画的一致').toBeLessThan(5);
  expect(far(later.traced, whole.traced), '确实散开了').toBeGreaterThan(8);
});

test('T-ANIM-108 开光影包时碎块和碎开以前一样由包来画，法线、切线跟着每一块转', async () => {
  test.skip(!rt.stable, rt.summary);
  // 只有几何程序的小光影：方块写绿，物品写蓝，模型写黄；切线和法线不垂直的地方写红
  const vertex = '#version 120\nattribute vec4 at_tangent;\nvarying float skew;\nvoid main(){skew=abs(dot(normalize(at_tangent.xyz),normalize(gl_Normal)));gl_Position=ftransform();}';
  const fragment = (color: string) => `#version 120\nvarying float skew;\nvoid main(){gl_FragData[0]=skew<0.05?vec4(${color},1.):vec4(1.,0.,0.,1.);}`;
  const shader = {
    settings: { enabled: true, packId: 'e'.repeat(64), name: 'Shards', options: {} },
    data: { mcVersion: 12101, textures: {}, files: { 'gbuffers_terrain.vsh': vertex, 'gbuffers_terrain.fsh': fragment('0.,1.,0.'), 'gbuffers_hand.vsh': vertex, 'gbuffers_hand.fsh': fragment('0.,0.,1.'), 'gbuffers_entities.vsh': vertex, 'gbuffers_entities.fsh': fragment('1.,1.,0.') } },
  };
  const points = Array.from({ length: 64 * 36 }, (_, i): [number, number] => [(i % 64) * 10 + 5, Math.floor(i / 64) * 10 + 5]);
  const layers = { cube: { type: 'block', block: 'test:brick' }, gem: { type: 'item', item: 'minecraft:diamond' }, bot: { type: 'model', model: BOT } };
  for (const [id, color] of [['cube', '0,255,0,255'], ['gem', '0,0,255,255'], ['bot', '255,255,0,255']] as const) {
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
