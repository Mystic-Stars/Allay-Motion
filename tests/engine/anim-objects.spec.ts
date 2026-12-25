// 物体（docs/animation-editor.md 12.14，T-ANIM-OBJ）：每种都画得出来，在平面上、三维场景里和光路追踪里。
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

interface Thing { entity: string; props?: object; variant?: string; controls?: object; armor?: object; size?: number }
const OBJECTS: Thing[] = [
  { entity: 'minecraft:arrow', props: { rotY: 60 } }, { entity: 'minecraft:trident', props: { rotY: 60 } }, { entity: 'minecraft:boat', variant: 'spruce/chest', controls: { pose: 1 } }, { entity: 'minecraft:boat', variant: 'bamboo' },
  { entity: 'minecraft:minecart', variant: 'chest' }, { entity: 'minecraft:minecart', variant: 'tnt' }, { entity: 'minecraft:armor_stand', armor: { chest: 'iron' } }, { entity: 'minecraft:item_frame' }, { entity: 'minecraft:tnt', controls: { pose: 1 } }, { entity: 'minecraft:experience_orb', size: 900 },
];
const layerOf = (o: Thing, parent: object) => ({ id: 'o', name: 'o', type: 'entity', size: 250, props: { rotY: 30, rotX: 10 }, ...parent, ...o });

for (const [where, base, parent] of [['平面上', [], {}], ['三维场景里', [scene, ...lights], { parent: 's' }]] as const) {
  test(`T-ANIM-OBJ ${where}：每种物体都画得出来，乱序逐字节一致`, async () => {
    test.skip(!rt.stable, rt.summary);
    test.setTimeout(120_000);
    const empty = await shot([...base]);
    for (const o of OBJECTS) expect(changed(empty, await shot([...base, layerOf(o, parent)])), `${o.entity} ${o.variant ?? ''}`).toBeGreaterThan(40);
    // 只有框、没有物品时和放了物品不一样；TNT 闪白的那几刻不一样
    const frame = { entity: 'minecraft:item_frame' };
    expect(changed(await shot([...base, layerOf(frame, parent)]), await shot([...base, { ...layerOf(frame, parent), items: { mainHand: 'minecraft:diamond' } }]))).toBeGreaterThan(20);
    const tnt = [...base, layerOf({ entity: 'minecraft:tnt' }, parent)];
    expect(changed(await shot(tnt, 0), await shot(tnt, 10))).toBeGreaterThan(200);
    const all = [...base, ...OBJECTS.map((o, i) => ({ ...layerOf(o, parent), id: `o${i}`, props: { x: (i % 5) * 320 - 640, y: i < 5 ? 220 : -220 } })), { id: 'd', name: 'd', type: 'item', item: 'minecraft:diamond', mode: 'dropped', amount: 20, size: 120, ...parent, props: {} }];
    const code = await call('animCode', all, extra);
    const run = async (frames: number[]) => {
      const r = await call('compFrames', code, '', OUT, N8, frames, grid);
      expect(r.phase, r.message).toBe('ok');
      return new Map(frames.map((f, i) => [f, r.frames[i]!.pixels]));
    };
    const [a, b] = [await run([3, 20, 70]), await run([70, 3, 20])];
    for (const f of [3, 20, 70]) expect(b.get(f), String(f)).toEqual(a.get(f));
  });
}

test('T-ANIM-OBJ 光路追踪里也画得出来', async () => {
  test.setTimeout(180_000);
  const small = { width: 320, height: 180, fps: 30 };
  const dots = Array.from({ length: 40 * 22 }, (_, i): [number, number] => [(i % 40) * 8 + 4, Math.floor(i / 40) * 8 + 4]);
  const trace = async (layers: object[]) => {
    // 场景里总得有个能追踪的东西：远处放一块
    const far = { id: 'far', name: 'far', type: 'block', block: 'test:brick', size: 60, parent: 's', props: { x: -560, y: 300 } };
    const [f] = await call('tracedFrames', await call('animCode', [scene, ...lights, far, ...layers], extra), '', small, [3], 16, dots);
    expect(f!.reason, f!.message).toBeNull();
    return f!.traced;
  };
  const empty = await trace([]);
  for (const entity of ['minecraft:boat', 'minecraft:tnt', 'minecraft:arrow', 'minecraft:item_frame']) expect(changed(empty, await trace([layerOf({ entity, size: entity === 'minecraft:arrow' ? 700 : 250, props: { rotY: 60 } }, { parent: 's' })]), 20), entity).toBeGreaterThan(4);
});
