// 在画面上画皮肤：屏幕上的点落到皮肤的哪个像素（docs/model-editor.md 3，T-MDL-20、T-MDL-21）。
// 判据不靠另算一遍几何：把求出来的那个像素单独涂成洋红，画出来的那一点就该是洋红。
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';
import { _electron as electron, expect, test, type ElectronApplication, type Page } from '@playwright/test';
import { addBone, addBox, boxAt, boxModelData, editBox, pngUrl, starterSheet, writeBoxes, type BoxSheet } from '../../apps/desktop/src/shared/animation/box-model';
import { encodePng } from '../../scripts/mascot-bake/png';
import { robotModel } from '../unit/helpers/bbmodel-fixtures';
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
  await call('setFakeModels', { [ROBOT]: JSON.stringify(robotModel()), [PLAIN]: boxFile(PLAIN_BOX), [TOWER]: boxFile(TOWER_BOX), [JOINTED]: boxFile(JOINTED_BOX) });
});
test.afterAll(async () => {
  await app?.close();
});

type Fn = { [K in keyof Harness]: Harness[K] extends (...a: infer A) => infer R ? (...a: A) => R : never };
function call<K extends keyof Harness>(name: K, ...args: Parameters<Fn[K]>): Promise<Awaited<ReturnType<Fn[K]>>> {
  return page.evaluate(([n, a]) => (window.harness[n as keyof Harness] as (...x: unknown[]) => unknown)(...(a as unknown[])), [name, args] as const) as Promise<Awaited<ReturnType<Fn[K]>>>;
}

const [ROBOT, PLAIN, TOWER, JOINTED] = ['a', 'b', 'c', 'd'].map((c) => c.repeat(64)) as [string, string, string, string];
const boxFile = (s: BoxSheet) => writeBoxes(s, 'm', pngUrl(new Uint8Array(encodePng({ width: s.width, height: s.height, data: s.pixels }))));
const PLAIN_BOX = starterSheet('a');
/** 往上叠一个细长、转过角度的，顶上那个涂红 */
const TOWER_BOX = (() => {
  const s = editBox(editBox(addBox(PLAIN_BOX, 0, 'up')!, 1, { size: [3, 12, 5] }), 1, { rotation: [0, 30, 0] });
  const pixels = s.pixels.slice();
  for (let i = 0; i < s.width * s.height; i++) if (boxAt(s.boxes, [i % s.width, Math.floor(i / s.width)])?.index === 1) pixels.set([220, 40, 40, 255], i * 4);
  return { ...s, pixels };
})();
/** 同一座塔，两个方块各跟着一块骨骼，上面的是下面的子级 */
const JOINTED_BOX = addBone(addBone(TOWER_BOX, 0, 'base')!, 1, 'top')!;
const model = (id: string, props: object, more: object = {}) => ({ id, name: id, type: 'model', model: ROBOT, size: 420, props: { y: -300, ...props }, ...more });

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

const block = (id: string, props: object, more: object = {}) => ({ id, name: id, type: 'block', block: 'test:brick', size: 260, props, ...more });
const item = (id: string, props: object, more: object = {}) => ({ id, name: id, type: 'item', item: 'minecraft:diamond', size: 420, props, ...more });
const entity = (id: string, props: object, more: object = {}) => ({ id, name: id, type: 'entity', entity: 'minecraft:pig', action: 'still', size: 300, props, ...more });
const structure = (id: string, props: object, more: object = {}) => ({ id, name: id, type: 'structure', structure: 'minecraft:test/row', size: 150, props, ...more });
const armed = { items: { mainHand: 'minecraft:diamond' } };

