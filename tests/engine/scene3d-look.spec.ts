// 三维场景的画面处理（docs/02-engine.md 2.12.2 的 T-ENG-LOOK-1 至 T-ENG-LOOK-15、T-ENG-LOOK-14N）：不开时逐字节不变、天空、雾、曝光、景深、泛光、微粒、
// 点光源的影子、受光的附魔光效、遮蔽、边缘亮边、高光、太阳一侧的天空、乱序逐字节一致、预览与导出一致。场景在 tests/fixtures/templates/scene3d-look.js，方块和贴图都是拼出来的。
// 输出 192 × 108：1 像素 = 10 设计单位。
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';
import { _electron as electron, expect, test, type ElectronApplication, type Page } from '@playwright/test';
import type { Harness } from './harness/harness';
import { connectNative, native } from './native-bridge';
import type { ShaderDimension, ShaderSettings } from '../../packages/template-sdk/src';
import { probeRenderTargets, type RtProbeVerdict } from './rt-probe';

const ROOT = resolve(import.meta.dirname, '../..');
const ELECTRON = createRequire(join(ROOT, 'apps/desktop/package.json'))('electron') as string;
const CODE = readFileSync(join(ROOT, 'tests/fixtures/templates/scene3d-look.js'), 'utf8');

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
  console.log(`[scene3d-look] ${rt.summary}`);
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

