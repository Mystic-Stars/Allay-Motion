// 手里拿的物品（ItemInHandLayer，主控 2026-12-11 批的接口）：物品模型的第三人称 display（左手的退回和镜像）、
// 挂在手上的放法、各渲染器的手和手臂姿势（骷髅端弓、灾厄村民什么时候画）、盾牌和弩、写法检查。
// 期望值按游戏 26.1.2 反编译核对的 ItemInHandLayer、ItemTransform 另写（仓库里不放代码原文）。
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { describe, expect, it } from 'vitest';
import { resolveItemModel, type ReadJson, type ResolvedItemModel } from '../../packages/assets/src/index';
import { createEntityHandle } from '../../packages/engine/src/entity';
import { ALL_ENTITY_MODELS } from '../../packages/engine/src/entity-models';
import { createHeldItemObject } from '../../packages/engine/src/held-item-object';
import { checkHeldItems, displayMatrix, handDisplayMatrix, handMatrix, THIRD_PERSON_DEFAULT } from '../../packages/engine/src/held-items';
import { createPlayerHandle } from '../../packages/engine/src/player-model';
import { EngineResources } from '../../packages/engine/src/resources';
import type { SetupContext } from '../../packages/template-sdk/src/index';

const THREE = (await import(pathToFileURL(createRequire(new URL('../../packages/engine/package.json', import.meta.url)).resolve('three')).href)) as SetupContext['THREE'];
type Matrix4 = InstanceType<typeof THREE.Matrix4>;
const closeMatrix = (a: Matrix4, b: Matrix4) => a.elements.forEach((v, i) => expect(v).toBeCloseTo(b.elements[i]!, 5));
const D = Math.PI / 180;

// 物品模型的假文件：数值照 26.1.2 原版的 item/generated、item/handheld、item/crossbow、item/shield 写
const FILES: Record<string, unknown> = {
  'assets/minecraft/models/item/generated.json': { parent: 'builtin/generated', display: { thirdperson_righthand: { rotation: [0, 0, 0], translation: [0, 3, 1], scale: [0.55, 0.55, 0.55] } } },
  'assets/minecraft/models/item/handheld.json': {
    parent: 'item/generated',
    display: {
      thirdperson_righthand: { rotation: [0, -90, 55], translation: [0, 4, 0.5], scale: [0.85, 0.85, 0.85] },
      thirdperson_lefthand: { rotation: [0, 90, -55], translation: [0, 4, 0.5], scale: [0.85, 0.85, 0.85] },
    },
  },
  'assets/minecraft/models/item/stick.json': { parent: 'item/handheld', textures: { layer0: 'item/stick' } },
  'assets/minecraft/models/item/apple.json': { parent: 'item/generated', textures: { layer0: 'item/apple' } },
  'assets/minecraft/models/item/crossbow.json': {
    parent: 'item/generated',
    textures: { layer0: 'item/crossbow_standby' },
    display: {
      thirdperson_righthand: { rotation: [-90, 0, -60], translation: [2, 0.1, -3], scale: [0.9, 0.9, 0.9] },
      thirdperson_lefthand: { rotation: [-90, 0, 30], translation: [2, 0.1, -3], scale: [0.9, 0.9, 0.9] },
    },
  },
  'assets/minecraft/models/item/shield.json': {
    gui_light: 'front',
    textures: { particle: 'block/dark_oak_planks' },
    display: {
      thirdperson_righthand: { rotation: [0, 90, 0], translation: [10, 6, -4], scale: [1, 1, 1] },
      thirdperson_lefthand: { rotation: [0, 90, 0], translation: [10, 6, 12], scale: [1, 1, 1] },
    },
  },
  'assets/minecraft/items/stick.json': { model: { type: 'minecraft:model', model: 'minecraft:item/stick' } },
  'assets/minecraft/items/apple.json': { model: { type: 'minecraft:model', model: 'minecraft:item/apple' } },
  'assets/minecraft/items/crossbow.json': { model: { type: 'minecraft:model', model: 'minecraft:item/crossbow' } },
  'assets/minecraft/items/shield.json': {
    model: {
      type: 'minecraft:condition',
      property: 'minecraft:using_item',
      on_false: { type: 'minecraft:special', base: 'minecraft:item/shield', model: { type: 'minecraft:shield' } },
      on_true: { type: 'minecraft:special', base: 'minecraft:item/shield', model: { type: 'minecraft:shield' } },
      transformation: { left_rotation: [0, 0, 0, 1], right_rotation: [0, 0, 0, 1], scale: [1, -1, -1], translation: [0, 0, 0] },
    },
  },
};
const read: ReadJson = async (path) => FILES[path] ?? null;
const models = new Map<string, ResolvedItemModel | null>();
const model = async (id: string) => {
  if (!models.has(id)) models.set(id, await resolveItemModel(id, read));
  return models.get(id)!;
};

