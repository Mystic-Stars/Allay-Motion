// 不是生物的实体（docs/entity-models.md“物体”）：箭、三叉戟、船、矿车、盔甲架、展示框、点燃的 TNT、经验球。
// 写法同 entity-models.ts：部件和长方体按公开的贴图布局写，数值用游戏 26.4 本机核对过（只核对数值和规则，不抄代码），贴图运行时从资源栈取。
// 放法：正面朝 +z。箭和三叉戟的原点在扎进去的那一头附近（游戏实体的位置），别的底面中心在原点。
import type { ModelBox, ModelPart, Vec3 } from './box-model';
import type { EntityModelDef, ModelLayer } from './entity-models';

const PI = Math.PI;
const box = (uv: [number, number], from: Vec3, size: Vec3, more: Partial<ModelBox> = {}): ModelBox => ({ uv, from, size, ...more });
/** 贴图 ID 写成这个是一像素的纯白，不用资源栈里的图 */
export const WHITE_TEXTURE = '#white';

// ---- 箭（ArrowModel、ArrowRenderer）：两片十字交叉的面加尾羽，整体 0.9 倍，飞的方向是模型的 +x ----
const shaft = box([0, 0], [-12, -2, 0], [16, 4, 0], { uvScale: [1, 1.25] });
const ARROW: EntityModelDef = {
  id: 'minecraft:arrow',
  texSize: [32, 32],
  variants: { normal: 'minecraft:entity/projectiles/arrow', spectral: 'minecraft:entity/projectiles/arrow_spectral', tipped: 'minecraft:entity/projectiles/arrow_tipped' },
  space: { kind: 'raw' },
  parts: [{
    name: 'body', pivot: [0, 0, 0], rotation: [0, -PI / 2, 0], scale: 0.9, boxes: [],
    children: [
      { name: 'back', pivot: [-11, 0, 0], rotation: [PI / 4, 0, 0], scale: 0.8, boxes: [box([0, 0], [0, -2.5, -2.5], [0, 5, 5])] },
      { name: 'cross_1', pivot: [0, 0, 0], rotation: [PI / 4, 0, 0], boxes: [shaft] },
      { name: 'cross_2', pivot: [0, 0, 0], rotation: [(3 * PI) / 4, 0, 0], boxes: [shaft] },
    ],
  }],
  controls: {},
};

// ---- 三叉戟（TridentModel、ThrownTridentRenderer）：叉尖是模型的 −y ----
const TRIDENT: EntityModelDef = {
  id: 'minecraft:trident',
  texSize: [32, 32],
  variants: { default: 'minecraft:entity/trident/trident' },
  space: { kind: 'raw' },
  parts: [{
    name: 'body', pivot: [0, 0, 0], rotation: [0, -PI / 2, 0], boxes: [],
    children: [{
      name: 'pole', pivot: [0, 0, 0], rotation: [0, 0, PI / 2],
      boxes: [box([0, 6], [-0.5, 2, -0.5], [1, 25, 1]), box([4, 0], [-1.5, 0, -0.5], [3, 2, 1]), box([4, 3], [-2.5, -3, -0.5], [1, 4, 1]), box([0, 0], [-0.5, -4, -0.5], [1, 4, 1]), box([4, 3], [1.5, -3, -0.5], [1, 4, 1], { mirror: true })],
    }],
  }],
  controls: {},
};

