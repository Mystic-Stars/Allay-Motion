// 高质量渲染（docs/path-tracing.md 的 T-ENG-PT-*）：同一帧重复渲染逐字节一致、影子、没有登记灯光的东西照常叠上、
// 透明通道、不能画时说明原因、取消。场景在 tests/fixtures/templates/path-trace.js。要支持 WebGPU 的显卡。
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';
import { _electron as electron, expect, test, type ElectronApplication, type Page } from '@playwright/test';
import type { Harness } from './harness/harness';

const ROOT = resolve(import.meta.dirname, '../..');
const ELECTRON = createRequire(join(ROOT, 'apps/desktop/package.json'))('electron') as string;
const CODE = readFileSync(join(ROOT, 'tests/fixtures/templates/path-trace.js'), 'utf8');
const LOOK = readFileSync(join(ROOT, 'tests/fixtures/templates/scene3d-look.js'), 'utf8');
const OUT = { width: 320, height: 180, fps: 30 };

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
  return page.evaluate(
    ([n, a]) => (window.harness[n as keyof Harness] as (...x: unknown[]) => unknown)(...(a as unknown[])),
    [name, args] as const,
  ) as Promise<Awaited<ReturnType<Fn[K]>>>;
}

/** 卡片中间、画面左上角（空的）、方块左右两边的地面（右边在影子里） */
const CARD: [number, number] = [95, 112];
const EMPTY: [number, number] = [4, 4];
const LIT: [number, number] = [205, 128];
const SHADE: [number, number] = [178, 98];
const luma = (p: number[]) => p[0]! * 0.2126 + p[1]! * 0.7152 + p[2]! * 0.0722;

test('T-ENG-PT-1 同一帧重复渲染、换一个引擎渲染都逐字节一致，和实时画的不同；进度从 0 走到 1', async () => {
  test.setTimeout(180_000);
  const a = await call('tracedFrames', CODE, 'box sky', OUT, [3, 9, 3], 16, [LIT]);
  expect(a.map((f) => f.reason), a[0]!.message).toEqual([null, null, null]);
  const b = await call('tracedFrames', CODE, 'box sky', OUT, [3], 16, [LIT]);
  expect(a[2]!.hash).toBe(a[0]!.hash);
  expect(b[0]!.hash).toBe(a[0]!.hash);
  expect(a[1]!.hash).not.toBe(a[0]!.hash);
  const trace = a[0]!.steps.filter((s) => s.startsWith('trace')).map((s) => Number(s.split(' ')[1]));
  expect(trace.length).toBeGreaterThan(1);
  expect(trace).toEqual([...trace].sort((x, y) => x - y));
  expect(trace.at(-1)).toBeGreaterThan(0.95);
});

test('T-ENG-PT-2 影子里的地面比照得到的暗；没有登记灯光的卡片和实时画的一样；空的地方透明，有东西的地方不透明', async () => {
  test.setTimeout(120_000);
  const [f] = await call('tracedFrames', CODE, 'box', OUT, [0], 64, [CARD, EMPTY, LIT, SHADE]);
  expect(f!.reason, f!.message).toBeNull();
  const [card, empty, lit, shade] = f!.traced;
  expect(card).toEqual(f!.realtime[0]);
  expect(empty).toEqual([0, 0, 0, 0]);
  expect(lit![3]).toBe(255);
  expect(shade![3]).toBe(255);
  expect(luma(shade!)).toBeLessThan(luma(lit!) * 0.75);
  // 灯是同一组：直接照到的地方和实时的亮度相近
  expect(luma(lit!) / luma(f!.realtime[2]!)).toBeGreaterThan(0.75);
  expect(luma(lit!) / luma(f!.realtime[2]!)).toBeLessThan(1.35);
});