/** 假资源栈：贴图都是 16×16 不透明的单色图，物品模型按上面的假文件解析 */
function fakeResources(): EngineResources {
  return new EngineResources(async (kind, id) => {
    if (kind === 'texture') return { kind: 'rgba', width: 16, height: 16, data: new Uint8Array(16 * 16 * 4).fill(255) };
    if (kind === 'item-model') {
      const data = await model(id);
      return data ? { kind: 'item-model', data } : null;
    }
    return null;
  }, () => undefined);
}
const tex = () => new THREE.DataTexture(new Uint8Array(4 * 64 * 64), 64, 64);

describe('物品模型的第三人称 display（ItemTransforms）', () => {
  it('沿 parent 链取；这一级没写左手、写了右手时左手用右手的；handheld 的左手是它自己写的', async () => {
    const apple = (await model('minecraft:apple'))!.model[0]!;
    expect(apple.thirdpersonRight).toEqual({ rotation: [0, 0, 0], translation: [0, 3, 1], scale: [0.55, 0.55, 0.55] });
    expect(apple.thirdpersonLeft).toEqual(apple.thirdpersonRight);
    const stick = (await model('minecraft:stick'))!.model[0]!;
    expect(stick.thirdpersonRight!.rotation).toEqual([0, -90, 55]);
    expect(stick.thirdpersonLeft!.rotation).toEqual([0, 90, -55]);
  });
  it('盾牌（special）取 base 模型的；弩取自己写的', async () => {
    const shield = (await model('minecraft:shield'))!.model[0]!;
    expect(shield.type).toBe('special');
    expect(shield.thirdpersonRight!.translation).toEqual([10, 6, -4]);
    expect(shield.thirdpersonLeft!.translation).toEqual([10, 6, 12]);
    const crossbow = (await model('minecraft:crossbow'))!.model[0]!;
    expect(crossbow.thirdpersonRight!.rotation).toEqual([-90, 0, -60]);
    expect(crossbow.thirdpersonLeft!.rotation).toEqual([-90, 0, 30]);
  });
});