async function pixels(scenario: string, index: number, points: [number, number][], quality = N1, out = OUT) {
  const r = await call('compFrames', CODE, scenario, out, quality, [index], points);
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
const sum = (c: number[]) => c[0]! + c[1]! + c[2]!;
const hex = (v: number) => [v >> 16, (v >> 8) & 255, v & 255, 255];
/** plain 场景里方块正面的颜色 */
const face = async () => (await call('fakeColor', 'test:block/cube_a')).map((v) => v * 0.8);

test('T-ENG-LOOK-1 没调过、传 null、什么都不开，三种写法画面逐字节相同', async () => {
  requireStableRenderTargets();
  for (const b of ['none null', 'none empty']) {
    const [r] = await call('compCompare', CODE, 'none', b, OUT, N8, [0]);
    expect(r!.nonEmpty, b).toBeGreaterThan(300);
    expect(r!.differing, b).toBe(0);
  }
});

test('T-ENG-LOOK-2 天空只画在场景后面：上下颜色不同，挡着的地方不变，不透明度能调', async () => {
  const points = [at(0, 0), at(0, 500), at(0, -500)];
  const f = await pixels('sky', 0, points);
  near(f[0]!, lit(await face(), 1), 4);
  expect(f[1]![3]).toBe(255);
  expect(f[1]![2]! - f[2]![2]!).toBeGreaterThan(20);
  const half = await pixels('sky half', 0, points);
  expect(Math.abs(half[1]![3]! - 128)).toBeLessThanOrEqual(1);
  near(half[0]!, f[0]!, 1);
});

test('T-ENG-LOOK-3 雾：起点以内没有，远处全是雾的颜色，高出雾层的地方几乎没有，不往空的地方画', async () => {
  const points = [at(0, 0), at(700, 400)];
  const c = lit(await face(), 1);
  const f = await pixels('fog', 0, points);
  near(f[0]!, c, 4);
  expect(f[1]).toEqual([0, 0, 0, 0]);
  near((await pixels('fog far', 0, [at(0, 0)]))[0]!, hex(0x8060c0), 3);
  near((await pixels('fog far low', 0, [at(0, 0)]))[0]!, c, 4);
});

test('T-ENG-LOOK-4 曝光按档变，每帧都能改', async () => {
  const c = await face();
  near((await pixels('exposure', 0, [at(0, 0)]))[0]!, lit(c, 1), 4);
  near((await pixels('exposure', 15, [at(0, 0)]))[0]!, lit(c, 0.5), 4);
});

test('T-ENG-LOOK-5 景深：对着的清楚，前后的边糊开，半径为 0 时都清楚', async () => {
  // 一条横线上从完全透明到完全不透明经过几个像素
  const soft = async (scenario: string, index: number, x: number) => {
    const row = await pixels(scenario, index, Array.from({ length: 21 }, (_, i) => at(x + (i - 10) * 10, 0)));
    return row.filter((p) => p[3]! > 8 && p[3]! < 247).length;
  };
  // 中间那块的左边在 −165，远处那块的左边在 309
  expect(await soft('focus', 0, -165)).toBeLessThanOrEqual(2);
  expect(await soft('focus', 0, 309)).toBeGreaterThanOrEqual(4);
  expect(await soft('focus off', 0, 309)).toBeLessThanOrEqual(1);
  // 关键帧把半径收到接近 0
  expect(await soft('focus', 29, 309)).toBeLessThanOrEqual(2);
});

test('T-ENG-LOOK-6 泛光溢出到发光方块外面，强度为 0 时没有', async () => {
  const points = [at(0, 0), at(150, 0), at(900, 500)];
  const f = await pixels('bloom', 0, points);
  expect(sum(f[0]!)).toBeGreaterThan(450);
  // 导出是直通 alpha：溢出去的光看 alpha
  expect(f[1]![3]!).toBeGreaterThan(8);
  expect(f[2]![3]!).toBeLessThan(f[1]![3]! / 2);
  expect((await pixels('bloom off', 0, points))[1]![3]).toBe(0);
});

test('T-ENG-LOOK-7 点光源投影子：墙后面照不到，关掉投影就穿墙；没挡的一侧不变', async () => {
  // 镜头在 1500 高处往下看：地面上 x = 400 在墙后，x = −400 没有东西挡
  const points = [at(530, 0), at(-280, 0)];
  const f = await pixels('lamp', 0, points);
  const through = await pixels('lamp through', 0, points);
  expect(sum(f[0]!)).toBe(0);
  expect(sum(through[0]!)).toBeGreaterThan(60);
  near(f[1]!, through[1]!, 2);
});

test('T-ENG-LOOK-17 聚光灯：圈外照不到，墙后面有影子；面光：离墙越远影子的边越软，面小时边是硬的', async () => {
  // 地面沿 x 一排点（z = 0），墙的右边 x = 220 起
  const row = Array.from({ length: 90 }, (_, i): [number, number] => [97 + i, 54]);
  const line = async (scenario: string) => (await pixels(scenario, 0, row)).map(sum);
  const [spot, open] = [await line('lamp spot'), await line('lamp spot through')];
  const lit = open.filter((v) => v > 60).length;
  expect(lit).toBeGreaterThan(10);
  expect(open.at(-1)).toBe(0);
  expect(spot.filter((v) => v > 60).length).toBeLessThan(lit);
  const [soft, hard, none] = [await line('lamp area'), await line('lamp area small'), await line('lamp area through')];
  // 照到的比例：半影里在 0 和 1 之间
  const partial = (a: number[], b: number[]) => a.filter((v, i) => b[i]! > 20 && v / b[i]! > 0.1 && v / b[i]! < 0.9).length;
  const smallOpen = await line('lamp area small through');
  console.log(`[lights] spot ${lit}, soft ${partial(soft, none)}, hard ${partial(hard, smallOpen)}`);
  expect(partial(soft, none)).toBeGreaterThan(partial(hard, smallOpen) + 3);
});

test('T-ENG-LOOK-18 倒影：镜面地面上照出方块原来的颜色，旁边照出天空；粗糙时糊开；强度 0 和没开逐字节相同', async () => {
  // 方块正面的中间、它在地面上的倒影、旁边只有天空的倒影、倒影的边上
  const points = [at(0, -50), at(0, -150), at(400, -150), at(0, -205)];
  const [clear, rough, none] = [await pixels('mirror', 0, points), await pixels('mirror rough', 0, points), await pixels('mirror none', 0, points)];
  near(clear[1]!, clear[0]!, 4);
  near(clear[2]!, [255, 0, 0, 255], 2);
  expect(Math.abs(sum(none[1]!) - sum(clear[1]!))).toBeGreaterThan(20);
  expect(rough[3]).not.toEqual(clear[3]);
  const [r] = await call('compCompare', CODE, 'mirror none', 'mirror off', OUT, N8, [0]);
  expect(r!.differing).toBe(0);
});

test('T-ENG-LOOK-20 描边：轮廓、折边、材质交界各画各的，盖不到文字和图片，浓淡 0 和没开逐字节相同', async () => {
  // 两块方块的交界、左边的轮廓里外、转过的方块的竖棱、面的中间
  const points = [at(0, 60), at(-190, 0), at(-215, 0), at(500, 0), at(-100, 0)];
  const green = [0, 255, 0, 255];
  const [all, outline, crease, material] = [await pixels('lines', 0, points), await pixels('lines nocrease nomaterial', 0, points), await pixels('lines nooutline nomaterial', 0, points), await pixels('lines nooutline nocrease', 0, points)];
  const drawn = (p: number[][]) => p.map((c) => c.every((v, i) => Math.abs(v - green[i]!) <= 3));
  expect(drawn(all)).toEqual([true, true, false, true, false]);
  expect(all[2]![3]).toBe(0);
  expect(drawn(outline)).toEqual([false, true, false, false, false]);
  expect(drawn(crease)).toEqual([false, false, false, true, false]);
  expect(drawn(material)).toEqual([true, false, false, false, false]);
  const [card] = await pixels('lines card', 0, [at(0, 0)]);
  near(card!, [0, 0, 255, 255], 3);
  const [r] = await call('compCompare', CODE, 'lines off', 'lines none', OUT, N8, [0]);
  expect(r!.differing).toBe(0);
});

test('T-ENG-LOOK-21 描边：悦灵这种半透明的生物有自己的轮廓，身后的线透不过来；树叶单块画和实例化画一样', async () => {
  const drawn = (p: number[][]) => p.filter((c) => c[1]! > 200 && c[0]! < 40 && c[2]! < 40).length;
  const seam = Array.from({ length: 31 }, (_, i) => at(0, -150 + i * 10));
  const wall = await pixels('linelayers empty nooutline', 0, seam);
  expect(drawn(wall)).toBe(seam.length);
  expect(drawn(await pixels('linelayers nooutline', 0, seam))).toBeLessThan(seam.length - 8);
  const grid = Array.from({ length: 31 * 31 }, (_, i) => at(-300 + (i % 31) * 20, -300 + Math.floor(i / 31) * 20));
  expect(drawn(await pixels('linelayers empty nomaterial', 0, grid))).toBe(0);
  expect(drawn(await pixels('linelayers nomaterial', 0, grid))).toBeGreaterThan(20);
  const [single, batch] = [await pixels('linelayers leaf', 0, grid), await pixels('linelayers leaf inst', 0, grid)];
  expect(drawn(single)).toBeGreaterThan(0);
  expect(drawn(batch)).toBe(drawn(single));
});

test('T-ENG-LOOK-22 倒角亮边：棱上亮，相邻方块的接缝和面中间不变，被挡住太阳时变暗；强度 0 和没开逐字节相同，乱序一致', async () => {
  requireStableRenderTargets();
  // 上沿、右边的轮廓、转过的方块的竖棱、接缝、面的中间
  const points = [at(-100, 95), at(185, 0), at(500, 0), at(0, 0), at(-100, 0)];
  const [none, on, shadowed] = [await pixels('bevel none', 0, points), await pixels('bevel', 0, points), await pixels('bevel blocked', 0, points)];
  const gain = on.map((c, i) => sum(c) - sum(none[i]!));
  console.log(`[bevel] ${gain.join(' ')}, blocked ${shadowed.map(sum).join(' ')}`);
  for (const i of [0, 1, 2]) expect(gain[i], String(i)).toBeGreaterThan(30);
  expect(on[3]).toEqual(none[3]);
  expect(on[4]).toEqual(none[4]);
  expect(sum(shadowed[0]!)).toBeLessThan(sum(on[0]!) - 60);
  const [r] = await call('compCompare', CODE, 'bevel off', 'bevel none', OUT, N8, [0]);
  expect(r!.differing).toBe(0);
  const again = await call('compFrames', CODE, 'bevel', OUT, N8, [5, 0, 5], []);
  expect(again.frames[2]!.hash).toBe(again.frames[0]!.hash);
});

test('T-ENG-LOOK-25 人物的倒角亮边只有细细一条；两腿和上身之间的窄缝不当成棱', async () => {
  // 看几个像素宽，得用 1080p：1 像素 = 1 设计单位
  const dot = (x: number, y: number): [number, number] => [x + 960, 540 - y];
  const full = { ...OUT, width: 1920, height: 1080 };
  // 腰：上身下沿（y = −200 + 0.703 × 300 ≈ 11）上下各 14，只取中间，避开两侧真的棱
  const waist = Array.from({ length: 29 * 13 }, (_, i) => dot(-24 + (i % 13) * 4, -3 + Math.floor(i / 13)));
  // 两条腿横着扫过去
  const row = Array.from({ length: 241 }, (_, i) => dot(-120 + i, -100));
  const [none, on] = [await pixels('bevelfigure none', 0, [...waist, ...row], N1, full), await pixels('bevelfigure', 0, [...waist, ...row], N1, full)];
  const gain = on.map((c, i) => sum(c) - sum(none[i]!));
  const lit = gain.slice(0, waist.length).filter((g) => g > 12).length;
  const edge = gain.slice(waist.length);
  let [run, widest] = [0, 0];
  for (const g of edge) widest = Math.max(widest, (run = g > 12 ? run + 1 : 0));
  console.log(`[bevel] waist ${lit} of ${waist.length}, widest ${widest}, peak ${Math.max(...edge)}`);
  expect(lit).toBe(0);
  expect(Math.max(...edge)).toBeGreaterThan(20);
  expect(widest).toBeLessThanOrEqual(4);
});

test('T-ENG-LOOK-23 光柱：聚光灯的锥里亮、锥外没有，板子底下是暗的；太阳只从口子里照进来；强度 0 和没开逐字节相同，乱序一致', async () => {
  requireStableRenderTargets();
  // 锥里没挡的一侧、板子底下、锥外、板子上方
  const points = [at(-60, -100), at(90, -100), at(-700, -100), at(60, 250)];
  const [beam, through, double] = [await pixels('shafts sky', 0, points), await pixels('shafts sky through', 0, points), await pixels('shafts sky double', 0, points)];
  const [none] = await pixels('shafts sky none', 0, [at(-60, -100)]);
  console.log(`[shafts] ${JSON.stringify([beam, through, double].map((p) => p.map(sum)))} none ${sum(none!)}`);
  expect(sum(beam[0]!)).toBeGreaterThan(sum(none!) + 40);
  near(beam[2]!, none!, 2);
  expect(sum(beam[1]!)).toBeLessThan(sum(none!) + 12);
  expect(sum(beam[3]!)).toBeGreaterThan(sum(none!) + 40);
  expect(sum(through[1]!)).toBeGreaterThan(sum(none!) + 40);
  expect(sum(double[0]!)).toBeGreaterThan(sum(beam[0]!) + 20);
  // 没有天空时画在透明的背景上，看得出不透明度
  const clear = await pixels('shafts', 0, points);
  expect(clear[0]![3]!).toBeGreaterThan(8);
  expect(clear[2]![3]).toBe(0);
  // 太阳：口子在 x = −100 到 100，边上是板子的影子
  const sun = await pixels('shafts sun sky', 0, [at(0, 0), at(-400, 0), at(400, 0)]);
  expect(sum(sun[0]!)).toBeGreaterThan(sum(sun[1]!) + 20);
  near(sun[1]!, sun[2]!, 3);
  // 镜头在盖子外面，前面有一段敞亮的空气：口子还是比两边亮
  const front = await pixels('shafts sun front sky', 0, [at(0, 0), at(-400, 0)]);
  console.log(`[shafts] sun ${sun.map(sum)} front ${front.map(sum)}`);
  expect(sum(front[0]!)).toBeGreaterThan(sum(front[1]!) + 3);
  // 整片空中都照得到时有上限：天空仍看得见，透明的背景只盖上薄薄一层
  const [open] = await pixels('shafts sun open', 0, [at(0, 0)]);
  console.log(`[shafts] open ${open}`);
  expect(open![3]!).toBeGreaterThan(4);
  expect(open![3]!).toBeLessThan(40);
  const [r] = await call('compCompare', CODE, 'shafts sky off', 'shafts sky none', OUT, N8, [0]);
  expect(r!.differing).toBe(0);
  const again = await call('compFrames', CODE, 'shafts sky blur', OUT, N8, [5, 0, 5], []);
  expect(again.frames[2]!.hash).toBe(again.frames[0]!.hash);
});

test('T-ENG-LOOK-24 三层雾：在每一层的距离上是那一层的颜色，起点以内没有，地平线的天空跟着远的一层；乱序一致', async () => {
  requireStableRenderTargets();
  const c = lit(await face(), 1);
  near((await pixels('foglayers', 0, [at(0, 0)]))[0]!, c, 4);
  near((await pixels('foglayers mid solid', 0, [at(0, 0)]))[0]!, hex(0x00ff00), 3);
  near((await pixels('foglayers far', 0, [at(0, 0)]))[0]!, hex(0x0000ff), 3);
  // 中间那层盖住一半：线性空间里方块的颜色剩一半
  const [half] = await pixels('foglayers mid', 0, [at(0, 0)]);
  expect(Math.abs(half![0]! - lit(await face(), 0.5)[0]!)).toBeLessThanOrEqual(4);
  const [sky] = await pixels('foglayers sky', 0, [at(-800, 0)]);
  expect(sky![2]!).toBeGreaterThan(240);
  const again = await call('compFrames', CODE, 'foglayers mid sky', OUT, N8, [5, 0, 5], []);
  expect(again.frames[2]!.hash).toBe(again.frames[0]!.hash);
});

test('T-ENG-SEAM-1 平铺的草方块：侧面的叠加层不盖过旁边方块的顶面，描边和倒角亮边在接缝上不亮', async () => {
  const out = { width: 640, height: 360, fps: 30 };
  // 下面四成都是地面，离画面边缘远一点
  const points: [number, number][] = [];
  for (let y = 216; y < 346; y++) for (let x = 14; x < 626; x++) points.push([x, y]);
  const shot = async (scenario: string) => (await call('compFrames', CODE, scenario, out, N1, [0], points)).frames[0]!.pixels;
  const side = (await shot('seam side')).filter((p) => sum(p) > 60).length;
  const plain = await shot('seam');
  const brighter = (p: number[][]) => p.filter((c, i) => sum(c) > sum(plain[i]!) + 12).length;
  const [edge, bevel] = [brighter(await shot('seam edge')), brighter(await shot('seam bevel'))];
  console.log(`[seam] side ${side}, edge ${edge}, bevel ${bevel} of ${points.length}`);
  expect(plain.every((c) => c[3] === 255)).toBe(true);
  // 几何上贴在一起的两条棱偶尔差一个舍入误差，零星几个像素不成线
  for (const n of [side, edge, bevel]) expect(n).toBeLessThan(20);
});

test('T-ENG-LOOK-19 水面：平静时照出方块，波纹只跟着时间走，同一刻画两次相同', async () => {
  const points = Array.from({ length: 24 }, (_, i) => at(-300 + i * 25, -150));
  const calm = await pixels('mirror water still', 0, [at(0, -150), at(400, -150)]);
  // 旁边照的是红色的天空，中间照的是方块
  expect(calm[1]![0]! - calm[1]![2]!).toBeGreaterThan(40);
  expect(calm[0]![0]).toBeLessThan(calm[1]![0]! - 30);
  const [a, b, later] = [await pixels('mirror water', 3, points), await pixels('mirror water', 3, points), await pixels('mirror water', 12, points)];
  expect(b).toEqual(a);
  expect(later).not.toEqual(a);
});

test('T-ENG-LOOK-8 附魔光效按受光后的颜色加：暗处和亮处加的量一样（游戏的规则），不会在暗处过曝', async () => {
  const points = [at(100, 0), at(60, 100), at(150, -120)];
  const extra = async (dark: string) => {
    const a = await pixels(`glint${dark}`, 7, points);
    const b = await pixels(`glint plain${dark}`, 7, points);
    return a.reduce((n, p, i) => n + sum(p) - sum(b[i]!), 0);
  };
  const bright = await extra('');
  expect(bright).toBeGreaterThan(30);
  expect(Math.abs((await extra(' dark')) - bright)).toBeLessThan(bright * 0.1);
});

test('T-ENG-LOOK-10 遮蔽：方块脚下的地板变暗，远处的地板、高处的墙面不变', async () => {
  const points = [at(0, -138), at(730, -51), at(0, 6)]; // 墙根、远处、墙面高处
  const [on, off] = [await pixels('corner', 0, points), await pixels('corner off', 0, points)];
  expect(sum(on[0]!)).toBeLessThan(sum(off[0]!) * 0.9);
  near(on[1]!, off[1]!, 2);
  near(on[2]!, off[2]!, 2);
});

test('T-ENG-LOOK-11 边缘亮边：太阳在背后时上缘亮一条，中间不变；太阳被墙挡住时没有', async () => {
  const points = [at(0, 135), at(0, 0)]; // 上缘以内、中间
  const [on, off, blocked] = [await pixels('edge', 0, points), await pixels('edge off', 0, points), await pixels('edge blocked', 0, points)];
  expect(sum(on[0]!)).toBeGreaterThan(sum(off[0]!) + 30);
  near(on[1]!, off[1]!, 1);
  near(blocked[0]!, off[0]!, 3);
});

test('T-ENG-LOOK-12 高光只在盔甲、金属和宝石物品上，方块不变', async () => {
  const c = [at(0, 0)];
  expect(sum((await pixels('shine', 0, c))[0]!)).toBeGreaterThan(sum((await pixels('shine off', 0, c))[0]!) + 30);
  expect(await pixels('shine block', 0, c)).toEqual(await pixels('shine block off', 0, c));
});

test('T-ENG-LOOK-13 天空朝太阳的一侧换成另一种颜色，背着太阳的一侧几乎不变', async () => {
  const points = [at(-900, 0), at(900, 0)];
  const [on, off] = [await pixels('sunside', 0, points), await pixels('sunside off', 0, points)];
  expect(on[0]![0]!).toBeGreaterThan(off[0]![0]! + 30);
  expect(Math.abs(on[1]![0]! - off[1]![0]!)).toBeLessThan(12);
});

test('T-ENG-LOOK-9 全部打开时乱序、每帧多个子帧逐字节一致；预览与导出一致', async () => {
  for (const r of await call('compPreviewVsExport', CODE, 'dusk surf', { width: 384, height: 216, fps: 30 }, [0, 13])) {
    expect(r.nonEmpty).toBeGreaterThan(80_000);
    expect(r.alpha).toBeLessThanOrEqual(1);
    expect(r.premul).toBeLessThanOrEqual(1);
  }
  requireStableRenderTargets();
  for (const s of ['dusk surf', 'dusk blocky', 'motes blur', 'motes form square streak near blur']) {
    const r = await call('compFrames', CODE, s, OUT, N8, [3, 20, 11, 3, 11, 20], []);
    expect(r.phase, r.message).toBe('ok');
    const h = r.frames.map((x) => x.hash);
    expect(new Set(h).size, s).toBe(3);
    expect([h[3], h[4], h[5]], s).toEqual([h[0], h[2], h[1]]);
  }
});

test('T-ENG-LOOK-16 微粒：方块比圆点多盖住四个角，拖长沿运动方向，近处的淡出', async () => {
  const grid: [number, number][] = Array.from({ length: OUT.width * OUT.height }, (_, i) => [i % OUT.width, Math.floor(i / OUT.width)]);
  const light = async (flags: string) => (await pixels(`motes form ${flags}`, 0, grid)).map((p) => p[3]!); // 后面是空的，浓淡在 alpha 里
  const sum = (v: number[]) => v.reduce((a, b) => a + b, 0);
  /** 相邻像素的差：横着的一条，横向的差比纵向的小得多 */
  const steps = (v: number[], by: number) => sum(v.map((a, i) => (by === 1 && (i + 1) % OUT.width === 0) || v[i + by] === undefined ? 0 : Math.abs(a - v[i + by]!)));
  const [round, square, streak, near] = [await light(''), await light('square'), await light('square streak'), await light('near')];
  expect(sum(round)).toBeGreaterThan(5_000);
  expect(sum(square) / sum(round)).toBeGreaterThan(1.12);
  expect(sum(square) / sum(round)).toBeLessThan(1.45);
  expect(steps(square, 1) / steps(square, OUT.width)).toBeGreaterThan(0.7);
  expect(steps(streak, 1) / steps(streak, OUT.width)).toBeLessThan(0.45);
  expect(sum(near)).toBeLessThan(sum(round) * 0.7);
  expect(sum(near)).toBeGreaterThan(0);
});

/** 只把“贴图 × 顶点色”原样输出的光影。native：多一个什么也不做的计算程序，WebGL2 画不了，交给独立的 OpenGL 进程 */
const PACK = (settings: { sky?: boolean; interval?: { from: number; to: number } } = {}, native = false) => ({
  settings: { enabled: true, packId: '9'.repeat(64), name: 'Plain', options: {}, ...settings },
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
      ...(native && {
        'setup.csh': `#version 430 compatibility
layout(local_size_x=1) in;
const ivec3 workGroups = ivec3(1,1,1);
void main(){}`,
      }),
    },
  },
});

