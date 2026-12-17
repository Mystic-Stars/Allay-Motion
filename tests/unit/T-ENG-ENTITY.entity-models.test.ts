// 生物和方块实体模型（F5）：每种模型的部件枢轴、长方体尺寸和贴图位置，贴图坐标不越界，镜像，控制量，摆放，装载失败的规则。
// 期望值按公开的贴图布局另写一份（游戏 26.1.2 本机核对过），不从数据里抄。
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { describe, expect, it } from 'vitest';
import { allBoxes, modelBoxFaces, type ModelBox } from '../../packages/engine/src/box-model';
import { createEntityHandle, createEntityModel, ENTITY_IDS } from '../../packages/engine/src/entity';
import { ALL_ENTITY_MODELS } from '../../packages/engine/src/entity-models';
import type { SetupContext } from '../../packages/template-sdk/src/index';

const THREE = (await import(pathToFileURL(createRequire(new URL('../../packages/engine/package.json', import.meta.url)).resolve('three')).href)) as SetupContext['THREE'];

const def = (id: string) => ALL_ENTITY_MODELS[id]!;
/** 部件名 → [枢轴, 每个长方体的 (u, v, 起点, 尺寸, 外扩, 镜像)] */
type Expect = Record<string, [number[], [number, number, number[], number[], number?, boolean?][]]>;
function shape(id: string): Expect {
  const out: Expect = {};
  const walk = (parts: readonly { name: string; pivot: readonly number[]; boxes: readonly ModelBox[]; children?: readonly unknown[] }[]) => {
    for (const p of parts) {
      out[p.name] = [[...p.pivot], p.boxes.map((b) => [b.uv[0], b.uv[1], [...b.from], [...b.size], b.grow ?? 0, b.mirror ?? false])];
      walk((p.children ?? []) as typeof parts);
    }
  };
  walk(def(id).parts);
  return out;
}

const HUMANOID: Expect = {
  head: [[0, 0, 0], [[0, 0, [-4, -8, -4], [8, 8, 8], 0, false]]],
  hat: [[0, 0, 0], [[32, 0, [-4, -8, -4], [8, 8, 8], 0.5, false]]],
  body: [[0, 0, 0], [[16, 16, [-4, 0, -2], [8, 12, 4], 0, false]]],
  right_arm: [[-5, 2, 0], [[40, 16, [-3, -2, -2], [4, 12, 4], 0, false]]],
  left_arm: [[5, 2, 0], [[40, 16, [-1, -2, -2], [4, 12, 4], 0, true]]],
  right_leg: [[-1.9, 12, 0], [[0, 16, [-2, 0, -2], [4, 12, 4], 0, false]]],
  left_leg: [[1.9, 12, 0], [[0, 16, [-2, 0, -2], [4, 12, 4], 0, true]]],
};

/** 面积不为 0 的面（几何里真正画出来的） */
const drawn = (f: { uv: readonly (readonly number[])[] }) => new Set(f.uv.map((p) => p[0])).size > 1 && new Set(f.uv.map((p) => p[1])).size > 1;

