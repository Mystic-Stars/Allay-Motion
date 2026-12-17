// 生物模型（F5，主控 2026-12-10 的第二批）：幻翼、兔子、狐狸、蜜蜂、羊驼和行商羊驼、山羊、熊猫、北极熊、海龟、海豚、蝙蝠。
// 期望值按游戏 26.1.2 反编译核对的几何另写（仓库里不放代码原文）。
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { describe, expect, it } from 'vitest';
import type { ModelBox, ModelPart } from '../../packages/engine/src/box-model';
import { createEntityHandle, rootOpsMatrix } from '../../packages/engine/src/entity';
import { ALL_ENTITY_MODELS } from '../../packages/engine/src/entity-models';
import type { SetupContext } from '../../packages/template-sdk/src/index';

const THREE = (await import(pathToFileURL(createRequire(new URL('../../packages/engine/package.json', import.meta.url)).resolve('three')).href)) as SetupContext['THREE'];
const def = (id: string) => ALL_ENTITY_MODELS[id]!;
const flat = (b: ModelBox) => [b.uv[0], b.uv[1], [...b.from], [...b.size], b.grow ?? 0, b.mirror ?? false];
function find(parts: readonly ModelPart[], name: string): ModelPart {
  let found: ModelPart | undefined;
  const walk = (p: ModelPart) => {
    if (p.name === name) found = p;
    for (const c of p.children ?? []) walk(c);
  };
  for (const p of parts) walk(p);
  if (!found) throw new Error(`no ${name}`);
  return found;
}
const tex = (w = 64, h = 64) => new THREE.DataTexture(new Uint8Array(4 * w * h), w, h);
const handle = async (id: string, variant?: string) => (await createEntityHandle({ texture: async () => tex() }, id, variant ? { variant } : undefined, () => undefined))!;
const obj = (h: Awaited<ReturnType<typeof handle>>, n: string) => h.object.getObjectByName(n)!;
const deg = Math.PI / 180;

describe('幻翼（PhantomModel）', () => {
  it('身子低头 0.1，翅膀根 6×2×9、翅膀尖 13×1×9（右边镜像），尾巴两节，眼睛层', () => {
    const p = def('minecraft:phantom').parts;
    expect(find(p, 'body').rotation).toEqual([-0.1, 0, 0]);
    expect(find(p, 'body').boxes.map(flat)).toEqual([[0, 8, [-3, -2, -8], [5, 3, 9], 0, false]]);
    expect(find(p, 'right_wing_tip').boxes.map(flat)).toEqual([[16, 24, [-13, 0, 0], [13, 1, 9], 0, true]]);
    expect(find(p, 'tail_tip').pivot).toEqual([0, 0.5, 6]);
    expect(def('minecraft:phantom').layers![0]!.kind).toBe('eyes');
  });

  it('age 0：翅膀 zRot ±16°（盖掉初始的 0.1），尾巴 −10°', async () => {
    const h = await handle('minecraft:phantom');
    h.setPose({ controls: { age: 0 } });
    expect(obj(h, 'left_wing_tip').rotation.z).toBeCloseTo(16 * deg, 6);
    expect(obj(h, 'right_wing_base').rotation.z).toBeCloseTo(-16 * deg, 6);
    expect(obj(h, 'tail_base').rotation.x).toBeCloseTo(-10 * deg, 6);
  });
});