test('T-ENG-PT-14 透明背景：盖满的地方不透明度全是 255，空的地方全是 0，降噪不改它们', async () => {
  test.setTimeout(120_000);
  const grid = (x0: number, x1: number, y0: number, y1: number) => {
    const out: [number, number][] = [];
    for (let y = y0; y <= y1; y += 2) for (let x = x0; x <= x1; x += 3) out.push([x, y]);
    return out;
  };
  // 地面上（避开左边的卡片）、画面上方空的一片，都离轮廓几个像素以上
  const [solid, empty] = [grid(118, 205, 98, 128), grid(4, 316, 2, 36)];
  const [f] = await call('tracedFrames', CODE, 'box', OUT, [0], 64, [...solid, ...empty]);
  expect(f!.reason, f!.message).toBeNull();
  const alphas = f!.traced.map((p) => p[3]!);
  expect(alphas.slice(0, solid.length).filter((a) => a !== 255)).toEqual([]);
  expect(alphas.slice(solid.length).filter((a) => a !== 0)).toEqual([]);
});

test('T-ENG-PT-16 特效那样写深度的半透明片：前后几层都叠上，和实时画的一样；躲在方块后面的被挡住', async () => {
  test.setTimeout(120_000);
  const [f] = await call('tracedFrames', CODE, 'smoke', OUT, [0], 64, [[160, 16], [143, 84]]);
  expect(f!.reason, f!.message).toBeNull();
  const [stack, hidden] = f!.traced;
  // 三层 50% 叠起来是 87.5%
  expect(Math.abs(f!.realtime[0]![3]! - 223)).toBeLessThanOrEqual(1);
  expect(stack).toEqual(f!.realtime[0]);
  expect(hidden![3]).toBe(255);
  expect(hidden![1]!).toBeLessThan(hidden![0]! * 1.3);
});

test('T-ENG-PT-18 实体的发光层：贴图全透明的地方露出本体，半透明的叠上去，不透明的全亮，都和实时画的相近', async () => {
  test.setTimeout(120_000);
  // 手臂、腿上各取全透明、半透明、不透明的格子（贴图见 harness/fake-resources.ts）
  const points: [number, number][] = [[317, 68], [317, 88], [317, 110], [370, 223], [370, 240], [372, 202]];
  const [f] = await call('tracedFrames', CODE, 'warden', { ...OUT, width: 640, height: 360 }, [0], 64, points);
  expect(f!.reason, f!.message).toBeNull();
  console.log(`[path-trace] emissive ${JSON.stringify([f!.traced, f!.realtime])}`);
  for (const [bare, half, glow] of [f!.realtime.slice(0, 3), f!.realtime.slice(3)]) {
    expect(bare![0]).toBeGreaterThan(80);
    expect(half![1]! - bare![1]!).toBeGreaterThan(60);
    expect(glow).toEqual([0, 255, 255, 255]);
  }
  for (const [i, p] of f!.traced.entries()) for (let k = 0; k < 4; k++) expect(Math.abs(p[k]! - f!.realtime[i]![k]!), `点 ${i} 通道 ${k}`).toBeLessThan(30);
});

test('T-ENG-PT-11 聚光灯、面光：照到的地方和实时的亮度相近，圈外都是黑的', async () => {
  test.setTimeout(120_000);
  const points: [number, number][] = [[140, 118], [160, 122], [178, 98], [205, 128], [60, 100]];
  for (const name of ['spot', 'area']) {
    const [f] = await call('tracedFrames', CODE, name, OUT, [0], 64, points);
    expect(f!.reason, f!.message).toBeNull();
    const pairs = points.map((_, i) => [Math.round(luma(f!.traced[i]!)), Math.round(luma(f!.realtime[i]!))]);
    console.log(`[path-trace] ${name} ${JSON.stringify(pairs)}`);
    const bright = pairs.filter(([, r]) => r! > 40);
    expect(bright.length).toBeGreaterThan(1);
    // 追踪的还有方块之间反弹的光，会亮一点
    for (const [t, r] of bright) {
      expect(t! / r!).toBeGreaterThan(0.8);
      expect(t! / r!).toBeLessThan(1.35);
    }
  }
});

