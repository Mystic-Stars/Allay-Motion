// 动画编辑器的三维场景在真的引擎里画出来（docs/animation-editor.md 第 12 节，T-ANIM-3D-5 至 T-ANIM-3D-8）：文档 → 生成的模板 → 引擎 Worker。
// 方块、贴图、结构都是 tests/engine/harness/fake-resources.ts 里拼出来的。
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';
import { _electron as electron, expect, test, type ElectronApplication, type Page } from '@playwright/test';
import type { Harness } from './harness/harness';
import { probeRenderTargets, type RtProbeVerdict } from './rt-probe';

const ROOT = resolve(import.meta.dirname, '../..');
const ELECTRON = createRequire(join(ROOT, 'apps/desktop/package.json'))('electron') as string;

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
  console.log(`[anim-scene3d] ${rt.summary}`);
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

const OUT_S = { width: 640, height: 360, fps: 30 };
const scene = { id: 's', name: 'S', type: 'group', composite: true, scene3d: true, props: {} };
const cube = (id: string, block: string, props: Record<string, unknown>, extra: Record<string, unknown> = {}) => ({ id, name: id, type: 'block', block, size: 240, props, ...extra });
const lights = [
  { id: 'sky', name: 'sky', type: 'light', kind: 'ambient', parent: 's', props: { intensity: 0.35 } },
  { id: 'sun', name: 'sun', type: 'light', kind: 'directional', castShadow: true, parent: 's', props: { rotX: 40, rotZ: { keys: [{ t: 0, v: 10 }, { t: 1, v: 50 }] } } },
  { id: 'lamp', name: 'lamp', type: 'light', kind: 'point', color: '#FFB060', range: 700, parent: 's', props: { x: 200, y: 120, z: 260, intensity: { keys: [{ t: 0, v: 0 }, { t: 1, v: 3 }] } } },
];
const pose = { x: 0, y: 0, z: 0, pitch: 0, yaw: 0, roll: 0, orbit: 0, fov: 40 };
const camera = {
  type: 'perspective',
  fov: 40,
  motion: { curve: 'linear', keys: [{ ...pose, t: 0, yaw: -8, pitch: -12, y: 200 }, { ...pose, t: 1, yaw: 10, pitch: -18, x: -200, y: 380, fov: 50 }] },
};
/** 一排方块的结构、两块方块、物品、玩家、灯，镜头绕着走 */
const full = [
  scene,
  { id: 'row', name: 'row', type: 'structure', structure: 'minecraft:test/row', size: 90, parent: 's', props: { y: { keys: [{ t: 0, v: -300 }, { t: 1, v: -160 }] } } },
  cube('a', 'test:brick', { x: -260, rotY: { keys: [{ t: 0, v: 0 }, { t: 1, v: 90 }] } }, { parent: 's' }),
  cube('b', 'test:grass', { x: 160, z: -260, opacity: 0.6 }, { parent: 's' }),
  { id: 'gem', name: 'gem', type: 'item', item: 'minecraft:diamond', size: 160, parent: 's', props: { y: 200, z: 100, emission: 0.3 } },
  { id: 'steve', name: 'steve', type: 'player', skin: { source: 'default', model: 'wide' }, action: 'walk', size: 150, parent: 's', props: { x: 380, z: 60 } },
  ...lights,
];

