// 首领的模型（F5）：凋灵、末影龙、监守者、守卫者和远古守卫者。
// 期望值按公开的贴图布局另写（游戏 26.1.2 本机核对），不从数据里抄。
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { describe, expect, it } from 'vitest';
import type { ModelBox, ModelPart } from '../../packages/engine/src/box-model';
import { createEntityHandle, createEntityModel } from '../../packages/engine/src/entity';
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

describe('首领的部件', () => {
  it('凋灵：肩 20×3×3 (0,16)；脊柱 3×10×3 加三根肋骨 11×2×2 (24,22)；中间的头 8³、两边 6³ (32,0)；放大 2 倍', () => {
    expect(shape('minecraft:wither', 'shoulders')).toEqual([[0, 0, 0], [[0, 16, [-10, 3.9, -0.5], [20, 3, 3], 0, false]]]);
    expect(shape('minecraft:wither', 'ribcage')).toEqual([
      [-2, 6.9, -0.5],
      [
        [0, 22, [0, 0, 0], [3, 10, 3], 0, false],
        [24, 22, [-4, 1.5, 0.5], [11, 2, 2], 0, false],
        [24, 22, [-4, 4, 0.5], [11, 2, 2], 0, false],
        [24, 22, [-4, 6.5, 0.5], [11, 2, 2], 0, false],
      ],
    ]);
    expect(shape('minecraft:wither', 'left_head')).toEqual([[10, 4, 0], [[32, 0, [-4, -4, -4], [6, 6, 6], 0, false]]]);
    expect(def('minecraft:wither').space).toEqual({ kind: 'entity', scale: 2 });
    expect(def('minecraft:wither').variants.invulnerable).toBe('minecraft:entity/wither/wither_invulnerable');
  });
  it('守卫者：身体 12×12×16 加两侧和上下的板；12 根刺 2×9×2，离中心 8；眼睛 2×2×1 (8,0)；三节尾巴；远古守卫者 2.35 倍', () => {
    expect(part('minecraft:guardian', 'head').boxes.map(flat)).toEqual([
      [0, 0, [-6, 10, -8], [12, 12, 16], 0, false],
      [0, 28, [-8, 10, -6], [2, 12, 12], 0, false],
      [0, 28, [6, 10, -6], [2, 12, 12], 0, true],
      [16, 40, [-6, 8, -6], [12, 2, 12], 0, false],
      [16, 40, [-6, 22, -6], [12, 2, 12], 0, false],
    ]);
    // 第 0 根在上方后面，转 1.75π；第 2 根在上方右边（+x），绕 z 转 0.25π
    const s0 = part('minecraft:guardian', 'spike0');
    expect(s0.pivot[0]).toBe(0);
    expect(s0.pivot[1]).toBeCloseTo(16 - 8 * (1 + 0.01 * Math.cos(0)), 6);
    expect(s0.rotation![0]).toBeCloseTo(1.75 * Math.PI, 6);
    expect(part('minecraft:guardian', 'spike2').rotation![2]).toBeCloseTo(0.25 * Math.PI, 6);
    expect(part('minecraft:guardian', 'spike11').boxes.map(flat)).toEqual([[0, 0, [-1, -4.5, -1], [2, 9, 2], 0, false]]);
    expect(shape('minecraft:guardian', 'eye')).toEqual([[0, 0, -8.25], [[8, 0, [-1, 15, 0], [2, 2, 1], 0, false]]]);
    expect(shape('minecraft:guardian', 'tail2')).toEqual([[0.5, 0.5, 6], [[41, 32, [0, 14, 0], [2, 2, 6], 0, false], [25, 19, [1, 10.5, 3], [1, 9, 9], 0, false]]]);
    expect(def('minecraft:elder_guardian').space).toEqual({ kind: 'entity', scale: 2.35 });
  });
  it('监守者：128 × 128；身体 18×21×11，两片肋骨和两根触须是厚度 0 的板；手臂 8×28×8；腿 6×13×6', () => {
    expect(shape('minecraft:warden', 'body')).toEqual([[0, -21, 0], [[0, 0, [-9, -13, -4], [18, 21, 11], 0, false]]]);
    expect(shape('minecraft:warden', 'left_ribcage')).toEqual([[7, -2, -4], [[90, 11, [-7, -11, -0.1], [9, 21, 0], 0, true]]]);
    expect(shape('minecraft:warden', 'right_tendril')).toEqual([[-8, -12, 0], [[52, 32, [-16, -13, 0], [16, 16, 0], 0, false]]]);
    expect(shape('minecraft:warden', 'left_arm')).toEqual([[13, -13, 1], [[0, 58, [-4, 0, -4], [8, 28, 8], 0, false]]]);
    expect(shape('minecraft:warden', 'right_leg')).toEqual([[-5.9, -13, 0], [[76, 48, [-3.1, 0, -3], [6, 13, 6], 0, false]]]);
    const layers = def('minecraft:warden').layers!;
    expect(layers.map((l) => l.kind)).toEqual(['emissive', 'emissive', 'emissive', 'emissive', 'emissive']);
    expect(Object.keys(layers[0]!.boxes).sort()).toEqual(['head', 'left_arm', 'left_leg', 'right_arm', 'right_leg']);
    expect(Object.keys(layers[4]!.boxes)).toEqual(['body']);
  });
  it('末影龙：256 × 256；头带上颚、鼻孔、角（镜像）和下巴；脖子 5 节、尾巴 12 节；身体 24×24×64；翼膜 56×0×56', () => {
    expect(part('minecraft:ender_dragon', 'head').boxes.map(flat).slice(0, 3)).toEqual([
      [176, 44, [-6, -1, -24], [12, 5, 16], 0, false],
      [112, 30, [-8, -8, -10], [16, 16, 16], 0, false],
      [0, 0, [-5, -12, -4], [2, 4, 6], 0, true],
    ]);
    expect(shape('minecraft:ender_dragon', 'jaw')).toEqual([[0, 4, -8], [[176, 65, [-6, 0, -16], [12, 4, 16], 0, false]]]);
    expect(shape('minecraft:ender_dragon', 'neck4')).toEqual([[0, 20, -52], [[192, 104, [-5, -5, -5], [10, 10, 10], 0, false], [48, 0, [-1, -9, -3], [2, 4, 6], 0, false]]]);
    expect(part('minecraft:ender_dragon', 'tail11').pivot).toEqual([0, 10, 170]);
    expect(part('minecraft:ender_dragon', 'body').boxes.map(flat)[0]).toEqual([0, 0, [-12, 1, -16], [24, 24, 64], 0, false]);
    expect(shape('minecraft:ender_dragon', 'left_wing')).toEqual([[12, 2, -6], [[112, 88, [0, -4, -4], [56, 8, 8], 0, true], [-56, 88, [0, 0, 2], [56, 0, 56], 0, true]]]);
    expect(shape('minecraft:ender_dragon', 'right_wing_tip')).toEqual([[-56, 0, 0], [[112, 136, [-56, -2, -2], [56, 4, 4], 0, false], [-56, 144, [-56, 0, 2], [56, 0, 56], 0, false]]]);
    expect(shape('minecraft:ender_dragon', 'left_hind_foot')).toEqual([[0, 31, 4], [[112, 0, [-9, 0, -20], [18, 6, 24], 0, false]]]);
    expect(def('minecraft:ender_dragon').layers![0]!.kind).toBe('eyes');
  });
});