test('T-ENG-PT-12 反光地面和水面：高质量渲染是真的倒影，和实时的亮度相近', async () => {
  test.setTimeout(120_000);
  // 方块前面的地面（照出方块）、旁边的地面、右边远处；水面同样几处
  const points: [number, number][] = [[140, 122], [150, 130], [205, 128], [240, 110], [40, 150]];
  for (const name of ['gloss', 'water']) {
    const [f] = await call('tracedFrames', CODE, name, OUT, [0], 64, points);
    expect(f!.reason, f!.message).toBeNull();
    const pairs = points.map((_, i) => [Math.round(luma(f!.traced[i]!)), Math.round(luma(f!.realtime[i]!))]);
    console.log(`[path-trace] ${name} ${JSON.stringify(pairs)}`);
    for (const [t, r] of pairs) if (r! > 40) {
      expect(t! / r!).toBeGreaterThan(0.7);
      expect(t! / r!).toBeLessThan(1.4);
    }
  }
});

test('T-ENG-PT-13 描边：高质量渲染和实时画在同样的地方', async () => {
  test.setTimeout(120_000);
  // 方块正面上沿的棱（三个像素里总有一个压在线上）、正面中间
  const points: [number, number][] = [[141, 70], [141, 71], [141, 72], [141, 90]];
  const [f] = await call('tracedFrames', CODE, 'lines', OUT, [0], 32, points);
  expect(f!.reason, f!.message).toBeNull();
  const [traced, realtime] = [f!.traced.map(luma), f!.realtime.map(luma)];
  console.log(`[path-trace] lines ${JSON.stringify([traced, realtime].map((l) => l.map(Math.round)))}`);
  for (const l of [traced, realtime]) {
    expect(Math.min(l[0]!, l[1]!, l[2]!)).toBeLessThan(12);
    expect(l[3]!).toBeGreaterThan(30);
  }
});

test('T-ENG-PT-19 光柱：高质量渲染和实时一样亮，不增加噪点，有景深时也有；重复渲染一致', async () => {
  test.setTimeout(180_000);
  // 方块上方的空中一小片
  const points = Array.from({ length: 400 }, (_, i): [number, number] => [150 + (i % 20), 40 + Math.floor(i / 20)]);
  const [on, twice] = await call('tracedFrames', CODE, 'shafts', OUT, [0, 0], 16, points);
  const [[off], [blur]] = [await call('tracedFrames', CODE, 'shafts off', OUT, [0], 16, points), await call('tracedFrames', CODE, 'shafts blur', OUT, [0], 16, points)];
  expect(on!.reason, on!.message).toBeNull();
  expect(twice!.hash).toBe(on!.hash);
  const stats = (p: number[][]) => {
    const l = p.map(luma);
    const mean = l.reduce((a, b) => a + b, 0) / l.length;
    // 相邻像素的差：渐变很小，颗粒很大
    return { mean, rough: l.reduce((a, v, i) => a + (i % 20 ? Math.abs(v - l[i - 1]!) : 0), 0) / l.length };
  };
  const [t, r, o, b] = [stats(on!.traced), stats(on!.realtime), stats(off!.traced), stats(blur!.traced)];
  console.log(`[path-trace] shafts ${JSON.stringify({ t, r, o, b })}`);
  expect(t.mean).toBeGreaterThan(o.mean + 8);
  expect(Math.abs(t.mean - r.mean)).toBeLessThan(4);
  expect(t.rough).toBeLessThan(r.rough + 0.5);
  expect(b.mean).toBeGreaterThan(o.mean + 8);
  // 透明背景：光柱自己有不透明度，和实时差不多
  for (const name of ['shafts clear', 'shafts clear blur']) {
    const [c] = await call('tracedFrames', CODE, name, OUT, [0], 16, [[160, 50], [4, 170]]);
    console.log(`[path-trace] ${name} ${JSON.stringify([c!.traced, c!.realtime])}`);
    expect(c!.traced[0]![3]!, name).toBeGreaterThan(8);
    expect(Math.abs(c!.traced[0]![3]! - c!.realtime[0]![3]!), name).toBeLessThan(12);
  }
});

