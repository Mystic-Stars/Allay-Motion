// 生物模型第三批（F5）：恶魂、岩浆怪、女巫、掠夺者、铁傀儡、狼、猫、马、鱿鱼（和发光鱿鱼）。
// 期望值按公开的贴图布局另写（游戏 26.1.2 本机核对），不从数据里抄。
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { describe, expect, it } from 'vitest';
import type { ModelBox, ModelPart } from '../../packages/engine/src/box-model';
import { createEntityHandle, createEntityModel, layerTexture } from '../../packages/engine/src/entity';
import { ALL_ENTITY_MODELS } from '../../packages/engine/src/entity-models';
import type { SetupContext } from '../../packages/template-sdk/src/index';

const THREE = (await import(pathToFileURL(createRequire(new URL('../../packages/engine/package.json', import.meta.url)).resolve('three')).href)) as SetupContext['THREE'];
const def = (id: string) => ALL_ENTITY_MODELS[id]!;
const flat = (b: ModelBox) => [b.uv[0], b.uv[1], [...b.from], [...b.size], b.grow ?? 0, b.mirror ?? false];
function part(id: string, name: string): ModelPart {
  let found: ModelPart | undefined;
  const walk = (p: ModelPart) => {
    if (p.name === name) found = p;
    for (const c of p.children ?? []) walk(c);
  };
  for (const p of def(id).parts) walk(p);
  if (!found) throw new Error(`${id} has no ${name}`);
  return found;
}
const shape = (id: string, name: string) => {
  const p = part(id, name);
  return [[...p.pivot], p.boxes.map(flat)];
};
const tex = (w = 64, h = 64) => new THREE.DataTexture(new Uint8Array(4 * w * h), w, h);
const bounds = (o: InstanceType<typeof THREE.Object3D>) => {
  o.updateMatrixWorld(true);
  const b = new THREE.Box3().setFromObject(o);
  const r = (v: InstanceType<typeof THREE.Vector3>) => v.toArray().map((x) => +x.toFixed(4)) as [number, number, number];
  return { min: r(b.min), max: r(b.max) };
};