describe('首领的放法和控制量', () => {
  it('远古守卫者是守卫者的 2.35 倍高', () => {
    const g = bounds(createEntityModel(def('minecraft:guardian'), tex()).object);
    const e = bounds(createEntityModel(def('minecraft:elder_guardian'), tex()).object);
    expect(e.max[1] / g.max[1]).toBeCloseTo(2.35, 2);
  });
  it('守卫者 spikes 0：刺收回 0.55（离中心 8·0.46 像素）', () => {
    const m = createEntityModel(def('minecraft:guardian'), tex());
    m.setPose({ controls: { spikes: 0 } });
    expect(m.parts.get('spike0')!.position.y).toBeCloseTo(16 - 8 * (1 + 0.01 - 0.55), 5);
  });
  it('监守者：脉动斑点两层按 age 交替亮，触须和心脏默认不画', async () => {
    const h = (await createEntityHandle({ texture: async () => tex(128, 128) }, 'minecraft:warden', undefined, () => undefined))!;
    const layerMats = () => {
      const mats = new Map<string, InstanceType<typeof THREE.Material>>();
      h.object.traverse((o) => {
        if (o instanceof THREE.Mesh && o.material instanceof THREE.MeshBasicMaterial) mats.set(o.material.uuid, o.material);
      });
      return [...mats.values()];
    };
    // 生物发光、两层斑点、触须、心脏：age 0 时第二层斑点、触须、心脏不画
    expect(layerMats().filter((m) => m.visible)).toHaveLength(2);
    h.setPose({ controls: { age: Math.PI / 0.045, tendrils: 1, heart: 0.5 } });
    const vis = layerMats().filter((m) => m.visible);
    expect(vis).toHaveLength(4);
    expect(vis.map((m) => +m.opacity.toFixed(3)).sort()).toEqual([0.25, 0.5, 1, 1]);
  });
  it('末影龙：悬停时脖子一节接一节（每节 10 像素），头在第 5 节后面；perch 1 时头低 45°', () => {
    const m = createEntityModel(def('minecraft:ender_dragon'), tex(256, 256));
    const n0 = m.parts.get('neck0')!.position;
    const n1 = m.parts.get('neck1')!.position;
    expect(n0.distanceTo(n1)).toBeCloseTo(10, 5);
    expect(m.parts.get('root')!.position.z).toBe(-48);
    m.setPose({ controls: { perch: 1 } });
    expect(m.parts.get('head')!.rotation.x).toBeCloseTo(Math.PI / 4, 6);
    expect(m.parts.get('tail0')!.rotation.y).toBeCloseTo(Math.PI, 6);
  });
  it('凋灵：肋骨随 age 起伏，尾巴挂在肋骨下端', () => {
    const m = createEntityModel(def('minecraft:wither'), tex());
    expect(m.parts.get('ribcage')!.rotation.x).toBeCloseTo(0.115 * Math.PI, 6);
    m.setPose({ controls: { age: 10 * Math.PI } });
    const rib = 0.015 * Math.PI;
    expect(m.parts.get('ribcage')!.rotation.x).toBeCloseTo(rib, 6);
    expect(m.parts.get('tail')!.position.y).toBeCloseTo(6.9 + Math.cos(rib) * 10, 5);
  });
});
