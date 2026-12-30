// 文档 → 动画解释器 → WebGL → 直通 RGBA8。场景、方块、镂空贴图和粒子都来自测试夹具。
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';
import { _electron as electron, expect, test, type ElectronApplication, type Page } from '@playwright/test';
import type { RenderPassRequest } from '../../packages/template-sdk/src';
import type { Harness } from './harness/harness';

const ROOT = resolve(import.meta.dirname, '../..');
const ELECTRON = createRequire(join(ROOT, 'apps/desktop/package.json'))('electron') as string;
const OUT = { width: 192, height: 108, fps: 30 };
let app: ElectronApplication;
let page: Page;

test.beforeAll(async () => {
  const env: Record<string, string> = {};
  for (const [k, v] of Object.entries(process.env)) if (v !== undefined && k !== 'ELECTRON_RUN_AS_NODE' && k !== 'NODE_OPTIONS') env[k] = v;
  app = await electron.launch({ executablePath: ELECTRON, args: [join(import.meta.dirname, 'electron-main.mjs')], env });
  page = await app.firstWindow();
  await page.waitForFunction(() => window.harnessReady === true);
});
test.afterAll(async () => { await app?.close(); });

type Fn = { [K in keyof Harness]: Harness[K] extends (...a: infer A) => infer R ? (...a: A) => R : never };
function call<K extends keyof Harness>(name: K, ...args: Parameters<Fn[K]>): Promise<Awaited<ReturnType<Fn[K]>>> {
  return page.evaluate(
    ([n, a]) => (window.harness[n as keyof Harness] as (...x: unknown[]) => unknown)(...(a as unknown[])),
    [name, args] as const,
  ) as Promise<Awaited<ReturnType<Fn[K]>>>;
}

const scene = { id: 's', name: 'Scene', type: 'group', scene3d: true, composite: true, props: {} };
const block = (id: string, size: number, props: object) => ({ id, name: id, type: 'block', block: 'test:cube_a', size, parent: 's', props });
const front = block('front', 300, { x: 40, z: 200 });
const back = block('back', 400, { x: -80, z: -300 });
const flat = { id: 'flat', name: '2D', type: 'rect', color: '#ff0000', width: 1920, height: 1080, props: {} };
const depth: RenderPassRequest = { kind: 'depth', scene: 's', near: 7080, far: 8080 };
const normal: RenderPassRequest = { kind: 'normal', scene: 's' };
const mask: RenderPassRequest = { kind: 'mask', scene: 's', layers: ['back'] };
const sample = async (layers: object[], pass: RenderPassRequest, points: [number, number][], frames = [10], subframes = 1) => {
  const code = await call('animCode', layers);
  const result = await call('compFrames', code, '', OUT, { subframes, shutterAngle: 180, pass }, frames, points);
  expect(result.phase, result.message).toBe('ok');
  expect(result.warnings.filter((w) => /shader|light/i.test(w))).toEqual([]);
  return result.frames;
};
function near(pixel: number[] | undefined, expected: number[]) {
  expect(pixel).toHaveLength(4);
  expected.forEach((v, i) => expect(Math.abs(pixel![i]! - v), String(pixel)).toBeLessThanOrEqual(1));
}

test('T-ENG-PASS-4 深度按线性物距取值，法线跟随曲面朝向，其他场景和整屏图层不进入通道', async () => {
  const extra = { ...scene, id: 'other' };
  const layers = [scene, front, back, block('turned', 200, { x: 420, rotY: 30 }), extra, { ...block('t', 1000, {}), parent: extra.id }, flat];
  const z = (await sample(layers, depth, [[96, 54], [78, 54], [176, 54]]))[0]!.pixels;
  // 正交镜头 z=7680。前面分别在 z=350 和 z=−100，物距为 7330 和 7780。
  near(z[0], [191, 191, 191, 255]);
  near(z[1], [77, 77, 77, 255]);
  expect(z[2]).toEqual([0, 0, 0, 0]);
  const n = (await sample(layers, normal, [[96, 54], [138, 54], [176, 54]]))[0]!.pixels;
  near(n[0], [128, 128, 255, 255]);
  near(n[1], [191, 128, 238, 255]);
  expect(n[2]).toEqual([0, 0, 0, 0]);
});