const cases: [string, object[], Record<string, unknown>, number, number?][] = [
  ['场景外，正面', [player('a', { x: -300 }), player('b', { x: 500 })], {}, 0],
  ['场景外，转过身、弯着手臂', [player('a', { x: -300, rotY: 35, rightElbow: 70, rightArmX: -60 }), player('b', { x: 500 })], {}, 0],
  ['编辑时转到背面', [player('a', { x: -300 }), player('b', { x: 500 })], {}, 180],
  ['三维场景，镜头斜着', [scene, sky, player('a', { x: -300, rotY: 20 }, { parent: 's' }), player('b', { x: 500 }, { parent: 's' })], lens, 0],
  ['T-MDL-30 方块，转着看', [block('a', { x: -300 }), block('b', { x: 500 })], {}, 35, 30],
  ['T-MDL-30 方块复制成一排，三维场景', [scene, sky, block('a', { x: -300, rotY: 20 }, { parent: 's', repeat: { mode: 'linear', count: 2, spacing: { x: 120, y: 0 } } }), block('b', { x: 500 }, { parent: 's' })], lens, 0],
  ['T-MDL-30 物品，带厚度，转着看', [item('a', { x: -300 }), item('b', { x: 500 })], {}, 50, 20],
  ['T-MDL-30 物品，三维场景', [scene, sky, item('a', { x: -300, rotY: 30 }, { parent: 's' }), item('b', { x: 500 }, { parent: 's' })], lens, 0],
  ['T-MDL-42 模型，摆着动作、转着看', [model('a', { x: -300 }, { animation: 'walk' }), model('b', { x: 500 })], {}, 40, 15],
  ['T-MDL-30 手里的物品', [player('a', { x: -300, rotY: 50 }, armed), player('b', { x: 500 }, armed)], {}, 0],
  ['T-MDL-70 玩家的盔甲', [player('a', { x: -300, rotY: 30 }, { armor: { head: 'iron', chest: 'diamond', legs: 'iron', feet: 'iron' } }), player('b', { x: 500 })], {}, 0],
  ['T-MDL-70 生物，带鞍，转着看', [entity('a', { x: -300 }, { controls: { saddle: true } }), entity('b', { x: 500 })], {}, 40, 10],
  ['T-MDL-70 穿着盔甲、拿着东西的怪，三维场景', [scene, sky, entity('a', { x: -300 }, { entity: 'minecraft:zombie', size: 420, parent: 's', armor: { chest: 'iron' }, ...armed }), entity('b', { x: 500 }, { entity: 'minecraft:zombie', size: 420, parent: 's' })], lens, 0],
  ['T-MDL-71 建筑，转着看', [structure('a', { x: -300, y: -80 }), structure('b', { x: 500, y: -80 })], {}, 20, 20],
  ['T-MDL-71 贴图很多、拼成图集的建筑，三维场景', [scene, sky, structure('a', { x: -300, y: -300, rotY: 15 }, { structure: 'minecraft:test/many', size: 75, parent: 's' }), structure('b', { x: 500, y: -80 }, { parent: 's' })], lens, 0],
];

for (const [name, layers, extra, yaw, pitch = 0] of cases)
  test(`T-MDL-20 T-MDL-21 点到的贴图像素就是画出来的那一点，另一个对象不变，取消后逐字节还原：${name}`, async () => {
    const code = await call('animCode', layers, extra);
    const points = grid(130, 310);
    const r = await call('compPaint', code, OUT, 'a', 0, points, [487, 180], yaw, pitch);
    const hit = r.results.flatMap((x) => (x.painted ? [{ ...x, painted: x.painted }] : []));
    expect(hit.length).toBeGreaterThan(12);
    // 点正好压在两个像素的交界上时，光栅化和射线可能各取一边：容许很少几个
    const wrong = hit.filter(({ painted: [red, green, blue] }) => !(red! > 60 && blue! > 60 && green! < red! / 3)).length;
    expect(wrong, JSON.stringify(hit.slice(0, 6))).toBeLessThanOrEqual(Math.floor(hit.length * 0.05));
    for (const x of hit) expect(x.bystander).toEqual(r.before);
    expect(r.restored).toBe(true);
  });

