// 离屏合成（ctx.compositions，docs/02-engine.md 2.12 的 T-ENG-COMP-1 至 T-ENG-COMP-9、T-ENG-COMP-14 至 T-ENG-COMP-16）：预合成、alpha 轨道遮罩、嵌套、
// 每个子帧乱序与倒播一致、线性预乘与直接画一致、预览与导出一致、深度与显存上限、异常释放。场景在 tests/fixtures/templates/compositor.js。
// 输出 192 × 108：1 像素 = 10 设计单位，设计坐标 (x, y) 在像素 ((x + 960) / 10, (540 − y) / 10)。
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';
import { _electron as electron, expect, test, type ElectronApplication, type Page } from '@playwright/test';
import type { Harness } from './harness/harness';
import { probeRenderTargets, type RtProbeVerdict } from './rt-probe';
import { isSoftwareRenderer } from './software';

const ROOT = resolve(import.meta.dirname, '../..');
const ELECTRON = createRequire(join(ROOT, 'apps/desktop/package.json'))('electron') as string;
const CODE = readFileSync(join(ROOT, 'tests/fixtures/templates/compositor.js'), 'utf8');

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
  console.log(`[compositor] ${rt.summary}`);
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
  return r.frames[0]!.pixels;
}

/** RGBA 各通道相差不超过 1 */
function near(actual: number[], expected: number[], label: string): void {
  for (let c = 0; c < 4; c++) expect(Math.abs(actual[c]! - expected[c]!), `${label}: ${actual.join(',')} vs ${expected.join(',')}`).toBeLessThanOrEqual(1);
}

test('T-ENG-COMP-1 预合成：重叠的不透明子层先压平再整体 50%，重叠区是上层颜色、alpha 128', async () => {
  const pts = [at(0, 0), at(-300, 0), at(300, 0), at(-800, 0)];
  for (const quality of [N1, N8]) {
    const [overlap, red, green, outside] = await pixels('overlap', 0, pts, quality);
    near(overlap!, [0, 255, 0, 128], 'overlap');
    near(red!, [255, 0, 0, 128], 'red only');
    near(green!, [0, 255, 0, 128], 'green only');
    expect(outside![3]).toBe(0);
  }
  // 对照：两层各自 50% 直接画，重叠区 alpha 是 191、颜色混着红（线性 (1/3, 2/3, 0) → sRGB 156、213）
  const [direct] = await pixels('overlap-direct', 0, [at(0, 0)]);
  near(direct!, [156, 213, 0, 191], 'direct overlap');
});

test('T-ENG-COMP-2 线性预乘：舞台大小的合成原位显示与直接画逐字节相同（N = 1 与 N = 8 运动模糊的每个子帧）', async () => {
  requireStableRenderTargets();
  for (const quality of [N1, N8]) {
    const r = await call('compCompare', CODE, 'identity', 'identity-direct', OUT, quality, [0, 5, 13, 22, 30]);
    for (const f of r) {
      expect(f.nonEmpty, `frame ${f.index} draws something`).toBeGreaterThan(0);
      expect(f.differing, `N=${quality.subframes} frame ${f.index} max diff ${f.maxDiff}`).toBe(0);
    }
  }
});

test('T-ENG-COMP-3 嵌套：50% 的合成里放缩小一半的 50% 合成，重叠区上层颜色、alpha 64', async () => {
  const [center, red, green, outside] = await pixels('nested', 0, [at(0, 0), at(-150, 0), at(250, 0), at(-300, 0)]);
  near(center!, [0, 255, 0, 64], 'overlap');
  near(red!, [255, 0, 0, 64], 'red only');
  near(green!, [0, 255, 0, 64], 'green only');
  expect(outside![3]).toBe(0);
});