test('T-ANIM-3D-5 场景里按深度遮挡，交换图层顺序画面逐字节不变；场景外照旧只看图层顺序，不比远近', async () => {
  requireStableRenderTargets();
  const code = (layers: unknown[]) => call('animCode', layers, { camera: { type: 'perspective', fov: 40 } });
  const near = cube('near', 'test:brick', { x: 40, z: 300 }, { parent: 's' });
  const far = { id: 'far', name: 'far', type: 'player', skin: { source: 'default', model: 'wide' }, action: 'still', size: 200, parent: 's', props: { z: -300 } };
  const [a, b] = await Promise.all([code([scene, near, far, ...lights]), code([scene, far, near, ...lights])]);
  for (const r of await call('compCompareCode', a, b, OUT_S, N8, [0, 15])) {
    expect(r.nonEmpty).toBeGreaterThan(2000);
    expect(r.differing).toBe(0);
  }

  // 场景外：近处一个玩家、远处一只猪，谁在图层表后面谁盖在上面。取重叠处的一点，和只有上面那一层时的颜色相同
  const front = { ...far, id: 'front', parent: undefined, props: { z: 300 } };
  const back = { id: 'back', name: 'back', type: 'entity', entity: 'minecraft:pig', action: 'still', size: 400, props: { z: -300 } };
  const [both, swapped, onlyFront, onlyBack] = await Promise.all([code([front, back]), code([back, front]), code([front]), code([back])]);
  const centre = async (c: string) => {
    const r = await call('compFrames', c, '', OUT_S, N1, [0], [[320, 180]]);
    expect(r.phase, r.message).toBe('ok');
    return r.frames[0]!.pixels[0]!;
  };
  const [p, q, f, k] = [await centre(both), await centre(swapped), await centre(onlyFront), await centre(onlyBack)];
  expect(f[3]).toBe(255);
  expect(k[3]).toBe(255);
  expect(f).not.toEqual(k);
  expect(p, '猪在上面，虽然它更远').toEqual(k);
  expect(q, '玩家在上面').toEqual(f);
});

test('T-ANIM-119 方块和物品的染色：场景内外、有灯没灯、复制器和碎裂都乘上颜色，不写或白色时逐字节不变', async () => {
  const at: [number, number][] = [[320, 180]];
  const lamp = { id: 'l', name: 'l', type: 'light', kind: 'ambient', parent: 's', props: {} };
  const s = { id: 's', name: 'S', type: 'group', composite: true, scene3d: true, props: {} };
  const kinds: Record<string, object> = {
    block: { type: 'block', block: 'test:brick', size: 400 },
    item: { type: 'item', item: 'test:brick', size: 400 },
    flat: { type: 'item', item: 'minecraft:diamond', size: 600 },
    copies: { type: 'block', block: 'test:brick', size: 400, repeat: { mode: 'grid', cols: 1, rows: 1, layers: 2, spacing: { x: 0, y: 0, z: -500 } } },
    broken: { type: 'block', block: 'test:brick', size: 400, shatter: { at: 0.5 } },
  };
  const shot = async (layers: unknown[]) => {
    const r = await call('compFrames', await call('animCode', layers), '', { width: 640, height: 360, fps: 30 }, N1, [0], at);
    expect(r.phase, r.message).toBe('ok');
    return { hash: r.frames[0]!.hash, pixel: r.frames[0]!.pixels[0]! as readonly number[] };
  };
  for (const [name, fields] of Object.entries(kinds)) {
    for (const [place, wrap] of Object.entries({ outside: (l: object) => [l], scene: (l: object) => [s, { ...l, parent: 's' }], lit: (l: object) => [s, { ...l, parent: 's' }, lamp] })) {
      const layer = (extra: object = {}) => wrap({ id: 'a', name: 'a', props: {}, ...fields, ...extra });
      const plain = await shot(layer());
      const red = await shot(layer({ color: '#FF0000' }));
      expect(plain.pixel[3], `${name} ${place}`).toBe(255);
      expect(Math.abs(red.pixel[0]! - plain.pixel[0]!), `${name} ${place}`).toBeLessThanOrEqual(1);
      expect([red.pixel[1], red.pixel[2], red.pixel[3]], `${name} ${place}`).toEqual([0, 0, 255]);
      if (rt.stable) expect((await shot(layer({ color: '#FFFFFF' }))).hash, `${name} ${place}`).toBe(plain.hash);
    }
  }
});

