// 常用粒子（docs/animation-editor.md 13.6，T-ANIM-107）：十二种都画得出来，场景里和光路追踪里都有，乱序取帧一样。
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

const KINDS = ['step', 'heart', 'crit', 'enchant', 'portal', 'flame', 'splash', 'note', 'spell', 'happy', 'petals', 'totem'];
const walker = (parent: object) => ({ id: 'm', name: 'm', type: 'null', ...parent, props: { x: { keys: [{ t: 0, v: -300 }, { t: 2, v: 300 }] } } });
const fx = (kind: string, parent: object = {}) => ({ id: 'f', name: 'f', type: 'fx', kind, target: 'm', count: 80, size: 60, prewarm: true, ...(kind === 'step' && { block: 'test:brick' }), ...parent, props: {} });

for (const [where, base, parent] of [['平面上', [], {}], ['三维场景里', [scene, ...lights], { parent: 's' }]] as const) {
  test(`T-ANIM-107 常用粒子 ${where}：都画得出来，乱序逐字节一致`, async () => {
    test.skip(!rt.stable, rt.summary);
    const empty = await shot([...base]);
    for (const kind of KINDS) {
      const code = await call('animCode', [...base, walker(parent), fx(kind, parent)], extra);
      const run = async (frames: number[]) => {
        const r = await call('compFrames', code, '', OUT, N8, frames, grid);
        expect(r.phase, `${kind} ${r.message}`).toBe('ok');
        return new Map(frames.map((f, i) => [f, r.frames[i]!.pixels]));
      };
      const [a, b] = [await run([6, 14]), await run([14, 6])];
      expect(changed(empty, a.get(6)!), kind).toBeGreaterThan(20);
      for (const f of [6, 14]) expect(b.get(f), `${kind} ${f}`).toEqual(a.get(f));
    }
  });
}

test('T-ANIM-107 常用粒子叠在光路追踪的画面上', async () => {
  test.setTimeout(120_000);
  const spots: [number, number][] = Array.from({ length: 1600 }, (_, i) => [(i % 40) * 8, Math.floor(i / 40) * 4]);
  const parent = { parent: 's' };
  const box = { id: 'box', name: 'box', type: 'block', block: 'test:brick', size: 100, parent: 's', props: { x: 600 } };
  const [f] = await call('tracedFrames', await call('animCode', [scene, ...lights, box, walker(parent), fx('flame', parent)], extra), '', { width: 320, height: 180, fps: 30 }, [6], 8, spots);
  expect(f!.reason, f!.message).toBeNull();
  expect(f!.traced.filter((p, i) => spots[i]![0] < 200 && p[3]! > 60).length).toBeGreaterThan(10);
});
