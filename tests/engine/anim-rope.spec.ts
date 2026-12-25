// 绳子（docs/animation-editor.md 13.4，T-ANIM-ROPE）：三种样子都画得出来，颜色对，被方块挡住。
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

const nul = (id: string, props: object, more: object) => ({ id, name: id, type: 'null', props, ...more });
/** 绷直的一根，从左到右穿过画面中间 */
const taut = (more: object, parent: object, props: object = {}) => [nul('a', { x: -700 }, parent), nul('b', { x: 700 }, parent), { id: 'r', name: 'r', type: 'fx', kind: 'rope', start: 'a', target: 'b', size: 700, ...parent, ...more, props: { slack: 0, ...props } }];

for (const [where, base, parent] of [['平面上', [], {}], ['三维场景里', [scene, ...lights], { parent: 's' }]] as const) {
  test(`T-ANIM-ROPE ${where}：三种样子、颜色、下垂；乱序逐字节一致`, async () => {
    test.skip(!rt.stable, rt.summary);
    const row = (p: number[][]) => p.filter((_, i) => Math.floor(i / 160) === 44 && p[i]![3]! > 200);
    // 拴绳是棕的，一段深一段浅；钓鱼线是黑的，能换颜色
    const lead = row(await shot([...base, ...taut({}, parent)]));
    expect(lead.length).toBeGreaterThan(100);
    for (const p of lead) expect(p[0]! > p[1]! && p[1]! > p[2]!, p.join()).toBe(true);
    expect(Math.max(...lead.map((p) => p[0]!)) - Math.min(...lead.map((p) => p[0]!))).toBeGreaterThan(20);
    const line = row(await shot([...base, ...taut({ rope: 'line', size: 2000 }, parent)]));
    expect(line.length).toBeGreaterThan(100);
    expect(Math.max(...line.flatMap((p) => p.slice(0, 3)))).toBeLessThan(60);
    const red = row(await shot([...base, ...taut({ rope: 'line', size: 2000, color: '#FF0000' }, parent)]));
    expect(red[50]![0]! - red[50]![1]!).toBeGreaterThan(120);
    const empty = await shot([...base]);
    expect(changed(empty, await shot([...base, ...taut({ rope: 'chain', texture: 'minecraft:block/stone' }, parent)]))).toBeGreaterThan(150);
    // 松了以后中间掉下去
    expect(row(await shot([...base, ...taut({}, parent, { slack: 0.2 })])).length).toBeLessThan(40);
    const x = (v: number) => ({ keys: [{ t: 0, v }, { t: 0.5, v: v + 300 }] });
    const code = await call('animCode', [...base, nul('a', { x: x(-500) }, parent), nul('b', { x: x(200) }, parent), { id: 'r', name: 'r', type: 'fx', kind: 'rope', start: 'a', target: 'b', size: 400, ...parent, props: { slack: 0.3 } }], extra);
    const run = async (frames: number[]) => {
      const r = await call('compFrames', code, '', OUT, N8, frames, grid);
      expect(r.phase, r.message).toBe('ok');
      return new Map(frames.map((f, i) => [f, r.frames[i]!.pixels]));
    };
    const [a, b] = [await run([3, 12, 40]), await run([40, 3, 12])];
    for (const f of [3, 12, 40]) expect(b.get(f), String(f)).toEqual(a.get(f));
  });
}

test('T-ANIM-ROPE 场景里被前面的方块挡住；光路追踪里也看得见', async () => {
  test.setTimeout(120_000);
  const box = { id: 'box', name: 'box', type: 'block', block: 'test:brick', size: 300, parent: 's', props: { z: 260 } };
  const mid = at(320, 180);
  const [alone, both] = [await shot([scene, ...lights, box]), await shot([scene, ...lights, box, ...taut({}, { parent: 's' })])];
  expect(both[mid]).toEqual(alone[mid]);
  expect(changed(alone, both)).toBeGreaterThan(80);
  const [f] = await call('tracedFrames', await call('animCode', [scene, ...lights, box, ...taut({}, { parent: 's' })], extra), '', { width: 320, height: 180, fps: 30 }, [3], 16, [[60, 90]]);
  expect(f!.reason, f!.message).toBeNull();
  expect(f!.traced[0]![3]).toBeGreaterThan(200);
});