// ---- 船、筏子（BoatModel、RaftModel、AbstractBoatRenderer）：船头是模型的 +x；带箱子的贴图高一倍 ----
export const BOAT_WOODS = ['oak', 'spruce', 'birch', 'jungle', 'acacia', 'dark_oak', 'mangrove', 'cherry', 'pale_oak', 'poplar', 'bamboo'] as const;
function boatParts(raft: boolean, chest: boolean): ModelPart[] {
  const fit = chest ? { uvScale: [1, 0.5] as const } : {};
  const b = (uv: [number, number], from: Vec3, size: Vec3) => box(uv, from, size, fit);
  const c = (uv: [number, number], from: Vec3, size: Vec3) => box(uv, from, size, { uvScale: [1, 0.5] });
  const hull: ModelPart[] = raft
    ? [{ name: 'bottom', pivot: [0, -2.1, 1], rotation: [PI / 2, 0, 0], boxes: [b([0, 0], [-14, -11, -4], [28, 20, 4]), b([0, 0], [-14, -9, -8], [28, 16, 4])] }]
    : [
        { name: 'bottom', pivot: [0, 3, 1], rotation: [PI / 2, 0, 0], boxes: [b([0, 0], [-14, -9, -3], [28, 16, 3])] },
        { name: 'back', pivot: [-15, 4, 4], rotation: [0, (PI * 3) / 2, 0], boxes: [b([0, 19], [-13, -7, -1], [18, 6, 2])] },
        { name: 'front', pivot: [15, 4, 0], rotation: [0, PI / 2, 0], boxes: [b([0, 27], [-8, -7, -1], [16, 6, 2])] },
        { name: 'right', pivot: [0, 4, -9], rotation: [0, PI, 0], boxes: [b([0, 35], [-14, -7, -1], [28, 6, 2])] },
        { name: 'left', pivot: [0, 4, 9], boxes: [b([0, 43], [-14, -7, -1], [28, 6, 2])] },
      ];
  const y = raft ? -4 : -5;
  const paddle = (uv: [number, number], x: number): ModelBox[] => [b(uv, [-1, 0, -5], [2, 2, 18]), b(uv, [x, -3, 8], [1, 6, 7])];
  const top = raft ? -5.1 : 0;
  return [{
    name: 'hull', pivot: [0, 0, 0], rotation: [0, PI / 2, 0], boxes: [],
    children: [
      ...hull,
      { name: 'left_paddle', pivot: [3, y, 9], rotation: [0, 0, PI / 16], boxes: paddle(raft ? [0, 24] : [62, 0], -1.001) },
      { name: 'right_paddle', pivot: [3, y, -9], rotation: [0, PI, PI / 16], boxes: paddle(raft ? [40, 24] : [62, 20], 0.001) },
      { name: 'chest_bottom', pivot: [-2, -5 + top, -6], rotation: [0, -PI / 2, 0], boxes: chest ? [c([0, 76], [0, 0, 0], [12, 8, 12])] : [] },
      { name: 'chest_lid', pivot: [-2, -9 + top, -6], rotation: [0, -PI / 2, 0], boxes: chest ? [c([0, 59], [0, 0, 0], [12, 4, 12])] : [] },
      { name: 'chest_lock', pivot: [-1, -6 + top, -1], rotation: [0, -PI / 2, 0], boxes: chest ? [c([0, 59], [0, 0, 0], [2, 4, 1])] : [] },
    ],
  }];
}
const mix = (a: number, b: number, k: number) => a + (b - a) * k;
/** 划桨（AbstractBoatModel.animatePaddle）：每刻走 π/8 */
const paddle = (time: number): [number, number] => [mix(-PI / 3, -PI / 12, (Math.sin(-time) + 1) / 2), mix(-PI / 4, PI / 4, (Math.sin(-time + 1) + 1) / 2)];
const boatVariants = BOAT_WOODS.flatMap((wood) => [[wood, `minecraft:entity/boat/${wood}`], [`${wood}/chest`, `minecraft:entity/chest_boat/${wood}`]] as const);
const BOAT: EntityModelDef = {
  id: 'minecraft:boat',
  texSize: [128, 64],
  variants: Object.fromEntries(boatVariants),
  space: { kind: 'skull', offset: [0, 0.375, 0] },
  parts: boatParts(false, false),
  variantParts: Object.fromEntries(boatVariants.map(([v]) => [v, boatParts(v.startsWith('bamboo'), v.endsWith('/chest'))])),
  controls: { rowLeft: 0, rowRight: 0 },
  apply(c, p) {
    const [lx, ly] = paddle(c.rowLeft ?? 0);
    const [rx, ry] = paddle(c.rowRight ?? 0);
    p.left_paddle!.rotation[0] = lx;
    p.left_paddle!.rotation[1] = ly;
    p.right_paddle!.rotation[0] = rx;
    p.right_paddle!.rotation[1] = PI - ry;
  },
};