test('T-ENG-LOOK-14 光影 + setLook + 半透明：包自己有的跳过，景深、泛光、曝光、色温、暗角、微粒照做，深度和半透明的点阵对得上', async () => {
  requireStableRenderTargets();
  // 方块中间；方块右边缘外 1 像素；右边空处
  const points = [at(0, 0), at(240, 0), at(900, 400)];
  const run = async (scenario: string, shader?: ReturnType<typeof PACK>, frames = [6], quality = N1) => {
    const r = await call('compFrames', CODE, `pack ${scenario}`, OUT, quality, frames, points, [], false, undefined, shader);
    expect(r.phase, `${scenario}: ${r.message}`).toBe('ok');
    expect(r.warnings).toEqual([]);
    return r.frames;
  };
  const one = async (scenario: string, shader = PACK()) => (await run(scenario, shader))[0]!;
  const [near, far] = [await call('fakeColor', 'test:block/cube_b'), await call('fakeColor', 'test:block/cube_a')];
  const close = (a: number[], b: number[], tol: number) => a.forEach((v, i) => expect(Math.abs(v - b[i]!), `${a} ≈ ${b}`).toBeLessThanOrEqual(tol));

  // 包画的颜色原样留下：没有压高光，也没有场景的灯；空处透明
  const plain = await one('');
  close(plain.pixels[0]!, [...near, 255], 2);
  close(plain.pixels[1]!, [...far, 255], 2);
  expect(plain.pixels[2]).toEqual([0, 0, 0, 0]);
  const half = await one('half');
  expect(half.pixels[0]![3]).toBe(255);
  // 半透明只靠光影自己的点阵：后面没有东西时正好一半
  const open = await one('half open');
  close(open.pixels[0]!, [...near, 128], 2);
  expect(open.pixels[1]).toEqual([0, 0, 0, 0]);
  // 逐实例的不透明度也一样
  close((await one('fade open')).pixels[0]!, [...near, 128], 2);

  // 雾、遮蔽、亮边、高光跳过
  expect((await one('half own')).hash).toBe(half.hash);
  // 天空：光影没画天空时垫在后面，但没有太阳那几样；光影画了天空就不画
  const sky = await one('half sky');
  expect(sky.pixels[2]![3]).toBe(255);
  expect((await one('half sky sun own')).hash).toBe(sky.hash);
  const own = await one('half', PACK({ sky: true }));
  expect(own.pixels[2]![3]).toBe(255);
  expect((await one('half sky sun own', PACK({ sky: true }))).hash).toBe(own.hash);

  // 照做的
  expect((await one('half dark')).pixels[0]![0]!).toBeLessThan(half.pixels[0]![0]! * 0.85);
  for (const f of ['bloom', 'warm', 'vignette', 'motes', 'focus']) expect((await one(`half ${f}`)).hash, f).not.toBe(half.hash);
  // 对焦在方块上：方块不糊，边缘外面还是空的。深度和点阵错位时，方块的一部分像素会被当成远处的空白，糊到边缘外面
  const sharp = await one('half open focus');
  close(sharp.pixels[0]!, open.pixels[0]!, 10);
  expect(sharp.pixels[1]![3]).toBeLessThanOrEqual(10);

  // 不在区间里的时刻由普通画法画，和没有光影时逐字节一致；画面处理全部照旧
  const everything = 'half sky sun own focus bloom warm vignette';
  const [out] = await run(everything, PACK({ interval: { from: 0.5, to: 1 } }));
  expect(out!.hash).toBe((await run(everything))[0]!.hash);
  // 乱序、每帧多个子帧逐字节一致
  const frames = await run(`${everything} motes`, PACK(), [6, 20, 6], N8);
  expect(frames[2]!.hash).toBe(frames[0]!.hash);
  expect(frames[1]!.hash).not.toBe(frames[0]!.hash);
});

