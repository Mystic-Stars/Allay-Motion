// 幼年的专门模型（AdultAndBabyModelPair、Baby*Model）：有专门模型的生物按幼年的网格和 _baby 贴图、原大小画，
// 没有的仍整体缩小一半。期望值按游戏 26.1.2 反编译核对的各 Baby*Model.createBodyLayer 另写（仓库里不放代码原文）。
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { describe, expect, it } from 'vitest';
import { createEntityHandle } from '../../packages/engine/src/entity';
import { ALL_ENTITY_MODELS, babyModelDef } from '../../packages/engine/src/entity-models';
import type { SetupContext } from '../../packages/template-sdk/src/index';

const THREE = (await import(pathToFileURL(createRequire(new URL('../../packages/engine/package.json', import.meta.url)).resolve('three')).href)) as SetupContext['THREE'];

/** 记下取过的贴图 ID 的假资源 */
function make(id: string, opts: Parameters<typeof createEntityHandle>[2]) {
  const textures: string[] = [];
  const handle = createEntityHandle(
    {
      texture: async (t: string) => {
        textures.push(t);
        return new THREE.DataTexture(new Uint8Array(4 * 64 * 64), 64, 64);
      },
    },
    id,
    opts,
    () => undefined,
  );
  return { handle, textures };
}
/** 一个部件（不含子部件）的长方体顶点在模型像素里的范围 */
function partBox(object: InstanceType<typeof THREE.Object3D>, name: string) {
  const part = object.getObjectByName(name)!;
  const mesh = part.children.find((c) => c instanceof THREE.Mesh) as InstanceType<typeof THREE.Mesh>;
  mesh.geometry.computeBoundingBox();
  return mesh.geometry.boundingBox!;
}

describe('幼年的专门模型', () => {
  it('babyModelDef：贴图加 _baby，不继承鞍这些层和变种的部件；没有专门模型的返回 null', () => {
    const pig = babyModelDef(ALL_ENTITY_MODELS['minecraft:pig']!)!;
    expect(pig.variants).toEqual({ temperate: 'minecraft:entity/pig/pig_temperate_baby', cold: 'minecraft:entity/pig/pig_cold_baby', warm: 'minecraft:entity/pig/pig_warm_baby' });
    expect(pig.texSize).toEqual([32, 32]);
    expect(pig.layers).toBeUndefined();
    expect(pig.variantParts).toBeUndefined();
    expect(pig.baby).toBeUndefined();
    expect(babyModelDef(ALL_ENTITY_MODELS['minecraft:creeper']!)).toBeNull();
  });

  it('猪（BabyPigModel）：原大小，身体 7 × 6 × 9 在 (0, 19, 0.5)，腿 2 × 2 × 2，没有鞍层', async () => {
    const { handle, textures } = make('minecraft:pig', { baby: true, variant: 'cold' });
    const h = (await handle)!;
    expect(textures).toEqual(['minecraft:entity/pig/pig_cold_baby']);
    expect(h.object.scale.x).toBe(1);
    const body = h.object.getObjectByName('body')!;
    expect(body.position.toArray()).toEqual([0, 19, 0.5]);
    expect(body.rotation.x).toBe(0);
    const b = partBox(h.object, 'body');
    expect(b.max.clone().sub(b.min).toArray()).toEqual([7, 6, 9]);
    expect(h.object.getObjectByName('left_front_leg')!.position.toArray()).toEqual([2.5, 22, -3]);
    const leg = partBox(h.object, 'right_hind_leg');
    expect(leg.max.clone().sub(leg.min).toArray()).toEqual([2, 2, 2]);
    // 头上两个长方体（头、鼻子），寒带的毛和鞍都不画
    expect(h.object.getObjectByName('head')!.children.filter((c) => c instanceof THREE.Mesh)).toHaveLength(1);
    expect(body.children.filter((c) => c instanceof THREE.Mesh)).toHaveLength(1);
    // 走路同成年（QuadrupedModel）
    h.setPose({ controls: { walk: 1, walkAmount: 1 } });
    expect(h.object.getObjectByName('right_hind_leg')!.rotation.x).toBeCloseTo(Math.cos(0.6662) * 1.4, 9);
  });

  it('成年的猪照旧；没有专门模型的幼年仍整体缩小一半', async () => {
    const adult = make('minecraft:pig', {});
    expect((await adult.handle)!.object.scale.x).toBe(1);
    expect(adult.textures[0]).toBe('minecraft:entity/pig/pig_temperate');
    const creeper = make('minecraft:creeper', { baby: true });
    expect((await creeper.handle)!.object.scale.x).toBe(0.5);
  });
});

