// 带灯光的离屏合成（docs/02-engine.md 2.12.1 的 T-ENG-LIT-1 至 T-ENG-LIT-7）：共用深度、平行光投影子、点光源、自发光、
// 乱序逐字节一致、预览与导出一致、灯不影响合成外面。场景在 tests/fixtures/templates/scene3d.js，方块和贴图都是拼出来的。
// 输出 192 × 108：1 像素 = 10 设计单位。
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';
import { _electron as electron, expect, test, type ElectronApplication, type Page } from '@playwright/test';
import type { Harness } from './harness/harness';
import { probeRenderTargets, type RtProbeVerdict } from './rt-probe';

const ROOT = resolve(import.meta.dirname, '../..');
const ELECTRON = createRequire(join(ROOT, 'apps/desktop/package.json'))('electron') as string;
const CODE = readFileSync(join(ROOT, 'tests/fixtures/templates/scene3d.js'), 'utf8');

const OUT = { width: 192, height: 108, fps: 30 };
const N1 = { subframes: 1, shutterAngle: 180 };
const N8 = { subframes: 8, shutterAngle: 180 };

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
  console.log(`[scene3d] ${rt.summary}`);
});

test.afterAll(async () => {
  await app?.close();
});

/** 逐字节判定的测试开头调用（同 engine.spec.ts） */
function requireStableRenderTargets(): void {
  test.info().annotations.push({ type: 'rt-probe', description: rt.summary });
  test.skip(!rt.stable, rt.summary);
}

type Fn = { [K in keyof Harness]: Harness[K] extends (...a: infer A) => infer R ? (...a: A) => R : never };
function call<K extends keyof Harness>(name: K, ...args: Parameters<Fn[K]>): Promise<Awaited<ReturnType<Fn[K]>>> {
  return page.evaluate(
    ([n, a]) => (window.harness[n as keyof Harness] as (...x: unknown[]) => unknown)(...(a as unknown[])),
    [name, args] as const,
  ) as Promise<Awaited<ReturnType<Fn[K]>>>;
}

/** 设计坐标 → 像素 */
const at = (x: number, y: number): [number, number] => [Math.round((x + 960) / 10), Math.round((540 - y) / 10)];

async function pixels(scenario: string, index: number, points: [number, number][], quality = N1) {
  const r = await call('compFrames', CODE, scenario, OUT, quality, [index], points);
  expect(r.phase, `${scenario}: ${r.message}`).toBe('ok');
  expect(r.warnings.filter((w) => /shader|light/i.test(w))).toEqual([]);
  return r.frames[0]!.pixels;
}

/** 颜色乘上光（线性空间）之后的 sRGB */
function lit(c: number[], k: number): number[] {
  const lin = (b: number) => (b / 255 <= 0.04045 ? b / 255 / 12.92 : ((b / 255 + 0.055) / 1.055) ** 2.4);
  const enc = (v: number) => Math.round(255 * (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055));
  return [...c.map((b) => enc(Math.min(1, lin(b) * k))), 255];
}
function near(actual: number[], expected: number[], tol = 3): void {
  actual.forEach((v, i) => expect(Math.abs(v - expected[i]!), `${actual.join(',')} vs ${expected.join(',')}`).toBeLessThanOrEqual(tol));
}

test('T-ENG-LIT-1 同一个合成里按深度遮挡，和添加的顺序无关；没有灯时保留烘好的面明暗', async () => {
  const a = await call('fakeColor', 'test:block/cube_a');
  const b = await call('fakeColor', 'test:block/cube_b');
  const shade = (c: number[]) => [...c.map((v) => v * 0.8), 255];
  const points = [at(0, 0), at(-180, 0), at(180, 0)];
  const front = await pixels('occlusion', 0, points);
  near(front[0]!, shade(b));
  near(front[1]!, shade(a));
  near(front[2]!, shade(b));
  near((await pixels('occlusion swap', 0, points))[0]!, shade(a));
  requireStableRenderTargets();
  for (const s of ['occlusion', 'occlusion swap']) expect((await call('compCompare', CODE, s, `${s} reverse`, OUT, N8, [0]))[0]).toMatchObject({ differing: 0 });
});

test('T-ENG-LIT-2 平行光投影子：影子落在背光一侧，关掉投影就没有，半透明的东西影子变淡', async () => {
  const c = await call('fakeColor', 'test:block/cube_a');
  const points = [at(-385, 0), at(290, 0), at(0, 0)];
  const direct = 0.75 * Math.SQRT1_2;
  const f = await pixels('shadow', 0, points);
  near(f[0]!, lit(c, 0.25 + direct));
  near(f[1]!, lit(c, 0.25));
  near(f[2]!, lit(c, 0.25 + direct));
  near((await pixels('shadow noshadow', 0, points))[1]!, lit(c, 0.25 + direct));
  near((await pixels('shadow faded', 0, points))[1]!, lit(c, 0.25 + direct / 2));
});