test('T-ENG-LOOK-14N 光影由独立的 OpenGL 进程画时，setLook 照 T-ENG-LOOK-14 的分工：等结果的那几遍不进画面', async () => {
  test.skip(process.platform !== 'win32' || process.arch !== 'x64', '独立的 OpenGL 进程只在 64 位 Windows 上有');
  requireStableRenderTargets();
  const stop = await connectNative(page, PACK({}, true).data);
  try {
    const points = [at(0, 0), at(240, 0), at(900, 400)];
    const run = async (scenario: string, shader?: ReturnType<typeof PACK>, frames = [6], quality = N1) => {
      const r = await call('compFrames', CODE, `pack ${scenario}`, OUT, quality, frames, points, [], false, undefined, shader);
      expect(r.phase, `${scenario}: ${r.message}`).toBe('ok');
      expect(r.warnings).toEqual([]);
      return r.frames;
    };
    const everything = 'half sky sun own focus bloom warm vignette';
    // 和 WebGL2 画的逐点相差不多（两边驱动不同，独立进程交回的颜色每通道 10 位），说明没有哪一遍混进普通画法
    for (const [scenario, settings] of [['', {}], ['half', {}], ['half open focus', {}], ['half sky', {}], ['half bloom', {}], [everything, {}], ['half sky sun own', { sky: true }], [everything, { sky: true }]] as const) {
      const [here] = await run(scenario, PACK(settings));
      const drawn = native.frames;
      const [there] = await run(scenario, PACK(settings, true));
      expect(native.frames, scenario).toBeGreaterThan(drawn);
      there!.pixels.forEach((p, i) => p.forEach((v, c) => expect(Math.abs(v - here!.pixels[i]![c]!), `${scenario} ${i}: ${p} ≈ ${here!.pixels[i]}`).toBeLessThanOrEqual(6)));
    }
    // 不在区间里的时刻不交给光影
    const [out] = await run(everything, PACK({ interval: { from: 0.5, to: 1 } }, true));
    expect(out!.hash).toBe((await run(everything))[0]!.hash);
    // 乱序、每帧多个子帧逐字节一致
    const frames = await run(`${everything} motes`, PACK({}, true), [6, 20, 6], N8);
    expect(frames[2]!.hash).toBe(frames[0]!.hash);
    expect(frames[1]!.hash).not.toBe(frames[0]!.hash);
    for (const r of await call('compPreviewVsExport', CODE, `pack ${everything}`, OUT, [6, 20], PACK({}, true))) {
      expect(r.nonEmpty).toBeGreaterThan(1000);
      expect(r.alpha, `frame ${r.index}`).toBeLessThanOrEqual(1);
      expect(r.premul, `frame ${r.index}`).toBeLessThanOrEqual(1);
    }
  } finally { await stop(); }
});

