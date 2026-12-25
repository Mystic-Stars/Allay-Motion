// 结构里的单个方块动起来（docs/animation-editor.md 12.12、docs/structures.md 6.6，T-ANIM-CELL）：文档 → 生成的模板 → 引擎 Worker。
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

const extra = { camera: { type: 'perspective', fov: 40 } };
const scene = { id: 's', name: 'S', type: 'group', composite: true, scene3d: true, props: {} };
const lights = [
  { id: 'sky', name: 'sky', type: 'light', kind: 'ambient', parent: 's', props: { intensity: 0.4 } },
  { id: 'sun', name: 'sun', type: 'light', kind: 'directional', castShadow: true, parent: 's', props: { rotX: 30, rotZ: 20 } },
];
const porch = (patch: object = {}) => ({ id: 'porch', name: 'porch', type: 'structure', structure: 'minecraft:test/porch', size: 220, ...patch, props: { y: -220, rotY: 25, rotX: 15 } });
const cell = (id: string, at: number[], props: object, patch: object = {}) => ({ id, name: id, type: 'cell', parent: 'porch', at, props, ...patch });
const keys = (...k: [number, number][]) => ({ keys: k.map(([t, v]) => ({ t, v })) });
const grid = Array.from({ length: 160 * 90 }, (_, i): [number, number] => [(i % 160) * 4 + 2, Math.floor(i / 160) * 4 + 2]);
const shot = async (layers: object[], frame = 6) => {
  const r = await call('compFrames', await call('animCode', layers, extra), '', OUT, N1, [frame], grid);
  expect(r.phase, r.message).toBe('ok');
  expect(r.warnings).toEqual([]);
  return r.frames[0]!.pixels;
};
const changed = (a: number[][], b: number[][], by = 6) => a.filter((p, i) => p.some((v, k) => Math.abs(v - b[i]![k]!) > by)).length;

for (const [where, base, parent] of [['平面上', [], {}], ['三维场景里', [scene, ...lights], { parent: 's' }]] as const) {
  test(`T-ANIM-CELL ${where}：不动时和原来的结构一样，箱子、门开合，移动、隐藏、换方块都画得出来，出了区间回到原样`, async () => {
    test.skip(!rt.stable, rt.summary);
    const plain = await shot([...base, porch(parent)]);
    expect(plain.filter((p) => p[3]! > 128).length).toBeGreaterThan(500);
    const look = (...cells: object[]) => shot([...base, porch(parent), ...cells]);
    // 单独画的格子和整个结构里的是同一份模型、同一套明暗，只差遮蔽和相接的边
    expect(changed(plain, await look(cell('c', [0, 0, 1], {}), cell('d', [1, 1, 1], {}))), '不动').toBeLessThan(30);
    const lid = await look(cell('c', [0, 0, 1], { open: 1 }));
    const door = await look(cell('d', [1, 1, 1], { open: 1 }));
    expect(changed(plain, lid), '箱子').toBeGreaterThan(80);
    expect(changed(plain, door), '门').toBeGreaterThan(80);
    // 写下半和写上半是同一扇门
    expect(changed(door, await look(cell('d', [1, 0, 1], { open: 1 })))).toBe(0);
    // 转到头和换成打开的状态是同一个样子。平面上的明暗是按面的朝向烘进去的，转过去的门带着关着时的明暗，不比
    if (base.length > 0) expect(changed(door, await look(cell('d', [1, 0, 1], {}, { state: { open: 'true' } })), 24), '开到头').toBeLessThan(60);
    // 藏起来的墙砖：后面透出来，旁边的方块补上露出来的面
    const holed = await look(cell('w', [2, 0, 0], { opacity: 0 }));
    expect(changed(plain, holed), '隐藏').toBeGreaterThan(40);
    expect(changed(plain, await look(cell('w', [2, 1, 0], { z: 1, rotY: 30 }))), '移动').toBeGreaterThan(80);
    expect(changed(plain, await look(cell('w', [2, 0, 0], {}, { block: 'test:leaf' }))), '换方块').toBeGreaterThan(40);
    expect(changed(plain, await look(cell('n', [2, 0, 1], {}, { block: 'test:plank' }))), '空的格子放上方块').toBeGreaterThan(80);
    expect(changed(plain, await look(cell('c', [0, 0, 1], { open: 1 }, { from: 1 }))), '区间外').toBeLessThan(30);
  });

  test(`T-ANIM-CELL ${where}：乱序、单独一帧逐字节一致；同一格几个图层叠加；和碎裂一起用时先动后碎`, async () => {
    test.skip(!rt.stable, rt.summary);
    const layers = [...base, porch(parent), cell('c', [0, 0, 1], { open: keys([0, 0], [1, 1]) }), cell('d', [1, 0, 1], { open: keys([0, 1], [1, 0]), y: keys([0, 0], [1, 0.5]) }), cell('w', [2, 1, 0], { opacity: keys([0, 1], [1, 0]), rotZ: keys([0, 0], [1, 40]) })];
    const code = await call('animCode', layers, extra);
    const r = await call('compFrames', code, '', OUT, N8, [3, 24, 12, 3, 12, 24], []);
    expect(r.phase, r.message).toBe('ok');
    const h = r.frames.map((x) => x.hash);
    expect(new Set(h).size).toBe(3);
    expect([h[3], h[4], h[5]]).toEqual([h[0], h[2], h[1]]);
    expect((await call('compFrames', code, '', OUT, N8, [24], [])).frames[0]!.hash, '单独画一帧').toBe(h[1]);
    // 两个图层各抬半格，等于一个图层抬一格
    const one = await shot([...base, porch(parent), cell('a', [0, 0, 1], { y: 1, open: 1 })]);
    expect(changed(one, await shot([...base, porch(parent), cell('a', [0, 0, 1], { y: 0.5 }), cell('b', [0, 0, 1], { y: 0.5, open: 1 })]), 2)).toBe(0);
    // 碎开以前照样开着，碎开以后和没有这个图层时一样飞；倒着取也一样
    const lid = cell('c', [0, 0, 1], { open: 1 });
    const broken = porch({ ...parent, shatter: { at: 0.4 } });
    expect(changed(await shot([...base, porch(parent), lid]), await shot([...base, broken, lid], 6)), '碎开前').toBeLessThan(30);
    expect(changed(await shot([...base, broken], 20), await shot([...base, broken, lid], 20)), '碎开后').toBe(0);
    const both = await call('compFrames', await call('animCode', [...base, broken, lid], extra), '', OUT, N1, [6, 20, 6, 20], []);
    expect([both.frames[2]!.hash, both.frames[3]!.hash]).toEqual([both.frames[0]!.hash, both.frames[1]!.hash]);
  });

  test(`T-ANIM-CELL ${where}：单独的方块图层也能开合`, async () => {
    test.skip(!rt.stable, rt.summary);
    const box = (props: object) => ({ id: 'box', name: 'box', type: 'block', block: 'minecraft:chest', state: { facing: 'south', type: 'single' }, size: 500, ...parent, props: { rotX: 20, rotY: 30, ...props } });
    const [closed, open, half] = [await shot([...base, box({ open: 0 })]), await shot([...base, box({ open: 1 })]), await shot([...base, box({ open: keys([0, 0], [0.4, 1]) })])];
    expect(changed(closed, open)).toBeGreaterThan(300);
    expect(changed(closed, half)).toBeGreaterThan(200);
    expect(changed(open, half)).toBeGreaterThan(100);
  });
}