test('T-ENG-COMP-4 alpha 遮罩：半透明遮罩像素给 alpha 128，反相互补，遮罩源不单独显示，遮罩源的不透明度与它自己显示时一致', async () => {
  const pts = [at(-480, 0), at(480, 270), at(480, -270)];
  const [left, rightTop, rightBottom] = await pixels('matte', 0, pts);
  near(left!, [255, 255, 255, 128], 'matte left (50% red)');
  near(rightTop!, [255, 255, 255, 255], 'matte right top (opaque blue)');
  expect(rightBottom![3], 'matte right bottom (empty)').toBe(0);

  const [il, irt, irb] = await pixels('matte-inverted', 0, pts);
  near(il!, [255, 255, 255, 128], 'inverted left');
  expect(irt![3], 'inverted right top').toBe(0);
  near(irb!, [255, 255, 255, 255], 'inverted right bottom');

  // 内容不透明、遮罩源整体 50%：作为遮罩给出的 alpha 和它自己显示时的 alpha 相同
  const asMatte = await pixels('matte-opacity', 0, pts);
  const alone = await pixels('matte-source-alone', 0, pts);
  near(asMatte[0]!, [255, 255, 255, 128], 'opacity matte left');
  near(asMatte[1]!, [255, 255, 255, 128], 'opacity matte right top');
  near(alone[0]!, [255, 0, 0, 128], 'source alone left');
  near(alone[1]!, [0, 0, 255, 128], 'source alone right top');
  for (let i = 0; i < 3; i++) expect(asMatte[i]![3], `point ${i}: alpha as matte = alpha shown alone`).toBe(alone[i]![3]);
});

test('T-ENG-COMP-5 链式与共用遮罩：两个合成共用一个带遮罩的遮罩源，遮罩源都不显示', async () => {
  const [tl, tr, bl, br, mid] = await pixels('chain', 0, [at(-480, 270), at(480, 270), at(-480, -270), at(480, -270), at(-480, 0)]);
  near(tl!, [255, 0, 0, 255], 'top left');
  expect(tr![3], 'top right').toBe(0);
  near(bl!, [0, 255, 0, 255], 'bottom left');
  expect(br![3], 'bottom right').toBe(0);
  // 正中一行是上下两块的分界；左半边要么红要么绿，不应出现遮罩源的白
  expect(mid![0] === 255 && mid![1] === 255 && mid![2] === 255, `no white from the matte sources: ${mid!.join(',')}`).toBe(false);
});

test('T-ENG-COMP-6 切换遮罩源、反相、隐藏：A→B→A 与倒播没有残影', async () => {
  const pts = [at(-480, 0), at(480, 0)];
  const seq = [0, 15, 0, 10, 15, 22, 28, 22, 10, 0];
  const r = await call('compFrames', CODE, 'switch', OUT, N1, seq, pts);
  expect(r.phase, r.message).toBe('ok');
  const byIndex = new Map<number, { hash: string; pixels: number[][] }>();
  for (const f of r.frames) {
    const first = byIndex.get(f.index);
    if (first) expect(f.hash, `frame ${f.index} rendered again`).toBe(first.hash);
    else byIndex.set(f.index, f);
  }
  const px = (i: number) => byIndex.get(i)!.pixels;
  near(px(0)[0]!, [255, 255, 255, 255], 'left matte: left');
  expect(px(0)[1]![3], 'left matte: right').toBe(0);
  expect(px(10)[0]![3], 'hidden: left').toBe(0);
  expect(px(10)[1]![3], 'hidden: right').toBe(0);
  expect(px(15)[0]![3], 'right matte: left').toBe(0);
  near(px(15)[1]!, [255, 255, 255, 255], 'right matte: right');
  expect(px(22)[0]![3], 'inverted left matte: left').toBe(0);
  near(px(22)[1]!, [255, 255, 255, 255], 'inverted left matte: right');
  near(px(28)[1]!, [255, 255, 255, 128], 'inverted, 50%: right');
});