test('T-ENG-PT-22 平铺的草方块：描边和倒角亮边在接缝上不亮', async () => {
  test.setTimeout(120_000);
  const points: [number, number][] = [];
  for (let y = 108; y < 170; y++) for (let x = 10; x < 310; x++) points.push([x, y]);
  const shot = async (scenario: string) => {
    const [f] = await call('tracedFrames', LOOK, scenario, OUT, [0], 8, points);
    expect(f!.reason, f!.message).toBeNull();
    return f!.traced.map(luma);
  };
  const plain = await shot('seam');
  for (const kind of ['edge', 'bevel']) {
    const n = (await shot(`seam ${kind}`)).filter((l, i) => l > plain[i]! + 4).length;
    console.log(`[path-trace] seam ${kind} ${n} of ${points.length}`);
    expect(n, kind).toBeLessThan(10);
  }
});

test('T-ENG-PT-20 三层雾：高质量渲染和实时的颜色一致，有景深时也是', async () => {
  test.setTimeout(120_000);
  // 方块正面、画面顶上的天空
  for (const name of ['foglayers', 'foglayers blur']) {
    const [f] = await call('tracedFrames', CODE, name, OUT, [0], 32, [[141, 90], [160, 4]]);
    expect(f!.reason, f!.message).toBeNull();
    console.log(`[path-trace] ${name} ${JSON.stringify([f!.traced, f!.realtime])}`);
    for (const i of [0, 1]) for (const k of [0, 1, 2]) expect(Math.abs(f!.traced[i]![k]! - f!.realtime[i]![k]!), `${name} ${i}`).toBeLessThan(14);
    // 雾是青绿的，方块原来不是
    expect(f!.traced[0]![1]! - f!.traced[0]![0]!).toBeGreaterThan(60);
  }
});

test('T-ENG-PT-21 倒角亮边：高质量渲染和实时亮在同样的棱上', async () => {
  test.setTimeout(120_000);
  const points: [number, number][] = [[141, 70], [141, 71], [141, 72], [141, 90]];
  const [[plain], [f]] = [await call('tracedFrames', CODE, 'bevel off', OUT, [0], 32, points), await call('tracedFrames', CODE, 'bevel', OUT, [0], 32, points)];
  expect(f!.reason, f!.message).toBeNull();
  for (const kind of ['traced', 'realtime'] as const) {
    const gain = f![kind].map((p, i) => luma(p) - luma(plain![kind][i]!));
    console.log(`[path-trace] bevel ${kind} ${gain.map((v) => Math.round(v)).join(' ')}`);
    expect(Math.max(gain[0]!, gain[1]!, gain[2]!), kind).toBeGreaterThan(20);
    expect(Math.abs(gain[3]!), kind).toBeLessThanOrEqual(1);
  }
});

