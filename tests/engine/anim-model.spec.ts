// “模型”图层在真的引擎里画出来（docs/model-editor.md，T-MDL-7 至 T-MDL-10）：.bbmodel → 载荷 → 生成的模板 → 引擎 Worker。
// 模型由 tests/unit/helpers/bbmodel-fixtures.ts 用脚本生成。
import { mkdirSync, writeFileSync } from 'node:fs';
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
/** 设 ALLAY_MODEL_SHOTS 时把画面存到那个文件夹 */
const SHOTS = process.env.ALLAY_MODEL_SHOTS;

let app: ElectronApplication;
let page: Page;
let rt: RtProbeVerdict;

type Fn = { [K in keyof Harness]: Harness[K] extends (...a: infer A) => infer R ? (...a: A) => R : never };
function call<K extends keyof Harness>(name: K, ...args: Parameters<Fn[K]>): Promise<Awaited<ReturnType<Fn[K]>>> {
  return page.evaluate(
    ([n, a]) => (window.harness[n as keyof Harness] as (...x: unknown[]) => unknown)(...(a as unknown[])),
    [name, args] as const,
  ) as Promise<Awaited<ReturnType<Fn[K]>>>;
}

const BLUE = 'a'.repeat(64);
const RED = 'b'.repeat(64);

test.beforeAll(async () => {
  const env: Record<string, string> = {};
  for (const [k, v] of Object.entries(process.env)) if (v !== undefined && k !== 'ELECTRON_RUN_AS_NODE' && k !== 'NODE_OPTIONS') env[k] = v;
  app = await electron.launch({ executablePath: ELECTRON, args: [join(import.meta.dirname, 'electron-main.mjs')], env });
  page = await app.firstWindow();
  await page.waitForFunction(() => window.harnessReady === true);
  rt = await probeRenderTargets(app, page);
  await call('setFakeModels', { [BLUE]: JSON.stringify(robotModel()), [RED]: JSON.stringify(robotModel({ body: [220, 60, 50] })) });
});

test.afterAll(async () => {
  await app?.close();
});

const model = (extra: Record<string, unknown> = {}, props: Record<string, unknown> = {}) => ({ id: 'bot', name: 'bot', type: 'model', model: BLUE, size: 260, props: { y: -220, ...props }, ...extra });
const scene = { id: 's', name: 'S', type: 'group', composite: true, scene3d: true, props: {} };
const floor = { id: 'floor', name: 'floor', type: 'block', block: 'test:brick', size: 1400, parent: 's', props: { y: -920 } };
const light = (kind: string, props: Record<string, unknown>, extra: Record<string, unknown> = {}) => ({ id: kind, name: kind, type: 'light', kind, parent: 's', props, ...extra });
const sun = light('directional', { rotX: 35, rotZ: 40, intensity: 1.4 }, { castShadow: true });
const camera = { camera: { type: 'perspective', fov: 40 } };
const frames = async (layers: unknown[], indices: number[], points: [number, number][] = [], extra: Record<string, unknown> = {}, quality = N1) => {
  const r = await call('compFrames', await call('animCode', layers, extra), '', OUT, quality, indices, points);
  expect(r.phase, r.message).toBe('ok');
  return r;
};
async function shot(name: string, layers: unknown[], index: number): Promise<void> {
  if (!SHOTS) return;
  mkdirSync(SHOTS, { recursive: true });
  const png = await call('compPng', await call('animCode', layers, camera), '', { width: 1280, height: 720, fps: 30 }, N8, index);
  writeFileSync(join(SHOTS, `${name}.png`), Buffer.from(png, 'base64'));
}

test('T-MDL-7 模型画出来：正面朝镜头，原点在图层位置，自发光的眼睛不受明暗影响；没有这个模型时不画也不报错', async () => {
  // 正交相机下 1 设计单位 = 1/3 像素；机器人 26 像素高 = 1.625 格 × 260。眼睛中心在 (±2, 22) 像素
  const at = (x: number, y: number): [number, number] => [Math.round(320 + (x / 16) * 260 / 3), Math.round(180 - ((y / 16) * 260 - 220) / 3)];
  const r = await frames([model()], [0], [at(-2, 22), at(2, 22), at(0, 19), at(0, 13), at(0, -2), at(0, 28)]);
  const [eyeL, eyeR, face, chest, below, above] = r.frames[0]!.pixels as number[][];
  for (const eye of [eyeL!, eyeR!]) for (const [i, v] of [120, 255, 210, 255].entries()) expect(Math.abs(eye[i]! - v), String(eye)).toBeLessThanOrEqual(2);
  // 脸是黄的、胸口是蓝的，都带明暗
  expect(face![0]!).toBeGreaterThan(face![2]!);
  expect(chest![2]!).toBeGreaterThan(chest![0]!);
  expect(below![3]).toBe(0);
  expect(above![3]).toBe(0);
  const gone = await frames([model({ model: 'c'.repeat(64) })], [0], [at(0, 13)]);
  expect(gone.frames[0]!.pixels[0]![3]).toBe(0);
  expect(gone.warnings.some((w) => w.includes('is not available'))).toBe(true);
});

