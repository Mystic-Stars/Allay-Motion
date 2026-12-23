// pnpm test:engine：帧管线的验收测试（docs/02-engine.md 2.6 的 T-ENG-1 至 T-ENG-5），以及 Worker 里的隔离与看门狗。
// 在 Electron 自带的 Chromium 里跑真实的 WebGL2：窗口不显示、不抢焦点（docs/decisions.md“测试在后台运行”）。
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';
import { _electron as electron, expect, test, type ElectronApplication, type Page } from '@playwright/test';
import type { Harness, TemplateName } from './harness/harness';
import { probeRenderTargets, type RtProbeVerdict } from './rt-probe';

const ROOT = resolve(import.meta.dirname, '../..');
const ELECTRON = createRequire(join(ROOT, 'apps/desktop/package.json'))('electron') as string;

let app: ElectronApplication;
let page: Page;
/** 渲染目标稳定性探针的结论：不稳定时逐字节的判定（T-ENG-1）带理由跳过（tests/engine/rt-probe.ts） */
let rt: RtProbeVerdict;

test.beforeAll(async () => {
  const env: Record<string, string> = {};
  for (const [k, v] of Object.entries(process.env)) if (v !== undefined && k !== 'ELECTRON_RUN_AS_NODE' && k !== 'NODE_OPTIONS') env[k] = v;
  app = await electron.launch({ executablePath: ELECTRON, args: [join(import.meta.dirname, 'electron-main.mjs')], env });
  page = await app.firstWindow();
  await page.waitForFunction(() => window.harnessReady === true);
  rt = await probeRenderTargets(app, page);
  console.log(`[engine] ${rt.summary}`);
});

/** 逐字节判定的测试开头调用：探针证明这块显卡会写坏渲染目标时跳过，并把探针的结果记进测试输出 */
function requireStableRenderTargets(): void {
  test.info().annotations.push({ type: 'rt-probe', description: rt.summary });
  test.skip(!rt.stable, rt.summary);
}

test.afterAll(async () => {
  await app?.close();
});

type Fn = { [K in keyof Harness]: Harness[K] extends (...a: infer A) => infer R ? (...a: A) => R : never };
/** 在测试页里调用 window.harness 的方法 */
function call<K extends keyof Harness>(name: K, ...args: Parameters<Fn[K]>): Promise<Awaited<ReturnType<Fn[K]>>> {
  return page.evaluate(
    ([n, a]) => (window.harness[n as keyof Harness] as (...x: unknown[]) => unknown)(...(a as unknown[])),
    [name, args] as const,
  ) as Promise<Awaited<ReturnType<Fn[K]>>>;
}

const HD = { width: 1920, height: 1080, fps: 60 };
const N1 = { subframes: 1, shutterAngle: 180 };
const STANDARD = { subframes: 8, shutterAngle: 180 };
const BLOCK: TemplateName = 'blockWipe';

test('T-ENG-1 确定性：全部帧顺序渲染一遍、乱序渲染一遍，逐字节相同', async () => {
  requireStableRenderTargets();
  const output = { width: 1280, height: 720, fps: 60 };
  const seq = await call('frameHashes', BLOCK, output, STANDARD, false);
  const shuf = await call('frameHashes', BLOCK, output, STANDARD, true);
  expect(seq.hashes.length).toBe(await call('frameCount', seq.duration, 60));
  expect(shuf.order).not.toEqual(seq.order);
  expect(shuf.hashes).toEqual(seq.hashes);
  // 不是所有帧都一样（确实在动）
  expect(new Set(seq.hashes).size).toBeGreaterThan(seq.hashes.length / 2);
});

test('T-ENG-1 同一个 Worker 里穿插渲染别的帧后，同一帧仍逐字节相同', async () => {
  requireStableRenderTargets();
  const r = await call('selfCheck', BLOCK, { width: 960, height: 540, fps: 60 }, 20, [50, 3, 66, 0, 33]);
  expect(r.second).toBe(r.first);
});

test('T-ENG-1 两张九宫格叠着、上面几行线性过滤的矢量字：16 个子帧，同一帧反复渲染逐字节相同', async () => {
  // 物品提示框（045）在 T-TPL-4 第 26 组参数下偶发不一致的那种结构（tests/fixtures/templates/partial-cover.js 铺了 88 个），
  // 135×135、快门角 0（16 个子帧画的是同一个场景）。会写坏渲染目标的驱动上，这里每 40 次大约有 1 次不同（docs/decisions.md）
  requireStableRenderTargets();
  const r = await call('repeatFrame', 'partialCover', { width: 135, height: 135, fps: 30 }, { subframes: 16, shutterAngle: 0 }, 1, 40);
  expect(r.distinct, `renders that differ from the first: ${JSON.stringify(r.differing)}`).toBe(1);
});

