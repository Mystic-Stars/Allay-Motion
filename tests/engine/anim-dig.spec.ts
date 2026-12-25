// 挖掘和放置（docs/animation-editor.md 12.13，T-ANIM-DIG）：裂纹乘在方块表面上，碎屑带方块的贴图。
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

for (const [where, base, parent] of [['平面上', [], {}], ['三维场景里', [scene, ...lights], { parent: 's' }]] as const) {
  test(`T-ANIM-DIG ${where}：裂纹是方块颜色 × 裂纹 × 2，不改不透明度；只画在那一格上；乱序逐字节一致`, async () => {
    test.skip(!rt.stable, rt.summary);
    const box = (props: object) => ({ id: 'box', name: 'box', type: 'block', block: 'test:brick', size: 500, ...parent, props });
    const plain = await shot([...base, box({})]);
    const mid = at(320, 180);
    expect(plain[mid]![3]).toBe(255);
    expect(changed(plain, await shot([...base, box({ crack: 0.05 })])), '还没到第一级').toBeLessThan(30);
    for (const stage of [0, 9]) {
      const cracked = await shot([...base, box({ crack: (stage + 1) / 10 })]);
      const k = await call('fakeColor', `minecraft:block/destroy_stage_${stage}`);
      const want = plain[mid]!.slice(0, 3).map((v, i) => Math.min(255, (v * k[i]! * 2) / 255));
      want.forEach((v, i) => expect(Math.abs(cracked[mid]![i]! - v), `第 ${stage} 级 ${cracked[mid]} 应为 ${want}`).toBeLessThan(5));
      expect(cracked[mid]![3]).toBe(255);
      expect(cracked[at(4, 4)]).toEqual(plain[at(4, 4)]);
    }
    // 结构里只有那一格变
    const porch = { id: 'porch', name: 'porch', type: 'structure', structure: 'minecraft:test/porch', size: 220, ...parent, props: { y: -220 } };
    const brick = (props: object) => ({ id: 'c', name: 'c', type: 'cell', parent: 'porch', at: [2, 1, 0], props });
    const [whole, one] = [await shot([...base, porch]), await shot([...base, porch, brick({ crack: 1 })])];
    const off = whole.flatMap((p, i) => (p.some((v, k) => Math.abs(v - one[i]![k]!) > 6) ? [i % 160] : []));
    expect(off.length).toBeGreaterThan(300);
    expect(Math.min(...off)).toBeGreaterThan(90);
    // 挖一遍：裂纹、碎屑、藏起来
    const dug = [...base, porch, brick({ crack: { keys: [{ t: 0, v: 0, ease: 'linear' }, { t: 0.5, v: 1 }] }, opacity: { keys: [{ t: 0, v: 1, ease: 'hold' }, { t: 0.5, v: 0 }] } }), { id: 'bits', name: 'bits', type: 'fx', kind: 'debris', block: 'test:brick', target: 'porch', from: 0.5, ...parent, props: { x: 220, y: 330, z: -110 } }];
    const r = await call('compFrames', await call('animCode', dug, extra), '', OUT, N8, [8, 18, 12, 24, 12, 18, 8], grid);
    expect(r.phase, r.message).toBe('ok');
    const h = r.frames.map((x) => x.hash);
    expect(new Set(h).size).toBe(4);
    expect([h[4], h[5], h[6]]).toEqual([h[2], h[1], h[0]]);
    const gone = await shot([...base, porch, brick({ opacity: 0 })]);
    expect(changed(gone, r.frames[1]!.pixels, 16), '碎屑').toBeGreaterThan(60);
  });
}

test('T-ANIM-DIG 光路追踪里也有裂纹', async () => {
  test.setTimeout(120_000);
  const small = { width: 320, height: 180, fps: 30 };
  const mid = [[160, 90]] as [number, number][];
  const at = async (crack: number) => {
    const code = await call('animCode', [scene, ...lights, { id: 'sun', name: 'sun', type: 'light', kind: 'directional', parent: 's', props: { rotX: 30 } }, { id: 'box', name: 'box', type: 'block', block: 'test:brick', size: 500, parent: 's', props: { crack } }], extra);
    const [f] = await call('tracedFrames', code, '', small, [3], 32, mid);
    expect(f!.reason, f!.message).toBeNull();
    return f!;
  };
  const [clean, cracked] = [await at(0), await at(1)];
  const ratio = (f: typeof clean, of: 'traced' | 'realtime', k: number) => cracked[of][0]![k]! / f[of][0]![k]!;
  for (const k of [0, 1, 2]) expect(Math.abs(ratio(clean, 'traced', k) - ratio(clean, 'realtime', k))).toBeLessThan(0.12);
  expect(changed([clean.traced[0]!], [cracked.traced[0]!])).toBe(1);
});