test('T-ENG-COMP-7 确定性：顺序、倒播、乱序渲染全部帧（N = 8）逐字节相同', async () => {
  requireStableRenderTargets();
  const all = Array.from({ length: 31 }, (_, i) => i);
  const reversed = [...all].reverse();
  let s = 7;
  const shuffled = [...all];
  for (let i = shuffled.length - 1; i > 0; i--) {
    s = (Math.imul(s, 1103515245) + 12345) >>> 0;
    const j = s % (i + 1);
    [shuffled[i], shuffled[j]] = [shuffled[j]!, shuffled[i]!];
  }
  for (const scenario of ['switch', 'identity', 'perspective', 'chain', 'nested', 'blur', 'glow']) {
    const hashes = async (order: number[]) => {
      const r = await call('compFrames', CODE, scenario, OUT, N8, order, []);
      expect(r.phase, `${scenario}: ${r.message}`).toBe('ok');
      const out = new Map<number, string>();
      for (const f of r.frames) out.set(f.index, f.hash);
      return out;
    };
    const a = await hashes(all);
    const b = await hashes(reversed);
    const c = await hashes(shuffled);
    for (const i of all) {
      expect(b.get(i), `${scenario} frame ${i} reversed`).toBe(a.get(i));
      expect(c.get(i), `${scenario} frame ${i} shuffled`).toBe(a.get(i));
    }
  }
});

test('T-ENG-COMP-8 预览与导出一致：同一 t、同一分辨率、N = 1', async () => {
  for (const scenario of ['overlap', 'nested', 'matte', 'chain', 'switch', 'perspective', 'blend-add', 'blur', 'glow']) {
    const r = await call('compPreviewVsExport', CODE, scenario, OUT, [0, 9, 15, 22, 28]);
    for (const f of r) {
      if (scenario !== 'switch' || f.index !== 9) expect(f.nonEmpty, `${scenario} frame ${f.index} draws something`).toBeGreaterThan(0);
      expect(f.alpha, `${scenario} frame ${f.index} alpha`).toBe(0);
      expect(f.premul, `${scenario} frame ${f.index} premultiplied`).toBe(0);
    }
  }
  // 混合方式：底下的蓝加上合成里的红
  const [magenta] = await pixels('blend-add', 0, [at(0, 0)]);
  near(magenta!, [255, 0, 255, 255], 'add');
});

test('T-ENG-COMP-15 效果：模糊按半径摊开边缘、缓冲外当作透明，发光叠在原画面外侧；乱序渲染一致，非法值钳住', async () => {
  const pts = [at(0, 0), at(100, 0), at(150, 0), at(300, 0)];
  // 不加效果：边缘是硬的
  const [c0, edge0, near0, far0] = await pixels('plain', 0, pts);
  near(c0!, [255, 255, 255, 255], 'plain center');
  expect(near0![3]).toBe(0);
  expect(far0![3]).toBe(0);
  // at(100, 0) 是像素 106，中心在设计坐标 105，刚好在方块外
  expect(edge0![3]).toBe(0);
  // t = 1/3：半径 100（σ = 50）。中心 ≈ erf(√2)² ≈ 0.91，边缘外 5 约 0.44，外侧 50 约 0.15，外侧 200 几乎为 0
  const blurred = await pixels('blur', 10, pts);
  expect(blurred[0]![3]).toBeGreaterThan(215);
  expect(blurred[0]![3]).toBeLessThan(245);
  expect(blurred[1]![3]).toBeGreaterThan(95);
  expect(blurred[1]![3]).toBeLessThan(135);
  expect(blurred[2]![3]).toBeGreaterThan(20);
  expect(blurred[2]![3]).toBeLessThan(60);
  expect(blurred[3]![3]).toBeLessThanOrEqual(2);
  // 乱序：同一帧与先渲染别的帧之后的结果逐像素相同
  const order = await call('compFrames', CODE, 'blur', OUT, N1, [20, 10, 0, 10], pts);
  expect(order.phase, order.message).toBe('ok');
  const tens = order.frames.filter((f) => f.index === 10).map((f) => f.pixels);
  expect(tens).toHaveLength(2);
  expect(tens[0]).toEqual(blurred);
  expect(tens[1]).toEqual(blurred);
  expect(order.frames.find((f) => f.index === 0)!.pixels).toEqual(await pixels('plain', 0, pts));
  // 发光：原画面不变（中心仍满），外侧加上模糊后的光
  const glow = await pixels('glow', 0, pts);
  near(glow[0]!, [255, 255, 255, 255], 'glow center');
  expect(glow[2]![3]).toBeGreaterThan(20);
  expect(glow[2]![0]).toBeGreaterThan(200);
  expect(glow[3]![3]).toBeLessThanOrEqual(2);
});