describe('挂在手上的放法（ItemInHandLayer、ItemTransform.apply）', () => {
  it('左手：平移的 x、转角的 y 和 z 取反', () => {
    const d = { rotation: [10, 20, 30] as [number, number, number], translation: [1, 2, 3] as [number, number, number], scale: [0.5, 0.5, 0.5] as [number, number, number] };
    closeMatrix(handDisplayMatrix(d, 'left'), displayMatrix({ rotation: [10, -20, -30], translation: [-1, 2, 3], scale: [0.5, 0.5, 0.5] }));
    closeMatrix(handDisplayMatrix(d, 'right'), displayMatrix(d));
  });
  it('手臂坐标（像素）里：×16、X −90°、Y 180°、平移 (±1, 2, −10)/16 格；原点落在 (∓1, 10, −2) 像素', () => {
    const o = new THREE.Vector3().applyMatrix4(handMatrix('right'));
    // 先 Y 180° 成 (−1, 2, 10)，再 X −90° 成 (−1, 10, −2)
    expect([o.x, o.y, o.z].map((v) => Math.round(v * 1e6) / 1e6)).toEqual([-1, 10, -2]);
    const l = new THREE.Vector3().applyMatrix4(handMatrix('left'));
    expect([l.x, l.y, l.z].map((v) => Math.round(v * 1e6) / 1e6)).toEqual([1, 10, -2]);
  });
  it('盾牌按实体模型画、放法乘 base 模型的 display；弩按自己的 display；读不到模型的按原版 item/generated', async () => {
    const r = fakeResources();
    const shield = (await createHeldItemObject(r, 'minecraft:shield', 'left', () => undefined))!;
    expect(shield.name).toBe('held:left');
    closeMatrix(shield.matrix, handMatrix('left').multiply(handDisplayMatrix({ rotation: [0, 90, 0], translation: [10, 6, 12], scale: [1, 1, 1] }, 'left')));
    let meshes = 0;
    shield.traverse((o) => void (o instanceof THREE.Mesh && meshes++));
    expect(meshes).toBeGreaterThan(0);
    const crossbow = (await createHeldItemObject(r, { id: 'crossbow', enchanted: true }, 'right', () => undefined))!;
    closeMatrix(crossbow.matrix, handMatrix('right').multiply(displayMatrix({ rotation: [-90, 0, -60], translation: [2, 0.1, -3], scale: [0.9, 0.9, 0.9] })));
    const sword = (await createHeldItemObject(r, 'minecraft:iron_sword', 'right', () => undefined))!;
    closeMatrix(sword.matrix, handMatrix('right').multiply(displayMatrix(THIRD_PERSON_DEFAULT.item)));
  });
  it('写法检查：带命名空间的 ID 或 { id, enchanted }；别的抛 TypeError', () => {
    expect(checkHeldItems({ mainHand: 'minecraft:bow', offHand: { id: 'shield', enchanted: true } })).toEqual({ mainHand: 'minecraft:bow', offHand: { id: 'shield', enchanted: true } });
    expect(checkHeldItems(undefined)).toBeUndefined();
    expect(() => checkHeldItems({ mainHand: 'Minecraft:Bow' })).toThrow(TypeError);
    expect(() => checkHeldItems({ mainHand: { id: 'bow', glow: true } })).toThrow(TypeError);
    expect(() => checkHeldItems({ hand: 'bow' })).toThrow(TypeError);
  });
});