// ---- 矿车（MinecartModel、AbstractMinecartRenderer）：长边是模型的 x；里面的方块 0.75 倍 ----
const wall = [box([0, 0], [-8, -9, -1], [16, 8, 2])];
const inCart = (offset: number): Vec3 => [0, -(0.375 + ((offset - 8) / 16) * 0.75), 0];
/** 箱子的三块（底、盖、锁）按关着的样子放，坐标 y 朝上、方块占 0–16 */
const CHEST_BOXES = [box([0, 19], [1, 0, 1], [14, 10, 14]), box([0, 0], [1, 9, 1], [14, 5, 14]), box([0, 0], [7, 7, 15], [2, 4, 1])];
const MINECART: EntityModelDef = {
  id: 'minecraft:minecart',
  texSize: [64, 32],
  variants: Object.fromEntries(['empty', 'chest', 'furnace', 'hopper', 'tnt'].map((v) => [v, 'minecraft:entity/minecart/minecart'])),
  space: { kind: 'skull', offset: [0, 0.375, 0] },
  parts: [{
    name: 'cart', pivot: [0, 0, 0], rotation: [0, PI / 2, 0], boxes: [],
    children: [
      { name: 'bottom', pivot: [0, 4, 0], rotation: [PI / 2, 0, 0], boxes: [box([0, 10], [-10, -8, -1], [20, 16, 2])] },
      { name: 'front', pivot: [-9, 4, 0], rotation: [0, (PI * 3) / 2, 0], boxes: wall },
      { name: 'back', pivot: [9, 4, 0], rotation: [0, PI / 2, 0], boxes: wall },
      { name: 'left', pivot: [0, 4, -7], rotation: [0, PI, 0], boxes: wall },
      { name: 'right', pivot: [0, 4, 7], boxes: wall },
      // 箱子不是方块模型，用箱子自己的贴图画一份
      { name: 'cargo', pivot: [-6, 0, 6], rotation: [PI, 0, 0], scale: 0.75, boxes: [] },
    ],
  }],
  layers: [{ texture: { chest: 'minecraft:entity/chest/normal' }, texSize: [64, 64], boxes: { cargo: CHEST_BOXES } }],
  blocks: {
    block: { furnace: 'minecraft:furnace[facing=north,lit=false]', hopper: 'minecraft:hopper[enabled=true,facing=down]', tnt: 'minecraft:tnt[unstable=false]' },
    at: [
      { part: 'cart', only: ['furnace', 'tnt'], ops: [{ t: inCart(6) }, { s: [0.75, -0.75, -0.75] }] },
      { part: 'cart', only: ['hopper'], ops: [{ t: inCart(1) }, { s: [0.75, -0.75, -0.75] }] },
    ],
  },
  controls: {},
};

// ---- 盔甲架（ArmorStandModel）：腿的枢轴照盔甲模型的 11（盔甲才穿得正），木条的位置不变 ----
const ARMOR_STAND: EntityModelDef = {
  id: 'minecraft:armor_stand',
  armor: 'humanoid',
  hands: { right: { part: 'right_arm' }, left: { part: 'left_arm' } },
  head: { yOffset: 0, skullYOffset: 0, horizontalScale: 1 },
  texSize: [64, 64],
  variants: { normal: 'minecraft:entity/armorstand/armorstand', small: 'minecraft:entity/armorstand/armorstand' },
  variantScale: { small: 0.5 },
  space: { kind: 'entity' },
  parts: [
    { name: 'head', pivot: [0, 1, 0], boxes: [box([0, 0], [-1, -7, -1], [2, 7, 2])] },
    {
      name: 'body', pivot: [0, 0, 0],
      boxes: [box([0, 26], [-6, 0, -1.5], [12, 3, 3]), box([16, 0], [-3, 3, -1], [2, 7, 2]), box([48, 16], [1, 3, -1], [2, 7, 2]), box([0, 48], [-4, 10, -1], [8, 2, 2])],
    },
    { name: 'right_arm', pivot: [-5, 2, 0], boxes: [box([24, 0], [-2, -2, -1], [2, 12, 2])] },
    { name: 'left_arm', pivot: [5, 2, 0], boxes: [box([32, 16], [0, -2, -1], [2, 12, 2], { mirror: true })] },
    { name: 'right_leg', pivot: [-1.9, 11, 0], boxes: [box([8, 0], [-1, 1, -1], [2, 11, 2])] },
    { name: 'left_leg', pivot: [1.9, 11, 0], boxes: [box([40, 16], [-1, 1, -1], [2, 11, 2], { mirror: true })] },
    { name: 'base_plate', pivot: [0, 12, 0], boxes: [box([0, 32], [-6, 11, -6], [12, 1, 12])] },
  ],
  controls: { arms: 1, basePlate: 1 },
  apply(c, p) {
    // 手臂的木条不画时，袖子和手里的东西照画（游戏也是这样）
    p.right_arm!.skipDraw = p.left_arm!.skipDraw = !c.arms;
    p.base_plate!.visible = Boolean(c.basePlate);
  },
};

