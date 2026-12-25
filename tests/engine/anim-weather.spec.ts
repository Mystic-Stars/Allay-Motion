// 天气（docs/animation-editor.md 13.5，T-ANIM-WEATHER）：屋顶下面不下，大小能打关键帧，闪电照亮场景，乱序取帧一样。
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
const lights = [{ id: 'sky', name: 'sky', type: 'light', kind: 'ambient', parent: 's', props: { intensity: 1 } }];
const grid = Array.from({ length: 160 * 90 }, (_, i): [number, number] => [(i % 160) * 4 + 2, Math.floor(i / 160) * 4 + 2]);
const shot = async (layers: object[], frame = 6) => {
  const r = await call('compFrames', await call('animCode', layers, extra), '', OUT, N1, [frame], grid);
  expect(r.phase, r.message).toBe('ok');
  return r.frames[0]!.pixels;
};
const changed = (a: number[][], b: number[][], by = 6) => a.filter((p, i) => p.some((v, k) => Math.abs(v - b[i]![k]!) > by)).length;
const at = (x: number, y: number) => Math.floor(y / 4) * 160 + Math.floor(x / 4);

const wet = (patch: object = {}, props: object = {}) => ({ id: 'w', name: 'w', type: 'fx', kind: 'rain', color: '#FFFFFF', overcast: 0, splash: 0, count: 8000, parent: 's', ...patch, props });
const right = (p: number[][]) => p.filter((_, i) => i % 160 > 84);
const left = (p: number[][]) => p.filter((_, i) => i % 160 < 76);

test('T-ANIM-WEATHER 结构下面不下雨，外面照样下；大小为 0 时什么都没有', async () => {
  test.skip(!rt.stable, rt.summary);
  // 一大块顶盖在右半边，左边露天；顶在画面外
  const roof = { id: 'row', name: 'row', type: 'structure', structure: 'minecraft:test/row', size: 4000, parent: 's', props: { x: 8000, y: 1300 } };
  const [empty, rain] = [await shot([scene, ...lights, roof]), await shot([scene, ...lights, roof, wet()])];
  expect(changed(left(empty), left(rain))).toBeGreaterThan(200);
  expect(changed(right(empty), right(rain))).toBeLessThan(changed(left(empty), left(rain)) * 0.05);
  expect(changed(right(empty), right(await shot([scene, ...lights, wet()])))).toBeGreaterThan(200);
  expect(await shot([scene, ...lights, roof, wet({}, { amount: 0 })])).toEqual(empty);
  // 雪、平面上的雨也画得出来
  expect(changed(left(empty), left(await shot([scene, ...lights, roof, wet({ kind: 'snow', splash: undefined })])))).toBeGreaterThan(100);
  expect(changed(await shot([]), await shot([{ ...wet(), parent: undefined }]))).toBeGreaterThan(200);
});

test('T-ANIM-WEATHER 落在结构上和图层高度上溅起水花；天阴时太阳变弱；乱序逐字节一致', async () => {
  test.skip(!rt.stable, rt.summary);
  const sun = { id: 'sun', name: 'sun', type: 'light', kind: 'directional', parent: 's', props: { rotX: 40, intensity: 1 } };
  const floor = { id: 'row', name: 'row', type: 'structure', structure: 'minecraft:test/row', size: 300, parent: 's', props: { y: -500 } };
  const low = { y: -500 };
  const base = [scene, ...lights, sun, floor];
  const only = { count: 1, speed: 0 };
  const dry = await shot([...base, wet(only, low)]);
  expect(changed(dry, await shot([...base, wet({ ...only, splash: 4000 }, low)]))).toBeGreaterThan(15);
  expect(changed(await shot([scene, ...lights, wet(only, low)]), await shot([scene, ...lights, wet({ ...only, splash: 4000, ground: true }, low)]))).toBeGreaterThan(60);
  const mean = (p: number[][]) => p.reduce((s, q) => s + q[0]! + q[1]! + q[2]!, 0) / p.length;
  expect(mean(await shot([...base, wet({ ...only, overcast: 1 }, low)]))).toBeLessThan(mean(dry) - 1);
  const code = await call('animCode', [...base, wet({ splash: 500, overcast: 0.5 }, { ...low, rotZ: 10, amount: { keys: [{ t: 0, v: 0 }, { t: 1, v: 1 }] } }), { id: 'l', name: 'l', type: 'fx', kind: 'lightning', parent: 's', every: 0.5, radius: 300, props: { y: -300, z: -800 } }], extra);
  const run = async (frames: number[]) => {
    const r = await call('compFrames', code, '', OUT, N8, frames, grid);
    expect(r.phase, r.message).toBe('ok');
    return new Map(frames.map((f, i) => [f, r.frames[i]!.pixels]));
  };
  const [a, b] = [await run([1, 16, 40]), await run([40, 1, 16])];
  for (const f of [1, 16, 40]) expect(b.get(f), String(f)).toEqual(a.get(f));
});

test('T-ANIM-WEATHER 闪电打在图层上，整个场景跟着亮一下；光路追踪里雨也看得见', async () => {
  test.setTimeout(120_000);
  const box = { id: 'box', name: 'box', type: 'block', block: 'test:brick', size: 200, parent: 's', props: { x: -300 } };
  const dim = [{ ...lights[0]!, props: { intensity: 0.3 } }];
  const bolt = { id: 'l', name: 'l', type: 'fx', kind: 'lightning', color: '#C4CEFF', parent: 's', from: 0.2, props: { x: 200, y: -200 } };
  const on = at(320 - 100, 180);
  const [before, during, after] = [await shot([scene, ...dim, box, bolt], 5), await shot([scene, ...dim, box, bolt], 6), await shot([scene, ...dim, box, bolt], 28)];
  expect(during[on]![0]! - before[on]![0]!).toBeGreaterThan(40);
  expect(after[on]).toEqual(before[on]);
  expect(changed(right(before), right(during))).toBeGreaterThan(20);
  const target = { ...bolt, target: 'box', flash: 0 };
  expect(changed(left(before), left(await shot([scene, ...dim, box, target], 6)))).toBeGreaterThan(10);
  const spots: [number, number][] = Array.from({ length: 80 }, (_, i) => [i * 4, 60]);
  const traced = async (layers: object[]) => (await call('tracedFrames', await call('animCode', layers, extra), '', { width: 320, height: 180, fps: 30 }, [3], 8, spots))[0]!;
  const [dry, rain] = [await traced([scene, ...lights, box]), await traced([scene, ...lights, box, wet()])];
  expect(rain.reason, rain.message).toBeNull();
  expect(rain.traced.filter((p, i) => Math.abs(p[3]! - dry.traced[i]![3]!) > 6).length).toBeGreaterThan(5);
});