/** 直接把天气 uniform 画成颜色。所有维度共用一个光影包，只有目录不同，能识别拿错程序或没传天气。 */
async function climatePixels(useNative: boolean) {
  const pack = PACK({}, useNative);
  const files: Record<string, string> = {};
  for (const [folder, color] of [['world0', 'rainStrength,thunderStrength,wetness'], ['world-1', 'rainStrength,1.0,0.0'], ['world1', 'rainStrength,0.0,1.0']] as const) {
    files[`${folder}/gbuffers_textured.vsh`] = '#version 120\nvoid main(){gl_Position=ftransform();}';
    files[`${folder}/gbuffers_textured.fsh`] = `#version 120
uniform float rainStrength;
uniform float thunderStrength;
uniform float wetness;
void main(){gl_FragData[0]=vec4(${color},1.0);}`;
    if (useNative) files[`${folder}/setup.csh`] = pack.data.files['setup.csh']!;
  }
  const data = { ...pack.data, files };
  const stop = useNative ? await connectNative(page, data) : undefined;
  const check = async (dimension: ShaderDimension, weather: NonNullable<ShaderSettings['climate']>['weather'], rgb: number[]) => {
    const shader = { data, settings: { ...pack.settings, dimension, climate: { weather, strength: 1 } } };
    const before = native.frames;
    const result = await call('compFrames', CODE, 'pack ', OUT, N1, [6], [at(0, 0)], [], false, undefined, shader);
    expect(result.phase, result.message).toBe('ok');
    if (useNative) expect(native.frames).toBeGreaterThan(before);
    const actual = result.frames[0]!.pixels[0]!;
    [...rgb, 255].forEach((value, i) => expect(Math.abs(actual[i]! - value), `${dimension} ${weather} ${actual}`).toBeLessThanOrEqual(2));
  };
  try {
    await check('overworld', 'thunder', [255, 255, 255]);
    await check('overworld', 'snow', [255, 0, 0]);
    await check('the_nether', 'rain', [0, 255, 0]);
    await check('the_end', 'rain', [0, 0, 255]);
  } finally { await stop?.(); }
}