test('T-ANIM-110 三个方向的复制器：上千份方块在场景里前后挡住，两个图层共用随机，乱序和多个子帧逐字节一致', async () => {
  const repeat = { mode: 'grid', cols: 12, rows: 2, layers: 60, spacing: { x: 160, y: 160, z: 80 }, stagger: 0.005, order: 'random', randomGroup: 'trees', jitter: { x: 50, y: 0, rot: 6, scale: 0.4, z: 30, rotY: 180 } };
  const trunk = { ...cube('trunk', 'test:brick', { z: -2400, y: { keys: [{ t: 0, v: -400 }, { t: 1, v: -100 }] } }, { parent: 's', repeat }), size: 60 };
  const eave = { ...cube('eave', 'test:grass', { z: -2400, y: { keys: [{ t: 0, v: -340 }, { t: 1, v: -40 }] } }, { parent: 's', repeat }), size: 90 };
  const code = await call('animCode', [scene, trunk, eave, ...lights], { camera });
  const flat = await call('animCode', [scene, { ...trunk, repeat: { ...repeat, layers: 1 } }, { ...eave, repeat: { ...repeat, layers: 1 } }, ...lights], { camera });
  requireStableRenderTargets();
  const r = await call('compFrames', code, '', OUT_S, N8, [3, 24, 12, 3, 12, 24], []);
  expect(r.phase, r.message).toBe('ok');
  const h = r.frames.map((x) => x.hash);
  expect(new Set(h).size).toBe(3);
  expect([h[3], h[4], h[5]]).toEqual([h[0], h[2], h[1]]);
  const [deep] = await call('compCompareCode', code, flat, OUT_S, N1, [24]);
  expect(deep!.differing).toBeGreaterThan(10_000);
});

test('T-ANIM-115 场景里的立体字：有厚度、受光、投影子、和方块前后遮挡；逐字和描边能用，乱序和多个子帧逐字节一致', async () => {
  requireStableRenderTargets();
  // 主要用位图字体（游戏字体的画法）；矢量字体另有一段
  await call('setFakeVanillaFont', true);
  try {
    const word = (extra: Record<string, unknown> = {}, props: Record<string, unknown> = {}) => ({ id: 'word', name: 'word', type: 'text', text: 'ABCD', size: 40, color: '#FFFFFF', parent: 's', props: { z: 200, ...props }, ...extra });
    const wall = { ...cube('wall', 'test:brick', { z: -700 }, { parent: 's' }), size: 1400 };
    const side = { camera: { type: 'perspective', fov: 40, motion: { keys: [{ ...pose, t: 0, orbit: 35 }, { ...pose, t: 1, orbit: 50 }] } } };
    const lit = (rotX: number, rotY = 0) => [{ id: 'sky', name: 'sky', type: 'light', kind: 'ambient', parent: 's', props: { intensity: 0.3 } }, { id: 'sun', name: 'sun', type: 'light', kind: 'directional', castShadow: true, parent: 's', props: { rotX, rotY } }];
    const grid: [number, number][] = Array.from({ length: 160 * 90 }, (_, i) => [(i % 160) * 4 + 2, Math.floor(i / 160) * 4 + 2]);
    const shot = async (layers: unknown[], extra: Record<string, unknown> = side) => {
      const r = await call('compFrames', await call('animCode', layers, extra), '', OUT_S, N1, [0], grid);
      expect(r.phase, r.message).toBe('ok');
      expect(r.warnings.filter((w) => /shader|light/i.test(w))).toEqual([]);
      return r.frames[0]!.pixels;
    };
    const inked = (px: number[][]) => px.filter((p) => p[3]! > 128).length;
    // 斜着看：越厚盖住的越多，0 是一片，仍然看得见
    const [flat, thick, thicker] = [await shot([scene, word({ depth: 0 }), ...lit(-90)]), await shot([scene, word({ depth: 2 }), ...lit(-90)]), await shot([scene, word({ depth: 5 }), ...lit(-90)])];
    expect(inked(flat)).toBeGreaterThan(100);
    expect(inked(thick)).toBeGreaterThan(inked(flat) * 1.1);
    expect(inked(thicker)).toBeGreaterThan(inked(thick) * 1.1);

    // 矢量字体（系统字体）走另一条画法，同样有厚度，正文还是正的
    const vector = { text: 'HELLO', size: 24, font: { family: 'system:sans' } };
    const [sheet, block] = [await shot([scene, word({ ...vector, depth: 0 }), ...lit(-90)]), await shot([scene, word({ ...vector, depth: 5 }), ...lit(-90)])];
    expect(inked(sheet)).toBeGreaterThan(100);
    expect(inked(block)).toBeGreaterThan(inked(sheet) * 1.1);

    // 受光：光从前面照和从背后照，正面的亮度不同
    const front = { camera: { type: 'perspective', fov: 40 } };
    const bright = (px: number[][]) => Math.max(...px.filter((p) => p[3]! > 200).map((p) => p[1]!));
    const [day, back] = [await shot([scene, word(), ...lit(-90)], front), await shot([scene, word(), ...lit(90)], front)];
    expect(Math.abs(bright(day) - bright(back))).toBeGreaterThan(40);

    // 投影子：墙上变暗的点，在字没有盖住的地方
    const sun = lit(70);
    const [bare, shaded, alone] = [await shot([scene, wall, ...sun], front), await shot([scene, wall, word({}, { y: 100 }), ...sun], front), await shot([scene, word({}, { y: 100 }), ...sun], front)];
    const oblique = lit(45);
    const [bare2, shaded2] = [await shot([scene, wall, ...oblique], front), await shot([scene, wall, word({}, { y: 100 }), ...oblique], front)];
    const darker = (a: number[][], b: number[][]) => a.filter((p, i) => alone[i]![3] === 0 && p[1]! - b[i]![1]! > 8).length;
    expect(Math.max(darker(bare, shaded), darker(bare2, shaded2))).toBeGreaterThan(20);

    // 前后遮挡：近处的大方块挡住字，图层顺序无关
    const cover = { ...cube('cover', 'test:brick', { z: 500 }, { parent: 's' }), size: 600 };
    const [a, b] = await Promise.all([call('animCode', [scene, cover, word(), ...lit(-90)], front), call('animCode', [scene, word(), cover, ...lit(-90)], front)]);
    for (const r of await call('compCompareCode', a, b, OUT_S, N8, [0, 15])) expect(r.differing).toBe(0);
    expect(await shot([scene, cover, word(), ...lit(-90)], front)).toEqual(await shot([scene, cover, ...lit(-90)], front));

    // 逐字、描边、半透明、自发光一起
    const busy = word({ text: 'AB CD', font: { family: 'minecraft:default', italic: true }, chars: { stagger: 0.05, order: 'center' }, outline: '#202020', outlineWidth: 1, depth: 3 }, { rotY: { keys: [{ t: 0, v: 0 }, { t: 1, v: 180 }] }, opacity: { keys: [{ t: 0, v: 0.4 }, { t: 1, v: 1 }] }, emission: 0.2 });
    const r = await call('compFrames', await call('animCode', [scene, wall, busy, ...lit(45)], side), '', OUT_S, N8, [3, 24, 12, 3, 12, 24], []);
    expect(r.phase, r.message).toBe('ok');
    const h = r.frames.map((x) => x.hash);
    expect(new Set(h).size).toBe(3);
    expect([h[3], h[4], h[5]]).toEqual([h[0], h[2], h[1]]);
  } finally {
    await call('setFakeVanillaFont', false);
  }
});