describe('部件和长方体', () => {
  it('箱子：底 (1,0,1) 14×10×14 贴图 (0,19)；盖 枢轴 (0,9,1) 14×5×14 (0,0)；锁 (7,−2,14) 2×4×1 (0,0)', () => {
    expect(shape('minecraft:chest')).toEqual({
      bottom: [[0, 0, 0], [[0, 19, [1, 0, 1], [14, 10, 14], 0, false]]],
      lid: [[0, 9, 1], [[0, 0, [1, 0, 0], [14, 5, 14], 0, false]]],
      lock: [[0, 9, 1], [[0, 0, [7, -2, 14], [2, 4, 1], 0, false]]],
    });
  });
  it('潜影盒：壳 16×12×16 (0,0)、底座 16×8×16 (0,28)，枢轴 (0,24,0)；潜影贝多一个头 6×6×6 (0,52)', () => {
    const shell = { lid: [[0, 24, 0], [[0, 0, [-8, -16, -8], [16, 12, 16], 0, false]]], base: [[0, 24, 0], [[0, 28, [-8, -8, -8], [16, 8, 16], 0, false]]] };
    expect(shape('minecraft:shulker_box')).toEqual(shell);
    expect(shape('minecraft:shulker')).toEqual({ ...shell, head: [[0, 12, 0], [[0, 52, [-3, 0, -3], [6, 6, 6], 0, false]]] });
  });
  it('僵尸、尸壳：人形布局，左边的手脚镜像', () => {
    expect(shape('minecraft:zombie')).toEqual(HUMANOID);
    expect(shape('minecraft:husk')).toEqual(HUMANOID);
  });
  it('骷髅、凋灵骷髅：手脚是 2×12×2 的细条，腿的枢轴离中线 2', () => {
    const skeleton: Expect = {
      ...HUMANOID,
      right_arm: [[-5, 2, 0], [[40, 16, [-1, -2, -1], [2, 12, 2], 0, false]]],
      left_arm: [[5, 2, 0], [[40, 16, [-1, -2, -1], [2, 12, 2], 0, true]]],
      right_leg: [[-2, 12, 0], [[0, 16, [-1, 0, -1], [2, 12, 2], 0, false]]],
      left_leg: [[2, 12, 0], [[0, 16, [-1, 0, -1], [2, 12, 2], 0, true]]],
    };
    expect(shape('minecraft:skeleton')).toEqual(skeleton);
    expect(shape('minecraft:wither_skeleton')).toEqual(skeleton);
  });
  it('苦力怕：头和身体枢轴 (0,6,0)，四条腿 4×6×4 (0,16) 在 (±2, 18, ±4)', () => {
    const leg = (x: number, z: number): [number[], [number, number, number[], number[], number?, boolean?][]] => [[x, 18, z], [[0, 16, [-2, 0, -2], [4, 6, 4], 0, false]]];
    expect(shape('minecraft:creeper')).toEqual({
      head: [[0, 6, 0], [[0, 0, [-4, -8, -4], [8, 8, 8], 0, false]]],
      body: [[0, 6, 0], [[16, 16, [-4, 0, -2], [8, 12, 4], 0, false]]],
      right_hind_leg: leg(-2, 4),
      left_hind_leg: leg(2, 4),
      right_front_leg: leg(-2, -4),
      left_front_leg: leg(2, -4),
    });
  });
  it('蜘蛛：头 8×8×8 (32,4)、前身 6×6×6 (0,0)、后身 10×8×12 (0,12)，八条腿 16×2×2 (18,0)', () => {
    const s = shape('minecraft:spider');
    expect(s.head).toEqual([[0, 15, -3], [[32, 4, [-4, -4, -8], [8, 8, 8], 0, false]]]);
    expect(s.body0).toEqual([[0, 15, 0], [[0, 0, [-3, -3, -3], [6, 6, 6], 0, false]]]);
    expect(s.body1).toEqual([[0, 15, 9], [[0, 12, [-5, -4, -6], [10, 8, 12], 0, false]]]);
    const zs: Record<string, number> = { hind: 2, middle_hind: 1, middle_front: 0, front: -1 };
    for (const [n, z] of Object.entries(zs)) {
      expect(s[`right_${n}_leg`]).toEqual([[-4, 15, z], [[18, 0, [-15, -1, -1], [16, 2, 2], 0, false]]]);
      expect(s[`left_${n}_leg`]).toEqual([[4, 15, z], [[18, 0, [-1, -1, -1], [16, 2, 2], 0, true]]]);
    }
    // 腿张开的角度：后腿和前腿绕 z 压 45°，中间两对 0.5812；左右对称
    const rot = (n: string) => def('minecraft:spider').parts.find((p) => p.name === n)!.rotation!;
    expect(rot('right_hind_leg')).toEqual([0, Math.PI / 4, -Math.PI / 4]);
    expect(rot('left_front_leg')).toEqual([0, Math.PI / 4, Math.PI / 4]);
    expect(rot('right_middle_front_leg')[2]).toBeCloseTo(-0.58119464, 7);
  });
});

// 游戏自己的贴图坐标就落到贴图外的部件（鲑鱼右胸鳍 texOffs(−4, 0)、小热带鱼的尾巴到 u = 34），照抄，不查
const OUTSIDE_IN_GAME: Readonly<Record<string, readonly string[]>> = { 'minecraft:salmon': ['right_fin'], 'minecraft:tropical_fish': ['tail'] };