const TEX = `user-texture:${'ab'.repeat(32)}`;
test('T-MDL-31 图层换了纹理：只有它变，手里的物品也能换；没有这张纹理时画面和原来一样', async () => {
  const q = { subframes: 1, shutterAngle: 180 };
  const compare = async (a: object[], b: object[]) => (await call('compCompareCode', await call('animCode', a), await call('animCode', b), OUT, q, [0]))[0]!;
  const swapped = { textures: { 'test:scene/brick': TEX } };
  const gem = { textures: { 'minecraft:item/diamond': TEX } };
  const same = [block('a', { x: -300 }), item('c', { x: 300 })];
  expect((await compare(same, [block('a', { x: -300 }, swapped), item('c', { x: 300 })])).maxDiff).toBeGreaterThan(20);
  expect((await compare(same, [block('a', { x: -300 }), item('c', { x: 300 }, gem)])).maxDiff).toBeGreaterThan(20);
  expect((await compare([player('a', {}, armed)], [player('a', {}, { ...armed, ...gem })])).maxDiff).toBeGreaterThan(20);
  // 写的是用不到的贴图：不影响画面
  expect((await compare(same, [block('a', { x: -300 }, gem), item('c', { x: 300 }, swapped)])).maxDiff).toBe(0);
  await page.evaluate((id) => window.harness.setFakeMissingTextures([id]), TEX);
  expect((await compare(same, [block('a', { x: -300 }, swapped), item('c', { x: 300 }, gem)])).maxDiff).toBe(0);
});

test('T-MDL-70 T-MDL-71 生物、盔甲、建筑换了纹理：画面变；用不到的不影响；没有这张纹理时和原来一样', async () => {
  const q = { subframes: 1, shutterAngle: 180 };
  const diff = async (a: object, b: object) => (await call('compCompareCode', await call('animCode', [a]), await call('animCode', [b]), OUT, q, [0]))[0]!.maxDiff;
  const source = async (layer: object) => (await call('compPaint', await call('animCode', [layer]), OUT, 'a', 0, [], [0, 0])).source.map((i) => i.id);
  const pig = entity('a', {});
  const [skin] = await source(pig);
  const dressed = player('a', {}, { armor: { chest: 'diamond' } });
  const armor = (await source(dressed)).find((id) => id !== 'skin')!;
  const cases: [object, Record<string, string>][] = [
    [pig, { [skin!]: TEX }],
    [dressed, { [armor]: TEX }],
    [structure('a', {}), { 'test:block/cube_b': TEX }],
    [structure('a', { y: -300 }, { structure: 'minecraft:test/many', size: 75 }), { 'test:block/many_40': TEX }],
  ];
  await page.evaluate(() => window.harness.setFakeMissingTextures([]));
  for (const [layer, textures] of cases) {
    expect(await diff(layer, { ...layer, textures }), JSON.stringify(textures)).toBeGreaterThan(10);
    expect(await diff(layer, { ...layer, textures: { 'test:unused': TEX } })).toBe(0);
  }
  await page.evaluate((id) => window.harness.setFakeMissingTextures([id]), TEX);
  for (const [layer, textures] of cases) expect(await diff(layer, { ...layer, textures })).toBe(0);
});

test('T-MDL-71 在建筑上右键：只拿到点中的那种方块的贴图，大建筑也一样；点在外面时是全部', async () => {
  const row = await call('compPaintKinds', await call('animCode', [structure('a', { y: -75 })]), OUT, 'a', [[245, 180], [295, 180], [5, 5]]);
  expect(row).toEqual({ kinds: [['test:block/cube_a'], ['test:block/cube_b'], ['test:block/cube_a', 'test:block/cube_b']], all: 2 });
  // 75 单位一格、画面缩到 1/3：左下角那格中心在 (320 − 100, 280 − 12)
  const many = await call('compPaintKinds', await call('animCode', [structure('a', { y: -300 }, { structure: 'minecraft:test/many', size: 75 })]), OUT, 'a', [[220, 268], [245, 243]]);
  expect(many).toEqual({ kinds: [['test:block/many_0'], ['test:block/many_10']], all: 64 });
});