describe('兔子（AdultRabbitModel、RabbitAnimation）', () => {
  it('身子 8×6×10 前倾 −0.3927，头挂在身子上，后腿的大腿各转 ±0.3927', () => {
    const p = def('minecraft:rabbit').parts;
    expect(find(p, 'body').boxes.map(flat)).toEqual([[0, 0, [-4, -6, -9], [8, 6, 10], 0, false]]);
    expect(find(p, 'body').rotation).toEqual([-0.3927, 0, 0]);
    expect(find(p, 'head').pivot).toEqual([0, -5.2929, -8.1213]);
    expect(find(p, 'left_haunch').rotation).toEqual([0, -0.3927, 0]);
    expect(Object.keys(def('minecraft:rabbit').variants)).toHaveLength(8);
  });

  it('跳到 0.25 秒（5 tick）：后腿转到 125°；头按 headPitch，歪头时不跟', async () => {
    const h = await handle('minecraft:rabbit');
    h.setPose({ controls: { hop: 5 } });
    expect(obj(h, 'backlegs').rotation.x).toBeCloseTo(125 * deg, 5);
    h.setPose({ controls: { headPitch: 20 } });
    expect(obj(h, 'head').rotation.x).toBeCloseTo(20 * deg, 6);
    h.setPose({ controls: { headPitch: 20, tilt: 0.001 } });
    expect(obj(h, 'head').rotation.x).toBeCloseTo(0.3927, 3);
  });
});

describe('狐狸（AdultFoxModel）', () => {
  it('48 × 32；头 8×6×6，身子躺平，四条腿两种贴图位置、外扩 0.001', () => {
    const p = def('minecraft:fox').parts;
    expect(def('minecraft:fox').texSize).toEqual([48, 32]);
    expect(find(p, 'head').boxes.map(flat)).toEqual([[1, 5, [-3, -2, -5], [8, 6, 6], 0, false]]);
    expect(find(p, 'body').rotation).toEqual([Math.PI / 2, 0, 0]);
    expect(find(p, 'left_front_leg').boxes.map(flat)).toEqual([[4, 24, [2, 0.5, -1], [2, 6, 2], 0.001, false]]);
    expect(find(p, 'tail').pivot).toEqual([-4, 15, -1]);
  });

  it('坐：身子 π/6、头往上 6.5；睡：腿不画、身子侧躺、头转 −2π/3', async () => {
    const h = await handle('minecraft:fox');
    h.setPose({ controls: { pose: 1 } });
    expect(obj(h, 'body').rotation.x).toBeCloseTo(Math.PI / 6, 6);
    expect(obj(h, 'head').position.y).toBeCloseTo(16.5 - 6.5, 6);
    expect(obj(h, 'right_hind_leg').rotation.x).toBeCloseTo((-Math.PI * 5) / 12, 6);
    h.setPose({ controls: { pose: 2 } });
    expect(obj(h, 'left_front_leg').visible).toBe(false);
    expect(obj(h, 'body').rotation.z).toBeCloseTo(-Math.PI / 2, 6);
    expect(obj(h, 'head').rotation.y).toBeCloseTo((-Math.PI * 2) / 3, 6);
    expect(obj(h, 'head').rotation.z).toBeCloseTo(1 / 22, 6);
  });
});

describe('蜜蜂（AdultBeeModel）', () => {
  it('身子 7×7×10，刺 0 宽，翅膀 9×0×6 外扩 0.001，三对腿各一片 7×2×0', () => {
    const p = def('minecraft:bee').parts;
    expect(find(p, 'bone').pivot).toEqual([0, 19, 0]);
    expect(find(p, 'body').boxes.map(flat)).toEqual([[0, 0, [-3.5, -4, -5], [7, 7, 10], 0, false]]);
    expect(find(p, 'left_wing').boxes.map(flat)).toEqual([[0, 18, [0, 0, 0], [9, 0, 6], 0.001, true]]);
    expect(find(p, 'back_legs').boxes.map(flat)).toEqual([[26, 5, [-5, 0, 0], [7, 2, 0], 0, false]]);
  });

  it('age 0 飞着：翅膀 zRot ±0.15π，bone 往上 0.9、xRot 0.1 + 0.025π；生气不浮；没刺不画', async () => {
    const h = await handle('minecraft:bee');
    h.setPose({ controls: { age: 0 } });
    expect(obj(h, 'right_wing').rotation.z).toBeCloseTo(Math.PI * 0.15, 6);
    expect(obj(h, 'left_wing').rotation.z).toBeCloseTo(-Math.PI * 0.15, 6);
    expect(obj(h, 'bone').position.y).toBeCloseTo(19 - 0.9, 6);
    expect(obj(h, 'bone').rotation.x).toBeCloseTo(0.1 + Math.PI * 0.025, 6);
    h.setPose({ controls: { age: 0, angry: 1, stinger: 0 } });
    expect(obj(h, 'bone').position.y).toBeCloseTo(19, 6);
    expect(obj(h, 'stinger').visible).toBe(false);
    h.setPose({ controls: { roll: 1 } });
    expect(obj(h, 'bone').rotation.x).toBeCloseTo(3.0915928, 5);
  });
});