describe('幼年的牛（BabyCowModel）', () => {
  it('牛：三种地区共用一套网格、贴图 _baby；身子不横躺 8 × 6 × 12，腿 3 × 6 × 3 在 y 18', async () => {
    const { handle, textures } = make('minecraft:cow', { baby: true, variant: 'warm' });
    const h = (await handle)!;
    expect(textures).toEqual(['minecraft:entity/cow/cow_warm_baby']);
    expect(h.object.scale.x).toBe(1);
    const body = h.object.getObjectByName('body')!;
    expect(body.position.toArray()).toEqual([3, 19, -5]);
    expect(body.rotation.x).toBe(0);
    const b = partBox(h.object, 'body');
    expect(b.max.clone().sub(b.min).toArray()).toEqual([8, 6, 12]);
    expect(h.object.getObjectByName('left_hind_leg')!.position.toArray()).toEqual([2.5, 18, 3.5]);
    const head = h.object.getObjectByName('head')!;
    expect(head.position.y).toBeCloseTo(13.569, 6);
    h.setPose({ controls: { headYaw: 30 } });
    expect(head.rotation.y).toBeCloseTo(Math.PI / 6, 9);
  });
});

describe('幼年的哞菇（BabyCowModel）', () => {
  it('同幼年的牛的网格，贴图 mooshroom_<色>_baby，不画蘑菇', async () => {
    const { handle, textures } = make('minecraft:mooshroom', { baby: true, variant: 'brown' });
    const h = (await handle)!;
    expect(textures).toEqual(['minecraft:entity/cow/mooshroom_brown_baby']);
    expect(h.object.getObjectByName('body')!.position.toArray()).toEqual([3, 19, -5]);
    expect(babyModelDef(ALL_ENTITY_MODELS['minecraft:mooshroom']!)!.blocks).toBeUndefined();
  });
});

describe('幼年的鸡（BabyChickenModel）', () => {
  it('16 × 16 贴图，没有头部件；身子 4 × 4 × 4，腿和翅膀照成年的摆法', async () => {
    const { handle, textures } = make('minecraft:chicken', { baby: true, variant: 'cold' });
    const h = (await handle)!;
    expect(textures).toEqual(['minecraft:entity/chicken/chicken_cold_baby']);
    expect(h.object.getObjectByName('head')).toBeUndefined();
    expect(h.object.getObjectByName('body')!.position.toArray()).toEqual([0, 20.25, -1.25]);
    h.setPose({ controls: { walk: 1, walkAmount: 1, flap: 0.5, headYaw: 40 } });
    expect(h.object.getObjectByName('right_leg')!.rotation.x).toBeCloseTo(Math.cos(0.6662) * 1.4, 9);
    expect(h.object.getObjectByName('right_wing')!.rotation.z).toBeCloseTo(0.5, 9);
    expect(h.object.getObjectByName('left_wing')!.rotation.z).toBeCloseTo(-0.5, 9);
  });
});

describe('幼年的羊（BabySheepModel）', () => {
  it('贴图 sheep_baby、羊毛 sheep_wool_baby（同网格不外扩，照样染色）', async () => {
    const { handle, textures } = make('minecraft:sheep', { baby: true, color: '#FF0000' });
    const h = (await handle)!;
    expect(textures).toEqual(['minecraft:entity/sheep/sheep_baby', 'minecraft:entity/sheep/sheep_wool_baby']);
    expect(h.object.getObjectByName('body')!.position.toArray()).toEqual([0, 17, 0.5]);
    const meshes = h.object.getObjectByName('body')!.children.filter((c) => c instanceof THREE.Mesh) as InstanceType<typeof THREE.Mesh>[];
    expect(meshes).toHaveLength(2);
    for (const m of meshes) m.geometry.computeBoundingBox();
    expect(meshes[1]!.geometry.boundingBox!.equals(meshes[0]!.geometry.boundingBox!)).toBe(true);
    const leg = partBox(h.object, 'left_front_leg');
    expect(leg.max.clone().sub(leg.min).toArray()).toEqual([2, 5, 2]);
  });
});