test('T-ANIM-116 场景描边画得到立体字：正反面和侧壁之间有折边，外圈有轮廓', async () => {
  requireStableRenderTargets();
  await call('setFakeVanillaFont', true);
  try {
    const grid: [number, number][] = Array.from({ length: 320 * 180 }, (_, i) => [(i % 320) * 2 + 1, Math.floor(i / 320) * 2 + 1]);
    const word = { id: 'word', name: 'word', type: 'text', text: 'ABCD', size: 40, color: '#FFFFFF', depth: 5, parent: 's', props: { z: 200, rotY: -35 } };
    const sky = { id: 'sky', name: 'sky', type: 'light', kind: 'ambient', parent: 's', props: { intensity: 1 } };
    // 全白、只有环境光：发红的点只能是线
    const lined = async (lines: object | null) => {
      const s = lines ? { ...scene, look: { lines: { color: '#FF0000', width: 6, ...lines } } } : scene;
      const r = await call('compFrames', await call('animCode', [s, word, sky], { camera: { type: 'perspective', fov: 40 } }), '', OUT_S, N1, [0], grid);
      expect(r.phase, r.message).toBe('ok');
      return r.frames[0]!.pixels.filter((q) => q[3]! > 200 && q[0]! - q[1]! > 100).length;
    };
    expect(await lined(null)).toBe(0);
    expect(await lined({ crease: false, material: false }), '轮廓').toBeGreaterThan(200);
    expect(await lined({ silhouette: false, material: false }), '折边').toBeGreaterThan(100);
  } finally {
    await call('setFakeVanillaFont', false);
  }
});