test('T-MDL-8 动作按图层自己的时间播放：乱序逐字节一致，预览与导出一致，入点、速度和循环照算', async () => {
  test.skip(!rt.stable, rt.summary);
  const hashes = async (layer: Record<string, unknown>, indices: number[]) => (await frames([layer], indices)).frames.map((f) => f.hash);
  const walk = model({ animation: 'walk' });
  const h = await hashes(walk, [3, 12, 21, 3, 21, 12, 33]);
  expect(new Set(h.slice(0, 3)).size).toBe(3);
  expect(h.slice(3)).toEqual([h[0], h[2], h[1], h[0]]);
  // 晚 0.2 秒入场的第 9 帧，和两倍速的第 3 帧，都是动作的同一刻
  expect(await hashes(model({ animation: 'walk', from: 0.2 }), [9, 18])).toEqual([h[0], h[1]]);
  expect((await hashes(model({ animation: 'walk', speed: 2 }), [6]))[0]).toBe(h[1]);
  // 播放一次的动作播完是静止的样子，停在最后时也是（最后一帧就是静止姿势）
  const still = (await hashes(model(), [0]))[0];
  expect(await hashes(model({ animation: 'wave' }), [50, 12])).toEqual([still, expect.not.stringMatching(still!)]);
  const code = await call('animCode', [walk], {});
  for (const p of await call('compPreviewVsExport', code, '', OUT, [0, 13])) {
    expect(p.nonEmpty).toBeGreaterThan(3000);
    expect(p.alpha).toBeLessThanOrEqual(1);
    expect(p.premul).toBeLessThanOrEqual(1);
  }
});

test('T-MDL-61 骨骼图层：方向和画面一致，加在动作上，带着子骨骼，按自己的可见区间起作用；乱序逐字节一致', async () => {
  const at = (x: number, y: number): [number, number] => [Math.round(320 + (x / 16) * 260 / 3), Math.round(180 - ((y / 16) * 260 - 220) / 3)];
  const bone = (name: string, props: Record<string, unknown>, extra: Record<string, unknown> = {}) => ({ id: `b-${name.toLowerCase()}`, name, type: 'bone', parent: 'bot', bone: name, props, ...extra });
  const glows = (p: readonly number[]) => [120, 255, 210, 255].every((v, i) => Math.abs(p[i]! - v) <= 2);
  // 头的轴心在 (0, 18)，眼睛在 (±2, 22)、朝观众那一面
  for (const [props, eyes, empty] of [
    [{ y: 4 }, [[-2, 26], [2, 26]], [-2, 22]],
    [{ x: 5 }, [[3, 22], [7, 22]], [-2, 22]],
    [{ rotZ: 90 }, [[-4, 16], [-4, 20]], [2, 22]],
    [{ rotX: 30 }, [[-2, 19.4], [2, 19.4]], [2, 22]],
  ] as const) {
    const r = await frames([model(), bone('head', props)], [0], [...eyes, empty].map(([x, y]) => at(x!, y!)));
    expect(r.warnings).toEqual([]);
    expect(r.frames[0]!.pixels.map(glows), JSON.stringify(props)).toEqual([true, true, false]);
  }
  const root = await frames([model(), bone('root', { y: 4 }), bone('head', { y: 2 }), bone('head', { y: 2 }, { id: 'again' })], [0], [at(-2, 30)]);
  expect(glows(root.frames[0]!.pixels[0]!)).toBe(true);
  expect((await frames([model(), bone('head', { scale: 0 })], [0], [at(0, 22)])).frames[0]!.pixels[0]![3]).toBe(0);
  expect((await frames([model(), bone('tail', { y: 4 })], [0])).warnings.join()).toContain('has no bone named "tail"');

  test.skip(!rt.stable, rt.summary);
  const hashes = async (layers: unknown[], indices: number[]) => (await frames(layers, indices)).frames.map((f) => f.hash);
  const walk = model({ animation: 'walk' });
  const nod = { rotX: { keys: [{ t: 0, v: 0 }, { t: 1, v: 40 }] } };
  const [plain3, plain21] = await hashes([walk], [3, 21]);
  const h = await hashes([walk, bone('head', nod)], [3, 21, 12, 21, 3]);
  expect([h[3], h[4]]).toEqual([h[1], h[0]]);
  expect(h[1]).not.toBe(plain21);
  expect(await hashes([walk, bone('head', nod, { from: 0.5 })], [3, 21])).toEqual([plain3, h[1]]);
  expect(await hashes([walk, bone('head', nod, { hidden: true })], [21])).toEqual([plain21]);
});