describe('贴图坐标', () => {
  it.each(ENTITY_IDS)('%s：每个面的贴图都在贴图范围内', (id) => {
    const d = def(id);
    for (const { part, box } of allBoxes(d.parts).filter((b) => !OUTSIDE_IN_GAME[id]?.includes(b.part)))
      // 厚度为 0 的面不画（末影龙翼膜的侧面贴图坐标会落到贴图外），不查
      for (const f of modelBoxFaces(box).filter(drawn))
        for (const [u, v] of f.uv) {
          expect(u, `${part} u`).toBeGreaterThanOrEqual(0);
          expect(v, `${part} v`).toBeGreaterThanOrEqual(0);
          expect(u, `${part} u`).toBeLessThanOrEqual(d.texSize[0]);
          expect(v, `${part} v`).toBeLessThanOrEqual(d.texSize[1]);
        }
  });
  it('镜像的长方体：左右两面的贴图对调、每面左右翻转，位置不变', () => {
    const b: ModelBox = { uv: [40, 16], from: [-1, -2, -2], size: [4, 12, 4] };
    const plain = modelBoxFaces(b);
    const mirrored = modelBoxFaces({ ...b, mirror: true });
    const bounds = (fs: typeof plain) => fs.flatMap((f) => f.corners).reduce((m, c) => [Math.min(m[0]!, c[0]), Math.max(m[1]!, c[0])], [Infinity, -Infinity]);
    expect(bounds(mirrored)).toEqual(bounds(plain));
    // 西面（x 小，下标 2）用的是原来东面的贴图区域 (u+d+w, v+d)，反之亦然
    const region = (f: (typeof plain)[number]) => [Math.min(...f.uv.map((p) => p[0])), Math.min(...f.uv.map((p) => p[1]))];
    const west = mirrored.find((f) => f.normal[0] === -1)!;
    const east = mirrored.find((f) => f.normal[0] === 1)!;
    expect(region(west)).toEqual([48, 20]);
    expect(region(east)).toEqual([40, 20]);
  });
  it('箱子的锁：正面 (1, 1) 2×4，在贴图左上角', () => {
    const lock = def('minecraft:chest').parts.find((p) => p.name === 'lock')!.boxes[0]!;
    const front = modelBoxFaces(lock).find((f) => f.normal[2] === -1)!;
    expect([Math.min(...front.uv.map((p) => p[0])), Math.min(...front.uv.map((p) => p[1])), Math.max(...front.uv.map((p) => p[0])), Math.max(...front.uv.map((p) => p[1]))]).toEqual([1, 1, 3, 5]);
  });
});

const tex = () => new THREE.DataTexture(new Uint8Array(4 * 64 * 64), 64, 64);
const bounds = (o: InstanceType<typeof THREE.Object3D>) => {
  o.updateMatrixWorld(true);
  const b = new THREE.Box3().setFromObject(o);
  const r = (v: InstanceType<typeof THREE.Vector3>) => v.toArray().map((x) => +x.toFixed(4)) as [number, number, number];
  return { min: r(b.min), max: r(b.max) };
};

describe('摆放', () => {
  it('僵尸：脚底在 0.001，头顶（帽子层外扩 0.5）在 2.0323，宽 ±0.5', () => {
    const m = createEntityModel(def('minecraft:zombie'), tex());
    // 僵尸平举双手：手臂往前伸出去
    const b = bounds(m.object);
    expect(b.min[1]).toBeCloseTo(0.001, 3);
    expect(b.max[1]).toBeCloseTo(1.501 + 8.5 / 16, 3);
    expect(b.max[2]).toBeGreaterThan(0.6);
  });
  it('苦力怕高 26 像素；尸壳放大 1.0625 倍；洞穴蜘蛛 0.7 倍', () => {
    expect(bounds(createEntityModel(def('minecraft:creeper'), tex()).object).max[1]).toBeCloseTo(1.501 + 2 / 16, 3);
    const z = bounds(createEntityModel(def('minecraft:zombie'), tex()).object).max[1];
    const h = bounds(createEntityModel(def('minecraft:husk'), tex()).object).max[1];
    expect(h / z).toBeCloseTo(1.0625, 3);
    const s = bounds(createEntityModel(def('minecraft:spider'), tex()).object).max[1];
    const c = bounds(createEntityModel(def('minecraft:cave_spider'), tex()).object).max[1];
    expect(c / s).toBeCloseTo(0.7, 3);
  });
  it('箱子：占方块中间 14/16，高 14/16，锁伸到南面的方块边上', () => {
    const b = bounds(createEntityModel(def('minecraft:chest'), tex()).object);
    expect(b.min).toEqual([-0.4375, 0, -0.4375]);
    expect(b.max).toEqual([0.4375, 0.875, 0.5]);
  });
  it('潜影盒正好一格：x、z 在 ±0.5，y 在 0–1', () => {
    const b = bounds(createEntityModel(def('minecraft:shulker_box'), tex()).object);
    expect(b.min).toEqual([-0.5, 0, -0.5]);
    expect(b.max).toEqual([0.5, 1, 0.5]);
  });
});