test('T-ANIM-105 场景外谁盖住谁只看图层顺序：文字、物品不会因为远近或镜头被下面的图层盖住', async () => {
  requireStableRenderTargets();
  const rect = { id: 'rect', name: 'rect', type: 'rect', width: 1800, height: 1000, color: '#204080', props: { z: 40 } };
  const text = { id: 'text', name: 'text', type: 'text', text: 'MMMM', size: 30, color: '#FFFFFF', props: { y: -30, z: -400 } };
  const gem = { id: 'gem', name: 'gem', type: 'item', item: 'minecraft:diamond', size: 300, props: { y: 60, z: -400 } };
  const aim = { id: 'aim', name: 'aim', type: 'null', props: {} };
  const wide = { ...cube('wide', 'test:brick', { z: 200 }, { parent: 's' }), size: 900 };
  const loose = { ...cube('loose', 'test:brick', { z: 200 }), size: 900 };
  const moving = { type: 'perspective', fov: 40, motion: { keys: [{ ...pose, t: 0, y: 60, yaw: 3 }, { ...pose, t: 1, y: 200 }] } };
  /** 最上面那层改变了多少个通道值；底下不透明时透明通道不变，所以约是单独画时的四分之三 */
  const shown = async (below: unknown[], top: object) => {
    const [a, b] = await Promise.all([call('animCode', [...below, top], { camera: moving }), call('animCode', below, { camera: moving })]);
    return (await call('compCompareCode', a, b, OUT_S, N1, [0]))[0]!.differing;
  };
  const textAlone = await shown([aim], text);
  const gemAlone = await shown([aim], gem);
  expect(Math.min(textAlone, gemAlone)).toBeGreaterThan(5000);
  for (const below of [[rect], [aim, rect], [scene, wide], [aim, scene, wide]]) {
    expect(await shown(below, text)).toBeGreaterThan(textAlone * 0.7);
    expect(await shown(below, gem)).toBeGreaterThan(gemAlone * 0.7);
  }
  // 散放的方块写深度，上面的文字仍要盖住它
  expect(await shown([aim, loose], text)).toBeGreaterThan(textAlone * 0.7);
});

test('T-ANIM-3D-6 结构、方块、物品、玩家、灯和镜头运动：乱序逐字节一致，预览与导出一致', async () => {
  requireStableRenderTargets();
  const code = await call('animCode', full, { camera });
  const r = await call('compFrames', code, '', OUT_S, N8, [3, 24, 12, 3, 12, 24], []);
  expect(r.phase, r.message).toBe('ok');
  const h = r.frames.map((x) => x.hash);
  expect(new Set(h).size).toBe(3);
  expect([h[3], h[4], h[5]]).toEqual([h[0], h[2], h[1]]);
  for (const p of await call('compPreviewVsExport', code, '', OUT_S, [0, 13])) {
    expect(p.nonEmpty).toBeGreaterThan(5000);
    expect(p.alpha).toBeLessThanOrEqual(1);
    expect(p.premul).toBeLessThanOrEqual(1);
  }
});

test('T-ANIM-106 开了亮边、平行光不投影子时，场景照常画出来', async () => {
  requireStableRenderTargets();
  const sun = { id: 'sun', name: 'sun', type: 'light', kind: 'directional', parent: 's', props: { rotX: 40 } };
  const code = (look?: object) => call('animCode', [{ ...scene, ...(look && { look }) }, cube('stone', 'test:brick', {}, { parent: 's' }), lights[0], sun]);
  const pixel = async (c: string) => {
    const r = await call('compFrames', c, '', OUT_S, N1, [0], [[320, 180]]);
    expect(r.phase, r.message).toBe('ok');
    return r.frames[0]!.pixels[0]!;
  };
  const [plain, edged] = [await pixel(await code()), await pixel(await code({ edge: {} }))];
  expect(plain[3]).toBe(255);
  // 方块正中间没有亮边，颜色和不开时一样
  edged.forEach((v, i) => expect(Math.abs(v - plain[i]!)).toBeLessThanOrEqual(2));
});