describe('幼年的狼（BabyWolfModel）', () => {
  it('贴图 _baby（驯服、发怒的也是），项圈层 wolf_collar_baby，不画狼铠；尾巴同成年的 π/5', async () => {
    const { handle, textures } = make('minecraft:wolf', { baby: true, variant: 'black_tame' });
    const h = (await handle)!;
    expect(textures).toEqual(['minecraft:entity/wolf/wolf_black_tame_baby', 'minecraft:entity/wolf/wolf_collar_baby']);
    expect(h.object.getObjectByName('head')!.position.toArray()).toEqual([0, 18.25, -4]);
    expect(h.object.getObjectByName('right_ear')!.parent!.name).toBe('head');
    expect(h.object.getObjectByName('tail')!.rotation.x).toBeCloseTo(Math.PI / 5, 9);
    const leg = partBox(h.object, 'left_front_leg');
    expect(leg.max.clone().sub(leg.min).toArray()).toEqual([2, 3, 2]);
    h.setPose({ controls: { walk: 1, walkAmount: 1, collar: 5 } });
    expect(h.object.getObjectByName('tail')!.rotation.y).toBeCloseTo(Math.cos(0.6662) * 1.4, 9);
  });
});

it('幼年北极熊站立时头随肩转，前腿跟随躯干且后脚不滑动，恢复时不残留', async () => {
  const { handle, textures } = make('minecraft:polar_bear', { baby: true });
  const h = (await handle)!;
  expect(textures).toEqual(['minecraft:entity/bear/polarbear_baby']);
  expect(babyModelDef(ALL_ENTITY_MODELS['minecraft:polar_bear']!)!.space).toEqual({ kind: 'entity' });
  const head = h.object.getObjectByName('head')!;
  const rest = head.position.clone();
  const torso = h.object.getObjectByName('body')!;
  const shoulder = rest.clone().sub(torso.position);
  const paw = h.object.getObjectByName('right_front_leg')!;
  const hip = h.object.getObjectByName('right_hind_leg')!;
  const restHip = hip.position.clone();
  const restPaw = paw.position.clone();
  for (const stand of [0.25, 0.5, 0.75, 1]) {
    h.setPose({ controls: { stand } });
    const expected = shoulder.clone().applyQuaternion(torso.quaternion).add(torso.position);
    expect(head.position.distanceTo(expected)).toBeLessThan(1e-8);
    expect(hip.position.toArray()).toEqual(restHip.toArray());
    expect(paw.position.distanceTo(hip.position)).toBeCloseTo(9 - 2.25 * stand ** 2, 8);
    expect(paw.position.clone().sub(torso.position).applyQuaternion(torso.quaternion.clone().invert()).y).toBeCloseTo(4, 8);
  }
  expect(paw.position.y).toBeLessThan(torso.position.y);
  expect(paw.position.z).toBeLessThan(torso.position.z - 4);
  expect(head.rotation.x).toBeCloseTo(Math.PI * 0.04, 8);
  // 模型 y 朝下。用旋转后的网格范围检查双爪，单看枢轴无法发现挡脸。
  const muzzle = h.object.getObjectByName('muzzle')!;
  h.object.updateMatrixWorld(true);
  const mouth = partBox(h.object, 'muzzle').clone().applyMatrix4(muzzle.matrix).applyMatrix4(head.matrix);
  const face = partBox(h.object, 'head').clone().applyMatrix4(head.matrix);
  for (const name of ['right_front_leg', 'left_front_leg']) {
    const leg = h.object.getObjectByName(name)!;
    const bounds = partBox(h.object, name).clone().applyMatrix4(leg.matrix);
    expect(bounds.min.y).toBeGreaterThan(Math.max(mouth.max.y, face.max.y));
  }
  h.setPose({});
  expect(head.position.toArray()).toEqual(rest.toArray());
  expect(paw.position.toArray()).toEqual(restPaw.toArray());
  expect(h.object.getObjectByName('body')!.position.y).toBe(17.5);
});

