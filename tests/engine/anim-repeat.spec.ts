// 复制器复制结构和模型（docs/animation-editor.md 3.6，T-ANIM-120）：文档 → 生成的模板 → 引擎 Worker。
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

const BOT = 'a'.repeat(64);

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
  await call('setFakeModels', { [BOT]: JSON.stringify(robotModel()) });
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

const scene = { id: 's', name: 'S', type: 'group', composite: true, scene3d: true, props: {} };
const inScene = { parent: 's' };
const lights = [
  { id: 'sky', name: 'sky', type: 'light', kind: 'ambient', ...inScene, props: { intensity: 0.4 } },
  { id: 'sun', name: 'sun', type: 'light', kind: 'directional', castShadow: true, ...inScene, props: { rotX: 30, rotZ: 20 } },
];
const extra = { camera: { type: 'perspective', fov: 40 } };
/** 关键帧整个往后挪 d 秒 */
const keys = (d: number, ...ks: [number, number][]) => ({ keys: ks.map(([t, v]) => ({ t: t + d, v, ease: 'linear' })) });
const DX = 420;
const GAP = 0.15;
type Where = { parent?: string };
/** 一个会转的小屋、一个走路的机器人（一只手由骨骼图层转，另一只跟着会动的目标）；d 是晚开始多少秒，i 是第几份 */
const hut = (where: Where, i: number, d: number) => ({ id: `hut${i}`, name: 'hut', type: 'structure', structure: 'minecraft:test/hut', size: 90, ...where, props: { x: -DX + i * DX, y: keys(d, [0, 0], [1, 120]), rotY: keys(d, [0, 20], [1, 110]) } });
const bot = (where: Where, i: number, d: number) => [
  { id: `bot${i}`, name: 'bot', type: 'model', model: BOT, size: 170, animation: 'walk', ...(d > 0 && { from: d }), ...where, props: { x: -DX + i * DX, y: -330, rotY: 25 } },
  { id: `reach${i}`, name: 'reach', type: 'bone', bone: 'armR', parent: `bot${i}`, ik: { target: 'goal' }, props: {} },
  { id: `arm${i}`, name: 'arm', type: 'bone', bone: 'armL', parent: `bot${i}`, props: { rotZ: keys(d, [0, 0], [0.5, 160]) } },
];
const goal = (where: Where) => ({ id: 'goal', name: 'goal', type: 'null', ...where, props: { x: keys(0, [0, -500], [1, 500]), y: -100, z: 200 } });
const repeat = { mode: 'linear', count: 3, spacing: { x: DX, y: 0, z: 0 }, stagger: GAP };
/** 用复制器摆三份 */
const repeated = (where: Where) => [goal(where), { ...hut(where, 0, 0), repeat }, ...bot(where, 0, 0).map((l) => (l.type === 'model' ? { ...l, repeat } : l))];
/** 同样的三份，每份一个图层 */
const separate = (where: Where) => [goal(where), ...[0, 1, 2].map((i) => hut(where, i, i * GAP)), ...[0, 1, 2].flatMap((i) => bot(where, i, i * GAP))].map((l) => (l.type === 'structure' && l.id !== 'hut0' ? { ...l, from: Number(l.id.slice(3)) * GAP } : l));
const floor = { id: 'floor', name: 'floor', type: 'block', block: 'test:brick', size: 2400, ...inScene, props: { y: -1530 } };
const drawn = { ...scene, look: { lines: {} } };
const code = (layers: object[]) => call('animCode', layers, extra);

for (const [where, base, parent] of [['平面上', [], {}], ['三维场景里带影子和描边', [drawn, ...lights, floor], inScene]] as const) {
  test(`T-ANIM-120 在${where}复制结构和模型：和一份一个图层的画面一样（错开、骨骼、手脚目标），乱序逐字节一致，预览与导出一致`, async () => {
    test.skip(!rt.stable, rt.summary);
    const copies = await code([...base, ...repeated(parent)]);
    const r = await call('compFrames', copies, '', OUT, N8, [3, 24, 12, 3, 12, 24], []);
    expect(r.phase, r.message).toBe('ok');
    const h = r.frames.map((x) => x.hash);
    expect(new Set(h).size).toBe(3);
    expect([h[3], h[4], h[5]]).toEqual([h[0], h[2], h[1]]);
    for (const p of await call('compPreviewVsExport', copies, '', OUT, [12])) expect(Math.max(p.alpha, p.premul)).toBeLessThanOrEqual(1);
    const frames = await call('compCompareCode', copies, await code([...base, ...separate(parent)]), OUT, N1, [2, 6, 12, 24]);
    for (const f of frames) expect(f.differing, `第 ${f.index} 帧`).toBeLessThan(400);
    const same = await call('compCompareCode', copies, await code([...base, ...repeated(parent).map((l) => ('repeat' in l ? { ...l, repeat: { ...repeat, stagger: 0 } } : l))]), OUT, N1, [12]);
    expect(same[0]!.differing, '错开了').toBeGreaterThan(5000);
  });
}