test('T-ANIM-151 分轴缩放和挤压拉伸画出来的位置；写成默认值和没写逐字节一致', async () => {
  const rect = (props: Record<string, unknown>) => ({ id: 'r', name: 'r', type: 'rect', width: 300, height: 300, color: '#FFFFFF', props });
  const px = (x: number, y: number): [number, number] => [320 + x, 180 - y];
  const filled = async (props: Record<string, unknown>, points: [number, number][]) => (await frames([rect(props)], [0], points)).frames[0]!.pixels.map((p) => p[3] === 255);
  expect(await filled({ scaleX: 2, scaleY: 0.5 }, [px(95, 0), px(0, 22), px(0, 30), px(95, 30)])).toEqual([true, true, false, false]);
  expect(await filled({ stretch: 3, rotZ: 90 }, [px(145, 0), px(155, 0), px(0, 26), px(0, 32)])).toEqual([true, false, true, false]);

  const at = (x: number, y: number): [number, number] => [Math.round(320 + (x / 16) * 260 / 3), Math.round(180 - ((y / 16) * 260 - 220) / 3)];
  const glows = (p: readonly number[]) => [120, 255, 210, 255].every((v, i) => Math.abs(p[i]! - v) <= 2);
  const eyes = async (layers: unknown[], points: [number, number][]) => (await frames(layers, [0], points.map(([x, y]) => at(x, y)))).frames[0]!.pixels.map(glows);
  const bone = (props: Record<string, unknown>) => ({ id: 'b', name: 'b', type: 'bone', parent: 'bot', bone: 'head', props });
  expect(await eyes([model({}, { scaleX: 2, scaleY: 0.5 })], [[4, 11], [-4, 11], [2, 22]])).toEqual([true, true, false]);
  // 头的轴心在 18，眼睛在它上面 4
  expect(await eyes([model(), bone({ scaleY: 2 })], [[2, 26], [2, 22]])).toEqual([true, false]);
  expect(await eyes([model(), bone({ scaleX: 2 }), { ...bone({ scaleY: 2 }), id: 'c' }], [[4, 26], [-4, 26]])).toEqual([true, true]);

  test.skip(!rt.stable, rt.summary);
  const one = { scaleX: 1, scaleY: 1, scaleZ: 1, stretch: 1 };
  const hash = async (props: Record<string, unknown>) => (await frames([scene, floor, sun, model({ animation: 'walk', parent: 's' }, { rotY: 30, scale: 1.37, ...props }), bone({ rotX: 20, scale: 1.1, ...props })], [7], [], camera)).frames[0]!.hash;
  expect(await hash(one)).toBe(await hash({}));
});

test('T-ANIM-102 跳过看不见的图层后骨骼照常：模型和骨骼反复进出可见区间，倒着放、跳着放逐字节一致', async () => {
  test.skip(!rt.stable, rt.summary);
  const bone = { id: 'nod', name: 'nod', type: 'bone', parent: 'bot', bone: 'head', from: 0.4, to: 0.8, props: { rotX: { keys: [{ t: 0, v: 0 }, { t: 1, v: 60 }] } } };
  const bot = model({ animation: 'walk', from: 0.2, to: 0.9 });
  const hashes = async (layers: unknown[], indices: number[]) => (await frames(layers, indices)).frames.map((f) => f.hash);
  // 30 fps：3 模型还没出现，9 只有模型，15、21 骨骼起作用，25 骨骼结束，28 模型消失
  const order = [3, 9, 15, 21, 25, 28];
  const forward = await hashes([bot, bone], order);
  expect(await hashes([bot, bone], [...order].reverse())).toEqual([...forward].reverse());
  const jumps = [21, 3, 21, 28, 15, 3, 25, 9, 28, 15];
  expect(await hashes([bot, bone], jumps)).toEqual(jumps.map((i) => forward[order.indexOf(i)]));
  // 每个时刻单独装载、只画这一帧，不经过任何跳过
  for (const [k, i] of order.entries()) expect((await hashes([bot, bone], [i]))[0]).toBe(forward[k]);
  const plain = await hashes([bot], order);
  expect(forward.map((h, k) => h !== plain[k])).toEqual([false, false, true, true, false, false]);
});