test('T-ENG-2 alpha：50% 白为 (255,255,255,128±1)，不透明红为 (255,0,0,255)，矩形外 alpha 为 0', async () => {
  // 1920×1080 时 1 设计单位 = 1 像素；白矩形中心在 (−400, 0)，红矩形中心在 (400, 0)
  const points: [number, number][] = [
    [560, 540],
    [460, 440],
    [1360, 540],
    [1259, 640],
    [10, 10],
    [960, 540],
    [1900, 1070],
  ];
  for (const quality of [N1, STANDARD]) {
    const r = await call('samplePixels', 'alphaRects', HD, 30, quality, points);
    expect(r.length).toBe(1920 * 1080 * 4);
    for (const p of r.pixels.slice(0, 2)) {
      expect(p.slice(0, 3)).toEqual([255, 255, 255]);
      expect(Math.abs(p[3]! - 128)).toBeLessThanOrEqual(1);
    }
    for (const p of r.pixels.slice(2, 4)) expect(p).toEqual([255, 0, 0, 255]);
    for (const p of r.pixels.slice(4)) expect(p[3]).toBe(0);
  }
});

test('T-ENG-3 运动模糊守恒：N = 16、A = 180，行 alpha 之和 = 宽度 × 255（误差 ≤ 1%），两端单调过渡', async () => {
  const row = await call('rowAlpha', 'movingRect', HD, 3, { subframes: 16, shutterAngle: 180 }, 540);
  const sum = row.reduce((a, b) => a + b, 0);
  const expected = 300 * 255;
  expect(Math.abs(sum - expected) / expected).toBeLessThanOrEqual(0.01);
  // 先单调不减到 255，保持，再单调不增
  const first = row.findIndex((a) => a > 0);
  const last = row.length - 1 - [...row].reverse().findIndex((a) => a > 0);
  const peak = row.indexOf(255);
  expect(peak).toBeGreaterThan(first);
  let i = first;
  for (; i < row.length - 1 && row[i + 1]! >= row[i]!; i++);
  for (; i < last; i++) expect(row[i + 1]!, `x=${i + 1}`).toBeLessThanOrEqual(row[i]!);
  // 快门 180° = 半帧 = 100 设计单位的拖影：左右各约 100 像素的过渡
  const ramp = row.slice(first, peak).length;
  expect(ramp).toBeGreaterThan(80);
  expect(ramp).toBeLessThan(120);
});

test('T-ENG-3 模板快门独立开关，关闭等于单次采样，重开恢复原图', async () => {
  const { on, single, zero, wide, off, restored } = await call('blurSwitch', HD, 3);
  const ramp = (row: number[]) => row.filter((alpha) => alpha > 0 && alpha < 255).length;
  expect(ramp(on)).toBeGreaterThan(ramp(single));
  expect(ramp(wide)).toBeGreaterThan(ramp(on));
  expect(zero).toEqual(single);
  expect(off).toEqual(single);
  expect(restored).toEqual(on);
});

test('T-ENG-4 模板开关在普通预览和相同画质的导出中一致', async () => {
  for (const exposure of [true, false]) {
    const results = await call('previewVsExport', 'blurRect', HD, [3, 4, 3], 4, { exposure });
    for (const frame of results) {
      expect(frame.nonEmpty).toBeGreaterThan(0);
      expect(frame.alpha).toBeLessThanOrEqual(1);
      expect(frame.premul).toBeLessThanOrEqual(1);
    }
  }
});

test('T-ENG-4 预览与导出一致：同一 t、同一分辨率、N = 1', async () => {
  const gpu = await call('gpu');
  test.info().annotations.push({ type: 'renderer', description: gpu });
  const results = await call('previewVsExport', BLOCK, { width: 960, height: 540, fps: 60 }, [6, 12, 20, 33, 50, 60]);
  for (const r of results) {
    // 诊断（docs/decisions.md M8）：alpha ≥ 128 里差得最多的像素，打进日志
    if (r.colorHigh > 1) console.log(`[T-ENG-4] ${gpu} frame ${r.index} colorHigh=${r.colorHigh} worst=${JSON.stringify(r.worstHigh)}`);
    expect(r.length).toBe(true);
    expect(r.nonEmpty, `frame ${r.index} draws something`).toBeGreaterThan(0);
    // 8 位量化由 resolve 着色器自己做（docs/decisions.md“8 位量化由引擎自己做”）：预览的预乘值是用导出的同一组整数算的，
    // 所以 alpha、预乘域、不透明像素的颜色都应当逐字节相同，不取决于渲染器的取整方式。
    expect(r.alpha, `frame ${r.index} alpha`).toBe(0);
    expect(r.premul, `frame ${r.index} premultiplied`).toBe(0);
    expect(r.colorOpaque, `frame ${r.index} opaque colour`).toBe(0);
    // 换算回直通 alpha 时，预乘值的取整误差放大 255 / a 倍：alpha ≥ 128 时最多 127 / 128，取整后 ≤ 1（规格的判定）
    expect(r.colorHigh, `frame ${r.index} colour where a ≥ 128`).toBeLessThanOrEqual(1);
  }
});