describe('羊驼（LlamaModel、LlamaDecorLayer）', () => {
  it('128 × 64；头连脖子、两只耳朵，身子 12×18×10 躺平，箱子转 π/2，腿 4×14×4', () => {
    const p = def('minecraft:llama').parts;
    expect(def('minecraft:llama').texSize).toEqual([128, 64]);
    expect(find(p, 'head').boxes.map(flat)).toEqual([
      [0, 0, [-2, -14, -10], [4, 4, 9], 0, false],
      [0, 14, [-4, -16, -6], [8, 18, 6], 0, false],
      [17, 0, [-4, -19, -4], [3, 3, 2], 0, false],
      [17, 0, [1, -19, -4], [3, 3, 2], 0, false],
    ]);
    expect(find(p, 'left_chest').rotation).toEqual([0, Math.PI / 2, 0]);
    expect(find(p, 'right_front_leg').pivot).toEqual([-3.5, 10, -5]);
  });

  it('地毯层：同一套网格外扩 0.5，毛色/颜色 才铺；箱子按 chest 显示', async () => {
    const d = def('minecraft:llama');
    const layer = d.layers![0]!;
    expect(layer.boxes.body![0]!.grow).toBe(0.5);
    const t = layer.texture as Record<string, string>;
    expect(t['creamy']).toBeUndefined();
    expect(t['gray/red']).toBe('minecraft:entity/equipment/llama_body/red');
    expect(d.variants['gray/red']).toBe('minecraft:entity/llama/llama_gray');
    const h = await handle('minecraft:llama');
    h.setPose({});
    expect(obj(h, 'left_chest').visible).toBe(false);
    h.setPose({ controls: { chest: 1 } });
    expect(obj(h, 'left_chest').visible).toBe(true);
  });
});

describe('行商羊驼', () => {
  it('几何同羊驼；没铺地毯时铺 trader_llama，铺了地毯就换成地毯', () => {
    expect(def('minecraft:trader_llama').parts).toEqual(def('minecraft:llama').parts);
    const t = def('minecraft:trader_llama').layers![0]!.texture as Record<string, string>;
    expect(t['brown']).toBe('minecraft:entity/equipment/llama_body/trader_llama');
    expect(t['brown/blue']).toBe('minecraft:entity/equipment/llama_body/blue');
  });
});

describe('山羊（GoatModel）', () => {
  it('头上耳朵、0 宽的胡子，鼻子转 0.9599，身子两块，后腿只有下半截', () => {
    const p = def('minecraft:goat').parts;
    expect(find(p, 'head').boxes.map(flat)).toEqual([
      [2, 61, [-6, -11, -10], [3, 2, 1], 0, false],
      [2, 61, [2, -11, -10], [3, 2, 1], 0, true],
      [23, 52, [-0.5, -3, -14], [0, 7, 5], 0, false],
    ]);
    expect(find(p, 'nose').rotation).toEqual([0.9599, 0, 0]);
    expect(find(p, 'body').boxes).toHaveLength(2);
    expect(find(p, 'left_hind_leg').boxes.map(flat)).toEqual([[36, 29, [0, 4, 0], [3, 6, 3], 0, false]]);
  });

  it('角可以掉；冲撞时头按 ram 低', async () => {
    const h = await handle('minecraft:goat');
    h.setPose({ controls: { leftHorn: 0, ram: 0.7, headPitch: 10 } });
    expect(obj(h, 'left_horn').visible).toBe(false);
    expect(obj(h, 'right_horn').visible).toBe(true);
    expect(obj(h, 'head').rotation.x).toBeCloseTo(0.7, 6);
  });
});