test('T-ENG-SHADER-CLIMATE WebGL2 用当前维度的程序画出天气参数', async () => {
  await climatePixels(false);
});

test('T-ENG-SHADER-CLIMATE 原生 OpenGL 使用相同维度与天气', async () => {
  test.skip(process.platform !== 'win32' || process.arch !== 'x64', '独立的 OpenGL 进程只在 64 位 Windows 上有');
  await climatePixels(true);
});

test('T-ENG-LOOK-15 开光影时附魔光效照原样加在物品上，不会盖成白板', async () => {
  const points = [at(100, 0), at(60, 100), at(150, -120)];
  const run = async (scenario: string, shader?: ReturnType<typeof PACK>) => {
    const r = await call('compFrames', CODE, scenario, OUT, N1, [7], points, [], false, undefined, shader);
    expect(r.phase, `${scenario}: ${r.message}`).toBe('ok');
    return r.frames[0]!.pixels;
  };
  const extra = async (shader?: ReturnType<typeof PACK>) => {
    const [a, b] = [await run('glint', shader), await run('glint plain', shader)];
    for (const p of a) expect(Math.min(p[0]!, p[1]!, p[2]!)).toBeLessThan(250);
    // 光影不压高光，底色亮一些：光效加的是线性的量，换回线性再比
    const linear = (v: number) => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4);
    return a.flatMap((p, i) => [0, 1, 2].map((c) => linear(p[c]!) - linear(b[i]![c]!)));
  };
  const usual = await extra();
  expect(Math.max(...usual)).toBeGreaterThan(0.1);
  (await extra(PACK())).forEach((v, i) => expect(Math.abs(v - usual[i]!)).toBeLessThan(0.02));
});