test('T-ENG-COMP-16 效果的边缘与分辨率：半透明边缘反预乘后仍是原色（无黑边白边）；同一半径在 1080p 与 4K 下 alpha 分布一致', async () => {
  const xs = [100, 125, 150, 175, 200, 250];
  const pt = (out: { width: number; height: number }, x: number): [number, number] => [Math.floor(((x + 960) * out.width) / 1920), Math.floor((540 * out.height) / 1080)];
  for (const scenario of ['blur-color', 'glow-color']) {
    const r = await call('compFrames', CODE, scenario, OUT, N1, [0], xs.map((x) => at(x, 0)));
    expect(r.phase, r.message).toBe('ok');
    let semi = 0;
    for (const [i, px] of r.frames[0]!.pixels.entries()) {
      const a = px[3]!;
      if (a < 16 || a > 250) continue;
      semi++;
      // 8 位回读在低 alpha 时有量化误差，按 alpha 放宽
      const tol = Math.max(3, Math.ceil(510 / a));
      for (const [c, want] of [[0, 0x33], [1, 0x66], [2, 0xcc]] as const) {
        expect(Math.abs(px[c]! - want), `${scenario} x = ${xs[i]} alpha ${a}: ${px.join(',')}`).toBeLessThanOrEqual(tol);
      }
    }
    expect(semi, `${scenario} has semi-transparent edge samples`).toBeGreaterThanOrEqual(3);
  }
  const HD = { width: 1920, height: 1080, fps: 30 };
  const UHD = { width: 3840, height: 2160, fps: 30 };
  // 软件渲染（CI 的 WARP）画一帧 4K 模糊会超过导出看门狗的 30 s：只放宽这个测试自己的时限（×5），判定不变
  const software = isSoftwareRenderer(await call('gpu'));
  const timeouts = software ? { exportFrame: 150_000 } : undefined;
  if (software) test.setTimeout(600_000);
  const alphaAt = async (out: typeof HD) => {
    const r = await call('compFrames', CODE, 'blur-color', out, N1, [0], xs.map((x) => pt(out, x)), [], false, timeouts);
    expect(r.phase, r.message).toBe('ok');
    return r.frames[0]!.pixels.map((p) => p[3]!);
  };
  const hd = await alphaAt(HD);
  const uhd = await alphaAt(UHD);
  expect(hd.some((a) => a > 20 && a < 235)).toBe(true);
  for (let i = 0; i < xs.length; i++) expect(Math.abs(hd[i]! - uhd[i]!), `x = ${xs[i]}: 1080p ${hd[i]} vs 4K ${uhd[i]}`).toBeLessThanOrEqual(4);
});

test('T-ENG-COMP-14 模板代码读不到合成缓冲：每个子帧（含上一帧结束、主场景渲染抛错之后）update 里嵌套两层合成的贴图引用都是空的，换 uniforms 条目截不到', async () => {
  const r = await call('compFrames', CODE, 'peek', OUT, N8, [0, 15, 30, 15], [at(0, 0)]);
  expect(r.phase, r.message).toBe('ok');
  for (const f of r.frames) near(f.pixels[0]!, [0, 255, 0, 128], `frame ${f.index}`);
  // 主场景渲染抛错（第 15 帧）之后：下一帧的 update 里引用也已清掉，画面照常
  const t = await call('compFrames', CODE, 'peek-throw', OUT, N1, [0, 15, 20, 15, 30], [at(0, 0)], [], true);
  expect(t.phase, t.message).toBe('ok');
  expect(t.dead, 'worker survives').toBe(false);
  for (const f of t.frames) {
    if (f.index === 15) expect(f.error, 'frame 15 fails in the main scene').toContain('main scene render failed on purpose');
    else {
      expect(f.error, `frame ${f.index}`).toBeUndefined();
      near(f.pixels[0]!, [0, 255, 0, 128], `frame ${f.index} after a failed main render`);
    }
  }
});