describe('控制量', () => {
  it('箱子 lid = 1：盖子和锁绕后边转 −90°；lid = 0.5 时按 1 − (1 − x)³ 缓动', () => {
    const m = createEntityModel(def('minecraft:chest'), tex());
    m.setPose({ controls: { lid: 1 } });
    expect(m.parts.get('lid')!.rotation.x).toBeCloseTo(-Math.PI / 2, 6);
    expect(m.parts.get('lock')!.rotation.x).toBeCloseTo(-Math.PI / 2, 6);
    m.setPose({ controls: { lid: 0.5 } });
    expect(m.parts.get('lid')!.rotation.x).toBeCloseTo(-(1 - 0.125) * (Math.PI / 2), 6);
    // 不认识的控制量不理会，姿势回到初始
    m.setPose({ controls: { nope: 3 } });
    expect(m.parts.get('lid')!.rotation.x).toBe(0);
  });
  it('潜影盒 open = 1：壳升高 8 像素、转 270°', () => {
    const m = createEntityModel(def('minecraft:shulker_box'), tex());
    m.setPose({ controls: { open: 1 } });
    expect(m.parts.get('lid')!.position.y).toBeCloseTo(16, 6);
    expect(m.parts.get('lid')!.rotation.y).toBeCloseTo((270 * Math.PI) / 180, 6);
  });
  it('潜影贝 peek：0 时壳在 24，1 时在 8；0.3 以下不转', () => {
    const m = createEntityModel(def('minecraft:shulker'), tex());
    m.setPose({ controls: { peek: 0 } });
    expect(m.parts.get('lid')!.position.y).toBeCloseTo(24, 6);
    m.setPose({ controls: { peek: 1 } });
    expect(m.parts.get('lid')!.position.y).toBeCloseTo(8, 6);
    m.setPose({ controls: { peek: 0.2 } });
    expect(m.parts.get('lid')!.rotation.y).toBe(0);
  });
  it('走路：苦力怕对角的腿同相、相邻的反相；摆幅 1.4 × walkAmount', () => {
    const m = createEntityModel(def('minecraft:creeper'), tex());
    m.setPose({ controls: { walk: 0, walkAmount: 1 } });
    expect(m.parts.get('right_hind_leg')!.rotation.x).toBeCloseTo(1.4, 6);
    expect(m.parts.get('left_front_leg')!.rotation.x).toBeCloseTo(1.4, 6);
    expect(m.parts.get('left_hind_leg')!.rotation.x).toBeCloseTo(-1.4, 6);
  });
  it('部件转动、身体朝向、受伤', () => {
    const m = createEntityModel(def('minecraft:zombie'), tex());
    m.setPose({ yaw: 90, parts: { head: { y: 30 } }, controls: { headYaw: 10 } });
    expect(m.object.rotation.y).toBeCloseTo(-Math.PI / 2, 6);
    expect(m.parts.get('head')!.rotation.y).toBeCloseTo((40 * Math.PI) / 180, 6);
    // 僵尸平举双手：−π/2.25（追击时 −π/1.5），不随走路摆
    expect(m.parts.get('right_arm')!.rotation.x).toBeCloseTo(-Math.PI / 2.25, 6);
    m.setPose({ controls: { aggressive: 1, walk: 3, walkAmount: 1 } });
    expect(m.parts.get('right_arm')!.rotation.x).toBeCloseTo(-Math.PI / 1.5, 6);
    expect(m.parts.get('left_arm')!.rotation.y).toBeCloseTo(0.1, 6);
  });
});