test('T-MDL-9 三维场景里照实体处理：灯照得亮，投影子，和方块按远近遮挡，换图层顺序画面不变', async () => {
  const actors = (extra: unknown[] = []) => [scene, floor, model({ parent: 's' }, { rotY: 25 }), ...extra];
  const bright = async (layers: unknown[]) => {
    const px = (await frames(layers, [0], [[320, 190]], camera)).frames[0]!.pixels[0]!;
    return px[0]! + px[1]! + px[2]!;
  };
  const dim = await bright(actors([light('ambient', { intensity: 0.1 })]));
  const lit = await bright(actors([light('ambient', { intensity: 0.9 })]));
  expect(lit).toBeGreaterThan(dim * 2);

  // 影子：地上有一块，加了模型以后变暗
  const day = [light('ambient', { intensity: 0.3 }), sun];
  const spots: [number, number][] = [];
  for (let x = 120; x < 520; x += 20) for (let y = 250; y < 300; y += 10) spots.push([x, y]);
  const lum = async (layers: unknown[]) => (await frames(layers, [0], spots, camera)).frames[0]!.pixels.map((p) => p[0]! + p[1]! + p[2]!);
  const [empty, withBot] = [await lum([scene, floor, ...day]), await lum(actors(day))];
  expect(withBot.filter((v, i) => v < empty[i]! * 0.7).length).toBeGreaterThan(3);

  if (rt.stable) {
    const wall = { id: 'wall', name: 'wall', type: 'block', block: 'test:brick', size: 200, parent: 's', props: { x: 60, y: -120, z: 240 } };
    const [a, b] = [await call('animCode', [scene, floor, model({ parent: 's' }), wall, ...day], camera), await call('animCode', [scene, floor, wall, model({ parent: 's' }), ...day], camera)];
    for (const r of await call('compCompareCode', a, b, OUT, N1, [0])) {
      expect(r.nonEmpty).toBeGreaterThan(5000);
      expect(r.differing).toBe(0);
    }
  }
  await shot('scene-walk', [scene, floor, model({ parent: 's', animation: 'walk' }, { x: -230, rotY: 30 }), model({ id: 'red', parent: 's', model: RED, animation: 'wave' }, { x: 230, rotY: -25 }), light('ambient', { intensity: 0.45 }), sun], 9);
  await shot('flat-walk', [model({ animation: 'walk', size: 420 }, { y: -340, rotY: 35 })], 9);
});

/** 把“贴图 × 顶点色”原样输出的光影 */
const PACK = {
  settings: { enabled: true, packId: '7'.repeat(64), name: 'Plain', options: {} },
  data: {
    mcVersion: 12001,
    textures: {},
    files: {
      'gbuffers_textured.vsh': '#version 120\nvarying vec2 uv; varying vec4 tint;\nvoid main(){uv=gl_MultiTexCoord0.xy;tint=gl_Color;gl_Position=ftransform();}',
      'gbuffers_textured.fsh': '#version 120\nuniform sampler2D texture; varying vec2 uv; varying vec4 tint;\nvoid main(){gl_FragData[0]=texture2D(texture,uv)*tint;}',
    },
  },
};

test('T-MDL-10 开光影时模型交给光影画，贴图读得到', async () => {
  const code = await call('animCode', [scene, model({ parent: 's' }), light('ambient', { intensity: 0.1 })], camera);
  const points: [number, number][] = [[320, 185], [320, 5]];
  const run = async (shader?: typeof PACK) => {
    const r = await call('compFrames', code, '', OUT, N1, [0], points, [], false, undefined, shader);
    expect(r.phase, r.message).toBe('ok');
    return r;
  };
  const [on, off] = [await run(PACK), await run()];
  expect(on.warnings).toEqual([]);
  const [chest, sky] = on.frames[0]!.pixels as number[][];
  // 胸口是蓝色那一格，不是没贴图的白色，也没有被 0.1 的环境光压暗
  expect(chest![3]).toBe(255);
  expect(chest![2]!).toBeGreaterThan(chest![0]! + 30);
  expect(chest![2]!).toBeLessThan(240);
  expect(off.frames[0]!.pixels[0]![2]!).toBeLessThan(chest![2]! / 1.5);
  expect(sky).toEqual([0, 0, 0, 0]);
});