it('幼年山羊的冲撞角覆盖静止俯角，复位时角和姿势一起恢复', async () => {
  const { handle, textures } = make('minecraft:goat', { baby: true });
  const h = (await handle)!;
  expect(textures).toEqual(['minecraft:entity/goat/goat_baby']);
  // 两侧形状相同，但颜色细节各异。检查实际生成的贴图坐标。
  const topLeft = (part: string) => {
    const mesh = h.object.getObjectByName(part)!.children.find((child) => child instanceof THREE.Mesh) as InstanceType<typeof THREE.Mesh>;
    const uv = mesh.geometry.getAttribute('uv');
    const indices = Array.from({ length: uv.count }, (_, i) => i);
    return [64 * Math.min(...indices.map((i) => uv.getX(i))), 64 * (1 - Math.max(...indices.map((i) => uv.getY(i))))];
  };
  expect(topLeft('right_horn')).toEqual([20, 0]);
  expect(topLeft('left_horn')).toEqual([24, 0]);
  expect(topLeft('right_ear')).toEqual([0, 10]);
  expect(topLeft('left_ear')).toEqual([0, 12]);
  const head = h.object.getObjectByName('head')!;
  const horn = h.object.getObjectByName('left_horn')!;
  expect(horn.parent).toBe(head);
  h.setPose({ controls: { headPitch: 30, headYaw: 20 } });
  expect(head.rotation.x).toBeCloseTo(Math.PI / 8, 9);
  expect(head.rotation.y).toBeCloseTo(Math.PI / 9, 9);
  h.setPose({ controls: { ram: 0.9, leftHorn: 0 } });
  expect(head.rotation.x).toBeCloseTo(0.9, 9);
  expect(horn.visible).toBe(false);
  expect(h.object.getObjectByName('right_horn')!.visible).toBe(true);
  h.setPose({ controls: { ram: 0 } });
  expect(head.rotation.x).toBeCloseTo(Math.PI / 8, 9);
  expect(horn.visible).toBe(true);
  const adult = (await make('minecraft:goat', {}).handle)!;
  adult.setPose({ controls: { headPitch: 30 } });
  expect(adult.object.getObjectByName('head')!.rotation.x).toBeCloseTo(Math.PI / 6, 9);
});

it('幼年海龟的薄鳍只保留两面，游泳和划行切换时没有腹部偏移', async () => {
  const { handle, textures } = make('minecraft:turtle', { baby: true });
  const h = (await handle)!;
  expect(textures).toEqual(['minecraft:entity/turtle/turtle_baby']);
  expect(h.object.getObjectByName('egg_belly')).toBeUndefined();
  const fin = h.object.getObjectByName('right_front_leg')!;
  const hind = h.object.getObjectByName('right_hind_leg')!;
  const mesh = hind.children.find((child) => child instanceof THREE.Mesh) as InstanceType<typeof THREE.Mesh>;
  const uv = mesh.geometry.getAttribute('uv');
  expect(uv.count).toBe(8);
  for (let i = 0; i < uv.count; i++) {
    expect(uv.getX(i)).toBeGreaterThanOrEqual(0);
    expect(uv.getX(i)).toBeLessThanOrEqual(1);
  }
  h.setPose({ controls: { walk: 1, walkAmount: 0.5, egg: 1 } });
  expect(fin.rotation.y).toBeCloseTo(-4 * Math.cos(5), 9);
  expect(h.object.getObjectByName('body')!.position.y).toBeCloseTo(22.9, 9);
  h.setPose({ controls: { onLand: 0, walkAmount: 0.5 } });
  expect(fin.rotation.y).toBe(0);
  expect(fin.rotation.z).toBeCloseTo(-0.25, 9);
  h.setPose({});
  expect(fin.rotation.z).toBe(0);
});

it('幼年鱿鱼八条触手在同一圆周，张角不改变枢轴和朝向', async () => {
  const { handle, textures } = make('minecraft:squid', { baby: true });
  const h = (await handle)!;
  expect(textures).toEqual(['minecraft:entity/squid/squid_baby']);
  expect(babyModelDef(ALL_ENTITY_MODELS['minecraft:squid']!)!.space).toEqual({ kind: 'entity', offset: [0, -0.35, 0] });
  h.setPose({ controls: { tentacles: 0.5 } });
  for (let i = 0; i < 8; i++) {
    const arm = h.object.getObjectByName('tentacle' + i)!;
    expect(Math.hypot(arm.position.x, arm.position.z)).toBeCloseTo(3, 9);
    expect(arm.position.y).toBe(18.5);
    expect(arm.rotation.x).toBeCloseTo(0.5, 9);
    expect(arm.rotation.y).toBeCloseTo((2 - i) * Math.PI / 4, 9);
  }
  h.setPose({});
  expect(h.object.getObjectByName('tentacle7')!.rotation.x).toBe(0);
});

it('发光鱿鱼用自己的幼年贴图，成年仍保留原来的尺寸与偏移', async () => {
  const baby = make('minecraft:glow_squid', { baby: true });
  const adult = make('minecraft:glow_squid', {});
  const h = (await baby.handle)!;
  const original = (await adult.handle)!;
  expect(baby.textures).toEqual(['minecraft:entity/squid/glow_squid_baby']);
  expect(adult.textures).toEqual(['minecraft:entity/squid/glow_squid']);
  expect(h.object.getObjectByName('tentacle0')!.position.x).toBe(3);
  expect(original.object.getObjectByName('tentacle0')!.position.x).toBe(5);
  expect(ALL_ENTITY_MODELS['minecraft:glow_squid']!.space).toEqual({ kind: 'entity', offset: [0, -0.7, 0] });
  h.setPose({ controls: { tentacles: 0.7 } });
  expect(h.object.getObjectByName('tentacle4')!.rotation.x).toBeCloseTo(0.7, 9);
});