test('T-ENG-5 分辨率无关：1080p 与 2160p 缩小一半的平均绝对误差 ≤ 2/255', async () => {
  for (const index of [12, 20, 33]) {
    const r = await call('resolutionIndependence', BLOCK, HD, index, STANDARD);
    expect(r.opaqueFraction).toBeGreaterThan(0.05);
    expect(r.mae, `frame ${index}`).toBeLessThanOrEqual(2);
  }
});

test('T1 默认参数：首末帧全透明，剪辑点完全不透明（04-templates.md 4.6）', async () => {
  for (const output of [HD, { width: 1080, height: 1920, fps: 60 }, { width: 1080, height: 1080, fps: 60 }]) {
    const r = await call('alphaRange', BLOCK, output, [0, 33, -1], STANDARD);
    expect(r.cutTime).toBeCloseTo(0.55, 6);
    const [first, cut, last] = r.frames;
    expect(first!.max).toBe(0);
    expect(cut!.index).toBe(Math.round(0.55 * 60));
    expect(cut!.min).toBe(255);
    expect(last!.max).toBe(0);
  }
});

test('开发构建里 update 期间调用 Math.random 会抛错（2.4）', async () => {
  const r = await call('expectFailure', 'randomInUpdate', { width: 256, height: 144, fps: 30 });
  expect(r.failed).toBe(true);
  expect(r.message).toMatch(/Math\.random\(\) is not allowed/);
  expect(r.dead).toBe(false);
});

test('T-ARC-4 源码里有 import() 的模板在装载前被拒绝', async () => {
  const r = await call('expectFailure', 'usesImport', { width: 256, height: 144, fps: 30 });
  expect(r.failed).toBe(true);
  expect(r.name).toBe('TemplateCodeError');
});

test('T-ARC-4 模板拿不到 window、self.allay、fetch、indexedDB，也不能经 Function/eval 做动态 import()', async () => {
  const warnings = await call('loadWarnings', 'escapeAttempts', { width: 256, height: 144, fps: 30 });
  const got = Object.fromEntries(warnings.map((w) => w.split('=') as [string, string]));
  expect(got).toMatchObject({
    window: 'undefined',
    document: 'undefined',
    allay: 'undefined',
    selfAllay: 'undefined',
    fetch: 'undefined',
    XMLHttpRequest: 'undefined',
    WebSocket: 'undefined',
    EventSource: 'undefined',
    indexedDB: 'undefined',
    caches: 'undefined',
    importScripts: 'undefined',
    BroadcastChannel: 'undefined',
  });
  expect(got.dynamicImport).toMatch(/^blocked/);
  expect(got.eval).toMatch(/^blocked/);
});

test('T-ARC-5（引擎层）update 死循环：看门狗在时限内终止 Worker', async () => {
  const r = await call('expectFailure', 'hangUpdate', { width: 256, height: 144, fps: 30 }, { exportFrame: 2000 });
  expect(r.failed).toBe(true);
  expect(r.name).toBe('EngineUnresponsiveError');
  expect(r.dead).toBe(true);
  expect(r.ms).toBeLessThan(2000 + 1500);
});


test('T-ENG-SHADER-8 光影自己的天空：缺省透明，打开后填满空白处，没有方块的时刻也有，太阳随游戏时间走', async () => {
  const r = await call('shaderSky');
  expect(r.shaderIssue).toBeUndefined();
  expect(r.off).toEqual([[0, 255, 0, 255], [0, 0, 0, 0]]);
  expect(r.on[0]).toEqual([0, 255, 0, 255]);
  expect(r.opaque).toBe(true);
  // 正午：天空偏蓝，地平线以下是更亮的雾色
  const [, sky, below] = r.on;
  expect(sky![2]).toBeGreaterThan(sky![0]! + 80);
  expect(below![0]).toBeGreaterThan(sky![0]! + 40);
  expect(r.empty[1]).toEqual(sky);
  expect(r.empty[0]![3]).toBe(255);
  // 正午太阳在头顶，红色分量被它加满
  expect(r.sun[0]).toBe(255);
  expect(r.night[2]).toBeLessThan(40);
  expect(r.same).toBe(true);
});