describe('人形待机时手臂的摆动（AnimationUtils.bobModelPart）', () => {
  const bz = (age: number) => Math.cos(age * 0.09) * 0.05 + 0.05;
  const bx = (age: number) => Math.sin(age * 0.067) * 0.05;
  it('用到它的人形都有 age 控制量', () => {
    for (const id of ['zombie', 'husk', 'drowned', 'zombie_villager', 'skeleton', 'stray', 'wither_skeleton', 'bogged', 'enderman', 'piglin', 'zombified_piglin', 'piglin_brute'])
      expect(Object.keys(def('minecraft:' + id).controls ?? {}), id).toContain('age');
  });
  it('骷髅：走路摆之外右臂 zRot +(cos(age·0.09)·0.05 + 0.05)、xRot +sin(age·0.067)·0.05，左臂取反', () => {
    const m = createEntityModel(def('minecraft:skeleton'), tex());
    m.setPose({ controls: { age: 0 } });
    expect(m.parts.get('right_arm')!.rotation.z).toBeCloseTo(0.1, 6);
    expect(m.parts.get('left_arm')!.rotation.z).toBeCloseTo(-0.1, 6);
    m.setPose({ controls: { age: 10, walk: 1, walkAmount: 0.5 } });
    expect(m.parts.get('right_arm')!.rotation.x).toBeCloseTo(Math.cos(0.6662 + Math.PI) * 0.5 + bx(10), 6);
    expect(m.parts.get('left_arm')!.rotation.x).toBeCloseTo(Math.cos(0.6662) * 0.5 - bx(10), 6);
    expect(m.parts.get('right_arm')!.rotation.z).toBeCloseTo(bz(10), 6);
  });
  it('僵尸：平举之后再摆', () => {
    const m = createEntityModel(def('minecraft:zombie'), tex());
    m.setPose({ controls: { age: 30 } });
    expect(m.parts.get('right_arm')!.rotation.x).toBeCloseTo(-Math.PI / 2.25 + bx(30), 6);
    expect(m.parts.get('left_arm')!.rotation.z).toBeCloseTo(-bz(30), 6);
  });
  it('末影人：xRot 连摆动一起减半、限在 ±0.4，zRot 不缩', () => {
    const m = createEntityModel(def('minecraft:enderman'), tex());
    m.setPose({ controls: { age: 20 } });
    expect(m.parts.get('right_arm')!.rotation.x).toBeCloseTo(bx(20) * 0.5, 6);
    expect(m.parts.get('right_arm')!.rotation.z).toBeCloseTo(bz(20), 6);
    m.setPose({ controls: { age: 20, walk: 0, walkAmount: 1 } });
    expect(m.parts.get('left_arm')!.rotation.x).toBeCloseTo(0.4, 6);
  });
});

describe('装载', () => {
  const resources = (ok: boolean) => ({ texture: async () => (ok ? tex() : null) });
  it('不认识的实体、变种：装载失败；可选的返回 null', async () => {
    await expect(createEntityHandle(resources(true), 'minecraft:nope', undefined, () => undefined)).rejects.toThrow(/unknown entity/);
    await expect(createEntityHandle(resources(true), 'minecraft:chest', { variant: 'gold' }, () => undefined)).rejects.toThrow(/unknown variant/);
    expect(await createEntityHandle(resources(true), 'minecraft:nope', { optional: true }, () => undefined)).toBeNull();
  });
  it('贴图取不到（可选）：null；默认变种是第一个；列出部件和控制量', async () => {
    expect(await createEntityHandle(resources(false), 'minecraft:chest', { optional: true }, () => undefined)).toBeNull();
    const h = (await createEntityHandle(resources(true), 'minecraft:shulker_box', { variant: 'red' }, () => undefined))!;
    expect(h.variant).toBe('red');
    expect(h.parts).toEqual(['lid', 'base']);
    expect(h.controls).toEqual(['open']);
    expect((await createEntityHandle(resources(true), 'minecraft:chest', undefined, () => undefined))!.variant).toBe('normal');
  });
});