describe('熊猫（PandaModel）', () => {
  it('头 13×10×9 连鼻子和两只耳朵，身子 19×26×13 躺平，腿 6×9×6', () => {
    const p = def('minecraft:panda').parts;
    expect(find(p, 'head').boxes.map(flat)[1]).toEqual([45, 16, [-3.5, 0, -6], [7, 5, 2], 0, false]);
    expect(find(p, 'body').boxes.map(flat)).toEqual([[0, 25, [-9.5, -13, -6.5], [19, 26, 13], 0, false]]);
    expect(find(p, 'left_hind_leg').pivot).toEqual([5.5, 15, 9]);
    expect(def('minecraft:panda').variants.weak).toBe('minecraft:entity/panda/panda_weak');
  });

  it('打喷嚏：7 tick 时头仰 −π/8，15–19 tick 停在 −π/4；躺着时头转到 π/2', async () => {
    const h = await handle('minecraft:panda');
    h.setPose({ controls: { sneeze: 7 } });
    expect(obj(h, 'head').rotation.x).toBeCloseTo(((-Math.PI / 4) * 7) / 14, 6);
    h.setPose({ controls: { sneeze: 18 } });
    expect(obj(h, 'head').rotation.x).toBeCloseTo(-Math.PI / 4, 6);
    h.setPose({ controls: { lieOnBack: 1 } });
    expect(obj(h, 'head').rotation.x).toBeCloseTo(Math.PI / 2, 6);
  });
});

describe('北极熊（PolarBearModel）', () => {
  it('MeshTransformer.scaling(1.2) 只改根部件，等于整体放大 1.2（space.scale），部件照原样', () => {
    const p = def('minecraft:polar_bear').parts;
    const head = find(p, 'head');
    expect(def('minecraft:polar_bear').space).toEqual({ kind: 'entity', scale: 1.2 });
    expect(head.scale).toBeUndefined();
    expect(head.pivot).toEqual([0, 10, -16]);
    expect(find(p, 'body').boxes.map(flat)).toEqual([
      [0, 19, [-5, -13, -7], [14, 14, 11], 0, false],
      [39, 0, [-4, -25, -7], [12, 12, 10], 0, false],
    ]);
    expect(find(p, 'right_hind_leg').boxes.map(flat)).toEqual([[50, 22, [-2, 0, -2], [4, 10, 8], 0, false]]);
  });

  it('站起来：头往上 24、往后 13（在放大之前，所以跟着放大），身子后仰 0.35π', async () => {
    const h = await handle('minecraft:polar_bear');
    h.setPose({ controls: { stand: 1 } });
    expect(obj(h, 'head').position.y).toBeCloseTo(10 - 24, 5);
    expect(obj(h, 'head').position.z).toBeCloseTo(-16 + 13, 5);
    expect(obj(h, 'body').rotation.x).toBeCloseTo(Math.PI / 2 - Math.PI * 0.35, 6);
    expect(obj(h, 'left_front_leg').position.y).toBeCloseTo(obj(h, 'right_front_leg').position.y, 6);
  });
});

describe('海龟（AdultTurtleModel）', () => {
  it('128 × 64；壳 19×20×6 和肚子躺平，大肚子平时不画，鳍是扁片', async () => {
    const p = def('minecraft:turtle').parts;
    expect(find(p, 'body').boxes.map(flat)).toEqual([
      [7, 37, [-9.5, 3, -10], [19, 20, 6], 0, false],
      [31, 1, [-5.5, 3, -13], [11, 18, 3], 0, false],
    ]);
    expect(find(p, 'right_front_leg').boxes.map(flat)).toEqual([[27, 30, [-13, 0, -2], [13, 1, 5], 0, false]]);
    const h = await handle('minecraft:turtle');
    h.setPose({});
    expect(obj(h, 'egg_belly').visible).toBe(false);
    h.setPose({ controls: { egg: 1 } });
    expect(obj(h, 'egg_belly').visible).toBe(true);
    expect(obj(h, 'head').position.y).toBeCloseTo(18, 6);
  });

  it('岸上：前鳍 yRot ∓cos(walk·5)·8·walkAmount；水里：前鳍 zRot', async () => {
    const h = await handle('minecraft:turtle');
    h.setPose({ controls: { walk: 0, walkAmount: 0.1 } });
    expect(obj(h, 'left_front_leg').rotation.y).toBeCloseTo(0.8, 6);
    expect(obj(h, 'right_hind_leg').rotation.y).toBeCloseTo(-0.3, 6);
    h.setPose({ controls: { walk: 0, walkAmount: 0.1, onLand: 0 } });
    expect(obj(h, 'left_front_leg').rotation.z).toBeCloseTo(0.05, 6);
  });
});