test('T-ENG-COMP-9 上限与异常释放：环（含自遮罩、A↔B、隐藏的遮罩源）、深度、显存、只能在 setup 里创建、数量与尺寸；出错后同一个引擎照常可用', async () => {
  const render = async (scenario: string, output = OUT) => call('compFrames', CODE, scenario, output, N1, [0], [at(0, 0)]);
  // 环：自遮罩、A↔B 互为遮罩（隐藏也报）、遮罩源的场景里有以它为遮罩的合成，都明确拒绝，不默默画空白
  for (const scenario of ['cycle', 'cycle-scene', 'cycle-self', 'cycle-pair']) {
    const r = await render(scenario);
    expect(r.phase, scenario).toBe('render');
    expect(r.diagnostic, scenario).toMatchObject({ kind: 'update', code: 'composition-cycle' });
  }
  // update 里切换来源的中间态有环、结束时没有：不报错，按结束时的遮罩画
  const transient = await call('compFrames', CODE, 'cycle-transient', OUT, N1, [0], [at(-480, 0), at(480, 0)]);
  expect(transient.phase, transient.message).toBe('ok');
  expect(transient.frames[0]!.pixels[0]![3], 'transient: left').toBe(0);
  near(transient.frames[0]!.pixels[1]!, [255, 255, 255, 255], 'transient: right');
  const deep = await render('depth');
  expect(deep.diagnostic).toMatchObject({ kind: 'update', code: 'composition-depth' });
  const ok = await render('depth-ok');
  expect(ok.phase, ok.message).toBe('ok');
  near(ok.frames[0]!.pixels[0]!, [255, 255, 255, 255], 'maxDepth levels draw');

  // 显存：2560 × 1440 时一个 2.8 × 2.8 舞台的合成超过 maxPixels，装载时警告、画到时报 composition-memory（不降分辨率）；小输出照常
  const big = await render('memory', { width: 2560, height: 1440, fps: 30 });
  expect(big.warnings.some((w) => w.includes('compositions need')), big.warnings.join('\n')).toBe(true);
  expect(big.phase).toBe('render');
  expect(big.diagnostic).toMatchObject({ kind: 'update', code: 'composition-memory' });
  expect(big.dead, 'worker survives').toBe(false);
  const small = await render('memory');
  expect(small.phase, small.message).toBe('ok');
  expect(small.warnings).toEqual([]);

  const late = await render('create-in-update');
  expect(late.diagnostic).toMatchObject({ kind: 'update', code: 'update-threw' });
  expect(late.message).toContain('only be called during setup');
  for (const [scenario, text] of [['too-many', 'too many compositions'], ['too-big', 'exceeds'], ['dispose-use', 'disposed'], ['setup-throws', 'setup failed']] as const) {
    const r = await render(scenario);
    expect(r.phase, scenario).toBe('load');
    expect(r.diagnostic, scenario).toMatchObject({ kind: 'setup' });
    expect(r.message, scenario).toContain(text);
  }

  // 同一个引擎先后装载会失败的场景，再装载正常的：上一次的合成都已释放，画面不受影响
  const after = await call('compFrames', CODE, 'overlap', OUT, N1, [0], [at(0, 0), at(-300, 0)], ['setup-throws', 'cycle', 'memory', 'too-many', 'chain']);
  expect(after.earlier.map((e) => e?.diagnostic?.code ?? null)).toEqual(['setup-threw', 'composition-cycle', null, 'setup-threw', null]);
  expect(after.phase, after.message).toBe('ok');
  near(after.frames[0]!.pixels[0]!, [0, 255, 0, 128], 'overlap after failures');
  near(after.frames[0]!.pixels[1]!, [255, 0, 0, 128], 'red after failures');
});