test('T-MDL-43 编辑中的形状和存下来再装载的画面逐字节相同，点得到新加的方块，放弃后还原：场景外、三维场景', async () => {
  for (const [layers, extra] of [
    [(m: string) => [model('a', { rotY: 25 }, { model: m })], {}],
    [(m: string) => [scene, sky, model('a', { rotY: 25 }, { model: m, parent: 's' })], lens],
  ] as [(m: string) => object[], Record<string, unknown>][]) {
    const { width, height, pixels } = TOWER_BOX;
    const r = await call('compShape', await call('animCode', layers(PLAIN), extra), await call('animCode', layers(TOWER), extra), OUT, 'a', boxModelData(TOWER_BOX), { width, height, pixels: [...pixels] }, grid(240, 400));
    expect(r).toMatchObject({ changed: true, restored: true, matches: true });
    const found = new Set(r.hits.flatMap(([near]) => (near ? [boxAt(TOWER_BOX.boxes, [near[1], near[2]])?.index] : [])));
    expect([...found].sort()).toEqual([0, 1]);
  }
});

test('T-MDL-67 带骨骼的模型改形状：从没有骨骼的改成有的、从有的改成没有的，编辑中的画面都和存下来的逐字节相同，放弃后还原', async () => {
  const one = (m: string) => call('animCode', [model('a', { rotY: 25 }, { model: m })]);
  for (const [from, to, box] of [[PLAIN, JOINTED, JOINTED_BOX], [JOINTED, PLAIN, PLAIN_BOX]] as [string, string, BoxSheet][]) {
    const { width, height, pixels } = box;
    const r = await call('compShape', await one(from), await one(to), OUT, 'a', boxModelData(box), { width, height, pixels: [...pixels] }, grid(240, 400));
    expect(r).toMatchObject({ changed: true, restored: true, matches: true });
    expect([...new Set(r.hits.flatMap(([near]) => (near ? [boxAt(box.boxes, [near[1], near[2]])?.index] : [])))].sort()).toEqual(box.boxes.map((_, i) => i));
  }
});

test('T-MDL-64 骨骼在画面上的位置、移动和转动的方向，都和真的改了数值之后量到的一致：场景外、三维场景', async () => {
  const pose = { rotX: 15, rotY: -20, rotZ: 25 };
  for (const [around, extra, parent] of [[[], {}, {}], [[scene, sky], lens, { parent: 's', size: 40 }]] as [object[], Record<string, unknown>, object][]) {
    const code = (props: object) => call('animCode', [...around, model('a', { rotX: 10, rotY: 30 }, { model: ROBOT, ...parent }), { id: 'r', name: 'r', type: 'bone', parent: 'a', bone: 'root', props }], extra);
    const step = 0.5;
    const variants = [pose, ...(['x', 'y', 'z'] as const).map((k) => ({ ...pose, [k]: step })), ...(['rotX', 'rotY', 'rotZ'] as const).flatMap((k) => [{ ...pose, [k]: pose[k] + 90 }, { ...pose, [k]: pose[k] + 180 }])];
    const rigs = (await call('compRig', await Promise.all(variants.map(code)), OUT, 'a')).map((r) => new Map(r.bones.map((b) => [b.name, b])));
    const still = rigs[0]!;
    expect([...still.keys()]).toEqual(['root', 'head', 'armL', 'armR', 'legL', 'legR']);
    const px = ([x, y]: readonly number[]) => [x! * OUT.width, y! * OUT.height] as const;
    const at = (i: number, name: string) => px(rigs[i]!.get(name)!.at!);
    const root = still.get('root')!;
    // 末端用图层父级的坐标给；会碎裂的模型碎开以前也量得到，而且一样
    expect(still.get('root')!.tip).toBeUndefined();
    const whole = still.get('armR')!.tip!;
    expect(whole.every(Number.isFinite)).toBe(true);
    const [breaking] = await call('compRig', [await call('animCode', [...around, model('a', { rotX: 10, rotY: 30 }, { model: ROBOT, shatter: { at: 0.5 }, ...parent }), { id: 'r', name: 'r', type: 'bone', parent: 'a', bone: 'root', props: pose }], extra)], OUT, 'a');
    breaking!.bones.find((b) => b.name === 'armR')!.tip!.forEach((v, k) => expect(v).toBeCloseTo(whole[k]!, 3));
    root.move.forEach((m, i) => {
      const [now, was, want] = [at(i + 1, 'root'), at(0, 'root'), px(m)];
      for (const k of [0, 1] as const) expect(Math.abs(now[k] - was[k] - want[k] * step), `move ${i}`).toBeLessThan(0.05);
    });
    // 转动：子骨骼的轴心绕着它转。沿轴的那一份不动，在转动平面里的那一份 a·u + b·v 转 90 度后是 a·v − b·u
    const from = (i: number, name: string) => [0, 1].map((k) => at(i, name)[k]! - at(i, 'root')[k]!) as [number, number];
    root.turn.forEach(({ u, v }, i) => {
      const [pu, pv] = [px(u), px(v)];
      const det = pu[0] * pv[1] - pu[1] * pv[0];
      for (const name of ['head', 'armL', 'legR']) {
        const [now, quarter, half] = [from(0, name), from(4 + i * 2, name), from(5 + i * 2, name)];
        const flat = [0, 1].map((k) => (now[k]! - half[k]!) / 2) as [number, number];
        const turned = [0, 1].map((k) => quarter[k]! - (now[k]! + half[k]!) / 2) as [number, number];
        const [p, q] = [(flat[0] * pv[1] - flat[1] * pv[0]) / det, (pu[0] * flat[1] - pu[1] * flat[0]) / det];
        const off = Math.hypot(turned[0] - (p * pv[0] - q * pu[0]), turned[1] - (p * pv[1] - q * pu[1]));
        // 三维场景有透视，转到近处、远处大小不一样：模型放得很小，差别不到一个像素
        expect(off, `turn ${i} ${name}`).toBeLessThan(around.length > 0 ? 0.8 : 0.1);
      }
    });
    // 点在头上：头的轴心往上 4 个像素
    const up = still.get('head')!;
    const [hx, hy] = [up.at![0] + 4 * up.move[1][0], up.at![1] + 4 * up.move[1][1]];
    const [hit] = await call('compRig', [await code(pose)], OUT, 'a', [hx, hy]);
    expect(hit!.hit).toBe('head');
    const [miss] = await call('compRig', [await code(pose)], OUT, 'a', [0.01, 0.01]);
    expect(miss!.hit).toBeNull();
  }
});