test('T-ANIM-156 分轴缩放、挤压拉伸、镜像过的结构和模型：每一份和单独一个图层的一样，各按自己的时刻', async () => {
  test.skip(!rt.stable, rt.summary);
  for (const scaleX of [1.3, -1.3]) {
    // 每一份的拉伸按自己晚开始的时刻取
    const squash = (l: { id: string; type: string; props: object }) => {
      const d = Number(l.id.slice(-1)) * GAP;
      return l.type === 'structure' || l.type === 'model' ? { ...l, props: { ...l.props, scaleX, scaleZ: 0.7, stretch: keys(d, [0, 0.7], [1, 1.5]) } } : l;
    };
    const [copies, apart] = [repeated, separate].map((f) => [scene, ...lights, ...f(inScene).map((l) => squash(l as never))]);
    const frames = await call('compCompareCode', await code(copies!), await code(apart!), OUT, N1, [12, 24]);
    for (const f of frames) expect(f.differing, `${scaleX} 第 ${f.index} 帧`).toBeLessThan(400);
    const [plain] = await call('compCompareCode', await code(copies!), await code([scene, ...lights, ...repeated(inScene)]), OUT, N1, [12]);
    expect(plain!.differing, '拉伸了').toBeGreaterThan(5000);
  }
});

test('T-ANIM-120 高质量渲染里复制的结构和模型照常：和实时画的位置一致', async () => {
  test.setTimeout(120_000);
  test.skip(!rt.stable, rt.summary);
  const points = Array.from({ length: 240 }, (_, i): [number, number] => [130 + (i % 24) * 17, 95 + Math.floor(i / 24) * 22]);
  const traced = async (layers: object[]) => {
    const [f] = await call('tracedFrames', await code([scene, ...lights, floor, ...layers]), '', OUT, [12], 16, points);
    expect(f!.reason, f!.message).toBeNull();
    return f!;
  };
  const far = (a: number[][], b: number[][]) => a.filter((p, i) => Math.max(...p.map((v, k) => Math.abs(v - b[i]![k]!))) > 40).length;
  const [copies, apart, none] = [await traced(repeated(inScene)), await traced(separate(inScene)), await traced([])];
  expect(far(copies.traced, apart.traced), '和一份一个图层的一样').toBeLessThan(8);
  expect(far(copies.traced, none.traced), '确实画了').toBeGreaterThan(60);
});

test('T-ANIM-120 水面里有复制出来的倒影；抖动、第三个方向、随机先后、淡入照常', async () => {
  test.skip(!rt.stable, rt.summary);
  const water = { ...scene, look: { sky: {}, reflect: { kind: 'water', height: -200, ripple: 0 } } };
  const points = Array.from({ length: 300 }, (_, i): [number, number] => [420 + (i % 20) * 8, 262 + Math.floor(i / 20) * 6]);
  const shown = async (layers: object[]) => {
    const r = await call('compFrames', await code([water, ...lights, ...layers]), '', OUT, N1, [9], points);
    expect(r.phase, r.message).toBe('ok');
    return r.frames[0]!.pixels.map(String);
  };
  const one = { ...hut(inScene, 0, 0), props: { x: -DX, y: -190 } };
  const [single, three] = [await shown([one]), await shown([{ ...one, repeat: { ...repeat, stagger: 0 } }])];
  expect(three.filter((p, i) => p !== single[i]).length).toBeGreaterThan(20);

  const busy = await code([drawn, ...lights, floor, { ...one, size: 40, props: { opacity: keys(0, [0, 0], [0.3, 1]) }, repeat: { mode: 'grid', cols: 8, rows: 1, layers: 8, spacing: { x: 220, y: 0, z: 220 }, stagger: 0.005, order: 'random', seed: 4, jitter: { x: 40, y: 0, z: 40, rot: 0, rotY: 180, scale: 0.3 } } }]);
  const r = await call('compFrames', busy, '', OUT, N1, [6, 20, 6], []);
  expect(r.phase, r.message).toBe('ok');
  expect(r.frames[2]!.hash).toBe(r.frames[0]!.hash);
  expect(r.frames[1]!.hash).not.toBe(r.frames[0]!.hash);
});