describe('各渲染器的手（translateToHand）和手臂姿势', () => {
  const held = async () => {
    const g = new THREE.Group();
    g.add(new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial()));
    return g;
  };
  const mob = (id: string, opts: Parameters<typeof createEntityHandle>[2], warns: string[] = []) => createEntityHandle({ texture: async () => tex() }, id, opts, (m) => warns.push(m), undefined, held);

  it('能拿东西的：人形怪几家和灾厄村民一家', () => {
    const ids = Object.entries(ALL_ENTITY_MODELS).flatMap(([id, d]) => (d.hands ? [id.replace('minecraft:', '')] : [])).sort();
    expect(ids).toEqual(['armor_stand', 'bogged', 'drowned', 'evoker', 'giant', 'husk', 'illusioner', 'parched', 'piglin', 'piglin_brute', 'pillager', 'skeleton', 'stray', 'vindicator', 'wither_skeleton', 'zombie', 'zombie_villager', 'zombified_piglin']);
  });

  it('僵尸：挂在右臂下，手臂照旧平举（游戏的人形怪拿东西是 EMPTY 姿势）', async () => {
    const plain = (await mob('minecraft:zombie', {}))!;
    const h = (await mob('minecraft:zombie', { items: { mainHand: 'minecraft:iron_sword' } }))!;
    const arm = h.object.getObjectByName('right_arm')!;
    expect(arm.children.some((c) => c.name === 'hand:right')).toBe(true);
    expect(arm.rotation.x).toBeCloseTo(plain.object.getObjectByName('right_arm')!.rotation.x, 9);
    expect(h.object.getObjectByName('hand:left')).toBeUndefined();
  });

  it('骷髅：枢轴往外 1 像素（换算到手臂坐标里）；主手拿弓、aggressive 时端弓，bow 写了 0 就不端', async () => {
    const h = (await mob('minecraft:skeleton', { items: { mainHand: 'minecraft:bow' } }))!;
    h.setPose({ controls: { aggressive: 1, headPitch: 10 } });
    const arm = h.object.getObjectByName('right_arm')!;
    expect(arm.rotation.x).toBeCloseTo(-Math.PI / 2 + 10 * D, 1);
    expect(arm.rotation.y).toBeCloseTo(-0.1, 9);
    const slot = h.object.getObjectByName('hand:right')!;
    // 挂在手臂下的位置转回父部件的坐标正好是 (1, 0, 0)：等于游戏把枢轴临时往外挪 1 像素
    expect(slot.position.clone().applyQuaternion(arm.quaternion).distanceTo(new THREE.Vector3(1, 0, 0))).toBeLessThan(1e-9);
    expect(slot.position.length()).toBeCloseTo(1, 9);
    h.setPose({ controls: { aggressive: 1, bow: 0 } });
    expect(arm.rotation.y).toBeCloseTo(-0.1, 9);
    expect(arm.rotation.x).toBeCloseTo(-Math.PI / 2, 1);
    const sword = (await mob('minecraft:skeleton', { items: { mainHand: 'minecraft:stone_sword' } }))!;
    sword.setPose({ controls: { aggressive: 1 } });
    // 没拿弓：两臂平举（y −0.1），和端弓的区别在左臂：端弓 y 0.5，平举 0.1
    expect(sword.object.getObjectByName('left_arm')!.rotation.y).toBeCloseTo(0.1, 9);
    h.setPose({ controls: { aggressive: 1 } });
    expect(h.object.getObjectByName('left_arm')!.rotation.y).toBeCloseTo(0.5, 9);
  });

  it('卫道士交叉双手时不画、唤魔者只在施法时画', async () => {
    const v = (await mob('minecraft:vindicator', { items: { mainHand: 'minecraft:iron_axe' } }))!;
    expect(v.object.getObjectByName('hand:right')!.visible).toBe(false);
    v.setPose({ controls: { armPose: 0 } });
    expect(v.object.getObjectByName('hand:right')!.visible).toBe(true);
    const e = (await mob('minecraft:evoker', { items: { mainHand: 'minecraft:totem_of_undying' } }))!;
    e.setPose({ controls: { armPose: 0 } });
    expect(e.object.getObjectByName('hand:right')!.visible).toBe(false);
    e.setPose({ controls: { armPose: 3 } });
    expect(e.object.getObjectByName('hand:right')!.visible).toBe(true);
  });

  it('不能拿东西的实体：记一条警告，照样有模型', async () => {
    const warns: string[] = [];
    const h = await mob('minecraft:creeper', { items: { mainHand: 'minecraft:stick' } }, warns);
    expect(h).not.toBeNull();
    expect(warns).toEqual(["minecraft:creeper can't hold items"]);
  });

  it('玩家：拿东西的手往前抬 18°；细手臂的枢轴往外 0.5 像素', async () => {
    const warns: string[] = [];
    const p = (await createPlayerHandle({ texture: async () => tex() }, null, { slim: true, items: { offHand: 'minecraft:shield' } }, (m) => warns.push(m), held))!;
    p.setPose({});
    const left = p.object.getObjectByName('hand:left')!;
    expect(left.parent!.rotation.x).toBeCloseTo(-Math.PI / 10, 9);
    expect(left.position.x).toBeCloseTo(-0.5, 9);
    expect(p.object.getObjectByName('hand:right')).toBeUndefined();
    expect(warns).toEqual([]);
  });
});