test('T-ANIM-155 拉伸过的模型，骨骼末端的位置按三个方向的大小算；目标点放在那里，手脚不动', async () => {
  const at = [30, -40, 10] as const;
  const place = { x: at[0], y: at[1], z: at[2] };
  const size = { scaleX: 1.5, scaleZ: 0.8, stretch: 1.44 };
  const factor = [1.5 / 1.2, 1.44, 0.8 / 1.2];
  const arm = (props: object, more: object = {}) => ({ id: 'r', name: 'r', type: 'bone', parent: 'a', bone: 'armR', ...more, props });
  const group = { id: 'g', name: 'g', type: 'group', props: { scaleY: 1.3, rotZ: 20 } };
  const pose = { rotX: -40, rotZ: 30 };
  const rig = async (props: object, bone: object, around: object[] = [], parent: object = {}) => {
    const [r] = await call('compRig', [await call('animCode', [...around, model('a', props, { model: ROBOT, ...parent }), bone])], OUT, 'a');
    return new Map(r!.bones.map((b) => [b.name, b]));
  };
  const plain = (await rig(place, arm(pose))).get('armR')!.tip!;
  const want = plain.map((v, k) => at[k]! + (v - at[k]!) * factor[k]!);
  // 用的是图层父级的坐标，父级自己拉伸了也不变
  for (const [around, parent] of [[[], {}], [[group], { parent: 'g' }]] as [object[], object][]) {
    const was = await rig({ ...place, ...size }, arm(pose), around, parent);
    was.get('armR')!.tip!.forEach((v, k) => expect(v, `${k}`).toBeCloseTo(want[k]!, 2));
    const [x, y, z] = was.get('armR')!.tip!;
    const now = await rig({ ...place, ...size }, arm({ ...pose, goalX: x, goalY: y, goalZ: z }, { ik: {} }), around, parent);
    now.get('armR')!.tip!.forEach((v, k) => expect(v, `目标 ${k}`).toBeCloseTo(want[k]!, 1));
    for (const name of ['root', 'armR']) now.get(name)!.at!.forEach((v, k) => expect(Math.abs(v - was.get(name)!.at![k]!) * OUT.width, name).toBeLessThan(0.5));
  }
});
