// 生物和方块实体模型第二批（F5）：大箱子、猪、牛、羊（羊毛）、鸡、村民、末影人（眼睛）、史莱姆、烈焰人，蜘蛛的眼睛。
// 期望值按公开的贴图布局另写（游戏 26.1.2 本机核对），不从数据里抄。
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { describe, expect, it } from 'vitest';
import { modelBoxFaces, type ModelBox, type ModelPart } from '../../packages/engine/src/box-model';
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

/** 面积不为 0 的面（几何里真正画出来的） */
const drawn = (f: { uv: readonly (readonly number[])[] }) => new Set(f.uv.map((p) => p[0])).size > 1 && new Set(f.uv.map((p) => p[1])).size > 1;

describe('第二批的部件', () => {
  it('猪：头 (0,12,−6) 带鼻子 4×3×1 (16,16)；身体横躺 10×16×8 (28,8)；腿 4×6×4，左腿镜像', () => {
    expect(shape('minecraft:pig', 'head')).toEqual([[0, 12, -6], [[0, 0, [-4, -4, -8], [8, 8, 8], 0, false], [16, 16, [-2, 0, -9], [4, 3, 1], 0, false]]]);
    expect(shape('minecraft:pig', 'body')).toEqual([[0, 11, 2], [[28, 8, [-5, -10, -7], [10, 16, 8], 0, false]]]);
    expect(part('minecraft:pig', 'body').rotation).toEqual([Math.PI / 2, 0, 0]);
    expect(shape('minecraft:pig', 'left_front_leg')).toEqual([[3, 18, -5], [[0, 16, [-2, 0, -2], [4, 6, 4], 0, true]]]);
    expect(shape('minecraft:pig', 'right_hind_leg')).toEqual([[-3, 18, 7], [[0, 16, [-2, 0, -2], [4, 6, 4], 0, false]]]);
  });
  it('牛：头 8×8×6 加鼻子和两只角；身体 12×18×10 (18,4) 加乳房 4×6×1 (52,0)；腿 12 长，枢轴 (±4, 12)', () => {
    expect(shape('minecraft:cow', 'head')).toEqual([
      [0, 4, -8],
      [
        [0, 0, [-4, -4, -6], [8, 8, 6], 0, false],
        [1, 33, [-3, 1, -7], [6, 3, 1], 0, false],
        [22, 0, [-5, -5, -5], [1, 3, 1], 0, false],
        [22, 0, [4, -5, -5], [1, 3, 1], 0, false],
      ],
    ]);
    expect(shape('minecraft:cow', 'body')).toEqual([[0, 5, 2], [[18, 4, [-6, -10, -7], [12, 18, 10], 0, false], [52, 0, [-2, 2, -8], [4, 6, 1], 0, false]]]);
    expect(shape('minecraft:cow', 'left_hind_leg')).toEqual([[4, 12, 7], [[0, 16, [-2, 0, -2], [4, 12, 4], 0, true]]]);
  });
  it('羊：头 6×6×8；身体 8×16×6；右腿镜像；羊毛外扩 头 0.6、身体 1.75、腿 0.5（6 长），默认颜色 #F9FFFE', () => {
    expect(shape('minecraft:sheep', 'head')).toEqual([[0, 6, -8], [[0, 0, [-3, -4, -6], [6, 6, 8], 0, false]]]);
    expect(shape('minecraft:sheep', 'right_front_leg')).toEqual([[-3, 12, -5], [[0, 16, [-2, 0, -2], [4, 12, 4], 0, true]]]);
    const wool = def('minecraft:sheep').layers![0]!;
    expect(wool.tint).toBe('#F9FFFE');
    expect(wool.boxes.head!.map(flat)).toEqual([[0, 0, [-3, -4, -4], [6, 6, 6], 0.6, false]]);
    expect(wool.boxes.body!.map(flat)).toEqual([[28, 8, [-4, -10, -7], [8, 16, 6], 1.75, false]]);
    expect(wool.boxes.left_hind_leg!.map(flat)).toEqual([[0, 16, [-2, 0, -2], [4, 6, 4], 0.5, false]]);
  });
  it('鸡：头 4×6×3 带喙和肉垂；身体横躺 6×8×6 (0,9)；腿 3×5×3 (26,0)；翅膀 1×4×6 (24,13)', () => {
    expect(shape('minecraft:chicken', 'beak')).toEqual([[0, 0, 0], [[14, 0, [-2, -4, -4], [4, 2, 2], 0, false]]]);
    expect(shape('minecraft:chicken', 'red_thing')).toEqual([[0, 0, 0], [[14, 4, [-1, -2, -3], [2, 2, 2], 0, false]]]);
    expect(shape('minecraft:chicken', 'right_leg')).toEqual([[-2, 19, 1], [[26, 0, [-1, 0, -3], [3, 5, 3], 0, false]]]);
    expect(shape('minecraft:chicken', 'left_wing')).toEqual([[4, 13, 0], [[24, 13, [-1, 0, -3], [1, 4, 6], 0, false]]]);
  });
  it('村民：头 8×10×8，帽子外扩 0.51 带帽檐 16×16×1 (30,47)，鼻子 2×4×2；交叉的手臂一个部件三段，转 −0.75；外衣 8×20×6 外扩 0.5', () => {
    expect(shape('minecraft:villager', 'head')).toEqual([[0, 0, 0], [[0, 0, [-4, -10, -4], [8, 10, 8], 0, false]]]);
    expect(shape('minecraft:villager', 'hat')).toEqual([[0, 0, 0], [[32, 0, [-4, -10, -4], [8, 10, 8], 0.51, false]]]);
    expect(shape('minecraft:villager', 'hat_rim')).toEqual([[0, 0, 0], [[30, 47, [-8, -8, -6], [16, 16, 1], 0, false]]]);
    expect(shape('minecraft:villager', 'arms')).toEqual([
      [0, 3, -1],
      [
        [44, 22, [-8, -2, -2], [4, 8, 4], 0, false],
        [44, 22, [4, -2, -2], [4, 8, 4], 0, true],
        [40, 38, [-4, 2, -2], [8, 4, 4], 0, false],
      ],
    ]);
    expect(part('minecraft:villager', 'arms').rotation).toEqual([-0.75, 0, 0]);
    expect(shape('minecraft:villager', 'jacket')).toEqual([[0, 0, 0], [[0, 38, [-4, 0, -3], [8, 20, 6], 0.5, false]]]);
    // 生物群系的衣服层按变种取贴图
    expect(layerTexture(def('minecraft:villager').layers![0]!, 'desert')).toBe('minecraft:entity/villager/type/desert');
  });
  it('末影人：头 (0,−13,0)，内层 (0,16) 外扩 −0.5；手脚 2×30×2 (56,0)；眼睛是加法混合的一层', () => {
    expect(shape('minecraft:enderman', 'head')).toEqual([[0, -13, 0], [[0, 0, [-4, -8, -4], [8, 8, 8], 0, false]]]);
    expect(shape('minecraft:enderman', 'hat')).toEqual([[0, 0, 0], [[0, 16, [-4, -8, -4], [8, 8, 8], -0.5, false]]]);
    expect(shape('minecraft:enderman', 'right_leg')).toEqual([[-2, -5, 0], [[56, 0, [-1, 0, -1], [2, 30, 2], 0, false]]]);
    expect(def('minecraft:enderman').layers![0]!.kind).toBe('eyes');
  });
  it('史莱姆：里面 6×6×6 (0,16)、两只眼 2×2×2、嘴 1×1×1；外壳 8×8×8 (0,0) 半透明；大小 1、2、4 倍（再乘 0.999）', () => {
    expect(shape('minecraft:slime', 'cube')).toEqual([[0, 0, 0], [[0, 16, [-3, 17, -3], [6, 6, 6], 0, false]]]);
    expect(shape('minecraft:slime', 'right_eye')).toEqual([[0, 0, 0], [[32, 0, [-3.25, 18, -3.5], [2, 2, 2], 0, false]]]);
    expect(shape('minecraft:slime', 'mouth')).toEqual([[0, 0, 0], [[32, 8, [0, 21, -3.5], [1, 1, 1], 0, false]]]);
    const shell = def('minecraft:slime').layers![0]!;
    expect(shell.kind).toBe('translucent');
    expect(shell.boxes.cube!.map(flat)).toEqual([[0, 0, [-4, 16, -4], [8, 8, 8], 0, false]]);
    expect(def('minecraft:slime').variantScale).toEqual({ small: 0.999, medium: 1.998, big: 3.996 });
  });
  it('烈焰人：头 8×8×8，12 根棒 2×8×2 (0,16)，三圈半径 9、7、5', () => {
    const d = def('minecraft:blaze');
    const rods = d.parts.filter((p) => p.name.startsWith('part'));
    expect(rods).toHaveLength(12);
    for (const r of rods) expect(r.boxes.map(flat)).toEqual([[0, 16, [0, 0, 0], [2, 8, 2], 0, false]]);
    const radius = (i: number) => Math.hypot(rods[i]!.pivot[0], rods[i]!.pivot[2]);
    expect([radius(0), radius(5), radius(10)].map((r) => +r.toFixed(4))).toEqual([9, 7, 5]);
    // 第一根在 (9, −2 + cos 0, 0)
    expect(rods[0]!.pivot.map((v) => +v.toFixed(4))).toEqual([9, -1, 0]);
  });
  it('大箱子：右半 15 宽 (1…16)、左半挪一格 (16…31)，锁各 1 宽拼在中间；两半用 _right、_left 贴图', () => {
    const d = def('minecraft:double_chest');
    expect(shape('minecraft:double_chest', 'bottom')).toEqual([[0, 0, 0], [[0, 19, [1, 0, 1], [15, 10, 14], 0, false]]]);
    expect(shape('minecraft:double_chest', 'lock')).toEqual([[0, 9, 1], [[0, 0, [15, -2, 14], [1, 4, 1], 0, false]]]);
    expect(d.layers![0]!.boxes.lock!.map(flat)).toEqual([[0, 0, [16, -2, 14], [1, 4, 1], 0, false]]);
    expect(d.variants.trapped).toBe('minecraft:entity/chest/trapped_right');
    expect(layerTexture(d.layers![0]!, 'trapped')).toBe('minecraft:entity/chest/trapped_left');
  });
  it('蜘蛛的眼睛：头同形、加法混合', () => {
    const eyes = def('minecraft:spider').layers![0]!;
    expect(eyes.kind).toBe('eyes');
    expect(eyes.boxes.head!.map(flat)).toEqual([[32, 4, [-4, -4, -8], [8, 8, 8], 0, false]]);
    expect(def('minecraft:cave_spider').layers).toBe(def('minecraft:spider').layers);
  });
});