test('T-ENG-PT-17 没有追踪的东西（特效、文字）在反光地面和水面里也有倒影，和实时的一样亮', async () => {
  test.setTimeout(120_000);
  const points = Array.from({ length: 80 * 45 }, (_, i): [number, number] => [(i % 80) * 4 + 2, Math.floor(i / 80) * 4 + 2]);
  for (const name of ['gloss', 'water']) {
    const [[plain], [sign]] = [await call('tracedFrames', CODE, name, OUT, [0], 16, points), await call('tracedFrames', CODE, `${name} sign`, OUT, [0], 16, points)];
    expect(sign!.reason, sign!.message).toBeNull();
    const direct = (p: number[]) => p[0]! < 5 && p[2]! < 5;
    // 绿比红多出多少：直接看到的那片不算
    const gain = (kind: 'traced' | 'realtime', i: number) => sign![kind][i]![1]! - sign![kind][i]![0]! - (plain![kind][i]![1]! - plain![kind][i]![0]!);
    const seen = points.flatMap((_, i) => (!direct(sign!.realtime[i]!) && gain('realtime', i) > 12 ? [i] : []));
    const mean = (kind: 'traced' | 'realtime') => seen.reduce((n, i) => n + gain(kind, i), 0) / seen.length;
    console.log(`[path-trace] mirror ${name} ${seen.length} ${mean('realtime').toFixed(1)} ${mean('traced').toFixed(1)}`);
    expect(seen.length, name).toBeGreaterThan(15);
    expect(mean('traced') / mean('realtime'), name).toBeGreaterThan(0.75);
    expect(mean('traced') / mean('realtime'), name).toBeLessThan(1.3);
    // 别处一点不变
    const far = points.flatMap((p, i) => (p[0] < 100 ? [i] : []));
    expect(far.map((i) => sign!.traced[i]), name).toEqual(far.map((i) => plain!.traced[i]));
  }
});

test('T-ENG-PT-17 暗的东西挡住天空的倒影时不偏色；水面以下看得到的那一截还是它自己的颜色', async () => {
  test.setTimeout(120_000);
  const points = Array.from({ length: 80 * 45 }, (_, i): [number, number] => [(i % 80) * 4 + 2, Math.floor(i / 80) * 4 + 2]);
  const shot = async (name: string) => (await call('tracedFrames', CODE, name, OUT, [0], 16, points))[0]!;
  const own = (p: number[]) => p[0] === 0x60 && p[1] === 0 && p[2] === 0x60 && p[3] === 255;
  const where = (list: number[][]) => list.flatMap((p, i) => (own(p) ? [i] : []));
  const [plain, dip] = [await shot('gloss dusk'), await shot('gloss dusk dip')];
  expect(dip.reason, dip.message).toBeNull();
  const seen = points.flatMap((_, i) => (!own(dip.realtime[i]!) && Math.min(...[0, 1, 2].map((k) => dip.realtime[i]![k]! - plain.realtime[i]![k]!)) < -15 ? [i] : []));
  const off = [0, 1, 2].map((k) => seen.map((i) => Math.abs(dip.traced[i]![k]! - dip.realtime[i]![k]!)).sort((a, b) => a - b)[Math.floor(seen.length * 0.9)]!);
  const direct = [where((await shot('dusk dip')).traced), where((await shot('water dusk dip')).traced)];
  console.log(`[path-trace] dip ${seen.length} ${JSON.stringify(off)} ${direct.map((d) => d.length).join()}`);
  expect(seen.length).toBeGreaterThan(15);
  expect(Math.max(...off)).toBeLessThan(30);
  expect(direct[0]!.length).toBeGreaterThan(30);
  expect(direct[1]).toEqual(direct[0]);
});

test('T-ENG-PT-3 不透明时空的地方是底色', async () => {
  test.setTimeout(120_000);
  const [f] = await call('tracedFrames', CODE, 'box', OUT, [0], 8, [EMPTY], { key: '#204060' });
  expect(f!.traced[0]).toEqual([0x20, 0x40, 0x60, 255]);
});

test('T-ENG-PT-4 没有带灯光的三维场景时说明原因，引擎照常能用', async () => {
  const r = await call('tracedFrames', CODE, 'flat', OUT, [0, 0], 8, [EMPTY]);
  expect(r.map((f) => f.reason)).toEqual(['no-scene', 'no-scene']);
});

test('T-ENG-PT-5 渲染到一半取消：立刻结束', async () => {
  test.setTimeout(120_000);
  const r = await call('tracedCancel', CODE, 'box', OUT, 4096);
  expect(r.message).toContain('disposed');
  expect(r.ms).toBeLessThan(1000);
});