describe('海豚（DolphinModel）', () => {
  it('身子 8×7×13，两侧鳍转 (π/3, 0, ±2π/3)，尾巴两节，头连鼻子', () => {
    const p = def('minecraft:dolphin').parts;
    expect(find(p, 'body').boxes.map(flat)).toEqual([[22, 0, [-4, -7, 0], [8, 7, 13], 0, false]]);
    expect(find(p, 'left_fin').rotation![2]).toBeCloseTo((Math.PI * 2) / 3, 6);
    expect(find(p, 'tail_fin').boxes.map(flat)).toEqual([[19, 20, [-5, -0.5, 0], [10, 1, 6], 0, false]]);
    expect(find(p, 'nose').boxes.map(flat)).toEqual([[0, 13, [-1, 2, -7], [2, 2, 4], 0, false]]);
  });

  it('身子按视线转；游动时尾巴摆（盖掉初始的 −0.10471976）', async () => {
    const h = await handle('minecraft:dolphin');
    h.setPose({ controls: { headPitch: 30, headYaw: -20 } });
    expect(obj(h, 'body').rotation.x).toBeCloseTo(30 * deg, 6);
    expect(obj(h, 'tail').rotation.x).toBeCloseTo(-0.10471976, 6);
    h.setPose({ controls: { moving: 1, age: 0 } });
    expect(obj(h, 'body').rotation.x).toBeCloseTo(-0.1, 6);
    expect(obj(h, 'tail_fin').rotation.x).toBeCloseTo(-0.2, 6);
  });
});

describe('蝙蝠（BatModel、BatAnimation）', () => {
  it('32 × 32；身子 3×5×2，翅膀、翅膀尖、耳朵、脚都是 0 厚的面', () => {
    const p = def('minecraft:bat').parts;
    expect(def('minecraft:bat').texSize).toEqual([32, 32]);
    expect(find(p, 'body').boxes.map(flat)).toEqual([[0, 0, [-1.5, 0, -1], [3, 5, 2], 0, false]]);
    expect(find(p, 'right_wing_tip').boxes.map(flat)).toEqual([[16, 0, [-6, -2, 0], [6, 8, 0], 0, false]]);
    expect(find(p, 'left_ear').pivot).toEqual([1.1, -3, 0]);
  });

  it('倒挂：头转 180°（BAT_RESTING 第一帧），按 headYaw 转', async () => {
    const h = await handle('minecraft:bat');
    h.setPose({ controls: { resting: 1, age: 0, headYaw: 30 } });
    expect(obj(h, 'head').rotation.x).toBeCloseTo(Math.PI, 5);
    h.setPose({ controls: { resting: 0, age: 0 } });
    expect(obj(h, 'head').rotation.x).not.toBeCloseTo(Math.PI, 2);
  });
});