test('T-ENG-PASS-5 场景自己的透视镜头决定深度，场景不在出入点时整帧透明', async () => {
  const own = { ...scene, camera: { type: 'perspective', fov: 90 }, from: 0.25, to: 0.5 };
  const frames = await sample([own, block('b', 100, {})], { ...depth, near: 90, far: 890 }, [[96, 54]], [0, 10, 18, 10]);
  near(frames[1]!.pixels[0], [128, 128, 128, 255]);
  expect(frames[0]!.pixels[0]).toEqual([0, 0, 0, 0]);
  expect(frames[2]!.hash).toBe(frames[0]!.hash);
  expect(frames[3]!.hash).toBe(frames[1]!.hash);
});

test('T-ENG-PASS-6 白色遮罩尊重遮挡、镂空和淡入，单帧与多子帧取样均保留直通透明度', async () => {
  const points: [number, number][] = [[96, 54], [78, 54], [176, 54]];
  const m = (await sample([scene, front, back], mask, points))[0]!.pixels;
  expect(m).toEqual([[0, 0, 0, 0], [255, 255, 255, 255], [0, 0, 0, 0]]);
  const all = (await sample([scene, front, back], { kind: 'mask', scene: 's', layers: ['front', 'back'] }, points))[0]!.pixels;
  expect(all[0]).toEqual([255, 255, 255, 255]);
  const leaf = { ...back, size: 640, block: 'test:leaf', props: {} };
  const grid = Array.from({ length: 256 }, (_, i): [number, number] => [66 + i % 16 * 4, 24 + Math.floor(i / 16) * 4]);
  const alpha = (await sample([scene, leaf], mask, grid))[0]!.pixels.map((p) => p[3]);
  expect(alpha).toContain(0);
  expect(alpha).toContain(255);
  const fade = { ...front, props: { ...front.props, opacity: 0.5 } };
  for (const n of [1, 8]) near((await sample([scene, fade, back], mask, points, [10], n))[0]!.pixels[0], [255, 255, 255, 128]);
});

test('T-ENG-PASS-7 独立特效保留三维遮挡，平面特效只画所选图层，拒绝不存在的图层', async () => {
  const smoke = { id: 'p', type: 'fx', name: 'Smoke', kind: 'smoke', speed: 0, gravity: 0, radius: 0, size: 160, count: 50, prewarm: true, props: {} };
  const flatFx = { ...smoke, id: 'flat-fx', props: { x: 480 } };
  const nearFx = { ...smoke, parent: 's', props: { z: 500 } };
  const farFx = { ...smoke, parent: 's', props: { z: -500 } };
  const points: [number, number][] = [[96, 54], [144, 54]];
  const fx: RenderPassRequest = { kind: 'fx', scene: 's', layers: ['p'] };
  const blocked = (await sample([scene, front, farFx, flat, flatFx], fx, points))[0]!.pixels;
  expect(blocked).toEqual([[0, 0, 0, 0], [0, 0, 0, 0]]);
  const visible = (await sample([scene, front, nearFx, flat, flatFx], fx, points))[0]!.pixels;
  expect(visible[0]![3]).toBeGreaterThan(0);
  expect(visible[1]).toEqual([0, 0, 0, 0]);
  const flatPass: RenderPassRequest = { kind: 'fx', scene: null, layers: ['flat-fx'] };
  const solo = (await sample([smoke, flat, flatFx], flatPass, points))[0]!.pixels;
  expect(solo[0]).toEqual([0, 0, 0, 0]);
  expect(solo[1]![3]).toBeGreaterThan(0);
  const code = await call('animCode', [scene, front]);
  const invalid = await call('compFrames', code, '', OUT, { subframes: 1, shutterAngle: 0, pass: mask }, [0], []);
  expect(invalid.phase).toBe('render');
  expect(invalid.message).toMatch(/render pass/);
});