test('T-ANIM-206 脚本写开合、裂纹，和打成关键帧的画面一样；没写到的门照自己原来的状态', async () => {
  test.skip(!rt.stable, rt.summary);
  const frames = async (layers: object[], script?: string) => {
    const r = await call('compFrames', await call('animCode', layers, { ...extra, ...(script !== undefined && { script: { code: script } }) }), '', OUT, N1, [12, 3], grid);
    expect(r.phase, r.message).toBe('ok');
    return r.frames.map((f) => f.pixels);
  };
  const box = (props: object) => ({ id: 'box', name: 'box', type: 'block', block: 'minecraft:chest', state: { facing: 'south', type: 'single' }, size: 200, props: { x: 380, rotX: 20, rotY: 30, ...props } });
  const line = { keys: [{ t: 0, v: 0, ease: 'linear' }, { t: 1, v: 1 }] };
  const still = [porch(), cell('c', [0, 0, 1], {}), cell('d', [1, 0, 1], {}, { state: { open: 'true' } }), box({})];
  const keyed = await frames([porch(), cell('c', [0, 0, 1], { open: line }), cell('d', [1, 0, 1], {}, { state: { open: 'true' } }), box({ open: line, crack: line })]);
  const scripted = await frames(still, `onFrame((t) => { layer('c').open = t; layer('box').open = t; layer('box').crack = t; });`);
  expect(changed(keyed[0]!, (await frames(still))[0]!)).toBeGreaterThan(80);
  expect(changed(keyed[0]!, scripted[0]!, 2)).toBeLessThan(5);
  expect(changed(keyed[1]!, scripted[1]!, 2)).toBeLessThan(5);
});

test('T-ANIM-CELL 光路追踪里画得出打开的箱子和门，和实时画面在同一个地方', async () => {
  test.setTimeout(120_000);
  const spots = grid.filter((_, i) => i % 7 === 0).map(([x, y]): [number, number] => [x / 2, y / 2]);
  const small = { width: 320, height: 180, fps: 30 };
  const at = async (open: number) => {
    const code = await call('animCode', [scene, ...lights, porch({ parent: 's' }), cell('c', [0, 0, 1], { open }), cell('d', [1, 0, 1], { open })], extra);
    const [f] = await call('tracedFrames', code, '', small, [3], 16, spots);
    expect(f!.reason, f!.message).toBeNull();
    return f!;
  };
  const [shut, open] = [await at(0), await at(1)];
  const moved = (a: number[][], b: number[][]) => a.map((p, i) => p.some((v, k) => Math.abs(v - b[i]![k]!) > 24));
  const [traced, realtime] = [moved(shut.traced, open.traced), moved(shut.realtime, open.realtime)];
  const n = realtime.filter(Boolean).length;
  expect(n).toBeGreaterThan(20);
  expect(traced.filter((v, i) => v && realtime[i]).length / n).toBeGreaterThan(0.6);
});