it('幼海豚摆尾与俯仰，鼻子挂点随身体和部件微调一起动', async () => {
  const { handle, textures } = make('minecraft:dolphin', { baby: true });
  const calf = (await handle)!;
  expect(textures).toEqual(['minecraft:entity/dolphin/dolphin_baby']);
  calf.setPose({ controls: { moving: 1, age: 0 } });
  expect(calf.object.getObjectByName('tail')!.rotation.x).toBeCloseTo(-0.1, 9);
  expect(calf.object.getObjectByName('tail_fin')!.rotation.x).toBeCloseTo(-0.2, 9);
  calf.setPose({});
  expect(calf.object.getObjectByName('tail_fin')!.rotation.x).toBe(0);
  const h = (await createEntityHandle(
    { texture: async () => new THREE.DataTexture() }, 'minecraft:dolphin', { baby: true, items: { mainHand: 'minecraft:cod' } },
    () => undefined, undefined, async () => new THREE.Group(),
  ))!;
  const slot = h.object.getObjectByName('carry')!;
  const nose = h.object.getObjectByName('nose')!;
  expect(slot.parent).toBe(nose);
  const start = slot.getWorldPosition(new THREE.Vector3());
  expect(start.y).toBeCloseTo((24 - 21.5 - 1.25 - 0.5) / 16 + 0.001, 8);
  expect(start.z).toBeCloseTo((3.875 + 3.75 + 2) / 16, 8);
  h.setPose({ controls: { moving: 1, headPitch: 30 }, parts: { head: { y: 20 } } });
  const end = slot.getWorldPosition(new THREE.Vector3());
  expect(end.distanceTo(start)).toBeGreaterThan(0.1);
  expect(nose.worldToLocal(end).distanceTo(new THREE.Vector3(0, 0.5, -2))).toBeLessThan(1e-6);
  h.setPose({});
  expect(slot.getWorldPosition(new THREE.Vector3()).distanceTo(start)).toBeLessThan(1e-6);
});

it('幼狐睡觉藏腿，坐姿和蹲姿不会影响随后重复的步态', async () => {
  const { handle, textures } = make('minecraft:fox', { baby: true, variant: 'snow_sleeping' });
  const h = (await handle)!;
  expect(textures).toEqual(['minecraft:entity/fox/fox_snow_sleep_baby']);
  const withItem = (await createEntityHandle(
    { texture: async () => new THREE.DataTexture() }, 'minecraft:fox', { baby: true, items: { mainHand: 'minecraft:sweet_berries' } },
    () => undefined, undefined, async () => new THREE.Group(),
  ))!;
  const slot = withItem.object.getObjectByName('carry')!;
  expect(slot.parent!.name).toBe('nose');
  const awake = slot.getWorldPosition(new THREE.Vector3());
  withItem.setPose({ controls: { pose: 2, age: 4 } });
  expect(slot.getWorldPosition(new THREE.Vector3()).distanceTo(awake)).toBeGreaterThan(0.1);
  withItem.setPose({});
  expect(slot.getWorldPosition(new THREE.Vector3()).distanceTo(awake)).toBeLessThan(1e-6);
  const leg = h.object.getObjectByName('left_hind_leg')!;
  const head = h.object.getObjectByName('head')!;
  const stride = { controls: { walk: 1, walkAmount: 0.7, headYaw: 20 } };
  h.setPose(stride);
  const before = head.getWorldPosition(new THREE.Vector3());
  const step = leg.rotation.x;
  h.setPose({ controls: { pose: 2, age: 14 } });
  expect(leg.visible).toBe(false);
  h.setPose({ controls: { pose: 1 } });
  expect(leg.visible).toBe(true);
  expect(leg.rotation.x).toBeCloseTo(-Math.PI / 2, 8);
  h.setPose({ controls: { pose: 3, crouch: 3 } });
  const crouched = head.position.y;
  h.setPose({ controls: { pounce: 1, pitch: 10 } });
  expect(head.position.y).toBeLessThan(crouched);
  h.setPose(stride);
  expect(leg.rotation.x).toBeCloseTo(step, 8);
  expect(head.getWorldPosition(new THREE.Vector3()).distanceTo(before)).toBeLessThan(1e-6);
});
