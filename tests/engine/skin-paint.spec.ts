// 在画面上画皮肤：屏幕上的点落到皮肤的哪个像素（docs/model-editor.md 3，T-MDL-20、T-MDL-21）。
// 判据不靠另算一遍几何：把求出来的那个像素单独涂成洋红，画出来的那一点就该是洋红。
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';
import { _electron as electron, expect, test, type ElectronApplication, type Page } from '@playwright/test';
import type { Harness } from './harness/harness';

const ROOT = resolve(import.meta.dirname, '../..');
const ELECTRON = createRequire(join(ROOT, 'apps/desktop/package.json'))('electron') as string;
let app: ElectronApplication;
let page: Page;

test.beforeAll(async () => {
  const env: Record<string, string> = {};
  for (const [k, v] of Object.entries(process.env)) if (v !== undefined && k !== 'ELECTRON_RUN_AS_NODE' && k !== 'NODE_OPTIONS') env[k] = v;
  app = await electron.launch({ executablePath: ELECTRON, args: [join(import.meta.dirname, 'electron-main.mjs')], env });
  page = await app.firstWindow();
  await page.waitForFunction(() => window.harnessReady === true);
});
test.afterAll(async () => {
  await app?.close();
});

type Fn = { [K in keyof Harness]: Harness[K] extends (...a: infer A) => infer R ? (...a: A) => R : never };
function call<K extends keyof Harness>(name: K, ...args: Parameters<Fn[K]>): Promise<Awaited<ReturnType<Fn[K]>>> {
  return page.evaluate(([n, a]) => (window.harness[n as keyof Harness] as (...x: unknown[]) => unknown)(...(a as unknown[])), [name, args] as const) as Promise<Awaited<ReturnType<Fn[K]>>>;
}

const OUT = { width: 640, height: 360, fps: 30 };
const skin = { source: 'default', model: 'wide' };
const player = (id: string, props: object, more: object = {}) => ({ id, name: id, type: 'player', skin, action: 'still', size: 420, props, ...more });
const scene = { id: 's', name: 'S', type: 'group', composite: true, scene3d: true, props: {} };
const sky = { id: 'sky', name: 'sky', type: 'light', kind: 'ambient', parent: 's', props: { intensity: 1 } };
const lens = { camera: { type: 'perspective', fov: 40, motion: { curve: 'linear', keys: [{ t: 0, x: 0, y: 120, z: 0, pitch: -8, yaw: 0, roll: 0, orbit: 20, fov: 40 }] } } };

/** 在画面中部撒一片点，覆盖头、身体、手臂、腿 */
const grid = (x0: number, x1: number): [number, number][] => {
  const out: [number, number][] = [];
  for (let y = 30; y < 340; y += 31) for (let x = x0; x <= x1; x += 13) out.push([x, y]);
  return out;
};

const cases: [string, object[], Record<string, unknown>, number][] = [
  ['场景外，正面', [player('a', { x: -300 }), player('b', { x: 500 })], {}, 0],
  ['场景外，转过身、弯着手臂', [player('a', { x: -300, rotY: 35, rightElbow: 70, rightArmX: -60 }), player('b', { x: 500 })], {}, 0],
  ['编辑时转到背面', [player('a', { x: -300 }), player('b', { x: 500 })], {}, 180],
  ['三维场景，镜头斜着', [scene, sky, player('a', { x: -300, rotY: 20 }, { parent: 's' }), player('b', { x: 500 }, { parent: 's' })], lens, 0],
];

for (const [name, layers, extra, yaw] of cases)
  test(`T-MDL-20 T-MDL-21 点到的皮肤像素就是画出来的那一点，另一个玩家不变，取消后逐字节还原：${name}`, async () => {
    const code = await call('animCode', layers, extra);
    const points = grid(130, 310);
    const r = await call('compPaint', code, OUT, 'a', 0, points, [487, 180], yaw);
    const hit = r.results.flatMap((x) => (x.painted ? [{ ...x, painted: x.painted }] : []));
    expect(hit.length).toBeGreaterThan(12);
    // 点正好压在两个像素的交界上时，光栅化和射线可能各取一边：容许很少几个
    const wrong = hit.filter(({ painted: [red, green, blue] }) => !(red! > 60 && blue! > 60 && green! < red! / 3)).length;
    expect(wrong, JSON.stringify(hit.slice(0, 6))).toBeLessThanOrEqual(Math.floor(hit.length * 0.05));
    for (const x of hit) expect(x.bystander).toEqual(r.before);
    expect(r.restored).toBe(true);
  });