// 游戏自己的贴图坐标就落到贴图外的部件（小热带鱼花纹层的尾巴到 u = 34），照抄，不查
const LAYER_OUTSIDE_IN_GAME: Readonly<Record<string, readonly string[]>> = { 'minecraft:tropical_fish': ['tail'] };

describe('各层', () => {
  it.each(Object.keys(ALL_ENTITY_MODELS).filter((id) => def(id).layers))('%s：层的贴图坐标在贴图范围内', (id) => {
    for (const layer of def(id).layers!)
      for (const [, boxes] of Object.entries(layer.boxes).filter(([p]) => !LAYER_OUTSIDE_IN_GAME[id]?.includes(p)))
        for (const b of boxes)
          for (const f of modelBoxFaces(b).filter(drawn))
            for (const [u, v] of f.uv) {
              expect(u).toBeGreaterThanOrEqual(0);
              expect(v).toBeGreaterThanOrEqual(0);
              expect(u).toBeLessThanOrEqual(layer.texSize[0]);
              expect(v).toBeLessThanOrEqual(layer.texSize[1]);
            }
  });
  const tex = (w = 64, h = 64) => new THREE.DataTexture(new Uint8Array(4 * w * h), w, h);
  const bounds = (o: InstanceType<typeof THREE.Object3D>) => {
    o.updateMatrixWorld(true);
    const b = new THREE.Box3().setFromObject(o);
    const r = (v: InstanceType<typeof THREE.Vector3>) => v.toArray().map((x) => +x.toFixed(4)) as [number, number, number];
  return { min: r(b.min), max: r(b.max) };
  };
  it('大箱子两格宽，以原点为中心：x 在 ±15/16，锁伸到南边', async () => {
    const h = (await createEntityHandle({ texture: async () => tex() }, 'minecraft:double_chest', undefined, () => undefined))!;
    expect(bounds(h.object)).toEqual({ min: [-0.9375, 0, -0.4375], max: [0.9375, 0.875, 0.5] });
  });
  it('羊毛染色：color 换掉默认颜色；层的贴图取不到时只画本体并记警告', async () => {
    const asked: string[] = [];
    const warnings: string[] = [];
    const h = (await createEntityHandle({ texture: async (id) => (asked.push(id), id.endsWith('wool') ? null : tex(64, 32)) }, 'minecraft:sheep', { color: '#ff0000' }, (m) => warnings.push(m)))!;
    expect(asked).toEqual(['minecraft:entity/sheep/sheep', 'minecraft:entity/sheep/sheep_wool']);
    expect(warnings.some((w) => w.includes('sheep_wool'))).toBe(true);
    let meshes = 0;
    h.object.traverse((o) => (meshes += o instanceof THREE.Mesh ? 1 : 0));
    expect(meshes).toBe(6);
    const m = createEntityModel(def('minecraft:sheep'), tex(64, 32), { color: '#ff0000', layers: [{ layer: def('minecraft:sheep').layers![0]!, texture: tex(64, 32) }] });
    const tints: number[][] = [];
    m.object.traverse((o) => {
      if (o instanceof THREE.Mesh && o.material instanceof THREE.ShaderMaterial) tints.push((o.material.uniforms.tint!.value as InstanceType<typeof THREE.Vector3>).toArray());
    });
    expect(tints).toContainEqual([1, 0, 0]);
    expect(tints).toContainEqual([1, 1, 1]);
  });
  it('史莱姆的大小按变种缩放', async () => {
    const small = (await createEntityHandle({ texture: async () => tex(64, 32) }, 'minecraft:slime', { variant: 'small' }, () => undefined))!;
    const big = (await createEntityHandle({ texture: async () => tex(64, 32) }, 'minecraft:slime', { variant: 'big' }, () => undefined))!;
    expect(bounds(big.object).max[1] / bounds(small.object).max[1]).toBeCloseTo(4, 3);
  });
  it('烈焰人的棒随 spin 转，spin 一样时位置一样（画面只由控制量决定）', () => {
    const a = createEntityModel(def('minecraft:blaze'), tex(64, 32));
    a.setPose({ controls: { spin: 7 } });
    const p1 = a.parts.get('part0')!.position.toArray();
    a.setPose({ controls: { spin: 3 } });
    a.setPose({ controls: { spin: 7 } });
    expect(a.parts.get('part0')!.position.toArray()).toEqual(p1);
    expect(p1).not.toEqual([9, -1, 0]);
  });
});