test('T-ENG-LIT-15 半透明没有颗粒：物体上和影子里每个像素都一样，1 到 8 个子帧都是', async () => {
  const c = await call('fakeColor', 'test:block/cube_a');
  const patch = (x: number, y: number) => Array.from({ length: 36 }, (_, i): [number, number] => [at(x, y)[0] + (i % 6) - 3, at(x, y)[1] + Math.floor(i / 6) - 3]);
  const direct = 0.75 * Math.SQRT1_2;
  for (const [scenario, subframes, tol] of [['shadow faded', 1, 2], ['shadow faded', 2, 2], ['shadow faded', 4, 5], ['shadow faded', 8, 3], ['shadow faded many', 1, 5], ['shadow faded many', 8, 3]] as const) {
    const f = await pixels(scenario, 0, [...patch(0, 0), ...patch(290, 0)], { subframes, shutterAngle: 180 });
    for (const [part, k] of [[f.slice(36), 0.25 + direct / 2]] as const) for (const p of part) near(p, lit(c, k), tol);
    const reds = f.slice(0, 36).map((p) => p[0]!);
    expect(Math.max(...reds) - Math.min(...reds), `${scenario} N=${subframes}`).toBeLessThanOrEqual(tol);
  }
});

test('T-ENG-LIT-3 点光源按距离衰减、到范围外为 0，亮度逐帧变', async () => {
  const c = await call('fakeColor', 'test:block/cube_a');
  const points = [at(0, 0), at(297, 0), at(700, 0)];
  const f = await pixels('point', 15, points);
  near(f[0]!, lit(c, 0.5 * (1 - 0.04) ** 2), 4);
  near(f[1]!, lit(c, 0.5 * (100 / Math.hypot(300, 100)) * (1 - 0.4) ** 2), 4);
  expect(f[2]).toEqual([0, 0, 0, 255]);
  expect((await pixels('point', 0, points))[0]).toEqual([0, 0, 0, 255]);
});

test('T-ENG-LIT-4 自发光只加在会发光的方块上', async () => {
  const f = await pixels('emission', 0, [at(-200, 0), at(200, 0)]);
  expect(f[0]).toEqual([0, 0, 0, 255]);
  expect(f[1]![0]).toBeGreaterThan(200);
});

test('T-ENG-LIT-5 乱序、倒播、每帧多个子帧逐字节一致', async () => {
  requireStableRenderTargets();
  for (const s of ['town', 'town night']) {
    const r = await call('compFrames', CODE, s, OUT, N8, [3, 20, 11, 3, 11, 20], []);
    expect(r.phase, r.message).toBe('ok');
    const h = r.frames.map((x) => x.hash);
    expect(new Set(h).size).toBe(3);
    expect([h[3], h[4], h[5]]).toEqual([h[0], h[2], h[1]]);
  }
});

test('T-ENG-LIT-6 预览与导出一致', async () => {
  for (const r of await call('compPreviewVsExport', CODE, 'town', { width: 384, height: 216, fps: 30 }, [0, 13])) {
    expect(r.nonEmpty).toBeGreaterThan(10_000);
    expect(r.alpha).toBeLessThanOrEqual(1);
    expect(r.premul).toBeLessThanOrEqual(1);
  }
});

/** 只把“贴图 × 顶点色”原样输出的光影，不自己丢弃透明像素 */
const PACK = {
  settings: { enabled: true, packId: '7'.repeat(64), name: 'Plain', options: {} },
  data: {
    mcVersion: 12001,
    textures: {},
    files: {
      'gbuffers_textured.vsh': `#version 120
varying vec2 uv; varying vec4 tint;
void main(){uv=gl_MultiTexCoord0.xy;tint=gl_Color;gl_Position=ftransform();}`,
      'gbuffers_textured.fsh': `#version 120
uniform sampler2D texture; varying vec2 uv; varying vec4 tint;
void main(){gl_FragData[0]=texture2D(texture,uv)*tint;}`,
    },
  },
};

test('T-ENG-SHADER-7 三维场景交给光影画：方块、玩家的贴图和镂空都在，乱序重复逐字节一致', async () => {
  const c = await call('fakeColor', 'test:block/cube_a');
  const points = [at(-500, 0), at(-50, 0), at(50, 0), at(500, 0), at(0, 400)];
  const run = (shader?: typeof PACK) => call('compFrames', CODE, 'pack', OUT, N1, [3, 20, 3], points, [], false, undefined, shader);
  const [on, off] = [await run(PACK), await run()];
  expect(on.phase, on.message).toBe('ok');
  expect(on.warnings).toEqual([]);
  const [cube, solid, hole, player, empty] = on.frames[0]!.pixels as [number[], number[], number[], number[], number[]];
  near(cube, [...c, 255], 2);
  near(solid, [255, 255, 255, 255], 2);
  // 镂空的一半露出后面的方块，不是黑块
  near(hole, [...c, 255], 2);
  // 玩家用自己的着色器材质：贴图要读得到，不能是白的
  expect(player[3]).toBe(255);
  expect(Math.min(...player)).toBeLessThan(240);
  expect(empty).toEqual([0, 0, 0, 0]);
  // 场景里的灯换成了光影的光照：普通画法在 0.1 的环境光下是暗的
  expect(off.frames[0]!.pixels[0]![0]!).toBeLessThan(cube[0]! / 2);
  requireStableRenderTargets();
  expect(on.frames[2]!.hash).toBe(on.frames[0]!.hash);
});

test('T-ENG-LIT-7 灯只在自己的合成里起作用：外面的方块、物品、玩家、结构和普通合成逐字节不变', async () => {
  requireStableRenderTargets();
  for (const r of await call('compCompare', CODE, 'outside', 'outside with', { width: 640, height: 360, fps: 30 }, N8, [0, 9])) {
    expect(r.nonEmpty).toBeGreaterThan(5000);
    expect(r.differing).toBe(0);
  }
});