describe('嘴里、爪子里的（HoldingEntityRenderState：狐狸、海豚、熊猫）', () => {
  const ground = async () => {
    const g = new THREE.Group();
    g.name = 'thing';
    return g;
  };
  const make = (id: string, warns: string[] = [], items: Parameters<typeof checkHeldItems>[0] = { mainHand: 'minecraft:sweet_berries' }) =>
    createEntityHandle({ texture: async () => tex() }, id, { items } as Parameters<typeof createEntityHandle>[2], (m) => warns.push(m), undefined, (_item, at) => (at === 'ground' ? ground() : Promise.resolve(null)));
  const origin = (h: NonNullable<Awaited<ReturnType<typeof make>>>) => new THREE.Vector3().applyMatrix4(h.object.getObjectByName('carry')!.matrix);

  it('狐狸：头的位置、转 headYaw/headPitch，再挪 (0.06, 0.27, −0.5) 格；睡着换一套', async () => {
    const h = (await make('minecraft:fox'))!;
    h.setPose({ controls: { headYaw: 30 } });
    const head = h.object.getObjectByName('head')!.position;
    const expect0 = new THREE.Vector3(0.96, 4.32, -8).applyAxisAngle(new THREE.Vector3(0, 1, 0), 30 * D).add(head);
    expect(origin(h).distanceTo(expect0)).toBeLessThan(1e-6);
    h.setPose({ controls: { pose: 2 } });
    const head2 = h.object.getObjectByName('head')!.position;
    expect(origin(h).distanceTo(new THREE.Vector3(7.36, 4.16, 3.52).add(head2))).toBeLessThan(1e-6);
  });

  it('海豚：低头、抬头时位置不同', async () => {
    const h = (await make('minecraft:dolphin'))!;
    h.setPose({});
    expect(origin(h).toArray().map((v) => Math.round(v * 1e6) / 1e6)).toEqual([0, 16, -16]);
    h.setPose({ controls: { headPitch: -30 } });
    expect(origin(h).toArray().map((v) => Math.round(v * 1e6) / 1e6)).toEqual([0, 12, -12]);
    h.setPose({ controls: { headPitch: 30 } });
    expect(origin(h).toArray().map((v) => Math.round(v * 1e6) / 1e6)).toEqual([0, 22.4, -14.4]);
  });

  it('熊猫：坐着、没受惊才画；eating 时按 age 动', async () => {
    const warns: string[] = [];
    const h = (await make('minecraft:panda', warns, { mainHand: 'minecraft:bamboo', offHand: 'minecraft:stick' }))!;
    expect(warns).toEqual(["minecraft:panda only holds items in its mouth (mainHand)"]);
    h.setPose({});
    expect(h.object.getObjectByName('carry')!.visible).toBe(false);
    h.setPose({ controls: { sit: 1 } });
    expect(h.object.getObjectByName('carry')!.visible).toBe(true);
    expect(origin(h).toArray().map((v) => Math.round(v * 1e6) / 1e6)).toEqual([1.6, 22.4, -9.6]);
    h.setPose({ controls: { sit: 1, scared: 1 } });
    expect(h.object.getObjectByName('carry')!.visible).toBe(false);
    h.setPose({ controls: { sit: 1, eating: 1, age: 1 } });
    const s = Math.sin(0.6);
    const o = origin(h);
    expect(o.y).toBeCloseTo((1.4 - 0.09 * s) * 16, 6);
    expect(o.z).toBeCloseTo((-0.6 - 0.2 * s - 0.2) * 16, 6);
  });

  it('ground 的放法：换成格、乘物品模型的 ground display（读不到模型的按原版 item/generated）', async () => {
    const o = (await createHeldItemObject(fakeResources(), 'minecraft:iron_sword', 'ground', () => undefined))!;
    expect(o.name).toBe('held:ground');
    closeMatrix(o.matrix, new THREE.Matrix4().makeScale(16, 16, 16).multiply(displayMatrix({ rotation: [0, 0, 0], translation: [0, 2, 0], scale: [0.5, 0.5, 0.5] })));
  });
});