describe('第三批的部件', () => {
  it('恶魂：身体 16³ (0,0) 枢轴 (0,17.6,0)；9 根触手 2 宽、长 8–14，3 × 3 排开；放大 4.5 倍', () => {
    expect(shape('minecraft:ghast', 'body')).toEqual([[0, 17.6, 0], [[0, 0, [-8, -8, -8], [16, 16, 16], 0, false]]]);
    const lens = Array.from({ length: 9 }, (_, i) => part('minecraft:ghast', `tentacle${i}`).boxes[0]!.size[1]);
    expect(lens).toEqual([8, 13, 9, 11, 11, 10, 12, 9, 12]);
    expect(part('minecraft:ghast', 'tentacle0').pivot).toEqual([-3.75, 24.6, -5]);
    expect(part('minecraft:ghast', 'tentacle8').pivot).toEqual([6.25, 24.6, 5]);
    expect(def('minecraft:ghast').space).toEqual({ kind: 'entity', scale: 4.5 });
    expect(Object.values(def('minecraft:ghast').variants)).toEqual(['minecraft:entity/ghast/ghast', 'minecraft:entity/ghast/ghast_shooting']);
  });
  it('岩浆怪：8 片 8×1×8，贴图 (0,0)、(0,9)…(0,27)、(32,0)…(32,27)；核 4³ (24,40)', () => {
    const uvs = Array.from({ length: 8 }, (_, i) => [...part('minecraft:magma_cube', `cube${i}`).boxes[0]!.uv]);
    expect(uvs).toEqual([[0, 0], [0, 9], [0, 18], [0, 27], [32, 0], [32, 9], [32, 18], [32, 27]]);
    expect(shape('minecraft:magma_cube', 'cube7')).toEqual([[0, 0, 0], [[32, 27, [-4, 23, -4], [8, 1, 8], 0, false]]]);
    expect(shape('minecraft:magma_cube', 'inside_cube')).toEqual([[0, 0, 0], [[24, 40, [-2, 18, -2], [4, 4, 4], 0, false]]]);
    expect(def('minecraft:magma_cube').variantScale).toEqual({ small: 1, medium: 2, big: 4 });
  });
  it('女巫：64 × 128；头 8×10×8，四节帽子 (0,64)(0,76)(0,87)(0,95)，鼻子上的痣；身子和村民一样', () => {
    expect(def('minecraft:witch').texSize).toEqual([64, 128]);
    expect(shape('minecraft:witch', 'hat')).toEqual([[-5, -10.03125, -5], [[0, 64, [0, 0, 0], [10, 2, 10], 0, false]]]);
    expect(shape('minecraft:witch', 'hat2')).toEqual([[1.75, -4, 2], [[0, 76, [0, 0, 0], [7, 4, 7], 0, false]]]);
    expect(shape('minecraft:witch', 'hat3')).toEqual([[1.75, -4, 2], [[0, 87, [0, 0, 0], [4, 4, 4], 0, false]]]);
    expect(shape('minecraft:witch', 'hat4')).toEqual([[1.75, -2, 2], [[0, 95, [0, 0, 0], [1, 2, 1], 0.25, false]]]);
    expect(part('minecraft:witch', 'hat4').rotation![0]).toBeCloseTo(-Math.PI / 15, 6);
    expect(shape('minecraft:witch', 'mole')).toEqual([[0, -2, 0], [[0, 0, [0, 3, -6.75], [1, 1, 1], -0.25, false]]]);
    expect(shape('minecraft:witch', 'jacket')).toEqual([[0, 0, 0], [[0, 38, [-4, 0, -3], [8, 20, 6], 0.5, false]]]);
    expect(def('minecraft:witch').space).toEqual({ kind: 'entity', scale: 0.9375 });
  });
  it('掠夺者：头 8×10×8 带鼻子；身体加外套 (0,38) 外扩 0.5；交叉的手臂和分开的手臂 (40,46) 都有', () => {
    expect(shape('minecraft:pillager', 'body')).toEqual([[0, 0, 0], [[16, 20, [-4, 0, -3], [8, 12, 6], 0, false], [0, 38, [-4, 0, -3], [8, 20, 6], 0.5, false]]]);
    expect(shape('minecraft:pillager', 'left_shoulder')).toEqual([[0, 0, 0], [[44, 22, [4, -2, -2], [4, 8, 4], 0, true]]]);
    expect(shape('minecraft:pillager', 'right_arm')).toEqual([[-5, 2, 0], [[40, 46, [-3, -2, -2], [4, 12, 4], 0, false]]]);
    expect(shape('minecraft:pillager', 'left_arm')).toEqual([[5, 2, 0], [[40, 46, [-1, -2, -2], [4, 12, 4], 0, true]]]);
    expect(() => part('minecraft:pillager', 'hat')).toThrow();
  });
  it('铁傀儡：128 × 128；头带鼻子；身体 18×12×11 加腰 9×5×6；手臂 4×30×6；腿 6×16×5，左腿 (60,0) 镜像', () => {
    expect(shape('minecraft:iron_golem', 'head')).toEqual([[0, -7, -2], [[0, 0, [-4, -12, -5.5], [8, 10, 8], 0, false], [24, 0, [-1, -5, -7.5], [2, 4, 2], 0, false]]]);
    expect(shape('minecraft:iron_golem', 'body')).toEqual([[0, -7, 0], [[0, 40, [-9, -2, -6], [18, 12, 11], 0, false], [0, 70, [-4.5, 10, -3], [9, 5, 6], 0.5, false]]]);
    expect(shape('minecraft:iron_golem', 'left_arm')).toEqual([[0, -7, 0], [[60, 58, [9, -2.5, -3], [4, 30, 6], 0, false]]]);
    expect(shape('minecraft:iron_golem', 'left_leg')).toEqual([[5, 11, 0], [[60, 0, [-3.5, -3, -3], [6, 16, 5], 0, true]]]);
    const cracks = def('minecraft:iron_golem').layers![0]!;
    expect(layerTexture(cracks, 'intact')).toBeNull();
    expect(layerTexture(cracks, 'high')).toBe('minecraft:entity/iron_golem/iron_golem_crackiness_high');
  });
  it('狼：头 6×6×4 加两耳和嘴；身体 6×9×6、上身 8×6×7 横躺；右侧的腿镜像；27 张贴图', () => {
    expect(shape('minecraft:wolf', 'real_head')).toEqual([
      [0, 0, 0],
      [
        [0, 0, [-2, -3, -2], [6, 6, 4], 0, false],
        [16, 14, [-2, -5, 0], [2, 2, 1], 0, false],
        [16, 14, [2, -5, 0], [2, 2, 1], 0, false],
        [0, 10, [-0.5, -0.001, -5], [3, 3, 4], 0, false],
      ],
    ]);
    expect(part('minecraft:wolf', 'head').pivot).toEqual([-1, 13.5, -7]);
    expect(shape('minecraft:wolf', 'upper_body')).toEqual([[-1, 14, -3], [[21, 0, [-3, -3, -3], [8, 6, 7], 0, false]]]);
    expect(shape('minecraft:wolf', 'right_hind_leg')).toEqual([[-2.5, 16, 7], [[0, 18, [0, 0, -1], [2, 8, 2], 0, true]]]);
    expect(shape('minecraft:wolf', 'left_front_leg')).toEqual([[0.5, 16, -4], [[0, 18, [0, 0, -1], [2, 8, 2], 0, false]]]);
    expect(part('minecraft:wolf', 'tail').rotation).toEqual([Math.PI / 5, 0, 0]);
    const v = def('minecraft:wolf').variants;
    expect(Object.keys(v)).toHaveLength(27);
    expect(v.pale).toBe('minecraft:entity/wolf/wolf');
    expect(v.woods_angry).toBe('minecraft:entity/wolf/wolf_woods_angry');
  });
  it('猫：头 5×4×5 加鼻子 (0,24) 和两耳；身体 4×16×6 (20,0)；两节尾巴；缩小到 0.8', () => {
    expect(shape('minecraft:cat', 'head')).toEqual([
      [0, 15, -9],
      [
        [0, 0, [-2.5, -2, -3], [5, 4, 5], 0, false],
        [0, 24, [-1.5, -0.001, -4], [3, 2, 2], 0, false],
        [0, 10, [-2, -3, 0], [1, 1, 2], 0, false],
        [6, 10, [1, -3, 0], [1, 1, 2], 0, false],
      ],
    ]);
    expect(shape('minecraft:cat', 'tail2')).toEqual([[0, 20, 14], [[4, 15, [-0.5, 0, 0], [1, 8, 1], -0.02, false]]]);
    expect(shape('minecraft:cat', 'right_front_leg')).toEqual([[-1.2, 14.1, -5], [[40, 0, [-1, 0, 0], [2, 10, 2], 0, false]]]);
    expect(def('minecraft:cat').space).toEqual({ kind: 'entity', scale: 0.8 });
    expect(def('minecraft:cat').variants.all_black).toBe('minecraft:entity/cat/cat_all_black');
  });
  it('马：身体 10×10×22 (0,32) 外扩 0.05 带尾巴；脖子、头、鬃毛、嘴、两耳；腿 4×11×4 (48,21)，左腿镜像；放大 1.1', () => {
    expect(shape('minecraft:horse', 'body')).toEqual([[0, 11, 5], [[0, 32, [-5, -8, -17], [10, 10, 22], 0.05, false]]]);
    expect(shape('minecraft:horse', 'tail')).toEqual([[0, -5, 2], [[42, 36, [-1.5, 0, 0], [3, 14, 4], 0, false]]]);
    expect(shape('minecraft:horse', 'head_parts')).toEqual([[0, 4, -12], [[0, 35, [-2.05, -6, -2], [4, 12, 7], 0, false]]]);
    expect(shape('minecraft:horse', 'mane')).toEqual([[0, 0, 0], [[56, 36, [-1, -11, 5.01], [2, 16, 2], 0, false]]]);
    expect(shape('minecraft:horse', 'left_ear')).toEqual([[0, 0, 0], [[19, 16, [0.55, -13, 4], [2, 3, 1], -0.001, false]]]);
    expect(shape('minecraft:horse', 'left_front_leg')).toEqual([[4, 14, -10], [[48, 21, [-3, -1.01, -1.9], [4, 11, 4], 0, true]]]);
    expect(shape('minecraft:horse', 'right_hind_leg')).toEqual([[-4, 14, 7], [[48, 21, [-1, -1.01, -1], [4, 11, 4], 0, false]]]);
    expect(def('minecraft:horse').space).toEqual({ kind: 'entity', scale: 1.1 });
  });
  it('鱿鱼：身体 12×16×12 外扩 0.02；8 根触手 2×18×2 (48,0) 绕半径 5 一圈；发光鱿鱼同一套', () => {
    expect(shape('minecraft:squid', 'body')).toEqual([[0, 8, 0], [[0, 0, [-6, -8, -6], [12, 16, 12], 0.02, false]]]);
    const t2 = part('minecraft:squid', 'tentacle2');
    expect(t2.pivot[0]).toBeCloseTo(0, 6);
    expect(t2.pivot[2]).toBeCloseTo(5, 6);
    expect(t2.rotation![1]).toBeCloseTo(0, 6);
    expect(t2.boxes.map(flat)).toEqual([[48, 0, [-1, 0, -1], [2, 18, 2], 0, false]]);
    expect(def('minecraft:glow_squid').variants.default).toBe('minecraft:entity/squid/glow_squid');
  });
});