test('T-ENG-SHADER-11 透明导出留下越出轮廓的光、不带天空；高质量噪点更小，重复和乱序渲染一致', async () => {
  const result = await call('shaderExport');
  for (const frame of [result.realtime, result.high]) {
    // 光的颜色照包写的（红最亮、没有蓝），alpha 是最亮的通道
    expect(frame.glow[0]).toBe(255);
    expect(frame.glow[2]).toBeLessThan(10);
    // 叠在黑底上等于包画的 (0.3, 0.15, 0)，容许 0.004（线性）的下限带来的差
    const [red, green] = [0, 1].map((i) => frame.glow[i]! * frame.glow[3]! / 255);
    expect(Math.abs(red! - 76)).toBeLessThan(5);
    expect(Math.abs(green! - 38)).toBeLessThan(5);
    expect(frame.empty).toEqual([0, 0, 0, 0]);
    expect(frame.solid[3]).toBe(255);
  }
  expect(Math.abs(result.high.glow[3]! - result.realtime.glow[3]!)).toBeLessThanOrEqual(2);
  // 预览和导出是同一份画面
  expect(result.preview.glow[3]).toBe(result.realtime.glow[3]);
  expect(result.preview.empty).toEqual([0, 0, 0, 0]);
  expect(result.noise[0]).toBeGreaterThan(5);
  expect(result.noise[1]!).toBeLessThan(result.noise[0]! / 2);
  expect(result.again).toEqual(result.first);
  expect(new Set(result.first).size).toBe(4);
});
test('T-ENG-SHADER-1 多通道、分层、直通 alpha、区间、预览导出、乱序子帧、切换和失败回退', async () => {
  const result = await call('shaderPasses', process.env.ALLAY_SHADER_BENCH === '1');
  console.log(JSON.stringify(result));
  expect(result.warnings).toEqual([]);
  expect(result.logs).toEqual([]);
  expect(result.hashes).toEqual(result.repeated);
  expect(result.sameThumb).toBe(true);
  const plainPreview = [128, 128, 128, 128];
  expect(result.transientFallback).toEqual(plainPreview);
  expect(result.transientIssue).toBe('draw');
  expect(result.transientExport).toBe('draw');
  expect(result.invalidExport).toBe('load');
  expect(result.missingExport).toBe('missing');
  expect(result.missingIssue).toBe('missing');
  expect(result.publicSettings).toEqual([0, 255, 255, 128]);
  expect(result.ordinaryLight[0]![0]).toBeGreaterThan(0);
  expect(result.ordinaryLight[0]!.slice(1)).toEqual([0, 0, 128]);
  expect(result.ordinaryLight[1]).toEqual([0, 0, 0, 128]);
  expect(result.ordinaryLight[2]).toEqual(result.ordinaryLight[0]);
  expect(result.behind).toEqual(result.pixel);
  expect(result.recovered).toBe(true);
  expect(result.disabled).toEqual(plainPreview);
  expect(result.excluded).toEqual(plainPreview);
  expect(result.resumed).toBe(true);
  // 两次 RGBA8 中间结果和 RGBA16F 线性化在量化边界上允许 ±1，乱序哈希仍逐字节比较。
  const check = (pixel: number[], expected: number[]) => {
    expect(pixel[3]).toBe(expected[3]);
    for (let i = 0; i < 3; i++) expect(Math.abs(pixel[i]! - expected[i]!)).toBeLessThanOrEqual(1);
  };
  expect(result.hashes[0]).not.toBe(result.hashes[1]);
  check(result.pixel, [128, 64, 128, 128]);
  check(result.foreground, [255, 64, 0, 128]);
  check(result.forcedAlpha, [255, 64, 0, 128]);
  check(result.water, [255, 64, 0, 128]);
  expect(result.vertexLight).toEqual(result.light);
  check(result.vertexLight[0]!, [33, 247, 0, 128]);
  // 实例颜色 (.5, .25, 1) 是线性值，包里按 sRGB 乘
  check(result.instance[0]!, [188, 0, 128, 255]);
  check(result.instance[1]!, [0, 137, 128, 255]);
  expect(result.instance[2]).toEqual(result.instance[0]);
  expect(result.preview).toEqual([64, 32, 64, 128]);
  expect(result.overlay).toEqual([0, 255, 0, 255]);
  expect(result.outside).toEqual([0, 0, 0, 0]);
  const ordinary = [255, 255, 255, 128];
  [ordinary, [128, 64, 96, 128], [128, 64, 159, 128], ordinary].forEach((expected, i) => check(result.edges[i]!, expected));
  expect(result.light[0]![0]).toBeGreaterThan(0);
  expect(result.light[1]![0]! - result.light[0]![0]!).toBeGreaterThan(100);
  check(result.fixed, [64, 32, 32, 128]);
  expect(result.failed?.detail).toContain('final');
  expect(result.unsupported?.code).toBe('compute');
  expect(result.fallback).toEqual(plainPreview);
  expect(result.off).toEqual(ordinary);
});