// ---- 展示框（ItemFrameRenderer）：框是方块模型，挂在 −z 那边的墙上；物品按 fixed 的 display 缩一半贴在框里 ----
const ITEM_FRAME: EntityModelDef = {
  id: 'minecraft:item_frame',
  texSize: [16, 16],
  variants: { normal: 'minecraft:block/item_frame', glow: 'minecraft:block/glow_item_frame' },
  space: { kind: 'raw' },
  parts: [{ name: 'frame', pivot: [0, 0, 0], boxes: [] }],
  blocks: {
    block: { normal: 'minecraft:item_frame[map=false]', glow: 'minecraft:glow_item_frame[map=false]' },
    at: [{ part: 'frame', ops: [{ t: [0, 0.375, 0.46875] }, { ry: 180 }] }],
  },
  controls: { turn: 0 },
  carryPart: 'frame',
  carryAs: 'fixed',
  carry: (c) => [{ t: [0, 6, 0.5] }, { ry: PI }, { rz: ((c.turn ?? 0) * PI) / 4 }],
};

// ---- 点燃的 TNT（TntRenderer）：80 刻的引信，每 5 刻闪一次白，最后 10 刻鼓起来 ----
const FUSE = 80;
const lit = (c: Readonly<Record<string, number>>) => ((c.lit ?? 0) > 0 ? Math.max(0, FUSE - c.lit!) : null);
const flash: ModelLayer = {
  texture: WHITE_TEXTURE,
  texSize: [1, 1],
  kind: 'emissive',
  boxes: { block: [box([0, 0], [-8, -8, -8], [16, 16, 16], { grow: 0.02, uvScale: [1 / 64, 1 / 32] })] },
  opacity: (c) => {
    const left = lit(c);
    return left !== null && Math.floor(left / 5) % 2 === 0 ? 0.75 : 0;
  },
};
const TNT: EntityModelDef = {
  id: 'minecraft:tnt',
  texSize: [16, 16],
  variants: { default: 'minecraft:block/tnt_side' },
  space: { kind: 'skull' },
  parts: [{ name: 'block', pivot: [0, -8, 0], boxes: [] }],
  blocks: { block: { default: 'minecraft:tnt[unstable=false]' }, at: [{ part: 'block', ops: [{ s: [1, -1, -1] }] }] },
  layers: [flash],
  controls: { lit: 0 },
  apply(c, p) {
    const left = lit(c);
    const k = left === null ? 0 : Math.min(1, Math.max(0, 1 - left / 10)) ** 4;
    p.block!.scale = [1 + k * 0.3, 1 + k * 0.3, 1 + k * 0.3];
  },
};

// ---- 经验球（ExperienceOrbRenderer）：总是正对镜头的一片（由摆它的一方转），颜色在黄绿之间变 ----
/** 从小到大，贴图上 4 × 4 格里的第几格 */
const ORBS = { small: 0, medium: 3, large: 6, huge: 10 } as const;
const orbLayers = Object.entries(ORBS).map(([size, icon]): ModelLayer => ({
  texture: { [size]: 'minecraft:entity/experience/experience_orb' },
  texSize: [64, 64],
  kind: 'emissive',
  opacity: () => 0.75,
  tintOf: (c) => {
    const t = (c.age ?? 0) / 2;
    const hex = (v: number) => Math.round(Math.min(1, Math.max(0, v)) * 255).toString(16).padStart(2, '0');
    return `#${hex((Math.sin(t) + 1) * 0.5)}ff${hex((Math.sin(t + (PI * 4) / 3) + 1) * 0.1)}`;
  },
  boxes: { orb: [box([(icon % 4) * 4.8, Math.floor(icon / 4) * 4.8], [-2.4, -2.4, 0], [4.8, 4.8, 0], { uvScale: [16 / 4.8, 16 / 4.8], hide: ['south'] })] },
}));
const EXPERIENCE_ORB: EntityModelDef = {
  id: 'minecraft:experience_orb',
  texSize: [64, 64],
  variants: Object.fromEntries(Object.keys(ORBS).map((k) => [k, 'minecraft:entity/experience/experience_orb'])),
  space: { kind: 'skull' },
  parts: [{ name: 'orb', pivot: [0, 0, 0], boxes: [] }],
  layers: orbLayers,
  controls: { age: 0 },
};

export const OBJECT_MODELS: Readonly<Record<string, EntityModelDef>> = Object.fromEntries([ARROW, TRIDENT, BOAT, MINECART, ARMOR_STAND, ITEM_FRAME, TNT, EXPERIENCE_ORB].map((d) => [d.id, d]));