describe('渲染器整体的变换（rootPose）和熊猫的坐、躺、打滚（PandaRenderer.setupRotations）', () => {
  type M4 = InstanceType<typeof THREE.Matrix4>;
  const at = (m: M4, x: number, y: number, z: number) => new THREE.Vector3(x, y, z).applyMatrix4(m);
  const near = (a: M4, b: M4) => a.elements.forEach((v, i) => expect(v).toBeCloseTo(b.elements[i]!, 6));
  it('游戏的坐标正面朝 −z：平移、绕 x 转都换到正面朝 +z', () => {
    const p = at(rootOpsMatrix([{ t: [0, 0.8, 0] }, { rx: 90 }, { t: [0, -1, 0] }]), 0, 0, 0);
    // 游戏里 (0, 0.8, −1)，换过来是往前 1 格
    expect(p.x).toBeCloseTo(0, 6);
    expect(p.y).toBeCloseTo(0.8, 6);
    expect(p.z).toBeCloseTo(1, 6);
    for (const v of at(rootOpsMatrix([{ s: 2 }]), 1, 1, 1).toArray()) expect(v).toBeCloseTo(2, 6);
  });

  it('熊猫坐下：根上多一层，坐满时整体往上 0.8、翻 90°、往下 1；身子转向 1.7407963、腿往外撇', async () => {
    const h = await handle('minecraft:panda');
    h.setPose({ controls: { sit: 1 } });
    const layer = obj(h, 'root_pose');
    near(layer.matrix, rootOpsMatrix([{ t: [0, 0.8, 0] }, { rx: 90 }, { t: [0, -1, 0] }]));
    expect(obj(h, 'body').rotation.x).toBeCloseTo(1.7407963, 6);
    expect(obj(h, 'right_hind_leg').rotation.z).toBeCloseTo(0.5707964, 6);
    h.setPose({ controls: { sit: 1, scared: 1 } });
    expect(obj(h, 'head').rotation.x).toBeCloseTo(2.1707964, 6);
    h.setPose({});
    near(layer.matrix, new THREE.Matrix4());
  });

  it('打滚：第 4 tick 转 −360/7°、抬起 (0.8 + 0.2)·(360/7)/90 格；rollAmount 时头转向 2.0561945', async () => {
    const h = await handle('minecraft:panda');
    h.setPose({ controls: { roll: 4 } });
    const a = (90 * 4) / 7;
    near(obj(h, 'root_pose').matrix, rootOpsMatrix([{ t: [0, (a / 90) * 1, 0] }, { rx: -a }]));
    h.setPose({ controls: { rollAmount: 1 } });
    expect(obj(h, 'head').rotation.x).toBeCloseTo(2.0561945, 6);
  });
});

describe('狐狸的扑、栽进雪里（FoxModel、FoxRenderer.setupRotations）', () => {
  it('扑：头和身子往上 crouch/2，整个身子按 pitch 往下俯；栽进雪里：头不跟视线、腿按 age 蹬', async () => {
    const h = await handle('minecraft:fox');
    h.setPose({ controls: { pounce: 1, crouch: 3, pitch: 40 } });
    expect(obj(h, 'body').position.y).toBeCloseTo(16 - 1.5, 6);
    expect(obj(h, 'head').position.y).toBeCloseTo(16.5 - 1.5, 6);
    const m = rootOpsMatrix([{ rx: -40 }]);
    obj(h, 'root_pose').matrix.elements.forEach((v, i) => expect(v).toBeCloseTo(m.elements[i]!, 6));
    h.setPose({ controls: { faceplant: 1, headPitch: 30, age: 10 } });
    expect(obj(h, 'head').rotation.x).toBeCloseTo(0, 6);
    expect(obj(h, 'right_hind_leg').rotation.x).toBeCloseTo(Math.cos(10 * 0.67 * 0.4662) * 0.1, 6);
    h.setPose({});
    const id = new THREE.Matrix4().elements;
    obj(h, 'root_pose').matrix.elements.forEach((v, i) => expect(v).toBeCloseTo(id[i]!, 6));
  });
});

describe('大幻翼（PhantomRenderer.scale）', () => {
  it('size 整体放大 1 + 0.15·size（往下挪的距离跟着放大）', async () => {
    const h = await handle('minecraft:phantom');
    h.setPose({ controls: { size: 4 } });
    const m = obj(h, 'root_pose').matrix;
    const p = new THREE.Vector3(1, 1, 1).applyMatrix4(m);
    for (const v of p.toArray()) expect(v).toBeCloseTo(1.6, 6);
    h.setPose({});
    for (const v of new THREE.Vector3(1, 1, 1).applyMatrix4(obj(h, 'root_pose').matrix).toArray()) expect(v).toBeCloseTo(1, 6);
  });
});