test('T-ANIM-3D-7 灯只照自己的场景：场景外的方块、物品、玩家、结构逐字节不变', async () => {
  requireStableRenderTargets();
  const outside = full.filter((l) => l !== scene && l.type !== 'light').map((l) => ({ ...l, parent: undefined, props: { ...l.props, emission: undefined } }));
  // 同一批东西和灯再放进一个场景，场景整个挪到画面外
  const inside = full.map((l) => ({ ...l, id: `in-${l.id}`, ...('parent' in l ? { parent: 'in-s' } : { props: { y: 100000 } }) }));
  const [a, b] = await Promise.all([call('animCode', outside), call('animCode', [...outside, ...inside])]);
  for (const r of await call('compCompareCode', a, b, OUT_S, N8, [0, 15])) {
    expect(r.nonEmpty).toBeGreaterThan(5000);
    expect(r.differing).toBe(0);
  }
});

test('T-ANIM-3D-8 方块图层的方块状态选中对应的模型', async () => {
  const code = (block: string, state?: Record<string, string>) => call('animCode', [cube('b', block, {}, state ? { state } : {})]);
  const [on, off, plank] = await Promise.all([code('test:lamp', { lit: 'true' }), code('test:lamp', { lit: 'false' }), code('test:plank')]);
  expect((await call('compCompareCode', off, plank, OUT_S, N1, [0]))[0]).toMatchObject({ differing: 0 });
  expect((await call('compCompareCode', on, off, OUT_S, N1, [0]))[0]!.differing).toBeGreaterThan(1000);
});

test('T-ANIM-103 不受镜头影响：运镜时画面和镜头不动时一样，没打开的照常变', async () => {
  requireStableRenderTargets();
  const caption = { id: 'caption', name: 'caption', type: 'rect', width: 700, height: 160, color: '#F0C040', props: { x: -300, y: -300, rotZ: 6 } };
  const steve = { id: 'steve2', name: 'steve2', type: 'player', skin: { source: 'default', model: 'wide' }, action: 'still', size: 160, props: { x: 700 } };
  const pin = (l: object) => ({ ...l, pinned: true });
  const layers = [{ ...scene, pinned: true }, ...full.slice(1), pin(caption), pin(steve)];
  const still = { type: 'perspective', fov: 40 };
  const [a, b, free] = await Promise.all([call('animCode', layers, { camera }), call('animCode', layers, { camera: still }), call('animCode', [...layers.slice(0, -2), caption, steve], { camera })]);
  for (const r of await call('compCompareCode', a, b, OUT_S, N1, [0, 15, 29])) {
    console.log('[T-ANIM-103]', JSON.stringify(r));
    expect(r.nonEmpty).toBeGreaterThan(20000);
    // 平面图层经过两次矩阵换算，边缘像素可能差一点；整份合成的逐字节相同
    expect(r.differing / r.nonEmpty).toBeLessThan(0.01);
  }
  for (const r of await call('compCompareCode', free, b, OUT_S, N1, [15])) expect(r.differing).toBeGreaterThan(5000);
});

test('T-ANIM-104 三维场景自己的镜头：和全片用同样的镜头时画面逐字节一致，全片的镜头不影响它，乱序一致', async () => {
  requireStableRenderTargets();
  const own = [{ ...scene, camera: { ...camera, motion: { ...camera.motion, target: 'steve' } } }, ...full.slice(1)];
  const shared = await call('animCode', full, { camera: { ...camera, motion: { ...camera.motion, target: 'steve' } } });
  const other = { type: 'perspective', fov: 70, motion: { keys: [{ ...pose, t: 0 }, { ...pose, t: 1, x: 900, roll: 40, fov: 90 }] } };
  const [ortho, moving] = await Promise.all([call('animCode', own), call('animCode', own, { camera: other })]);
  for (const code of [ortho, moving]) {
    for (const r of await call('compCompareCode', code, shared, OUT_S, N8, [0, 15, 29])) {
      expect(r.nonEmpty).toBeGreaterThan(5000);
      expect(r.differing).toBe(0);
    }
  }
  const r = await call('compFrames', moving, '', OUT_S, N8, [3, 24, 3], []);
  expect(r.phase, r.message).toBe('ok');
  expect(r.frames[2]!.hash).toBe(r.frames[0]!.hash);
  expect(r.frames[1]!.hash).not.toBe(r.frames[0]!.hash);
});