describe('第三批的放法和控制量', () => {
  it('铁傀儡站在原点：脚底 y = 0，头顶 2.6875 格，手臂伸到 x ±0.8125', () => {
    const b = bounds(createEntityModel(def('minecraft:iron_golem'), tex(128, 128)).object);
    expect(b.min[1]).toBeCloseTo(0, 2);
    expect(b.max[1]).toBeCloseTo(2.6875, 2);
    expect(b.max[0]).toBeCloseTo(0.8125, 3);
  });
  it('恶魂放大 4.5 倍：身体顶 4.05 格；鱿鱼整体落 0.7 格：身体顶 0.8 格', () => {
    expect(bounds(createEntityModel(def('minecraft:ghast'), tex(64, 32)).object).max[1]).toBeCloseTo(4.05, 1);
    expect(bounds(createEntityModel(def('minecraft:squid'), tex(64, 32)).object).max[1]).toBeCloseTo(0.8, 2);
  });
  it('掠夺者：默认端弩（右臂举平）；armPose 2 只显示交叉的手臂', async () => {
    const h = (await createEntityHandle({ texture: async () => tex() }, 'minecraft:pillager', undefined, () => undefined))!;
    const parts = new Map<string, InstanceType<typeof THREE.Object3D>>();
    h.object.traverse((o) => parts.set(o.name, o));
    expect(parts.get('right_arm')!.rotation.x).toBeCloseTo(-Math.PI / 2 + 0.1, 5);
    expect(parts.get('arms')!.visible).toBe(false);
    h.setPose({ controls: { armPose: 2 } });
    expect(parts.get('arms')!.visible).toBe(true);
    expect(parts.get('right_arm')!.visible).toBe(false);
  });
  it('岩浆怪 squish：第 0 片往上挪 4·1.7 像素，第 7 片往下 3·1.7；恶魂触手按 age 摆', () => {
    const m = createEntityModel(def('minecraft:magma_cube'), tex());
    m.setPose({ controls: { squish: 1 } });
    expect(m.parts.get('cube0')!.position.y).toBeCloseTo(-6.8, 5);
    expect(m.parts.get('cube7')!.position.y).toBeCloseTo(5.1, 5);
    const g = createEntityModel(def('minecraft:ghast'), tex(64, 32));
    expect(g.parts.get('tentacle0')!.rotation.x).toBeCloseTo(0.4, 5);
    g.setPose({ controls: { age: 10 } });
    expect(g.parts.get('tentacle0')!.rotation.x).toBeCloseTo(0.2 * Math.sin(3) + 0.4, 5);
  });
  it('马：脖子默认低头 π/6，左右转限 ±20°；走路时尾巴抬起', () => {
    const m = createEntityModel(def('minecraft:horse'), tex());
    expect(m.parts.get('head_parts')!.rotation.x).toBeCloseTo(Math.PI / 6, 6);
    m.setPose({ controls: { headYaw: 60, walkAmount: 1 } });
    expect(m.parts.get('head_parts')!.rotation.y).toBeCloseTo((20 * Math.PI) / 180, 6);
    expect(m.parts.get('tail')!.rotation.x).toBeCloseTo(Math.PI / 6 + 0.75, 6);
  });
});