test('T-ANIM-SHOTS 360° 快门在切点逐字节等于独立机位，子帧不串镜，乱序取帧也相同', async () => {
  const wide = { type: 'perspective', fov: 40 };
  const side = { ...wide, motion: { keys: [{ ...pose, t: 0, x: 500, fov: 30 }] } };
  const shots = {
    main: 'Wide', cameras: [{ id: 'b', name: 'B', camera: side }],
    cuts: [{ t: 0, camera: 'main' }, { t: 0.5, camera: 'b' }, { t: 1, camera: 'main' }],
  };
  const subject = cube('body', 'test:brick', { x: 120, rotY: 18 }, { parent: 's' });
  const code = (fields: object) => call('animCode', [{ ...scene, ...fields }, subject]);
  const cut = await code({ camera: wide, shots });
  const quality = { subframes: 8, shutterAngle: 360 };
  const checks = await call('compFrames', cut, '', OUT_S, quality, [15, 14, 30, 29, 15], []);
  expect(checks.phase, checks.message).toBe('ok');
  const hashes = checks.frames.map((frame) => frame.hash);
  expect(hashes[0]).not.toBe(hashes[1]);
  expect(hashes).toEqual([hashes[0], hashes[1], hashes[1], hashes[0], hashes[0]]);
  for (const [single, indices] of [[wide, [14, 30]], [side, [15, 29]]] as const) {
    for (const result of await call('compCompareCode', cut, await code({ camera: single }), OUT_S, quality, [...indices])) {
      expect(result.nonEmpty).toBeGreaterThan(1000);
      expect(result.differing).toBe(0);
    }
  }
});

test('T-ANIM-167 1080p 同一刻 14 份整幅合成都画得出来，没有超出缓冲上限', async () => {
  const boxes = Array.from({ length: 14 }, (_, i) => [
    { id: `g${i}`, name: `g${i}`, type: 'group', composite: true, scene3d: true, props: {} },
    cube(`c${i}`, 'test:brick', { x: -780 + i * 120 }, { size: 80, parent: `g${i}` }),
  ]).flat();
  const r = await call('compFrames', await call('animCode', boxes), '', { width: 1920, height: 1080, fps: 30 }, N1, [0], Array.from({ length: 14 }, (_, i): [number, number] => [180 + i * 120, 540]));
  expect(r.phase, r.message).toBe('ok');
  expect(r.frames[0]!.pixels.map((p) => p[3])).toEqual(Array.from({ length: 14 }, () => 255));
});

test('T-ANIM-165 手持漂移：乱序渲染逐字节一致，画面确实在动', async () => {
  requireStableRenderTargets();
  const drift = { amount: 40, angle: 3, speed: 0.6, seed: 3, fadeIn: 0.3 };
  const code = await call('animCode', full, { camera: { ...camera, motion: { ...camera.motion, drift } } });
  const still = await call('animCode', full, { camera });
  const r = await call('compFrames', code, '', OUT_S, N8, [3, 24, 12, 3, 12, 24], []);
  expect(r.phase, r.message).toBe('ok');
  const h = r.frames.map((x) => x.hash);
  expect(new Set(h).size).toBe(3);
  expect([h[3], h[4], h[5]]).toEqual([h[0], h[2], h[1]]);
  for (const p of await call('compPreviewVsExport', code, '', OUT_S, [13])) {
    expect(p.alpha).toBeLessThanOrEqual(1);
    expect(p.premul).toBeLessThanOrEqual(1);
  }
  for (const d of await call('compCompareCode', code, still, OUT_S, N1, [24])) expect(d.differing).toBeGreaterThan(2000);
});
