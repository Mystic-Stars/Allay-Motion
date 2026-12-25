// 生物和方块实体模型的数据（F5，docs/decisions.md“生物和方块实体模型的接口”，进度见 docs/entity-models.md）。
// 每种实体一份部件树（box-model.ts 的格式）：数值按公开的贴图布局写，用游戏 26.1.2 本机核对过（只核对数值和规则，不抄代码）。
// 贴图运行时从资源栈取（硬性规则 1）。控制量的公式写成我们自己的函数：模板每帧按 t 给控制量，画面是时间的纯函数。
import type { ModelBox, ModelPart, Vec3 } from './box-model';
import { OBJECT_MODELS } from './object-models';
import { applyKeyframes, degreeVec, posVec, scaleVec, type KeyframeAnimationDef } from './keyframes';

/** 模型空间到实体坐标（1 格 = 1 单位，底面中心在原点，y 朝上，正面朝 +z）的放法 */
export type ModelSpace =
  /** 生物：模型像素 y 朝下、正面朝 −z，脚底在 y = 24（和玩家模型一样再往上挪 0.001 格）；scale 是整体缩放，offset 是缩放后再整体挪的格数（x、y、z，y 朝上、+z 朝前；鱿鱼往下、末影龙往后） */
  | { kind: 'entity'; scale?: number; offset?: readonly [number, number, number] }
  /** 方块实体，y 朝上、正面朝 +z，方块占 (0, 0, 0)–(16 × width, 16, 16)（箱子；大箱子 width = 2） */
  | { kind: 'block-up'; width?: number }
  /** 方块实体，y 朝下，方块底面在 y = 24、x 和 z 以 0 为中心（潜影盒） */
  | { kind: 'block-down' }
  /**
   * 头颅：模型像素 y 朝下、正面朝 −z，底面在 y = 0、x 和 z 以 0 为中心（游戏放在地上的头颅、物品里的头颅都是这样转半圈放的）。
   * 旗帜、盾牌也这样放：scale 是整体缩放（旗帜 2/3），offset 是缩放后再挪的格数（盾牌往上挪到底边着地）
   */
  | { kind: 'skull'; scale?: number; offset?: readonly [number, number, number] }
  /** 只按游戏原样的模型坐标（像素 /16），由调用方放（床、旗帜、盾牌：物品和方块的放法各自写在用的地方） */
  | { kind: 'raw' };

export interface PartState {
  rotation: [number, number, number];
  position: [number, number, number];
  /** 不写是显示（灾厄村民交叉的手臂和分开的手臂二选一） */
  visible?: boolean;
  /** 只藏这个部件自己的长方体，子部件照画（游戏的 ModelPart.skipDraw：犰狳缩进壳里） */
  skipDraw?: boolean;
  /** 部件（连同子部件）三个方向的缩放，不写是初始的缩放（关键帧的缩放通道改它：青蛙叫） */
  scale?: [number, number, number];
}

/**
 * 叠在本体上的一层（同一套部件，跟着姿势动）：自己的贴图和长方体，按部件名挂到本体的部件上。
 * kind：cutout 和本体一样；eyes 不受光、加法混合（蜘蛛、末影人的眼睛）；translucent 半透明（史莱姆的外壳）；
 * emissive 不受光、按贴图的透明度叠上去，再乘 opacity（监守者的发光部分）
 */
export interface ModelLayer {
  /** 贴图 ID，或 变种 → 贴图 ID（没列出的变种不画这一层） */
  texture: string | Readonly<Record<string, string>>;
  texSize: readonly [number, number];
  boxes: Readonly<Record<string, readonly ModelBox[]>>;
  kind?: 'cutout' | 'eyes' | 'translucent' | 'emissive';
  /** 这一层的不透明度（0–1），按控制量算；不写是 1 */
  opacity?(c: Readonly<Record<string, number>>): number;
  /** 可以用 EntityOptions.color 染色（羊毛），这是不写时的颜色；eyes 层是乘上的颜色（充能苦力怕的电流是灰色 #808080） */
  tint?: string;
  /** 按控制量算的颜色（#RRGGBB，热带鱼的花纹色、经验球），每次 setPose 时算；eyes 层不认 */
  tintOf?(c: Readonly<Record<string, number>>): string;
  /**
   * 贴图滚动（游戏的 OffsetTextureTransform）：贴图坐标（0–1，v 朝下）加上 (control · u mod 1, control · v mod 1)，
   * control 是控制量的名字（一般是 age，tick）；贴图按重复取样
   */
  scroll?: { control: string; u: number; v: number };
}

/** PoseStack 的一步：平移（格）、绕 y 转（度，Axis.YP）、缩放 */
export type PoseOp = { t: Vec3 } | { ry: number } | { s: Vec3 };

/**
 * 渲染器整体的一步（LivingEntityRenderer.setupRotations 里身体朝向之后、模型翻转之前；scale() 里的整体缩放也算）：
 * 游戏那时的坐标（格、y 朝上，正面朝 −z），转角是度（Axis.XP / YP / ZP），s 是等比缩放
 */
export type RootOp = { t: Vec3 } | { rx: number } | { ry: number } | { rz: number } | { s: number };

/**
 * 一只手（模型的 translateToHand）：挂在 part 上；shift 是游戏临时挪的枢轴（像素，父部件坐标里：骷髅的手臂往外 1 像素），
 * 挂上去以后再按 ItemInHandLayer 的放法（见 held-items.ts）
 */
export interface HandAnchor {
  part: string;
  shift?: Vec3;
}
export interface EntityHands {
  right: HandAnchor;
  left: HandAnchor;
  /** 什么时候画手里的东西（卫道士只在 aggressive 时……），按控制量；不写是总画 */
  when?(c: Readonly<Record<string, number>>): boolean;
}

/**
 * CustomHeadLayer.Transforms：yOffset（戴物品时头上再挪多少格）、skullYOffset（戴头颅时挪多少格）、horizontalScale（水平缩放）。
 * 游戏的水平缩放乘在整个模型外面，这里乘在头部件里（猪灵 1.0019531，差别看不出来）
 */
export interface HeadTransforms {
  yOffset: number;
  skullYOffset: number;
  horizontalScale: number;
}
export const HEAD_DEFAULT: HeadTransforms = { yOffset: 0, skullYOffset: 0, horizontalScale: 1 };
/** 猪灵一家（PiglinRenderer.PIGLIN_CUSTOM_HEAD_TRANSFORMS） */
const PIGLIN_HEAD: HeadTransforms = { yOffset: 0, skullYOffset: 0, horizontalScale: 1.0019531 };
/** 村民、僵尸村民（VillagerRenderer.CUSTOM_HEAD_TRANSFORMS） */
const VILLAGER_HEAD: HeadTransforms = { yOffset: -0.1171875, skullYOffset: -0.07421875, horizontalScale: 1 };

/** EntityModelDef.carry 的一步：平移（像素）或绕轴转（弧度），按顺序右乘 */
export type CarryOp = { t: Vec3 } | { rx: number } | { ry: number } | { rz: number };

/** 人形怪穿盔甲用哪一套网格（见 player-armor.ts 的 mobArmorBoxes） */
export type MobArmorKind = 'humanoid' | 'piglin' | 'zombie_villager';

export interface EntityModelDef {
  id: string;
  /** 能穿盔甲的人形怪（HumanoidArmorLayer）：EntityOptions.armor 按这一套网格挂到部件上；不写的实体不认 armor */
  armor?: MobArmorKind;
  /** 能拿东西的（ItemInHandLayer、模型的 translateToHand）：两只手挂在哪个部件上；不写的实体不认 EntityOptions.items */
  hands?: EntityHands;
  /** 能在头上戴物品的（CustomHeadLayer，挂在 head 部件上）：渲染器给的 Transforms；不写的实体不认 armor.head 的 { item } */
  head?: HeadTransforms;
  /**
   * 嘴里、爪子里叼着的（主手的物品按 ground 的 display 画）：相对挂点的一串变换（像素、y 朝下，同部件），
   * 按控制量和部件当时的位置（at）算；返回 null 是这时不画
   */
  carry?(c: Readonly<Record<string, number>>, at: (part: string) => Vec3): readonly CarryOp[] | null;
  /** 叼着的物品跟随哪个部件。不写时相对模型根。 */
  carryPart?: string;
  /** 按物品模型的哪种 display 放，不写是 ground；fixed 是展示框里的（再缩一半） */
  carryAs?: 'ground' | 'fixed';
  texSize: readonly [number, number];
  /** 变种 → 贴图 ID（第一个是默认） */
  variants: Readonly<Record<string, string>>;
  space: ModelSpace;
  parts: readonly ModelPart[];
  /** 有的变种部件不一样（冷、暖地区的牛猪鸡）：变种 → 整套部件，部件名和 parts 一致 */
  variantParts?: Readonly<Record<string, readonly ModelPart[]>>;
  /** 控制量的名字和默认值 */
  controls: Readonly<Record<string, number>>;
  layers?: readonly ModelLayer[];
  /** 变种另有整体缩放（史莱姆的大小） */
  variantScale?: Readonly<Record<string, number>>;
  /** 有图案的（旗帜、盾牌）：变种是底色时按 EntityOptions.patterns 叠图案层，贴图在 entity/<dir>/<图案名>，叠在这些长方体上 */
  patterns?: { dir: 'banner' | 'shield'; boxes: Readonly<Record<string, readonly ModelBox[]>> };
  /**
   * 挂在模型上的方块模型（哞菇背上的蘑菇）：block 是 变种 → 方块 ID；at 里每一个放一份，part 是挂在哪个部件里（不写是模型的根），
   * ops 是游戏 PoseStack 的写法（格为单位，模型空间 y 朝下；按顺序右乘），方块是中心在原点、边长 1 的 ctx.resources.block()。幼年不画
   */
  blocks?: { block: Readonly<Record<string, string>>; at: readonly { part?: string; ops: readonly PoseOp[]; /** 只有这几个变种放 */ only?: readonly string[] }[] };
  /** 按控制量改部件（在初始的枢轴、转角上改；转角是弧度，位置是模型像素） */
  apply?(c: Readonly<Record<string, number>>, parts: Record<string, PartState>): void;
  /** 本体按控制量算的乘色（#RRGGBB，热带鱼的底色，游戏的 getModelTint），每次 setPose 时算 */
  tint?(c: Readonly<Record<string, number>>): string;
  /**
   * 整个模型画几份、各挪多少（格，实体坐标：y 朝上，不随身体朝向转，同游戏在 PoseStack 最外面 translate）：幻术师隐身时的分身。
   * 返回空数组是照常只画一份；最多 MAX_ENTITY_COPIES 份。第一份就是模型本身，其余是同一套几何、姿势同步的复制
   */
  copies?(c: Readonly<Record<string, number>>): readonly Vec3[];
  /** 渲染器整体的变换（熊猫坐、躺、打滚，狐狸扑，大幻翼），按控制量算；按顺序右乘 */
  rootPose?(c: Readonly<Record<string, number>>): readonly RootOp[];
  /**
   * 幼年的专门模型（游戏的 AdultAndBabyModelPair、Baby*Model，按原大小画，不再整体缩小）：写了的项盖过成年的。
   * 不写 variants 时贴图是成年的 ID 加 `_baby`；layers、variantParts、blocks 不继承（幼年不画鞍这些层）。没有这一项的实体幼年仍整体缩小一半
   */
  baby?: BabyModelDef;
  /** 整个模型换过的生物（兔子）：资源栈里只有旧版本的贴图时用的旧模型，写了的项盖过现在的。只改名或挪了贴图位置的不写在这里，见 entity-textures.ts */
  older?: Partial<Omit<EntityModelDef, 'id' | 'baby' | 'older' | 'variants'>> &
    Pick<EntityModelDef, 'variants'> & {
      /** 贴图名没变、只有布局变了时（蝙蝠）：贴图上这一点（0–1，v 朝下）在旧布局里不透明、在现在的布局里透明，凭它认出是旧的 */
      opaqueAt?: readonly [number, number];
    };
}

/** EntityModelDef.baby：盖过成年定义的那些项 */
export type BabyModelDef = Partial<Omit<EntityModelDef, 'id' | 'baby' | 'older'>>;

/** 旧版本素材用的完整定义（见 EntityModelDef.older）；模型没换过的返回 null */
export function olderModelDef(def: EntityModelDef): EntityModelDef | null {
  if (!def.older) return null;
  const { baby: _baby, older, ...current } = def;
  const { opaqueAt: _opaqueAt, ...model } = older;
  return { ...current, ...model };
}

/** 幼年用的完整定义（见 EntityModelDef.baby）；没有专门模型的返回 null */
export function babyModelDef(def: EntityModelDef): EntityModelDef | null {
  if (!def.baby) return null;
  const { layers: _layers, variantParts: _variantParts, blocks: _blocks, older: _older, baby, ...adult } = def;
  return { ...adult, variants: Object.fromEntries(Object.entries(def.variants).map(([k, v]) => [k, `${v}_baby`])), ...baby };
}

const PI = Math.PI;
const deg = PI / 180;
const box = (uv: [number, number], from: Vec3, size: Vec3, more: { grow?: number; mirror?: boolean; hide?: ModelBox['hide'] } = {}) => ({ uv, from, size, ...more });
const clamp01 = (x: number | undefined) => Math.min(1, Math.max(0, x ?? 0));

/** 双足人形（64 × 64 或 64 × 32 贴图的人形布局）：头和帽子层、身体、两臂、两腿，左侧肢体镜像 */
function humanoid(opts: { arm?: Vec3; armFrom?: Vec3; leg?: Vec3; legFrom?: Vec3; legX?: number } = {}): ModelPart[] {
  const arm = opts.arm ?? [4, 12, 4];
  const armFrom = opts.armFrom ?? [-3, -2, -2];
  const leg = opts.leg ?? [4, 12, 4];
  const legFrom = opts.legFrom ?? [-2, 0, -2];
  const legX = opts.legX ?? 1.9;
  // 左臂和右臂关于枢轴左右对称：粗手臂右 (−3…1)、左 (−1…3)；细条手臂两边都是 (−1…1)
  const leftArmFrom: Vec3 = [-(armFrom[0] + arm[0]), armFrom[1], armFrom[2]];
  return [
    { name: 'head', pivot: [0, 0, 0], boxes: [box([0, 0], [-4, -8, -4], [8, 8, 8])], children: [{ name: 'hat', pivot: [0, 0, 0], boxes: [box([32, 0], [-4, -8, -4], [8, 8, 8], { grow: 0.5 })] }] },
    { name: 'body', pivot: [0, 0, 0], boxes: [box([16, 16], [-4, 0, -2], [8, 12, 4])] },
    { name: 'right_arm', pivot: [-5, 2, 0], boxes: [box([40, 16], armFrom, arm)] },
    { name: 'left_arm', pivot: [5, 2, 0], boxes: [box([40, 16], leftArmFrom, arm, { mirror: true })] },
    { name: 'right_leg', pivot: [-legX, 12, 0], boxes: [box([0, 16], legFrom, leg)] },
    { name: 'left_leg', pivot: [legX, 12, 0], boxes: [box([0, 16], legFrom, leg, { mirror: true })] },
  ];
}

/**
 * 猪灵类（AdultPiglinModel.createBodyLayer，猪灵、猪灵蛮兵、僵尸猪灵共用）：玩家的粗手臂网格（袖子、裤子外扩 0.25），
 * 身子换成没有外套的 8×12×4，头换成猪灵的头（10×8×8 加鼻子、两颗獠牙）和两只耳朵（各转 ±30°），没有帽子层
 */
function piglinParts(): ModelPart[] {
  return [
    {
      name: 'head',
      pivot: [0, 0, 0],
      boxes: [box([0, 0], [-5, -8, -4], [10, 8, 8]), box([31, 1], [-2, -4, -5], [4, 4, 1]), box([2, 4], [2, -2, -5], [1, 2, 1]), box([2, 0], [-3, -2, -5], [1, 2, 1])],
      children: [
        { name: 'left_ear', pivot: [4.5, -6, 0], rotation: [0, 0, -PI / 6], boxes: [box([51, 6], [0, 0, -2], [1, 5, 4])] },
        { name: 'right_ear', pivot: [-4.5, -6, 0], rotation: [0, 0, PI / 6], boxes: [box([39, 6], [-1, 0, -2], [1, 5, 4])] },
      ],
    },
    { name: 'body', pivot: [0, 0, 0], boxes: [box([16, 16], [-4, 0, -2], [8, 12, 4])] },
    { name: 'right_arm', pivot: [-5, 2, 0], boxes: [box([40, 16], [-3, -2, -2], [4, 12, 4])], children: [{ name: 'right_sleeve', pivot: [0, 0, 0], boxes: [box([40, 32], [-3, -2, -2], [4, 12, 4], { grow: 0.25 })] }] },
    { name: 'left_arm', pivot: [5, 2, 0], boxes: [box([32, 48], [-1, -2, -2], [4, 12, 4])], children: [{ name: 'left_sleeve', pivot: [0, 0, 0], boxes: [box([48, 48], [-1, -2, -2], [4, 12, 4], { grow: 0.25 })] }] },
    { name: 'right_leg', pivot: [-1.9, 12, 0], boxes: [box([0, 16], [-2, 0, -2], [4, 12, 4])], children: [{ name: 'right_pants', pivot: [0, 0, 0], boxes: [box([0, 32], [-2, 0, -2], [4, 12, 4], { grow: 0.25 })] }] },
    { name: 'left_leg', pivot: [1.9, 12, 0], boxes: [box([16, 48], [-2, 0, -2], [4, 12, 4])], children: [{ name: 'left_pants', pivot: [0, 0, 0], boxes: [box([0, 48], [-2, 0, -2], [4, 12, 4], { grow: 0.25 })] }] },
  ];
}

/**
 * 猪灵类的动作（AbstractPiglinModel.setupAnim）：人形的头、走路（僵尸猪灵平举双手），耳朵扇动——
 * 频率 f = age·0.1 + walk·0.5，幅度 0.08 + walkAmount·0.4；左耳 zRot = −30° − cos(1.2 f)·幅度，右耳 30° + cos(f)·幅度
 */
function piglinApply(zombieArms: boolean) {
  const base = humanoidApply(zombieArms);
  return (c: Readonly<Record<string, number>>, p: Record<string, PartState>) => {
    base(c, p);
    const f = (c.age ?? 0) * 0.1 + (c.walk ?? 0) * 0.5;
    const amp = 0.08 + (c.walkAmount ?? 0) * 0.4;
    p.left_ear!.rotation[2] = -PI / 6 - Math.cos(f * 1.2) * amp;
    p.right_ear!.rotation[2] = PI / 6 + Math.cos(f) * amp;
    if (!zombieArms) piglinArmPose(c, p);
  };
}

/**
 * 猪灵、猪灵蛮兵的手势（PiglinModel.setupAnim，主手按右手）：armPose
 * 0 平时；1 看金子（ADMIRING_ITEM：头低 0.5、左手举到 xRot −0.9、yRot 0.5）；
 * 2 跳舞（DANCING，按 age：两耳、头、两臂、身子跟着 age/60 晃）；
 * 3 端弩（CROSSBOW_HOLD：右手 −π/2 + 头的俯仰 + 0.1、yRot −0.3 + 头的转向，左手 −1.5、0.6）；
 * 4 上弩（CROSSBOW_CHARGE：右手 xRot −0.97079635、yRot −0.8，左手按 charge 0–1 从 (−0.97079635, 0.4) 拉到 (−π/2, 0.85)）；
 * 5 举着武器（ATTACKING_WITH_MELEE_WEAPON 没在挥：右手 xRot −1.8）
 */
function piglinArmPose(c: Readonly<Record<string, number>>, p: Record<string, PartState>): void {
  const pose = Math.round(c.armPose ?? 0);
  const right = p.right_arm!;
  const left = p.left_arm!;
  if (pose === 1) {
    p.head!.rotation[0] = 0.5;
    p.head!.rotation[1] = 0;
    left.rotation[1] = 0.5;
    left.rotation[0] = -0.9;
  } else if (pose === 2) {
    const d = (c.age ?? 0) / 60;
    p.right_ear!.rotation[2] = PI / 6 + deg * Math.sin(d * 30) * 10;
    p.left_ear!.rotation[2] = -PI / 6 - deg * Math.cos(d * 30) * 10;
    p.head!.position[0] += Math.sin(d * 10);
    p.head!.position[1] += Math.sin(d * 40) + 0.4;
    right.rotation[2] = deg * (70 + Math.cos(d * 40) * 10);
    left.rotation[2] = -right.rotation[2];
    right.position[1] += Math.sin(d * 40) * 0.5 - 0.5;
    left.position[1] += Math.sin(d * 40) * 0.5 + 0.5;
    p.body!.position[1] += Math.sin(d * 40) * 0.35;
  } else if (pose === 3) {
    const hx = p.head!.rotation[0];
    const hy = p.head!.rotation[1];
    right.rotation[1] = -0.3 + hy;
    left.rotation[1] = 0.6 + hy;
    right.rotation[0] = -PI / 2 + hx + 0.1;
    left.rotation[0] = -1.5 + hx;
  } else if (pose === 4) {
    const k = clamp01(c.charge);
    right.rotation[1] = -0.8;
    right.rotation[0] = -0.97079635;
    left.rotation[1] = 0.4 + (0.85 - 0.4) * k;
    left.rotation[0] = -0.97079635 + (-PI / 2 + 0.97079635) * k;
  } else if (pose === 5) right.rotation[0] = -1.8;
}

const HEAD_CONTROLS = { headYaw: 0, headPitch: 0 } as const;
/** 人形的两只手（HumanoidModel.translateToHand：根、手臂） */
const HUMANOID_HANDS: EntityHands = { right: { part: 'right_arm' }, left: { part: 'left_arm' } };
/** 骷髅的手（SkeletonModel.translateToHand）：手臂的枢轴临时往外挪 1 像素 */
const SKELETON_HANDS: EntityHands = { right: { part: 'right_arm', shift: [1, 0, 0] }, left: { part: 'left_arm', shift: [-1, 0, 0] } };
const WALK_CONTROLS = { walk: 0, walkAmount: 0 } as const;
/** 马类的控制量：头、走路，加上吃草、立起、嚼、甩尾巴、在水里、鞍（saddle）、有人骑（ridden，缰绳） */
const EQUINE_CONTROLS = { ...HEAD_CONTROLS, ...WALK_CONTROLS, age: 0, eating: 0, standing: 0, feeding: 0, tailWag: 0, inWater: 0, saddle: 0, ridden: 0 } as const;

function head(c: Readonly<Record<string, number>>, p: Record<string, PartState>): void {
  p.head!.rotation[0] = (c.headPitch ?? 0) * deg;
  p.head!.rotation[1] = (c.headYaw ?? 0) * deg;
}

/**
 * 人形站着时手臂的轻微摆动（AnimationUtils.bobModelPart，HumanoidModel 和 animateZombieArms 都调）：按 age（tick 数）
 * 右臂 zRot 加 cos(age·0.09)·0.05 + 0.05、xRot 加 sin(age·0.067)·0.05，左臂取反；返回加上的量（末影人还要再缩放）
 */
function bobArms(c: Readonly<Record<string, number>>, p: Record<string, PartState>): { x: number; z: number } {
  const age = c.age ?? 0;
  const z = Math.cos(age * 0.09) * 0.05 + 0.05;
  const x = Math.sin(age * 0.067) * 0.05;
  p.right_arm!.rotation[2] += z;
  p.right_arm!.rotation[0] += x;
  p.left_arm!.rotation[2] -= z;
  p.left_arm!.rotation[0] -= x;
  return { x, z };
}

/**
 * 人形走路：腿 cos(walk·0.6662 [+π])·1.4·walkAmount，手臂 cos(walk·0.6662 [+π])·walkAmount。
 * 僵尸类平举双手（AnimationUtils.animateZombieArms）：手臂 xRot −π/2.25，aggressive（追击）时抬到 −π/1.5，不随走路摆；
 * yRot 右 −0.1、左 0.1（往里收），zRot 0。两种手臂最后都加上待机摆动（bobArms，按 age）
 */
function humanoidApply(zombieArms: boolean) {
  return (c: Readonly<Record<string, number>>, p: Record<string, PartState>) => {
    const w = c.walk ?? 0;
    const a = c.walkAmount ?? 0;
    head(c, p);
    p.right_leg!.rotation[0] = Math.cos(w * 0.6662) * 1.4 * a;
    p.left_leg!.rotation[0] = Math.cos(w * 0.6662 + PI) * 1.4 * a;
    if (zombieArms) {
      const drop = -PI / ((c.aggressive ?? 0) >= 0.5 ? 1.5 : 2.25);
      p.right_arm!.rotation = [drop, -0.1, 0];
      p.left_arm!.rotation = [drop, 0.1, 0];
    } else {
      p.right_arm!.rotation[0] = Math.cos(w * 0.6662 + PI) * a;
      p.left_arm!.rotation[0] = Math.cos(w * 0.6662) * a;
    }
    bobArms(c, p);
  };
}

/**
 * 骷髅一家（HumanoidModel.setupAnim 里的 BOW_AND_ARROW、SkeletonModel.setupAnim、AbstractSkeletonRenderer.getArmPose）：
 * aggressive 且主手拿弓（bow）时端弓——右臂 y −0.1 + 头 y，左臂 y 0.1 + 头 y + 0.4，两臂 x −π/2 + 头 x；
 * aggressive 没拿弓时两臂平举（attackTime 0：z 归零，y ∓0.1，x −π/2），再叠一遍待机摆动（同游戏的 bobArms 在后面又调了一次）
 */
function skeletonApply(c: Readonly<Record<string, number>>, p: Record<string, PartState>): void {
  humanoidApply(false)(c, p);
  if ((c.aggressive ?? 0) < 0.5) return;
  const right = p.right_arm!;
  const left = p.left_arm!;
  if ((c.bow ?? 0) >= 0.5) {
    // 端弓的转角盖过走路摆臂和摆动，再叠待机摆动（HumanoidModel 先摆姿势再 bobModelPart）
    const [hx, hy] = p.head!.rotation;
    right.rotation = [-PI / 2 + hx, -0.1 + hy, 0];
    left.rotation = [-PI / 2 + hx, 0.1 + hy + 0.4, 0];
    bobArms(c, p);
    return;
  }
  right.rotation = [-PI / 2, -0.1, 0];
  left.rotation = [-PI / 2, 0.1, 0];
  bobArms(c, p);
}

export const SHULKER_COLORS = ['white', 'orange', 'magenta', 'light_blue', 'yellow', 'lime', 'pink', 'gray', 'light_gray', 'cyan', 'purple', 'blue', 'brown', 'green', 'red', 'black'] as const;
const shulkerVariants: Record<string, string> = { default: 'minecraft:entity/shulker/shulker' };
for (const c of SHULKER_COLORS) shulkerVariants[c] = `minecraft:entity/shulker/shulker_${c}`;

/** 潜影贝的壳和底座（盒子和生物共用）：壳 (−8, −16, −8) 16×12×16 贴图 (0, 0)，底座 (−8, −8, −8) 16×8×16 贴图 (0, 28)，枢轴都在 (0, 24, 0) */
const shulkerShell = (): ModelPart[] => [
  { name: 'lid', pivot: [0, 24, 0], boxes: [box([0, 0], [-8, -16, -8], [16, 12, 16])] },
  { name: 'base', pivot: [0, 24, 0], boxes: [box([0, 28], [-8, -8, -8], [16, 8, 16])] },
];

function spiderParts(): ModelPart[] {
  const right = [box([18, 0], [-15, -1, -1], [16, 2, 2])];
  const left = [box([18, 0], [-1, -1, -1], [16, 2, 2], { mirror: true })];
  const m = 0.58119464; // 中间两对腿往下压的角度（弧度）
  // 名字、枢轴的 z、右腿绕 y 的角、往下压的角
  const legs: [string, number, number, number][] = [
    ['hind', 2, PI / 4, PI / 4],
    ['middle_hind', 1, PI / 8, m],
    ['middle_front', 0, -PI / 8, m],
    ['front', -1, -PI / 4, PI / 4],
  ];
  const parts: ModelPart[] = [
    { name: 'head', pivot: [0, 15, -3], boxes: [box([32, 4], [-4, -4, -8], [8, 8, 8])] },
    { name: 'body0', pivot: [0, 15, 0], boxes: [box([0, 0], [-3, -3, -3], [6, 6, 6])] },
    { name: 'body1', pivot: [0, 15, 9], boxes: [box([0, 12], [-5, -4, -6], [10, 8, 12])] },
  ];
  for (const [n, z, yaw, roll] of legs) {
    parts.push({ name: `right_${n}_leg`, pivot: [-4, 15, z], rotation: [0, yaw, -roll], boxes: right });
    parts.push({ name: `left_${n}_leg`, pivot: [4, 15, z], rotation: [0, -yaw, roll], boxes: left });
  }
  return parts;
}

const ENTITY_MODELS: Readonly<Record<string, EntityModelDef>> = {
  'minecraft:chest': {
    id: 'minecraft:chest',
    texSize: [64, 64],
    variants: {
      normal: 'minecraft:entity/chest/normal',
      trapped: 'minecraft:entity/chest/trapped',
      christmas: 'minecraft:entity/chest/christmas',
      ender: 'minecraft:entity/chest/ender',
      copper: 'minecraft:entity/chest/copper',
      copper_exposed: 'minecraft:entity/chest/copper_exposed',
      copper_weathered: 'minecraft:entity/chest/copper_weathered',
      copper_oxidized: 'minecraft:entity/chest/copper_oxidized',
    },
    space: { kind: 'block-up' },
    parts: [
      { name: 'bottom', pivot: [0, 0, 0], boxes: [box([0, 19], [1, 0, 1], [14, 10, 14])] },
      { name: 'lid', pivot: [0, 9, 1], boxes: [box([0, 0], [1, 0, 0], [14, 5, 14])] },
      { name: 'lock', pivot: [0, 9, 1], boxes: [box([0, 0], [7, -2, 14], [2, 4, 1])] },
    ],
    controls: { lid: 0 },
    // lid 0–1：开合进度，先做 1 − (1 − x)³ 的缓动，盖子和锁绕后边转 −π/2 × 缓动后的值
    apply(c, p) {
      const e = 1 - (1 - clamp01(c.lid)) ** 3;
      p.lid!.rotation[0] = -e * (PI / 2);
      p.lock!.rotation[0] = p.lid!.rotation[0];
    },
  },
  'minecraft:shulker_box': {
    id: 'minecraft:shulker_box',
    texSize: [64, 64],
    variants: shulkerVariants,
    space: { kind: 'block-down' },
    parts: shulkerShell(),
    controls: { open: 0 },
    // open 0–1：壳往上升半格、同时转 270°
    apply(c, p) {
      const x = clamp01(c.open);
      p.lid!.position[1] = 24 - x * 0.5 * 16;
      p.lid!.rotation[1] = 270 * x * deg;
    },
  },
  'minecraft:shulker': {
    id: 'minecraft:shulker',
    texSize: [64, 64],
    variants: shulkerVariants,
    space: { kind: 'entity' },
    parts: [...shulkerShell(), { name: 'head', pivot: [0, 12, 0], boxes: [box([0, 52], [-3, 0, -3], [6, 6, 6])] }],
    controls: { peek: 0, ...HEAD_CONTROLS },
    // peek 0–1：b = (0.5 + peek)·π，壳的高度 16 + sin(b)·8；peek > 0.3 时壳转 (sin(b) − 1)⁴·π/8。
    // 游戏在完全打开时还按真实的 tick 抖动，这里不做：画面只由控制量决定
    apply(c, p) {
      const peek = clamp01(c.peek);
      const b = (0.5 + peek) * PI;
      const q = -1 + Math.sin(b);
      p.lid!.position[1] = 16 + Math.sin(b) * 8;
      p.lid!.rotation[1] = peek > 0.3 ? q ** 4 * PI * 0.125 : 0;
      head(c, p);
    },
  },
  'minecraft:zombie': {
    id: 'minecraft:zombie',
    texSize: [64, 64],
    variants: { default: 'minecraft:entity/zombie/zombie' },
    space: { kind: 'entity' },
    parts: humanoid(),
    armor: 'humanoid',
    hands: HUMANOID_HANDS,
    head: HEAD_DEFAULT,
    controls: { ...HEAD_CONTROLS, ...WALK_CONTROLS, aggressive: 0, age: 0 },
    apply: humanoidApply(true),
  },
  'minecraft:skeleton': {
    id: 'minecraft:skeleton',
    texSize: [64, 32],
    variants: { default: 'minecraft:entity/skeleton/skeleton' },
    space: { kind: 'entity' },
    // 骷髅的四肢是 2 × 12 × 2 的细条，腿离中线 2 像素
    parts: humanoid({ arm: [2, 12, 2], armFrom: [-1, -2, -1], leg: [2, 12, 2], legFrom: [-1, 0, -1], legX: 2 }),
    // 盔甲用人形的网格（4 宽的手臂），挂在骷髅的部件上；人形的腿离中线 1.9 像素，骷髅的 2，差 0.1 像素不另挪
    armor: 'humanoid',
    hands: SKELETON_HANDS,
    head: HEAD_DEFAULT,
    // aggressive：举起手臂（主手拿弓时端弓）；bow：主手拿着弓（引擎按 EntityOptions.items 自动给，pose.controls 写了以写的为准）
    controls: { ...HEAD_CONTROLS, ...WALK_CONTROLS, age: 0, aggressive: 0, bow: 0 },
    apply: skeletonApply,
  },
  'minecraft:creeper': {
    id: 'minecraft:creeper',
    texSize: [64, 32],
    variants: { default: 'minecraft:entity/creeper/creeper', charged: 'minecraft:entity/creeper/creeper' },
    space: { kind: 'entity' },
    parts: [
      { name: 'head', pivot: [0, 6, 0], boxes: [box([0, 0], [-4, -8, -4], [8, 8, 8])] },
      { name: 'body', pivot: [0, 6, 0], boxes: [box([16, 16], [-4, 0, -2], [8, 12, 4])] },
      { name: 'right_hind_leg', pivot: [-2, 18, 4], boxes: [box([0, 16], [-2, 0, -2], [4, 6, 4])] },
      { name: 'left_hind_leg', pivot: [2, 18, 4], boxes: [box([0, 16], [-2, 0, -2], [4, 6, 4])] },
      { name: 'right_front_leg', pivot: [-2, 18, -4], boxes: [box([0, 16], [-2, 0, -2], [4, 6, 4])] },
      { name: 'left_front_leg', pivot: [2, 18, -4], boxes: [box([0, 16], [-2, 0, -2], [4, 6, 4])] },
    ],
    // 充能：同一套长方体外扩 2，贴上电流贴图，灰色 #808080 加法叠上去；电流按 age 滚动（EnergySwirlLayer：u、v 都是 age · 0.01）
    layers: [
      {
        texture: { charged: 'minecraft:entity/creeper/creeper_armor' },
        texSize: [64, 32],
        kind: 'eyes',
        tint: '#808080',
        scroll: { control: 'age', u: 0.01, v: 0.01 },
        boxes: {
          head: [box([0, 0], [-4, -8, -4], [8, 8, 8], { grow: 2 })],
          body: [box([16, 16], [-4, 0, -2], [8, 12, 4], { grow: 2 })],
          right_hind_leg: [box([0, 16], [-2, 0, -2], [4, 6, 4], { grow: 2 })],
          left_hind_leg: [box([0, 16], [-2, 0, -2], [4, 6, 4], { grow: 2 })],
          right_front_leg: [box([0, 16], [-2, 0, -2], [4, 6, 4], { grow: 2 })],
          left_front_leg: [box([0, 16], [-2, 0, -2], [4, 6, 4], { grow: 2 })],
        },
      },
    ],
    // age（tick）：充能电流的滚动
    controls: { ...HEAD_CONTROLS, ...WALK_CONTROLS, age: 0 },
    // 对角的两条腿同相：右后、左前 cos(walk·0.6662)，另两条加 π
    apply(c, p) {
      const w = c.walk ?? 0;
      const a = c.walkAmount ?? 0;
      head(c, p);
      p.right_hind_leg!.rotation[0] = Math.cos(w * 0.6662) * 1.4 * a;
      p.left_hind_leg!.rotation[0] = Math.cos(w * 0.6662 + PI) * 1.4 * a;
      p.right_front_leg!.rotation[0] = Math.cos(w * 0.6662 + PI) * 1.4 * a;
      p.left_front_leg!.rotation[0] = Math.cos(w * 0.6662) * 1.4 * a;
    },
  },
  'minecraft:spider': {
    id: 'minecraft:spider',
    texSize: [64, 32],
    variants: { default: 'minecraft:entity/spider/spider' },
    space: { kind: 'entity' },
    parts: spiderParts(),
    // 眼睛：同一个头，用眼睛的贴图，不受光、加法混合
    layers: [{ texture: 'minecraft:entity/spider/spider_eyes', texSize: [64, 32], kind: 'eyes', boxes: { head: [box([32, 4], [-4, -4, -8], [8, 8, 8])] } }],
    controls: { ...HEAD_CONTROLS, ...WALK_CONTROLS },
    // 走路：每对腿绕 y 摆 −cos(2·walk + 相位)·0.4、绕 z 抬 |sin(walk + 相位)|·0.4，乘 walkAmount；
    // 相位 后 0、中后 π、中前 π/2、前 3π/2
    apply(c, p) {
      const w = c.walk ?? 0;
      const a = c.walkAmount ?? 0;
      head(c, p);
      const phases: [string, number][] = [
        ['hind', 0],
        ['middle_hind', PI],
        ['middle_front', PI / 2],
        ['front', PI * 1.5],
      ];
      for (const [n, ph] of phases) {
        const swing = -(Math.cos(w * 2 + ph) * 0.4) * a;
        const step = Math.abs(Math.sin(w + ph) * 0.4) * a;
        p[`right_${n}_leg`]!.rotation[1] += swing;
        p[`left_${n}_leg`]!.rotation[1] -= swing;
        p[`right_${n}_leg`]!.rotation[2] += step;
        p[`left_${n}_leg`]!.rotation[2] -= step;
      }
    },
  },
};

/** 部件树里每个部件的长方体（叠一层同形的贴图用，例如眼睛） */
function sameBoxes(parts: readonly ModelPart[]): Record<string, readonly ModelBox[]> {
  const out: Record<string, readonly ModelBox[]> = {};
  const walk = (p: ModelPart) => {
    if (p.boxes.length) out[p.name] = p.boxes;
    for (const c of p.children ?? []) walk(c);
  };
  for (const p of parts) walk(p);
  return out;
}

/** 四足动物的走路：对角的腿同相，cos(walk·0.6662 [+π])·1.4·walkAmount */
function quadrupedApply(c: Readonly<Record<string, number>>, p: Record<string, PartState>): void {
  const w = c.walk ?? 0;
  const a = c.walkAmount ?? 0;
  head(c, p);
  p.right_hind_leg!.rotation[0] = Math.cos(w * 0.6662) * 1.4 * a;
  p.left_hind_leg!.rotation[0] = Math.cos(w * 0.6662 + PI) * 1.4 * a;
  p.right_front_leg!.rotation[0] = Math.cos(w * 0.6662 + PI) * 1.4 * a;
  p.left_front_leg!.rotation[0] = Math.cos(w * 0.6662) * 1.4 * a;
}

/** 四足动物（猪、羊）：身体横躺（绕 x 转 π/2），四条腿 4 宽，腿长 legSize；mirrorLeft、mirrorRight 是两侧的腿镜像 */
function quadruped(o: { legSize: number; mirrorLeft: boolean; mirrorRight: boolean; head: ModelPart; body: ModelPart; legX?: number }): ModelPart[] {
  const y = 24 - o.legSize;
  const x = o.legX ?? 3;
  const leg = (mirror: boolean) => [box([0, 16], [-2, 0, -2], [4, o.legSize, 4], { mirror })];
  return [
    o.head,
    o.body,
    { name: 'right_hind_leg', pivot: [-x, y, 7], boxes: leg(o.mirrorRight) },
    { name: 'left_hind_leg', pivot: [x, y, 7], boxes: leg(o.mirrorLeft) },
    { name: 'right_front_leg', pivot: [-x, y, -5], boxes: leg(o.mirrorRight) },
    { name: 'left_front_leg', pivot: [x, y, -5], boxes: leg(o.mirrorLeft) },
  ];
}

/** 冷、温、暖三种地区的变种（猪、牛、鸡），温带是默认 */
const climateVariants = (kind: string): Record<string, string> =>
  Object.fromEntries(['temperate', 'cold', 'warm'].map((v) => [v, `minecraft:entity/${kind}/${kind}_${v}`]));

function pigParts(cold: boolean): ModelPart[] {
  return quadruped({
    legSize: 6,
    mirrorLeft: true,
    mirrorRight: false,
    head: { name: 'head', pivot: [0, 12, -6], boxes: [box([0, 0], [-4, -4, -8], [8, 8, 8]), box([16, 16], [-2, 0, -9], [4, 3, 1])] },
    body: {
      name: 'body',
      pivot: [0, 11, 2],
      rotation: [PI / 2, 0, 0],
      boxes: [box([28, 8], [-5, -10, -7], [10, 16, 8]), ...(cold ? [box([28, 32], [-5, -10, -7], [10, 16, 8], { grow: 0.5 })] : [])],
    },
  });
}

/** 幼年的猪（BabyPigModel，32 × 32）：腿 2 × 2 × 2，头带鼻子；走路同成年（QuadrupedModel） */
function babyPigParts(): ModelPart[] {
  const leg = (name: string, uv: [number, number], x: number, z: number): ModelPart => ({ name, pivot: [x, 22, z], boxes: [box(uv, [-1, 0, -1], [2, 2, 2])] });
  return [
    { name: 'body', pivot: [0, 19, 0.5], boxes: [box([0, 0], [-3.5, -3, -4.5], [7, 6, 9])] },
    { name: 'head', pivot: [0, 19, -2], boxes: [box([0, 15], [-3.5, -5, -5], [7, 6, 6], { grow: 0.025 }), box([6, 27], [-1.5, -1.975, -6], [3, 2, 1], { grow: 0.015 })] },
    leg('left_front_leg', [0, 0], 2.5, -3),
    leg('right_front_leg', [23, 0], -2.5, -3),
    leg('left_hind_leg', [0, 4], 2.5, 4),
    leg('right_hind_leg', [23, 4], -2.5, 4),
  ];
}

/** 幼年的牛（BabyCowModel，64 × 64，牛和哞菇共用）：头带两只小角和鼻子，身子不横躺，腿 3 × 6 × 3；走路同成年（QuadrupedModel） */
function babyCowParts(): ModelPart[] {
  const leg = (name: string, uv: [number, number], x: number, z: number): ModelPart => ({ name, pivot: [x, 18, z], boxes: [box(uv, [-1.5, 0, -1.5], [3, 6, 3])] });
  return [
    {
      name: 'head',
      pivot: [0, 13.569, -5.1667],
      boxes: [
        box([0, 18], [-3, -4.569, -4.8333], [6, 6, 5]),
        box([8, 29], [3, -5.569, -3.8333], [1, 2, 1]),
        box([4, 29], [-4, -5.569, -3.8333], [1, 2, 1], { mirror: true }),
        box([12, 29], [-2, -1.569, -5.8333], [4, 3, 1]),
      ],
    },
    { name: 'body', pivot: [3, 19, -5], boxes: [box([0, 0], [-7, -7, -1], [8, 6, 12])] },
    leg('right_front_leg', [22, 18], -2.5, -3.5),
    leg('left_front_leg', [34, 18], 2.5, -3.5),
    leg('right_hind_leg', [22, 27], -2.5, 3.5),
    leg('left_hind_leg', [34, 27], 2.5, 3.5),
  ];
}

/** 幼年的鸡（BabyChickenModel，16 × 16）：一个 4 × 4 × 4 的身子带嘴，腿是厚度 0 的两片，翅膀是厚度 0 的小片（游戏里 right_wing 在 +x 一侧） */
function babyChickenParts(): ModelPart[] {
  return [
    { name: 'body', pivot: [0, 20.25, -1.25], boxes: [box([0, 0], [-2, -2.25, -0.75], [4, 4, 4]), box([10, 8], [-1, -0.25, -1.75], [2, 1, 1])] },
    { name: 'left_leg', pivot: [1, 22, 0.5], boxes: [box([2, 2], [-0.5, 0, 0], [1, 2, 0]), box([0, 1], [-0.5, 2, -1], [1, 0, 1])] },
    { name: 'right_leg', pivot: [-1, 22, 0.5], boxes: [box([0, 2], [-0.5, 0, 0], [1, 2, 0]), box([0, 0], [-0.5, 2, -1], [1, 0, 1])] },
    { name: 'right_wing', pivot: [2, 20, 0], boxes: [box([6, 8], [0, 0, -1], [1, 0, 2])] },
    { name: 'left_wing', pivot: [-2, 20, 0], boxes: [box([4, 8], [-1, 0, -1], [1, 0, 2])] },
  ];
}

/** 幼年的羊（BabySheepModel，64 × 32）：身子不横躺 6 × 4 × 9，头 5 × 5 × 5，腿 2 × 5 × 2；走路同成年（QuadrupedModel） */
function babySheepParts(): ModelPart[] {
  const leg = (name: string, uv: [number, number], x: number, z: number): ModelPart => ({ name, pivot: [x, 19, z], boxes: [box(uv, [-1, 0, -1], [2, 5, 2])] });
  return [
    { name: 'body', pivot: [0, 17, 0.5], boxes: [box([0, 10], [-3, -2, -4.5], [6, 4, 9])] },
    { name: 'head', pivot: [0, 15.5, -2.5], boxes: [box([0, 0], [-2.5, -4.5, -3.5], [5, 5, 5])] },
    leg('right_hind_leg', [0, 23], -2, 3),
    leg('left_hind_leg', [24, 12], 2, 3),
    leg('right_front_leg', [8, 23], -2, -2),
    leg('left_front_leg', [24, 5], 2, -2),
  ];
}

function cowParts(kind: 'temperate' | 'cold' | 'warm'): ModelPart[] {
  const head: ModelPart =
    kind === 'cold'
      ? {
          name: 'head',
          pivot: [0, 4, -8],
          boxes: [box([0, 0], [-4, -4, -6], [8, 8, 6]), box([9, 33], [-3, 1, -7], [6, 3, 1])],
          children: [
            { name: 'right_horn', pivot: [-4.5, -2.5, -3.5], rotation: [1.5708, 0, 0], boxes: [box([0, 40], [-1.5, -4.5, -0.5], [2, 6, 2])] },
            { name: 'left_horn', pivot: [5.5, -2.5, -5], rotation: [1.5708, 0, 0], boxes: [box([0, 32], [-1.5, -3, -0.5], [2, 6, 2])] },
          ],
        }
      : {
          name: 'head',
          pivot: [0, 4, -8],
          boxes: [
            box([0, 0], [-4, -4, -6], [8, 8, 6]),
            box([1, 33], [-3, 1, -7], [6, 3, 1]),
            ...(kind === 'warm'
              ? [
                  box([27, 0], [-8, -3, -5], [4, 2, 2]),
                  box([39, 0], [-8, -5, -5], [2, 2, 2]),
                  box([27, 0], [4, -3, -5], [4, 2, 2], { mirror: true }),
                  box([39, 0], [6, -5, -5], [2, 2, 2], { mirror: true }),
                ]
              : [box([22, 0], [-5, -5, -5], [1, 3, 1]), box([22, 0], [4, -5, -5], [1, 3, 1])]),
          ],
        };
  const bodyBox = box([18, 4], [-6, -10, -7], [12, 18, 10]);
  return [
    head,
    {
      name: 'body',
      pivot: [0, 5, 2],
      rotation: [PI / 2, 0, 0],
      boxes: [...(kind === 'cold' ? [box([20, 32], [-6, -10, -7], [12, 18, 10], { grow: 0.5 })] : []), bodyBox, box([52, 0], [-2, 2, -8], [4, 6, 1])],
    },
    { name: 'right_hind_leg', pivot: [-4, 12, 7], boxes: [box([0, 16], [-2, 0, -2], [4, 12, 4])] },
    { name: 'left_hind_leg', pivot: [4, 12, 7], boxes: [box([0, 16], [-2, 0, -2], [4, 12, 4], { mirror: true })] },
    { name: 'right_front_leg', pivot: [-4, 12, -5], boxes: [box([0, 16], [-2, 0, -2], [4, 12, 4])] },
    { name: 'left_front_leg', pivot: [4, 12, -5], boxes: [box([0, 16], [-2, 0, -2], [4, 12, 4], { mirror: true })] },
  ];
}

function chickenParts(cold: boolean): ModelPart[] {
  return [
    {
      name: 'head',
      pivot: [0, 15, -4],
      boxes: [box([0, 0], [-2, -6, -2], [4, 6, 3]), ...(cold ? [box([44, 0], [-3, -7, -2.015], [6, 3, 4])] : [])],
      children: [
        { name: 'beak', pivot: [0, 0, 0], boxes: [box([14, 0], [-2, -4, -4], [4, 2, 2])] },
        { name: 'red_thing', pivot: [0, 0, 0], boxes: [box([14, 4], [-1, -2, -3], [2, 2, 2])] },
      ],
    },
    { name: 'body', pivot: [0, 16, 0], rotation: [PI / 2, 0, 0], boxes: [box([0, 9], [-3, -4, -3], [6, 8, 6]), ...(cold ? [box([38, 9], [0, 3, -1], [0, 3, 5])] : [])] },
    { name: 'right_leg', pivot: [-2, 19, 1], boxes: [box([26, 0], [-1, 0, -3], [3, 5, 3])] },
    { name: 'left_leg', pivot: [1, 19, 1], boxes: [box([26, 0], [-1, 0, -3], [3, 5, 3])] },
    { name: 'right_wing', pivot: [-4, 13, 0], boxes: [box([24, 13], [0, 0, -3], [1, 4, 6])] },
    { name: 'left_wing', pivot: [4, 13, 0], boxes: [box([24, 13], [-1, 0, -3], [1, 4, 6])] },
  ];
}

const CHEST_TEXTURES = ['normal', 'trapped', 'christmas', 'copper', 'copper_exposed', 'copper_weathered', 'copper_oxidized'] as const;

const sheepParts = quadruped({
  legSize: 12,
  mirrorLeft: false,
  mirrorRight: true,
  head: { name: 'head', pivot: [0, 6, -8], boxes: [box([0, 0], [-3, -4, -6], [6, 6, 8])] },
  body: { name: 'body', pivot: [0, 5, 2], rotation: [PI / 2, 0, 0], boxes: [box([28, 8], [-4, -10, -7], [8, 16, 6])] },
});

const villagerParts: ModelPart[] = [
  {
    name: 'head',
    pivot: [0, 0, 0],
    boxes: [box([0, 0], [-4, -10, -4], [8, 10, 8])],
    children: [
      { name: 'hat', pivot: [0, 0, 0], boxes: [box([32, 0], [-4, -10, -4], [8, 10, 8], { grow: 0.51 })], children: [{ name: 'hat_rim', pivot: [0, 0, 0], rotation: [-PI / 2, 0, 0], boxes: [box([30, 47], [-8, -8, -6], [16, 16, 1])] }] },
      { name: 'nose', pivot: [0, -2, 0], boxes: [box([24, 0], [-1, -1, -6], [2, 4, 2])] },
    ],
  },
  { name: 'body', pivot: [0, 0, 0], boxes: [box([16, 20], [-4, 0, -3], [8, 12, 6])], children: [{ name: 'jacket', pivot: [0, 0, 0], boxes: [box([0, 38], [-4, 0, -3], [8, 20, 6], { grow: 0.5 })] }] },
  { name: 'arms', pivot: [0, 3, -1], rotation: [-0.75, 0, 0], boxes: [box([44, 22], [-8, -2, -2], [4, 8, 4]), box([44, 22], [4, -2, -2], [4, 8, 4], { mirror: true }), box([40, 38], [-4, 2, -2], [8, 4, 4])] },
  { name: 'right_leg', pivot: [-2, 12, 0], boxes: [box([0, 22], [-2, 0, -2], [4, 12, 4])] },
  { name: 'left_leg', pivot: [2, 12, 0], boxes: [box([0, 22], [-2, 0, -2], [4, 12, 4], { mirror: true })] },
];
/** 僵尸村民（ZombieVillagerModel.createBodyLayer）：头 8×10×8 带鼻子、帽子外扩 0.5 和帽檐；身子 8×12×6 加 8×20×6 外扩 0.05 的袍子；两臂分开（人形） */
const zombieVillagerParts: ModelPart[] = [
  {
    name: 'head',
    pivot: [0, 0, 0],
    boxes: [box([0, 0], [-4, -10, -4], [8, 10, 8]), box([24, 0], [-1, -3, -6], [2, 4, 2])],
    children: [{ name: 'hat', pivot: [0, 0, 0], boxes: [box([32, 0], [-4, -10, -4], [8, 10, 8], { grow: 0.5 })], children: [{ name: 'hat_rim', pivot: [0, 0, 0], rotation: [-PI / 2, 0, 0], boxes: [box([30, 47], [-8, -8, -6], [16, 16, 1])] }] }],
  },
  { name: 'body', pivot: [0, 0, 0], boxes: [box([16, 20], [-4, 0, -3], [8, 12, 6]), box([0, 38], [-4, 0, -3], [8, 20, 6], { grow: 0.05 })] },
  { name: 'right_arm', pivot: [-5, 2, 0], boxes: [box([44, 22], [-3, -2, -2], [4, 12, 4])] },
  { name: 'left_arm', pivot: [5, 2, 0], boxes: [box([44, 22], [-1, -2, -2], [4, 12, 4], { mirror: true })] },
  { name: 'right_leg', pivot: [-2, 12, 0], boxes: [box([0, 22], [-2, 0, -2], [4, 12, 4])] },
  { name: 'left_leg', pivot: [2, 12, 0], boxes: [box([0, 22], [-2, 0, -2], [4, 12, 4], { mirror: true })] },
];
const VILLAGER_TYPES = ['plains', 'desert', 'jungle', 'savanna', 'snow', 'swamp', 'taiga'] as const;
const VILLAGER_PROFESSIONS = [
  'armorer', 'butcher', 'cartographer', 'cleric', 'farmer', 'fisherman', 'fletcher',
  'leatherworker', 'librarian', 'mason', 'nitwit', 'shepherd', 'toolsmith', 'weaponsmith',
] as const;
/** 等级徽章：1 石、2 铁、3 金、4 绿宝石、5 钻石（傻子没有） */
const VILLAGER_LEVELS = ['stone', 'iron', 'gold', 'emerald', 'diamond'] as const;
/** 衣服贴图自带的帽子：沙漠、雪原的衣服是整顶帽子；屠夫是半顶，农民、渔夫、制箭师、图书管理员、牧羊人是整顶，其余没有 */
const TYPE_FULL_HAT: readonly string[] = ['desert', 'snow'];
const PROFESSION_HAT: Readonly<Record<string, 'full' | 'partial'>> = { butcher: 'partial', farmer: 'full', fisherman: 'full', fletcher: 'full', librarian: 'full', shepherd: 'full' };
/** 职业的帽子挡住生物群系衣服的帽子：职业没帽子时画；半顶时，除非生物群系是整顶，也画；整顶时不画（不画时头这一组都不画） */
const typeHatVisible = (type: string, profession: string | undefined) => {
  const p = profession ? PROFESSION_HAT[profession] : undefined;
  return p === undefined || (p === 'partial' && !TYPE_FULL_HAT.includes(type));
};
/**
 * 村民的变种：生物群系（plains），加职业（plains/farmer，等级 1），再加等级（plains/farmer/3）。
 * 返回 变种 → [生物群系, 职业, 等级]
 */
const VILLAGER_VARIANTS: Readonly<Record<string, readonly [string, string | undefined, number]>> = (() => {
  const out: Record<string, readonly [string, string | undefined, number]> = {};
  for (const t of VILLAGER_TYPES) {
    out[t] = [t, undefined, 1];
    for (const p of VILLAGER_PROFESSIONS) {
      out[`${t}/${p}`] = [t, p, 1];
      if (p !== 'nitwit') for (let l = 1; l <= 5; l++) out[`${t}/${p}/${l}`] = [t, p, l];
    }
  }
  return out;
})();
const villagerLayerMap = (pick: (t: string, p: string | undefined, l: number) => string | null) =>
  Object.fromEntries(Object.entries(VILLAGER_VARIANTS).flatMap(([v, [t, p, l]]) => {
    const id = pick(t, p, l);
    return id ? [[v, id]] : [];
  }));

/** 烈焰人的 12 根棒：三圈，半径 9、7、5，起始角 0、π/4、0.4712，每根差 π/2；高度 −2、2、11 加上随 spin 起伏的余弦 */
function blazeRods(spin: number): { pos: [number, number, number] }[] {
  const out: { pos: [number, number, number] }[] = [];
  const ring = (from: number, r: number, a0: number, y0: number, k: number, speed: number, ky: number) => {
    let a = a0 + spin * PI * speed;
    for (let i = from; i < from + 4; i++) {
      out.push({ pos: [Math.cos(a) * r, y0 + Math.cos((i * k + spin) * ky), Math.sin(a) * r] });
      a += PI / 2;
    }
  };
  ring(0, 9, 0, -2, 2, -0.1, 0.25);
  ring(4, 7, PI / 4, 2, 2, 0.03, 0.25);
  ring(8, 5, 0.47123894, 11, 1.5, -0.05, 0.5);
  return out;
}

const BATCH2: Readonly<Record<string, EntityModelDef>> = {
  'minecraft:double_chest': {
    id: 'minecraft:double_chest',
    texSize: [64, 64],
    // 本体是右半边（贴图 *_right，方块 x 0–1），左半边是一层（*_left，往 +x 挪一格）；面朝南时左半边在东
    variants: Object.fromEntries(CHEST_TEXTURES.map((t) => [t, `minecraft:entity/chest/${t}_right`])),
    space: { kind: 'block-up', width: 2 },
    parts: [
      { name: 'bottom', pivot: [0, 0, 0], boxes: [box([0, 19], [1, 0, 1], [15, 10, 14])] },
      { name: 'lid', pivot: [0, 9, 1], boxes: [box([0, 0], [1, 0, 0], [15, 5, 14])] },
      { name: 'lock', pivot: [0, 9, 1], boxes: [box([0, 0], [15, -2, 14], [1, 4, 1])] },
    ],
    layers: [
      {
        texture: Object.fromEntries(CHEST_TEXTURES.map((t) => [t, `minecraft:entity/chest/${t}_left`])),
        texSize: [64, 64],
        boxes: {
          bottom: [box([0, 19], [16, 0, 1], [15, 10, 14])],
          lid: [box([0, 0], [16, 0, 0], [15, 5, 14])],
          lock: [box([0, 0], [16, -2, 14], [1, 4, 1])],
        },
      },
    ],
    controls: { lid: 0 },
    apply(c, p) {
      const e = 1 - (1 - clamp01(c.lid)) ** 3;
      p.lid!.rotation[0] = -e * (PI / 2);
      p.lock!.rotation[0] = p.lid!.rotation[0];
    },
  },
  'minecraft:pig': {
    id: 'minecraft:pig',
    texSize: [64, 64],
    variants: climateVariants('pig'),
    space: { kind: 'entity' },
    parts: pigParts(false),
    // 鞍（PIG_SADDLE：猪的网格整体外扩 0.5，贴图 equipment/pig_saddle/saddle）
    layers: [{ texture: 'minecraft:entity/equipment/pig_saddle/saddle', texSize: [64, 64], boxes: grown(pigParts(false), 0.5), opacity: saddled }],
    // 寒带的猪身上多一层外扩 0.5 的毛 (28,32)
    variantParts: { cold: pigParts(true) },
    controls: { ...HEAD_CONTROLS, ...WALK_CONTROLS, saddle: 0 },
    apply: quadrupedApply,
    // 幼年（BabyPigModel、PIG_BABY，三种地区共用一套网格；鞍层只有成年的）
    baby: { texSize: [32, 32], parts: babyPigParts() },
  },
  'minecraft:cow': {
    id: 'minecraft:cow',
    texSize: [64, 64],
    variants: climateVariants('cow'),
    space: { kind: 'entity' },
    parts: cowParts('temperate'),
    // 寒带的牛：身上外扩 0.5 的长毛 (20,32)，鼻子贴图 (9,33)，两只角是转过 90° 的 2×6×2；温带的牛：两边各一只横着长出去再朝上的角
    variantParts: { cold: cowParts('cold'), warm: cowParts('warm') },
    controls: { ...HEAD_CONTROLS, ...WALK_CONTROLS },
    apply: quadrupedApply,
    // 幼年（BabyCowModel：COW_BABY、COLD_COW_BABY、WARM_COW_BABY 是同一套网格）
    baby: { parts: babyCowParts() },
  },
  // 哞菇（MushroomCowRenderer、MushroomCowMushroomLayer）：温带牛的身子，红、棕两种贴图；背上两朵、头上一朵蘑菇是方块模型
  // （red_mushroom / brown_mushroom），放法照游戏（原来最后的 translate(−0.5) 是把 0–1 的方块挪到中心，这里方块本来就在中心）
  'minecraft:mooshroom': {
    id: 'minecraft:mooshroom',
    texSize: [64, 64],
    variants: { red: 'minecraft:entity/cow/mooshroom_red', brown: 'minecraft:entity/cow/mooshroom_brown' },
    space: { kind: 'entity' },
    parts: cowParts('temperate'),
    blocks: {
      block: { red: 'minecraft:red_mushroom', brown: 'minecraft:brown_mushroom' },
      at: [
        { ops: [{ t: [0.2, -0.35, 0.5] }, { ry: -48 }, { s: [-1, -1, 1] }] },
        { ops: [{ t: [0.2, -0.35, 0.5] }, { ry: 42 }, { t: [0.1, 0, -0.6] }, { ry: -48 }, { s: [-1, -1, 1] }] },
        { part: 'head', ops: [{ t: [0, -0.7, -0.2] }, { ry: -78 }, { s: [-1, -1, 1] }] },
      ],
    },
    controls: { ...HEAD_CONTROLS, ...WALK_CONTROLS },
    apply: quadrupedApply,
    // 幼年（MOOSHROOM_BABY 是 BabyCowModel；蘑菇层只画成年的）
    baby: { parts: babyCowParts() },
  },
  'minecraft:sheep': {
    id: 'minecraft:sheep',
    texSize: [64, 32],
    variants: { default: 'minecraft:entity/sheep/sheep' },
    space: { kind: 'entity' },
    parts: sheepParts,
    // 羊毛：同一套部件外扩（头 0.6、身体 1.75、腿 0.5，腿只有 6 长），用 color 染色，默认白色羊毛的颜色
    layers: [
      {
        texture: 'minecraft:entity/sheep/sheep_wool',
        texSize: [64, 32],
        tint: '#F9FFFE',
        boxes: {
          head: [box([0, 0], [-3, -4, -4], [6, 6, 6], { grow: 0.6 })],
          body: [box([28, 8], [-4, -10, -7], [8, 16, 6], { grow: 1.75 })],
          right_hind_leg: [box([0, 16], [-2, 0, -2], [4, 6, 4], { grow: 0.5 })],
          left_hind_leg: [box([0, 16], [-2, 0, -2], [4, 6, 4], { grow: 0.5 })],
          right_front_leg: [box([0, 16], [-2, 0, -2], [4, 6, 4], { grow: 0.5 })],
          left_front_leg: [box([0, 16], [-2, 0, -2], [4, 6, 4], { grow: 0.5 })],
        },
      },
    ],
    controls: { ...HEAD_CONTROLS, ...WALK_CONTROLS },
    apply: quadrupedApply,
    // 幼年（BabySheepModel、SHEEP_BABY）：贴图 sheep_baby；羊毛（SHEEP_BABY_WOOL）是同一套网格、不外扩，贴图 sheep_wool_baby
    baby: {
      parts: babySheepParts(),
      layers: [{ texture: 'minecraft:entity/sheep/sheep_wool_baby', texSize: [64, 32], tint: '#F9FFFE', boxes: grown(babySheepParts(), 0) }],
    },
  },
  'minecraft:chicken': {
    id: 'minecraft:chicken',
    texSize: [64, 32],
    variants: climateVariants('chicken'),
    space: { kind: 'entity' },
    parts: chickenParts(false),
    // 寒带的鸡：头上一圈 6×3×4 的羽冠 (44,0)，身后一片厚度 0 的尾羽 (38,9)
    variantParts: { cold: chickenParts(true) },
    controls: { ...HEAD_CONTROLS, ...WALK_CONTROLS, flap: 0 },
    // flap 0–1：翅膀张开的程度（游戏按 (sin(flap 相位) + 1) × 扇动幅度给 z 转角，这里直接给 0–1 → 0–1 弧度）
    apply(c, p) {
      const w = c.walk ?? 0;
      const a = c.walkAmount ?? 0;
      head(c, p);
      p.right_leg!.rotation[0] = Math.cos(w * 0.6662) * 1.4 * a;
      p.left_leg!.rotation[0] = Math.cos(w * 0.6662 + PI) * 1.4 * a;
      p.right_wing!.rotation[2] = clamp01(c.flap);
      p.left_wing!.rotation[2] = -clamp01(c.flap);
    },
    // 幼年（BabyChickenModel、CHICKEN_BABY，三种地区共用）：头长在身子上、没有单独的头部件，所以不转头；腿和翅膀同成年（ChickenModel）
    baby: {
      texSize: [16, 16],
      parts: babyChickenParts(),
      apply(c, p) {
        const w = c.walk ?? 0;
        const a = c.walkAmount ?? 0;
        p.right_leg!.rotation[0] = Math.cos(w * 0.6662) * 1.4 * a;
        p.left_leg!.rotation[0] = Math.cos(w * 0.6662 + PI) * 1.4 * a;
        p.right_wing!.rotation[2] = clamp01(c.flap);
        p.left_wing!.rotation[2] = -clamp01(c.flap);
      },
    },
  },
  'minecraft:villager': {
    id: 'minecraft:villager',
    texSize: [64, 64],
    variants: Object.fromEntries(Object.keys(VILLAGER_VARIANTS).map((v) => [v, 'minecraft:entity/villager/villager'])),
    space: { kind: 'entity', scale: 0.9375 },
    head: VILLAGER_HEAD,
    parts: villagerParts,
    // 同形的三层依次叠上：生物群系的衣服（帽子被职业挡住时头这一组不画）、职业、等级徽章
    layers: [
      { texture: villagerLayerMap((t, p) => (typeHatVisible(t, p) ? `minecraft:entity/villager/type/${t}` : null)), texSize: [64, 64], boxes: sameBoxes(villagerParts) },
      {
        texture: villagerLayerMap((t, p) => (typeHatVisible(t, p) ? null : `minecraft:entity/villager/type/${t}`)),
        texSize: [64, 64],
        boxes: sameBoxes(villagerParts.filter((p) => p.name !== 'head')),
      },
      { texture: villagerLayerMap((_t, p) => (p ? `minecraft:entity/villager/profession/${p}` : null)), texSize: [64, 64], boxes: sameBoxes(villagerParts) },
      {
        texture: villagerLayerMap((_t, p, l) => (p && p !== 'nitwit' ? `minecraft:entity/villager/profession_level/${VILLAGER_LEVELS[l - 1]}` : null)),
        texSize: [64, 64],
        boxes: sameBoxes(villagerParts),
      },
    ],
    controls: { ...HEAD_CONTROLS, ...WALK_CONTROLS },
    // 村民走路腿摆幅是人形的一半
    apply(c, p) {
      const w = c.walk ?? 0;
      const a = c.walkAmount ?? 0;
      head(c, p);
      p.right_leg!.rotation[0] = Math.cos(w * 0.6662) * 1.4 * a * 0.5;
      p.left_leg!.rotation[0] = Math.cos(w * 0.6662 + PI) * 1.4 * a * 0.5;
    },
  },
  // 僵尸村民（ZombieVillagerModel、ZombieVillagerRenderer）：人形（僵尸平举双手、人形走路），头和身子的形状同村民；
  // 衣服、职业、等级徽章三层和村民一样叠（VillagerProfessionLayer，贴图在 entity/zombie_villager/ 下，帽子遮挡规则相同）。不缩放
  'minecraft:zombie_villager': {
    id: 'minecraft:zombie_villager',
    texSize: [64, 64],
    variants: Object.fromEntries(Object.keys(VILLAGER_VARIANTS).map((v) => [v, 'minecraft:entity/zombie_villager/zombie_villager'])),
    space: { kind: 'entity' },
    parts: zombieVillagerParts,
    armor: 'zombie_villager',
    hands: HUMANOID_HANDS,
    head: VILLAGER_HEAD,
    layers: [
      { texture: villagerLayerMap((t, p) => (typeHatVisible(t, p) ? `minecraft:entity/zombie_villager/type/${t}` : null)), texSize: [64, 64], boxes: sameBoxes(zombieVillagerParts) },
      {
        texture: villagerLayerMap((t, p) => (typeHatVisible(t, p) ? null : `minecraft:entity/zombie_villager/type/${t}`)),
        texSize: [64, 64],
        boxes: sameBoxes(zombieVillagerParts.filter((p) => p.name !== 'head')),
      },
      { texture: villagerLayerMap((_t, p) => (p ? `minecraft:entity/zombie_villager/profession/${p}` : null)), texSize: [64, 64], boxes: sameBoxes(zombieVillagerParts) },
      {
        texture: villagerLayerMap((_t, p, l) => (p && p !== 'nitwit' ? `minecraft:entity/zombie_villager/profession_level/${VILLAGER_LEVELS[l - 1]}` : null)),
        texSize: [64, 64],
        boxes: sameBoxes(zombieVillagerParts),
      },
    ],
    controls: { ...HEAD_CONTROLS, ...WALK_CONTROLS, aggressive: 0, age: 0 },
    apply: humanoidApply(true),
  },
  // 猪灵（PiglinRenderer）：贴图 piglin/piglin；手势（看金子、跳舞、端弩、上弩、举武器）用控制量 armPose
  'minecraft:piglin': {
    id: 'minecraft:piglin',
    texSize: [64, 64],
    variants: { default: 'minecraft:entity/piglin/piglin' },
    space: { kind: 'entity' },
    parts: piglinParts(),
    armor: 'piglin',
    hands: HUMANOID_HANDS,
    head: PIGLIN_HEAD,
    // armPose：0 平时、1 看金子、2 跳舞、3 端弩、4 上弩（charge 0–1）、5 举着武器，见 piglinArmPose
    controls: { ...HEAD_CONTROLS, ...WALK_CONTROLS, age: 0, armPose: 0, charge: 0 },
    apply: piglinApply(false),
  },
  'minecraft:enderman': {
    id: 'minecraft:enderman',
    texSize: [64, 32],
    variants: { default: 'minecraft:entity/enderman/enderman' },
    space: { kind: 'entity' },
    parts: [
      { name: 'head', pivot: [0, -13, 0], boxes: [box([0, 0], [-4, -8, -4], [8, 8, 8])], children: [{ name: 'hat', pivot: [0, 0, 0], boxes: [box([0, 16], [-4, -8, -4], [8, 8, 8], { grow: -0.5 })] }] },
      { name: 'body', pivot: [0, -14, 0], boxes: [box([32, 16], [-4, 0, -2], [8, 12, 4])] },
      { name: 'right_arm', pivot: [-5, -12, 0], boxes: [box([56, 0], [-1, -2, -1], [2, 30, 2])] },
      { name: 'left_arm', pivot: [5, -12, 0], boxes: [box([56, 0], [-1, -2, -1], [2, 30, 2], { mirror: true })] },
      { name: 'right_leg', pivot: [-2, -5, 0], boxes: [box([56, 0], [-1, 0, -1], [2, 30, 2])] },
      { name: 'left_leg', pivot: [2, -5, 0], boxes: [box([56, 0], [-1, 0, -1], [2, 30, 2], { mirror: true })] },
    ],
    layers: [
      {
        texture: 'minecraft:entity/enderman/enderman_eyes',
        texSize: [64, 32],
        kind: 'eyes',
        boxes: { head: [box([0, 0], [-4, -8, -4], [8, 8, 8])] },
      },
    ],
    controls: { ...HEAD_CONTROLS, ...WALK_CONTROLS, age: 0 },
    // 走路：手脚摆幅是人形的一半（游戏里末影人的手臂和腿都限制在 ±0.4 弧度以内）
    apply(c, p) {
      const w = c.walk ?? 0;
      const a = c.walkAmount ?? 0;
      const lim = (x: number) => Math.max(-0.4, Math.min(0.4, x));
      head(c, p);
      // 人形的手臂（走路摆、待机摆动）先算好，再减半、限在 ±0.4；zRot 的摆动不缩
      p.right_arm!.rotation[0] = Math.cos(w * 0.6662 + PI) * a;
      p.left_arm!.rotation[0] = Math.cos(w * 0.6662) * a;
      bobArms(c, p);
      p.right_arm!.rotation[0] = lim(p.right_arm!.rotation[0] * 0.5);
      p.left_arm!.rotation[0] = lim(p.left_arm!.rotation[0] * 0.5);
      p.right_leg!.rotation[0] = lim(Math.cos(w * 0.6662) * 1.4 * a * 0.5);
      p.left_leg!.rotation[0] = lim(Math.cos(w * 0.6662 + PI) * 1.4 * a * 0.5);
    },
  },
  'minecraft:slime': {
    id: 'minecraft:slime',
    texSize: [64, 32],
    variants: { small: 'minecraft:entity/slime/slime', medium: 'minecraft:entity/slime/slime', big: 'minecraft:entity/slime/slime' },
    // 大小 1、2、4（游戏再乘 0.999）
    variantScale: { small: 0.999, medium: 1.998, big: 3.996 },
    space: { kind: 'entity' },
    parts: [
      { name: 'cube', pivot: [0, 0, 0], boxes: [box([0, 16], [-3, 17, -3], [6, 6, 6])] },
      { name: 'right_eye', pivot: [0, 0, 0], boxes: [box([32, 0], [-3.25, 18, -3.5], [2, 2, 2])] },
      { name: 'left_eye', pivot: [0, 0, 0], boxes: [box([32, 4], [1.25, 18, -3.5], [2, 2, 2])] },
      { name: 'mouth', pivot: [0, 0, 0], boxes: [box([32, 8], [0, 21, -3.5], [1, 1, 1])] },
    ],
    // 外壳：半透明的 8 × 8 × 8
    layers: [{ texture: 'minecraft:entity/slime/slime', texSize: [64, 32], kind: 'translucent', boxes: { cube: [box([0, 0], [-4, 16, -4], [8, 8, 8])] } }],
    controls: {},
  },
  'minecraft:blaze': {
    id: 'minecraft:blaze',
    texSize: [64, 32],
    variants: { default: 'minecraft:entity/blaze/blaze' },
    space: { kind: 'entity' },
    parts: [
      { name: 'head', pivot: [0, 0, 0], boxes: [box([0, 0], [-4, -4, -4], [8, 8, 8])] },
      ...blazeRods(0).map((r, i): ModelPart => ({ name: `part${i}`, pivot: r.pos, boxes: [box([0, 16], [0, 0, 0], [2, 8, 2])] })),
    ],
    controls: { ...HEAD_CONTROLS, spin: 0 },
    // spin：棒子转的相位（游戏里是 tick 数；模板按 t × 20 给就和游戏一样快）
    apply(c, p) {
      head(c, p);
      for (const [i, r] of blazeRods(c.spin ?? 0).entries()) p[`part${i}`]!.position = [...r.pos];
    },
  },
};

/** 恶魂的 9 根触手：3 × 3 排开，长度是固定的一组（游戏用固定种子取的，这里直接记结果） */
const GHAST_TENTACLES: readonly [number, number, number][] = [
  [-3.75, -5, 8],
  [1.25, -5, 13],
  [6.25, -5, 9],
  [-6.25, 0, 11],
  [-1.25, 0, 11],
  [3.75, 0, 10],
  [-3.75, 5, 12],
  [1.25, 5, 9],
  [6.25, 5, 12],
];

/** 女巫：村民的身子，头换成女巫的头（帽子四节、鼻子上的痣）；村民帽檐那一块还挂在帽子下面（女巫贴图那里是空的） */
const witchParts: ModelPart[] = villagerParts.map((p) =>
  p.name !== 'head'
    ? p
    : {
        name: 'head',
        pivot: [0, 0, 0],
        boxes: [box([0, 0], [-4, -10, -4], [8, 10, 8])],
        children: [
          {
            name: 'hat',
            pivot: [-5, -10.03125, -5],
            boxes: [box([0, 64], [0, 0, 0], [10, 2, 10])],
            children: [
              { name: 'hat_rim', pivot: [0, 0, 0], rotation: [-PI / 2, 0, 0], boxes: [box([30, 47], [-8, -8, -6], [16, 16, 1])] },
              {
                name: 'hat2',
                pivot: [1.75, -4, 2],
                rotation: [-3 * deg, 0, 1.5 * deg],
                boxes: [box([0, 76], [0, 0, 0], [7, 4, 7])],
                children: [
                  {
                    name: 'hat3',
                    pivot: [1.75, -4, 2],
                    rotation: [-6 * deg, 0, 3 * deg],
                    boxes: [box([0, 87], [0, 0, 0], [4, 4, 4])],
                    children: [{ name: 'hat4', pivot: [1.75, -2, 2], rotation: [-PI / 15, 0, 6 * deg], boxes: [box([0, 95], [0, 0, 0], [1, 2, 1], { grow: 0.25 })] }],
                  },
                ],
              },
            ],
          },
          {
            name: 'nose',
            pivot: [0, -2, 0],
            boxes: [box([24, 0], [-1, -1, -6], [2, 4, 2])],
            children: [{ name: 'mole', pivot: [0, -2, 0], boxes: [box([0, 0], [0, 3, -6.75], [1, 1, 1], { grow: -0.25 })] }],
          },
        ],
      },
);

/** 村民类走路：腿的摆幅是人形的一半 */
function villagerWalk(c: Readonly<Record<string, number>>, p: Record<string, PartState>): void {
  const w = c.walk ?? 0;
  const a = c.walkAmount ?? 0;
  head(c, p);
  p.right_leg!.rotation[0] = Math.cos(w * 0.6662) * 1.4 * a * 0.5;
  p.left_leg!.rotation[0] = Math.cos(w * 0.6662 + PI) * 1.4 * a * 0.5;
}

/** 周期 13 的三角波（−1…1），铁傀儡走路用 */
function triangleWave(x: number, period: number): number {
  return (Math.abs((x % period) - period * 0.5) - period * 0.25) / (period * 0.25);
}

const WOLF_TYPES = ['pale', 'ashen', 'black', 'chestnut', 'rusty', 'snowy', 'spotted', 'striped', 'woods'] as const;
const wolfVariants: Record<string, string> = {};
for (const t of WOLF_TYPES) {
  const base = t === 'pale' ? 'minecraft:entity/wolf/wolf' : `minecraft:entity/wolf/wolf_${t}`;
  wolfVariants[t] = base;
  wolfVariants[`${t}_tame`] = `${base}_tame`;
  wolfVariants[`${t}_angry`] = `${base}_angry`;
}
const CAT_TYPES = ['tabby', 'black', 'red', 'siamese', 'british_shorthair', 'calico', 'persian', 'ragdoll', 'white', 'jellie', 'all_black'] as const;
const HORSE_COLORS = ['white', 'creamy', 'chestnut', 'brown', 'black', 'gray', 'darkbrown'] as const;
const GOLEM_CRACKS = ['low', 'medium', 'high'] as const;

const ironGolemParts: ModelPart[] = [
  { name: 'head', pivot: [0, -7, -2], boxes: [box([0, 0], [-4, -12, -5.5], [8, 10, 8]), box([24, 0], [-1, -5, -7.5], [2, 4, 2])] },
  { name: 'body', pivot: [0, -7, 0], boxes: [box([0, 40], [-9, -2, -6], [18, 12, 11]), box([0, 70], [-4.5, 10, -3], [9, 5, 6], { grow: 0.5 })] },
  { name: 'right_arm', pivot: [0, -7, 0], boxes: [box([60, 21], [-13, -2.5, -3], [4, 30, 6])] },
  { name: 'left_arm', pivot: [0, -7, 0], boxes: [box([60, 58], [9, -2.5, -3], [4, 30, 6])] },
  { name: 'right_leg', pivot: [-4, 11, 0], boxes: [box([37, 0], [-3.5, -3, -3], [6, 16, 5])] },
  { name: 'left_leg', pivot: [5, 11, 0], boxes: [box([60, 0], [-3.5, -3, -3], [6, 16, 5], { mirror: true })] },
];

const squidParts = (): ModelPart[] => [
  { name: 'body', pivot: [0, 8, 0], boxes: [box([0, 0], [-6, -8, -6], [12, 16, 12], { grow: 0.02 })] },
  ...Array.from({ length: 8 }, (_, i): ModelPart => {
    const a = (i * PI * 2) / 8;
    return { name: `tentacle${i}`, pivot: [Math.cos(a) * 5, 15, Math.sin(a) * 5], rotation: [0, -a + PI / 2, 0], boxes: [box([48, 0], [-1, 0, -1], [2, 18, 2])] };
  }),
];

/** 幼年鱿鱼。触手按相同间隔围绕身体，枢轴朝外，共用触手张角控制量。 */
function juvenileSquid(): BabyModelDef {
  const parts: ModelPart[] = [{ name: 'body', pivot: [0, 13.25, 0], boxes: [box([0, 0], [-4, -5, -4], [8, 10, 8], { grow: 0.06 })] }];
  for (let i = 0; i < 8; i++) {
    const theta = i * PI / 4;
    parts.push({
      name: 'tentacle' + i,
      pivot: [3 * Math.cos(theta), 18.5, 3 * Math.sin(theta)],
      rotation: [0, PI / 2 - theta, 0],
      boxes: [box([0, 18], [-1, -0.5, -1], [2, 6, 2], { grow: -0.05 })],
    });
  }
  return { parts, texSize: [32, 32], space: { kind: 'entity', offset: [0, -0.35, 0] } };
}

function squidDef(id: string, texture: string): EntityModelDef {
  return {
    id,
    texSize: [64, 32],
    variants: { default: texture },
    // 游戏把鱿鱼整体往下放 0.7 格（先抬 0.5 格转身体，再落 1.2 格）
    space: { kind: 'entity', offset: [0, -0.7, 0] },
    parts: squidParts(),
    baby: juvenileSquid(),
    controls: { tentacles: 0 },
    // tentacles：触手张开的角（弧度，游戏里在 0 到约 π/4 之间起伏）
    apply(c, p) {
      for (let i = 0; i < 8; i++) p[`tentacle${i}`]!.rotation[0] = c.tentacles ?? 0;
    },
  };
}

const BATCH3: Readonly<Record<string, EntityModelDef>> = {
  'minecraft:ghast': {
    id: 'minecraft:ghast',
    texSize: [64, 32],
    variants: { default: 'minecraft:entity/ghast/ghast', shooting: 'minecraft:entity/ghast/ghast_shooting' },
    // 整个模型放大 4.5 倍（以脚底为中心）
    space: { kind: 'entity', scale: 4.5 },
    parts: [
      { name: 'body', pivot: [0, 17.6, 0], boxes: [box([0, 0], [-8, -8, -8], [16, 16, 16])] },
      ...GHAST_TENTACLES.map(([x, z, len], i): ModelPart => ({ name: `tentacle${i}`, pivot: [x, 24.6, z], boxes: [box([0, 0], [-1, 0, -1], [2, len, 2])] })),
    ],
    controls: { age: 0 },
    // age：游戏刻（模板按 t × 20 给）；触手 x 转角 0.2·sin(age·0.3 + i) + 0.4
    apply(c, p) {
      for (let i = 0; i < 9; i++) p[`tentacle${i}`]!.rotation[0] = 0.2 * Math.sin((c.age ?? 0) * 0.3 + i) + 0.4;
    },
  },
  'minecraft:magma_cube': {
    id: 'minecraft:magma_cube',
    texSize: [64, 64],
    variants: { small: 'minecraft:entity/slime/magmacube', medium: 'minecraft:entity/slime/magmacube', big: 'minecraft:entity/slime/magmacube' },
    variantScale: { small: 1, medium: 2, big: 4 },
    space: { kind: 'entity' },
    // 8 片 8×1×8 叠成方块（第 0 片贴图 (0, 0)，1–3 片 (0, 9i)，4–7 片 (32, 9i − 36)），中间一个 4×4×4 的核
    parts: [
      ...Array.from({ length: 8 }, (_, i): ModelPart => ({
        name: `cube${i}`,
        pivot: [0, 0, 0],
        boxes: [box(i === 0 ? [0, 0] : i < 4 ? [0, 9 * i] : [32, 9 * i - 36], [-4, 16 + i, -4], [8, 1, 8])],
      })),
      { name: 'inside_cube', pivot: [0, 0, 0], boxes: [box([24, 40], [-2, 18, -2], [4, 4, 4])] },
    ],
    controls: { squish: 0 },
    // squish ≥ 0：跳起时各片往上散开，第 i 片挪 −(4 − i)·squish·1.7 像素
    apply(c, p) {
      const s = Math.max(0, c.squish ?? 0);
      for (let i = 0; i < 8; i++) p[`cube${i}`]!.position[1] = -(4 - i) * s * 1.7;
    },
  },
  'minecraft:witch': {
    id: 'minecraft:witch',
    texSize: [64, 128],
    variants: { default: 'minecraft:entity/witch/witch' },
    space: { kind: 'entity', scale: 0.9375 },
    parts: witchParts,
    controls: { ...HEAD_CONTROLS, ...WALK_CONTROLS },
    apply: villagerWalk,
  },
  'minecraft:pillager': {
    id: 'minecraft:pillager',
    texSize: [64, 64],
    variants: { default: 'minecraft:entity/illager/pillager' },
    space: { kind: 'entity', scale: 0.9375 },
    hands: HUMANOID_HANDS,
    head: HEAD_DEFAULT,
    // 灾厄村民的帽子层游戏里不画（只有幻术师画），这里不放
    parts: [
      { name: 'head', pivot: [0, 0, 0], boxes: [box([0, 0], [-4, -10, -4], [8, 10, 8])], children: [{ name: 'nose', pivot: [0, -2, 0], boxes: [box([24, 0], [-1, -1, -6], [2, 4, 2])] }] },
      { name: 'body', pivot: [0, 0, 0], boxes: [box([16, 20], [-4, 0, -3], [8, 12, 6]), box([0, 38], [-4, 0, -3], [8, 20, 6], { grow: 0.5 })] },
      {
        name: 'arms',
        pivot: [0, 3, -1],
        rotation: [-0.75, 0, 0],
        boxes: [box([44, 22], [-8, -2, -2], [4, 8, 4]), box([40, 38], [-4, 2, -2], [8, 4, 4])],
        children: [{ name: 'left_shoulder', pivot: [0, 0, 0], boxes: [box([44, 22], [4, -2, -2], [4, 8, 4], { mirror: true })] }],
      },
      { name: 'right_leg', pivot: [-2, 12, 0], boxes: [box([0, 22], [-2, 0, -2], [4, 12, 4])] },
      { name: 'left_leg', pivot: [2, 12, 0], boxes: [box([0, 22], [-2, 0, -2], [4, 12, 4], { mirror: true })] },
      { name: 'right_arm', pivot: [-5, 2, 0], boxes: [box([40, 46], [-3, -2, -2], [4, 12, 4])] },
      { name: 'left_arm', pivot: [5, 2, 0], boxes: [box([40, 46], [-1, -2, -2], [4, 12, 4], { mirror: true })] },
    ],
    controls: { ...HEAD_CONTROLS, ...WALK_CONTROLS, armPose: 1 },
    // armPose：0 垂手（走路时摆），1 端弩（游戏里拿着弩时的样子，默认），2 交叉双手（只显示交叉的那组手臂）
    apply(c, p) {
      const w = c.walk ?? 0;
      const a = c.walkAmount ?? 0;
      villagerWalk(c, p);
      const pose = Math.round(c.armPose ?? 1);
      p.right_arm!.rotation[0] = Math.cos(w * 0.6662 + PI) * a;
      p.left_arm!.rotation[0] = Math.cos(w * 0.6662) * a;
      if (pose === 1) {
        const pitch = p.head!.rotation[0];
        const yaw = p.head!.rotation[1];
        p.right_arm!.rotation = [-PI / 2 + pitch + 0.1, -0.3 + yaw, 0];
        p.left_arm!.rotation = [-1.5 + pitch, 0.6 + yaw, 0];
      }
      const crossed = pose === 2;
      p.arms!.visible = crossed;
      p.right_arm!.visible = !crossed;
      p.left_arm!.visible = !crossed;
    },
  },
  'minecraft:iron_golem': {
    id: 'minecraft:iron_golem',
    texSize: [128, 128],
    // 变种是裂纹的程度（同形的一层，intact 没有）
    variants: Object.fromEntries(['intact', ...GOLEM_CRACKS].map((k) => [k, 'minecraft:entity/iron_golem/iron_golem'])),
    space: { kind: 'entity' },
    parts: ironGolemParts,
    layers: [{ texture: Object.fromEntries(GOLEM_CRACKS.map((k) => [k, `minecraft:entity/iron_golem/iron_golem_crackiness_${k}`])), texSize: [128, 128], boxes: sameBoxes(ironGolemParts) }],
    controls: { ...HEAD_CONTROLS, ...WALK_CONTROLS },
    // 走路用周期 13 的三角波：手臂 (−0.2 ± 1.5·波)·walkAmount，腿 ∓1.5·波·walkAmount
    apply(c, p) {
      const tw = triangleWave(c.walk ?? 0, 13);
      const a = c.walkAmount ?? 0;
      head(c, p);
      p.right_arm!.rotation[0] = (-0.2 + 1.5 * tw) * a;
      p.left_arm!.rotation[0] = (-0.2 - 1.5 * tw) * a;
      p.right_leg!.rotation[0] = -1.5 * tw * a;
      p.left_leg!.rotation[0] = 1.5 * tw * a;
    },
  },
  'minecraft:wolf': {
    id: 'minecraft:wolf',
    texSize: [64, 32],
    // 9 种狼，各有野生、驯服（_tame）、发怒（_angry）三张贴图
    variants: wolfVariants,
    space: { kind: 'entity' },
    parts: [
      {
        name: 'head',
        pivot: [-1, 13.5, -7],
        boxes: [],
        children: [
          {
            name: 'real_head',
            pivot: [0, 0, 0],
            boxes: [box([0, 0], [-2, -3, -2], [6, 6, 4]), box([16, 14], [-2, -5, 0], [2, 2, 1]), box([16, 14], [2, -5, 0], [2, 2, 1]), box([0, 10], [-0.5, -0.001, -5], [3, 3, 4])],
          },
        ],
      },
      { name: 'body', pivot: [0, 14, 2], rotation: [PI / 2, 0, 0], boxes: [box([18, 14], [-3, -2, -3], [6, 9, 6])] },
      { name: 'upper_body', pivot: [-1, 14, -3], rotation: [PI / 2, 0, 0], boxes: [box([21, 0], [-3, -3, -3], [8, 6, 7])] },
      { name: 'right_hind_leg', pivot: [-2.5, 16, 7], boxes: [box([0, 18], [0, 0, -1], [2, 8, 2], { mirror: true })] },
      { name: 'left_hind_leg', pivot: [0.5, 16, 7], boxes: [box([0, 18], [0, 0, -1], [2, 8, 2])] },
      { name: 'right_front_leg', pivot: [-2.5, 16, -4], boxes: [box([0, 18], [0, 0, -1], [2, 8, 2], { mirror: true })] },
      { name: 'left_front_leg', pivot: [0.5, 16, -4], boxes: [box([0, 18], [0, 0, -1], [2, 8, 2])] },
      { name: 'tail', pivot: [-1, 12, 8], rotation: [PI / 5, 0, 0], boxes: [], children: [{ name: 'real_tail', pivot: [0, 0, 0], boxes: [box([9, 18], [0, 0, -1], [2, 8, 2])] }] },
    ],
    controls: { ...HEAD_CONTROLS, ...WALK_CONTROLS },
    // 四足走路，尾巴跟着左右摆 cos(walk·0.6662)·1.4·walkAmount
    apply(c, p) {
      quadrupedApply(c, p);
      p.tail!.rotation[1] = Math.cos((c.walk ?? 0) * 0.6662) * 1.4 * (c.walkAmount ?? 0);
    },
  },
  'minecraft:cat': {
    id: 'minecraft:cat',
    texSize: [64, 32],
    variants: Object.fromEntries(CAT_TYPES.map((t) => [t, `minecraft:entity/cat/cat_${t}`])),
    space: { kind: 'entity', scale: 0.8 },
    parts: [
      {
        name: 'head',
        pivot: [0, 15, -9],
        boxes: [box([0, 0], [-2.5, -2, -3], [5, 4, 5]), box([0, 24], [-1.5, -0.001, -4], [3, 2, 2]), box([0, 10], [-2, -3, 0], [1, 1, 2]), box([6, 10], [1, -3, 0], [1, 1, 2])],
      },
      { name: 'body', pivot: [0, 12, -10], rotation: [PI / 2, 0, 0], boxes: [box([20, 0], [-2, 3, -8], [4, 16, 6])] },
      { name: 'tail1', pivot: [0, 15, 8], rotation: [0.9, 0, 0], boxes: [box([0, 15], [-0.5, 0, 0], [1, 8, 1])] },
      { name: 'tail2', pivot: [0, 20, 14], boxes: [box([4, 15], [-0.5, 0, 0], [1, 8, 1], { grow: -0.02 })] },
      { name: 'left_hind_leg', pivot: [1.1, 18, 5], boxes: [box([8, 13], [-1, 0, 1], [2, 6, 2])] },
      { name: 'right_hind_leg', pivot: [-1.1, 18, 5], boxes: [box([8, 13], [-1, 0, 1], [2, 6, 2])] },
      { name: 'left_front_leg', pivot: [1.2, 14.1, -5], boxes: [box([40, 0], [-1, 0, 0], [2, 10, 2])] },
      { name: 'right_front_leg', pivot: [-1.2, 14.1, -5], boxes: [box([40, 0], [-1, 0, 0], [2, 10, 2])] },
    ],
    controls: { ...HEAD_CONTROLS, ...WALK_CONTROLS, crouching: 0, sprinting: 0, sitting: 0, lieDown: 0, lieDownTail: 0, relax: 0 },
    // 动作见 felineApply；侧躺时渲染器整个挪 (0.4, 0.15, 0.1)·lieDown 格、绕 z 转 90°·lieDown（CatRenderer.setupRotations）
    apply: felineApply,
    rootPose: (c) => {
      const l = clamp01(c.lieDown);
      return l > 0 ? [{ t: [0.4 * l, 0.15 * l, 0.1 * l] }, { rz: 90 * l }] : [];
    },
  },
  'minecraft:horse': {
    id: 'minecraft:horse',
    texSize: [64, 64],
    variants: Object.fromEntries(HORSE_COLORS.map((t) => [t, `minecraft:entity/horse/horse_${t}`])),
    space: { kind: 'entity', scale: 1.1 },
    parts: [
      {
        name: 'body',
        pivot: [0, 11, 5],
        boxes: [box([0, 32], [-5, -8, -17], [10, 10, 22], { grow: 0.05 })],
        children: [{ name: 'tail', pivot: [0, -5, 2], rotation: [PI / 6, 0, 0], boxes: [box([42, 36], [-1.5, 0, 0], [3, 14, 4])] }],
      },
      {
        name: 'head_parts',
        pivot: [0, 4, -12],
        rotation: [PI / 6, 0, 0],
        boxes: [box([0, 35], [-2.05, -6, -2], [4, 12, 7])],
        children: [
          {
            name: 'head',
            pivot: [0, 0, 0],
            boxes: [box([0, 13], [-3, -11, -2], [6, 5, 7])],
            children: [
              { name: 'left_ear', pivot: [0, 0, 0], boxes: [box([19, 16], [0.55, -13, 4], [2, 3, 1], { grow: -0.001 })] },
              { name: 'right_ear', pivot: [0, 0, 0], boxes: [box([19, 16], [-2.55, -13, 4], [2, 3, 1], { grow: -0.001 })] },
            ],
          },
          { name: 'mane', pivot: [0, 0, 0], boxes: [box([56, 36], [-1, -11, 5.01], [2, 16, 2])] },
          { name: 'upper_mouth', pivot: [0, 0, 0], boxes: [box([0, 25], [-2, -11, -7], [4, 5, 5])] },
          // 鞍层的缰绳挂在这两个空部件上（EquineSaddleModel，转 −π/6，ridden 时才显示）
          { name: 'left_saddle_line', pivot: [0, 0, 0], rotation: [-PI / 6, 0, 0], boxes: [] },
          { name: 'right_saddle_line', pivot: [0, 0, 0], rotation: [-PI / 6, 0, 0], boxes: [] },
        ],
      },
      { name: 'left_hind_leg', pivot: [4, 14, 7], boxes: [box([48, 21], [-3, -1.01, -1], [4, 11, 4], { mirror: true })] },
      { name: 'right_hind_leg', pivot: [-4, 14, 7], boxes: [box([48, 21], [-1, -1.01, -1], [4, 11, 4])] },
      { name: 'left_front_leg', pivot: [4, 14, -10], boxes: [box([48, 21], [-3, -1.01, -1.9], [4, 11, 4], { mirror: true })] },
      { name: 'right_front_leg', pivot: [-4, 14, -10], boxes: [box([48, 21], [-1, -1.01, -1.9], [4, 11, 4])] },
    ],
    controls: EQUINE_CONTROLS,
    apply: equineApply,
  },
  'minecraft:squid': squidDef('minecraft:squid', 'minecraft:entity/squid/squid'),
  'minecraft:glow_squid': squidDef('minecraft:glow_squid', 'minecraft:entity/squid/glow_squid'),
};

// ---- 首领 ----

/** 凋灵的肋骨随 age 起伏：x 转角 (0.065 + 0.05·cos(age·0.1))·π，尾巴接在肋骨下端（长 10）、x 转角 (0.265 + 0.1·cos(age·0.1))·π */
function witherBreath(age: number): { rib: number; tail: number; tailPos: [number, number, number] } {
  const k = Math.cos(age * 0.1);
  const rib = (0.065 + 0.05 * k) * PI;
  return { rib, tail: (0.265 + 0.1 * k) * PI, tailPos: [-2, 6.9 + Math.cos(rib) * 10, -0.5 + Math.sin(rib) * 10] };
}

/** 守卫者的 12 根刺：方向（−1/0/1 的 x、y、z，乘 8 像素）和转角（π 的倍数） */
const GUARDIAN_SPIKES: readonly { dir: Vec3; rot: Vec3 }[] = [
  { dir: [0, -1, 1], rot: [1.75, 0, 0] },
  { dir: [0, -1, -1], rot: [0.25, 0, 0] },
  { dir: [1, -1, 0], rot: [0, 0, 0.25] },
  { dir: [-1, -1, 0], rot: [0, 0, 1.75] },
  { dir: [-1, 0, -1], rot: [0.5, 0.25, 0] },
  { dir: [1, 0, -1], rot: [0.5, 1.75, 0] },
  { dir: [1, 0, 1], rot: [0.5, 1.25, 0] },
  { dir: [-1, 0, 1], rot: [0.5, 0.75, 0] },
  { dir: [0, 1, 1], rot: [1.25, 0, 0] },
  { dir: [0, 1, -1], rot: [0.75, 0, 0] },
  { dir: [1, 1, 0], rot: [0, 0, 0.75] },
  { dir: [-1, 1, 0], rot: [0, 0, 1.25] },
];
/** 第 i 根刺的枢轴：离中心 (0, 16, 0) 8·(1 + 0.01·cos(age·1.5 + i) − 收回量) 像素；spikes 1 是全伸出，0 收回 0.55 */
function guardianSpike(i: number, age: number, spikes: number): [number, number, number] {
  const o = 1 + Math.cos(age * 1.5 + i) * 0.01 - (1 - spikes) * 0.55;
  const d = GUARDIAN_SPIKES[i]!.dir;
  return [d[0] * 8 * o, 16 + d[1] * 8 * o, d[2] * 8 * o];
}

function guardianDef(id: string, texture: string, scale: number): EntityModelDef {
  return {
    id,
    texSize: [64, 64],
    variants: { default: texture },
    space: scale === 1 ? { kind: 'entity' } : { kind: 'entity', scale },
    parts: [
      {
        name: 'head',
        pivot: [0, 0, 0],
        boxes: [
          box([0, 0], [-6, 10, -8], [12, 12, 16]),
          box([0, 28], [-8, 10, -6], [2, 12, 12]),
          box([0, 28], [6, 10, -6], [2, 12, 12], { mirror: true }),
          box([16, 40], [-6, 8, -6], [12, 2, 12]),
          box([16, 40], [-6, 22, -6], [12, 2, 12]),
        ],
        children: [
          ...GUARDIAN_SPIKES.map((s, i): ModelPart => ({
            name: `spike${i}`,
            pivot: guardianSpike(i, 0, 1),
            rotation: [s.rot[0] * PI, s.rot[1] * PI, s.rot[2] * PI],
            boxes: [box([0, 0], [-1, -4.5, -1], [2, 9, 2])],
          })),
          { name: 'eye', pivot: [0, 0, -8.25], boxes: [box([8, 0], [-1, 15, 0], [2, 2, 1])] },
          {
            name: 'tail0',
            pivot: [0, 0, 0],
            boxes: [box([40, 0], [-2, 14, 7], [4, 4, 8])],
            children: [
              {
                name: 'tail1',
                pivot: [-1.5, 0.5, 14],
                boxes: [box([0, 54], [0, 14, 0], [3, 3, 7])],
                children: [{ name: 'tail2', pivot: [0.5, 0.5, 6], boxes: [box([41, 32], [0, 14, 0], [2, 2, 6]), box([25, 19], [1, 10.5, 3], [1, 9, 9])] }],
              },
            ],
          },
        ],
      },
    ],
    controls: { ...HEAD_CONTROLS, age: 0, spikes: 1, swim: 0 },
    // 头（整个身体）跟着 headYaw、headPitch 转；age 让刺微微颤；spikes 0–1 刺伸出的程度；swim 是尾巴摆动的相位，三节摆幅 0.05π、0.1π、0.15π
    apply(c, p) {
      head(c, p);
      for (let i = 0; i < 12; i++) p[`spike${i}`]!.position = guardianSpike(i, c.age ?? 0, clamp01(c.spikes));
      const s = Math.sin(c.swim ?? 0);
      p.tail0!.rotation[1] = s * PI * 0.05;
      p.tail1!.rotation[1] = s * PI * 0.1;
      p.tail2!.rotation[1] = s * PI * 0.15;
    },
  };
}

const wardenParts: ModelPart[] = [
  {
    name: 'bone',
    pivot: [0, 24, 0],
    boxes: [],
    children: [
      {
        name: 'body',
        pivot: [0, -21, 0],
        boxes: [box([0, 0], [-9, -13, -4], [18, 21, 11])],
        children: [
          { name: 'right_ribcage', pivot: [-7, -2, -4], boxes: [box([90, 11], [-2, -11, -0.1], [9, 21, 0])] },
          { name: 'left_ribcage', pivot: [7, -2, -4], boxes: [box([90, 11], [-7, -11, -0.1], [9, 21, 0], { mirror: true })] },
          {
            name: 'head',
            pivot: [0, -13, 0],
            boxes: [box([0, 32], [-8, -16, -5], [16, 16, 10])],
            children: [
              { name: 'right_tendril', pivot: [-8, -12, 0], boxes: [box([52, 32], [-16, -13, 0], [16, 16, 0])] },
              { name: 'left_tendril', pivot: [8, -12, 0], boxes: [box([58, 0], [0, -13, 0], [16, 16, 0])] },
            ],
          },
          { name: 'right_arm', pivot: [-13, -13, 1], boxes: [box([44, 50], [-4, 0, -4], [8, 28, 8])] },
          { name: 'left_arm', pivot: [13, -13, 1], boxes: [box([0, 58], [-4, 0, -4], [8, 28, 8])] },
        ],
      },
      { name: 'right_leg', pivot: [-5.9, -13, 0], boxes: [box([76, 48], [-3.1, 0, -3], [6, 13, 6])] },
      { name: 'left_leg', pivot: [5.9, -13, 0], boxes: [box([76, 76], [-2.9, 0, -3], [6, 13, 6])] },
    ],
  },
];
/** 部件树里挑几个部件的长方体（监守者的各发光层只盖一部分） */
function pickBoxes(parts: readonly ModelPart[], names: readonly string[]): Record<string, readonly ModelBox[]> {
  const all = sameBoxes(parts);
  return Object.fromEntries(names.map((n) => [n, all[n]!]));
}
const WARDEN_LIMBS = ['head', 'left_arm', 'right_arm', 'left_leg', 'right_leg'] as const;

/** 末影龙的脊椎一节（脖子 5 节、尾巴 12 节都用它） */
const dragonSpine = (): ModelBox[] => [box([192, 104], [-5, -5, -5], [10, 10, 10]), box([48, 0], [-1, -9, -3], [2, 4, 6])];
function dragonSide(side: 1 | -1): ModelPart[] {
  const s = side === 1 ? 'left' : 'right';
  const m = side === 1;
  const x0 = side === 1 ? 0 : -56;
  return [
    {
      name: `${s}_wing`,
      pivot: [12 * side, 2, -6],
      boxes: [box([112, 88], [x0, -4, -4], [56, 8, 8], { mirror: m }), box([-56, 88], [x0, 0, 2], [56, 0, 56], { mirror: m })],
      children: [{ name: `${s}_wing_tip`, pivot: [56 * side, 0, 0], boxes: [box([112, 136], [x0, -2, -2], [56, 4, 4], { mirror: m }), box([-56, 144], [x0, 0, 2], [56, 0, 56], { mirror: m })] }],
    },
    {
      name: `${s}_front_leg`,
      pivot: [12 * side, 17, -6],
      rotation: [1.3, 0, 0],
      boxes: [box([112, 104], [-4, -4, -4], [8, 24, 8])],
      children: [
        {
          name: `${s}_front_leg_tip`,
          pivot: [0, 20, -1],
          rotation: [-0.5, 0, 0],
          boxes: [box([226, 138], [-3, -1, -3], [6, 24, 6])],
          children: [{ name: `${s}_front_foot`, pivot: [0, 23, 0], rotation: [0.75, 0, 0], boxes: [box([144, 104], [-4, 0, -12], [8, 4, 16])] }],
        },
      ],
    },
    {
      name: `${s}_hind_leg`,
      pivot: [16 * side, 13, 34],
      rotation: [1, 0, 0],
      boxes: [box([0, 0], [-8, -4, -8], [16, 32, 16])],
      children: [
        {
          name: `${s}_hind_leg_tip`,
          pivot: [0, 32, -4],
          rotation: [0.5, 0, 0],
          boxes: [box([196, 0], [-6, -2, 0], [12, 32, 12])],
          children: [{ name: `${s}_hind_foot`, pivot: [0, 31, 4], rotation: [0.75, 0, 0], boxes: [box([112, 0], [-9, 0, -20], [18, 6, 24])] }],
        },
      ],
    },
  ];
}
const dragonParts: ModelPart[] = [
  {
    name: 'root',
    pivot: [0, 0, 0],
    boxes: [],
    children: [
      {
        name: 'head',
        pivot: [0, 20, -62],
        boxes: [
          box([176, 44], [-6, -1, -24], [12, 5, 16]),
          box([112, 30], [-8, -8, -10], [16, 16, 16]),
          box([0, 0], [-5, -12, -4], [2, 4, 6], { mirror: true }),
          box([112, 0], [-5, -3, -22], [2, 2, 4], { mirror: true }),
          box([0, 0], [3, -12, -4], [2, 4, 6], { mirror: true }),
          box([112, 0], [3, -3, -22], [2, 2, 4], { mirror: true }),
        ],
        children: [{ name: 'jaw', pivot: [0, 4, -8], boxes: [box([176, 65], [-6, 0, -16], [12, 4, 16])] }],
      },
      ...Array.from({ length: 5 }, (_, i): ModelPart => ({ name: `neck${i}`, pivot: [0, 20, -12 - i * 10], boxes: dragonSpine() })),
      ...Array.from({ length: 12 }, (_, i): ModelPart => ({ name: `tail${i}`, pivot: [0, 10, 60 + i * 10], boxes: dragonSpine() })),
      {
        name: 'body',
        pivot: [0, 3, 8],
        boxes: [box([0, 0], [-12, 1, -16], [24, 24, 64]), box([220, 53], [-1, -5, -10], [2, 6, 12]), box([220, 53], [-1, -5, 10], [2, 6, 12]), box([220, 53], [-1, -5, 30], [2, 6, 12])],
        children: [...dragonSide(1), ...dragonSide(-1)],
      },
    ],
  },
];

const BOSSES: Readonly<Record<string, EntityModelDef>> = {
  'minecraft:wither': {
    id: 'minecraft:wither',
    texSize: [64, 64],
    variants: { default: 'minecraft:entity/wither/wither', invulnerable: 'minecraft:entity/wither/wither_invulnerable' },
    // 游戏把凋灵放大 2 倍（刚召唤、无敌时从 1.5 倍长到 2 倍，这里固定 2 倍）
    space: { kind: 'entity', scale: 2 },
    parts: [
      { name: 'shoulders', pivot: [0, 0, 0], boxes: [box([0, 16], [-10, 3.9, -0.5], [20, 3, 3])] },
      {
        name: 'ribcage',
        pivot: [-2, 6.9, -0.5],
        rotation: [0.20420352, 0, 0],
        boxes: [box([0, 22], [0, 0, 0], [3, 10, 3]), box([24, 22], [-4, 1.5, 0.5], [11, 2, 2]), box([24, 22], [-4, 4, 0.5], [11, 2, 2]), box([24, 22], [-4, 6.5, 0.5], [11, 2, 2])],
      },
      { name: 'tail', pivot: [-2, 6.9 + Math.cos(0.20420352) * 10, -0.5 + Math.sin(0.20420352) * 10], rotation: [0.83252203, 0, 0], boxes: [box([12, 22], [0, 0, 0], [3, 6, 3])] },
      { name: 'center_head', pivot: [0, 0, 0], boxes: [box([0, 0], [-4, -4, -4], [8, 8, 8])] },
      { name: 'right_head', pivot: [-8, 4, 0], boxes: [box([32, 0], [-4, -4, -4], [6, 6, 6])] },
      { name: 'left_head', pivot: [10, 4, 0], boxes: [box([32, 0], [-4, -4, -4], [6, 6, 6])] },
    ],
    controls: { ...HEAD_CONTROLS, age: 0 },
    // 中间的头跟着 headYaw、headPitch；两边的头各看各的（用 parts 的 right_head、left_head 转）；age 是游戏刻，肋骨和尾巴随它起伏
    apply(c, p) {
      p.center_head!.rotation[0] = (c.headPitch ?? 0) * deg;
      p.center_head!.rotation[1] = (c.headYaw ?? 0) * deg;
      const b = witherBreath(c.age ?? 0);
      p.ribcage!.rotation[0] = b.rib;
      p.tail!.rotation[0] = b.tail;
      p.tail!.position = b.tailPos;
    },
  },
  'minecraft:guardian': guardianDef('minecraft:guardian', 'minecraft:entity/guardian/guardian', 1),
  'minecraft:elder_guardian': guardianDef('minecraft:elder_guardian', 'minecraft:entity/guardian/guardian_elder', 2.35),
  'minecraft:warden': {
    id: 'minecraft:warden',
    texSize: [128, 128],
    variants: { default: 'minecraft:entity/warden/warden' },
    space: { kind: 'entity' },
    parts: wardenParts,
    // 发光的几层：不受光、按贴图透明度叠上去。生物发光层常亮；两层脉动的斑点交替亮（0.25·cos(age·0.045)，负的不亮）；
    // 触须（用本体贴图）和心脏按 tendrils、heart（0–1）亮
    layers: [
      { texture: 'minecraft:entity/warden/warden_bioluminescent_layer', texSize: [128, 128], kind: 'emissive', boxes: pickBoxes(wardenParts, WARDEN_LIMBS) },
      {
        texture: 'minecraft:entity/warden/warden_pulsating_spots_1',
        texSize: [128, 128],
        kind: 'emissive',
        boxes: pickBoxes(wardenParts, ['body', ...WARDEN_LIMBS]),
        opacity: (c) => Math.cos((c.age ?? 0) * 0.045) * 0.25,
      },
      {
        texture: 'minecraft:entity/warden/warden_pulsating_spots_2',
        texSize: [128, 128],
        kind: 'emissive',
        boxes: pickBoxes(wardenParts, ['body', ...WARDEN_LIMBS]),
        opacity: (c) => Math.cos((c.age ?? 0) * 0.045 + PI) * 0.25,
      },
      { texture: 'minecraft:entity/warden/warden', texSize: [128, 128], kind: 'emissive', boxes: pickBoxes(wardenParts, ['left_tendril', 'right_tendril']), opacity: (c) => c.tendrils ?? 0 },
      { texture: 'minecraft:entity/warden/warden_heart', texSize: [128, 128], kind: 'emissive', boxes: pickBoxes(wardenParts, ['body']), opacity: (c) => c.heart ?? 0 },
    ],
    controls: { ...HEAD_CONTROLS, ...WALK_CONTROLS, age: 0, tendrils: 0, heart: 0 },
    // 走路：步子 walk·0.8662，幅度 min(0.5, 3·walkAmount)（身体和低头再限 0.35）；站着时头和身体随 age 轻轻晃；
    // 触须按 tendrils 抖：±tendrils·cos(age·2.25)·0.1π
    apply(c, p) {
      const age = c.age ?? 0;
      const sm = Math.min(0.5, 3 * (c.walkAmount ?? 0));
      const sm2 = Math.min(0.35, sm);
      const ap = (c.walk ?? 0) * 0.8662;
      const h = p.head!.rotation;
      const b = p.body!.rotation;
      h[0] = (c.headPitch ?? 0) * deg + 1.2 * Math.cos(ap + PI / 2) * sm2 + 0.06 * Math.sin(age * 0.1);
      h[1] = (c.headYaw ?? 0) * deg;
      h[2] = 0.3 * Math.sin(ap) * sm + 0.06 * Math.cos(age * 0.1);
      b[0] = Math.cos(ap) * sm2 + 0.025 * Math.cos(age * 0.1);
      b[2] = 0.1 * Math.sin(ap) * sm + 0.025 * Math.sin(age * 0.1);
      p.left_leg!.rotation[0] = Math.cos(ap) * sm;
      p.right_leg!.rotation[0] = Math.cos(ap + PI) * sm;
      p.left_arm!.rotation[0] = -0.8 * Math.cos(ap) * sm;
      p.right_arm!.rotation[0] = -0.8 * Math.sin(ap) * sm;
      const t = clamp01(c.tendrils) * Math.cos(age * 2.25) * PI * 0.1;
      p.left_tendril!.rotation[0] = t;
      p.right_tendril!.rotation[0] = -t;
    },
  },
  'minecraft:ender_dragon': {
    id: 'minecraft:ender_dragon',
    texSize: [256, 256],
    variants: { default: 'minecraft:entity/enderdragon/dragon' },
    // 游戏把整条龙往后放 1 格
    space: { kind: 'entity', offset: [0, 0, -1] },
    parts: dragonParts,
    layers: [{ texture: 'minecraft:entity/enderdragon/dragon_eyes', texSize: [256, 256], kind: 'eyes', boxes: sameBoxes(dragonParts) }],
    controls: { flap: 0, perch: 0 },
    // flap：扇翅膀的相位（一圈是 1）。张嘴、上下起伏、翅膀、腿都跟着它；脖子和尾巴一节接一节（每节长 10），各节按相位微微弯。
    // perch 0–1：停在传送门上时脖子往下弯（第 i 节多 7.5·i 度，头 45 度）。悬停时脖子和尾巴不左右拐
    apply(c, p) {
      const f = (c.flap ?? 0) * 2 * PI;
      const perch = clamp01(c.perch);
      p.jaw!.rotation[0] = (Math.sin(f) + 1) * 0.2;
      let bounce = Math.sin(f - 1) + 1;
      bounce = (bounce * bounce + bounce * 2) * 0.05;
      p.root!.position = [0, (bounce - 2) * 16, -48];
      p.root!.rotation[0] = bounce * 2 * deg;
      let [x, y, z] = [0, 20, -12];
      for (let i = 0; i < 5; i++) {
        const rx = Math.cos(i * 0.45 + f) * 0.15 + perch * i * 7.5 * deg;
        p[`neck${i}`]!.rotation = [rx, 0, 0];
        p[`neck${i}`]!.position = [x, y, z];
        y += Math.sin(rx) * 10;
        z -= Math.cos(rx) * 10;
      }
      p.head!.position = [x, y, z];
      p.head!.rotation = [perch * 6 * 7.5 * deg, 0, 0];
      const lw = [0.125 - Math.cos(f) * 0.2, -0.25, -(Math.sin(f) + 0.125) * 0.8] as const;
      p.left_wing!.rotation = [lw[0], lw[1], lw[2]];
      p.right_wing!.rotation = [lw[0], -lw[1], -lw[2]];
      const tip = (Math.sin(f + 2) + 0.5) * 0.75;
      p.left_wing_tip!.rotation[2] = tip;
      p.right_wing_tip!.rotation[2] = -tip;
      for (const s of ['left', 'right']) {
        p[`${s}_hind_leg`]!.rotation[0] = 1 + bounce * 0.1;
        p[`${s}_hind_leg_tip`]!.rotation[0] = 0.5 + bounce * 0.1;
        p[`${s}_hind_foot`]!.rotation[0] = 0.75 + bounce * 0.1;
        p[`${s}_front_leg`]!.rotation[0] = 1.3 + bounce * 0.1;
        p[`${s}_front_leg_tip`]!.rotation[0] = -0.5 - bounce * 0.1;
        p[`${s}_front_foot`]!.rotation[0] = 0.75 + bounce * 0.1;
      }
      let tx = 0;
      [x, y, z] = [0, 10, 60];
      for (let i = 0; i < 12; i++) {
        tx += Math.sin(i * 0.45 + f) * 0.05;
        p[`tail${i}`]!.rotation = [tx, PI, 0];
        p[`tail${i}`]!.position = [x, y, z];
        y += Math.sin(tx) * 10;
        z += Math.cos(tx) * 10;
      }
    },
  },
};

// ---- 外层衣服 ----

/** 溺尸：人形，左臂 (32,48)、左腿 (16,48) 有自己的贴图（不镜像） */
function drownedParts(): ModelPart[] {
  return humanoid().map((p) =>
    p.name === 'left_arm' ? { ...p, boxes: [box([32, 48], [-1, -2, -2], [4, 12, 4])] } : p.name === 'left_leg' ? { ...p, boxes: [box([16, 48], [-2, 0, -2], [4, 12, 4])] } : p,
  );
}
/** 部件的长方体整体再外扩 g（外层衣服） */
function grown(parts: readonly ModelPart[], g: number): Record<string, readonly ModelBox[]> {
  return Object.fromEntries(Object.entries(sameBoxes(parts)).map(([k, bs]) => [k, bs.map((b) => ({ ...b, grow: (b.grow ?? 0) + g }))]));
}
/** 流浪者的外衣：64 × 32 的人形外扩 0.25（帽子 0.75），手臂 4 宽；人形的腿离中线 1.9、骷髅是 2，挂到骷髅腿上时挪 0.1 */
const STRAY_OUTER: Readonly<Record<string, readonly ModelBox[]>> = {
  head: [box([0, 0], [-4, -8, -4], [8, 8, 8], { grow: 0.25 })],
  hat: [box([32, 0], [-4, -8, -4], [8, 8, 8], { grow: 0.75 })],
  body: [box([16, 16], [-4, 0, -2], [8, 12, 4], { grow: 0.25 })],
  right_arm: [box([40, 16], [-3, -2, -2], [4, 12, 4], { grow: 0.25 })],
  left_arm: [box([40, 16], [-1, -2, -2], [4, 12, 4], { grow: 0.25, mirror: true })],
  right_leg: [box([0, 16], [-1.9, 0, -2], [4, 12, 4], { grow: 0.25 })],
  left_leg: [box([0, 16], [-2.1, 0, -2], [4, 12, 4], { grow: 0.25, mirror: true })],
};

/** 同一套模型、换贴图和整体缩放的生物（尸壳 1.0625 倍，凋灵骷髅 1.2 倍，洞穴蜘蛛 0.7 倍） */
/** 沼骸头上的蘑菇：红的两片、棕的四片交叉成十字，贴图 (50, 16) / (50, 22) / (50, 28)，0 厚 */
function boggedMushrooms(): ModelPart {
  const q = PI / 4;
  const plane = (name: string, uv: [number, number], from: Vec3, pivot: Vec3, rotation: Vec3): ModelPart => ({ name, pivot, rotation, boxes: [box(uv, from, [6, 4, 0])] });
  return {
    name: 'mushrooms',
    pivot: [0, 0, 0],
    boxes: [],
    children: [
      plane('red_mushroom_1', [50, 16], [-3, -3, 0], [3, -8, 3], [0, q, 0]),
      plane('red_mushroom_2', [50, 16], [-3, -3, 0], [3, -8, 3], [0, 3 * q, 0]),
      plane('brown_mushroom_1', [50, 22], [-3, -3, 0], [-3, -8, -3], [0, q, 0]),
      plane('brown_mushroom_2', [50, 22], [-3, -3, 0], [-3, -8, -3], [0, 3 * q, 0]),
      plane('brown_mushroom_3', [50, 28], [-3, -4, 0], [-2, -1, 4], [-PI / 2, 0, q]),
      plane('brown_mushroom_4', [50, 28], [-3, -4, 0], [-2, -1, 4], [-PI / 2, 0, 3 * q]),
    ],
  };
}

/** 旋风人的待机动画（BreezeAnimation.IDLE，26.1.2）：数值照游戏的 posVec / degreeVec 写法录 */
const BREEZE_IDLE: KeyframeAnimationDef = {
  length: 2,
  looping: true,
  channels: [
    {
      part: 'wind_top',
      target: 'position',
      keys: [
        { t: 0, v: posVec(0.5, 0, 0) },
        { t: 0.25, v: posVec(0.5, 0, -0.5) },
        { t: 0.75, v: posVec(-0.5, 0, -0.5) },
        { t: 1.25, v: posVec(-0.5, 0, 0.5) },
        { t: 1.75, v: posVec(0.5, 0, 0.5) },
        { t: 2, v: posVec(0.5, 0, 0) },
      ],
    },
    {
      part: 'wind_mid',
      target: 'position',
      keys: [
        { t: 0, v: posVec(0.5, 0, -0.5) },
        { t: 0.5, v: posVec(-0.5, 0, -0.5) },
        { t: 1, v: posVec(-0.5, 0, 0.5) },
        { t: 1.5, v: posVec(0.5, 0, 0.5) },
        { t: 2, v: posVec(0.5, 0, -0.5) },
      ],
    },
    {
      part: 'head',
      target: 'position',
      keys: [
        { t: 0, v: posVec(0, 0, 0), interp: 'catmullrom' },
        { t: 1, v: posVec(0, 1, 0), interp: 'catmullrom' },
        { t: 2, v: posVec(0, 0, 0), interp: 'catmullrom' },
      ],
    },
    { part: 'rods', target: 'rotation', keys: [{ t: 0, v: degreeVec(0, 0, 0) }, { t: 2, v: degreeVec(0, 1080, 0) }] },
    { part: 'rods', target: 'position', keys: [{ t: 0, v: posVec(0, 0, 0) }, { t: 1, v: posVec(0, -1, 0) }, { t: 2, v: posVec(0, 0, 0) }] },
  ],
};

/** 旋风人的头：一圈 10×3×4 的“帽檐”加 8 × 8 × 8 的头；眼睛那层用同样的两个长方体 */
const BREEZE_HEAD = [box([4, 24], [-5, -5, -4.2], [10, 3, 4]), box([0, 0], [-4, -8, -4], [8, 8, 8])];

/** 旋风人的部件：body 下面 rods（三根 2×8×2 的棒，绕成三角）和 head（带 eyes）；wind_body → wind_bottom → wind_mid → wind_top 本体不画，只挂风那层 */
function breezeParts(): ModelPart[] {
  const rod = (name: string, pivot: Vec3, rotation: Vec3): ModelPart => ({ name, pivot, rotation, boxes: [box([0, 17], [-1, 0, -3], [2, 8, 2])] });
  return [
    {
      name: 'body',
      pivot: [0, 0, 0],
      boxes: [],
      children: [
        {
          name: 'rods',
          pivot: [0, 8, 0],
          boxes: [],
          children: [
            rod('rod_1', [2.5981, -3, 1.5], [-2.7489, -1.0472, 3.1416]),
            rod('rod_2', [-2.5981, -3, 1.5], [-2.7489, 1.0472, 3.1416]),
            rod('rod_3', [0, -3, -3], [0.3927, 0, 0]),
          ],
        },
        { name: 'head', pivot: [0, 4, 0], boxes: BREEZE_HEAD, children: [{ name: 'eyes', pivot: [0, 0, 0], boxes: [] }] },
      ],
    },
    {
      name: 'wind_body',
      pivot: [0, 0, 0],
      boxes: [],
      children: [{ name: 'wind_bottom', pivot: [0, 24, 0], boxes: [], children: [{ name: 'wind_mid', pivot: [0, -7, 0], boxes: [], children: [{ name: 'wind_top', pivot: [0, -6, 0], boxes: [] }] }] }],
    },
  ];
}

/** 蠹虫的七节身子（宽、高、深，贴图位置）和三片背甲；节的 z 从 −3.5 起，相邻两节按深度的一半接上 */
function silverfishParts(): ModelPart[] {
  const sizes: Vec3[] = [[3, 2, 2], [4, 3, 2], [6, 4, 3], [3, 3, 3], [2, 2, 3], [2, 1, 2], [1, 1, 2]];
  const texs: [number, number][] = [[0, 0], [0, 4], [0, 9], [0, 16], [0, 22], [11, 0], [13, 4]];
  const z: number[] = [];
  let at = -3.5;
  const parts: ModelPart[] = sizes.map(([w, h, d], i) => {
    z.push(at);
    const part: ModelPart = { name: `segment${i}`, pivot: [0, 24 - h, at], boxes: [box(texs[i]!, [w * -0.5, 0, d * -0.5], [w, h, d])] };
    if (i < 6) at += (d + sizes[i + 1]![2]) * 0.5;
    return part;
  });
  const d = (i: number) => sizes[i]![2];
  parts.push(
    { name: 'layer0', pivot: [0, 16, z[2]!], boxes: [box([20, 0], [-5, 0, d(2) * -0.5], [10, 8, d(2)])] },
    { name: 'layer1', pivot: [0, 20, z[4]!], boxes: [box([20, 11], [-3, 0, d(4) * -0.5], [6, 4, d(4)])] },
    // 游戏原样：第三片的起点按第 4 节的深度、长度按第 1 节的
    { name: 'layer2', pivot: [0, 19, z[1]!], boxes: [box([20, 18], [-3, 0, d(4) * -0.5], [6, 5, d(1)])] },
  );
  return parts;
}

/** 疣猪兽（HoglinModel.createBodyLayer，疣猪兽、僵尸疣猪兽共用）：128 × 64 */
function hoglinParts(): ModelPart[] {
  return [
    { name: 'body', pivot: [0, 7, 0], boxes: [box([1, 1], [-8, -7, -13], [16, 14, 26])], children: [{ name: 'mane', pivot: [0, -14, -7], boxes: [box([90, 33], [0, 0, -9], [0, 10, 19], { grow: 0.001 })] }] },
    {
      name: 'head',
      pivot: [0, 2, -12],
      rotation: [0.87266463, 0, 0],
      boxes: [box([61, 1], [-7, -3, -19], [14, 6, 19])],
      children: [
        { name: 'right_ear', pivot: [-6, -2, -3], rotation: [0, 0, (-PI * 2) / 9], boxes: [box([1, 1], [-6, -1, -2], [6, 1, 4])] },
        { name: 'left_ear', pivot: [6, -2, -3], rotation: [0, 0, (PI * 2) / 9], boxes: [box([1, 6], [0, -1, -2], [6, 1, 4])] },
        { name: 'right_horn', pivot: [-7, 2, -12], boxes: [box([10, 13], [-1, -11, -1], [2, 11, 2])] },
        { name: 'left_horn', pivot: [7, 2, -12], boxes: [box([1, 13], [-1, -11, -1], [2, 11, 2])] },
      ],
    },
    { name: 'right_front_leg', pivot: [-4, 10, -8.5], boxes: [box([66, 42], [-3, 0, -3], [6, 14, 6])] },
    { name: 'left_front_leg', pivot: [4, 10, -8.5], boxes: [box([41, 42], [-3, 0, -3], [6, 14, 6])] },
    { name: 'right_hind_leg', pivot: [-5, 13, 10], boxes: [box([21, 45], [-2.5, 0, -2.5], [5, 11, 5])] },
    { name: 'left_hind_leg', pivot: [5, 13, 10], boxes: [box([0, 45], [-2.5, 0, -2.5], [5, 11, 5])] },
  ];
}

/**
 * 疣猪兽的动作（HoglinModel.setupAnim）：耳朵随走路扇（±walkAmount·sin(walk)），头只左右转（headYaw），
 * 头低着 0.87266463 弧度，headbutt（0–1，顶撞的插值）抬到 −π/9；腿 cos(walk [+π])·1.2·walkAmount，后腿和对角的前腿同相
 */
function hoglinApply(c: Readonly<Record<string, number>>, p: Record<string, PartState>): void {
  const w = c.walk ?? 0;
  const a = c.walkAmount ?? 0;
  p.right_ear!.rotation[2] = (-PI * 2) / 9 - a * Math.sin(w);
  p.left_ear!.rotation[2] = (PI * 2) / 9 + a * Math.sin(w);
  p.head!.rotation[1] = (c.headYaw ?? 0) * deg;
  const k = clamp01(c.headbutt);
  p.head!.rotation[0] = 0.87266463 + (-PI / 9 - 0.87266463) * k;
  const front = Math.cos(w) * 1.2 * a;
  const back = Math.cos(w + PI) * 1.2 * a;
  p.right_front_leg!.rotation[0] = front;
  p.left_front_leg!.rotation[0] = back;
  p.right_hind_leg!.rotation[0] = back;
  p.left_hind_leg!.rotation[0] = front;
}

/** 疣猪兽（HoglinRenderer、HoglinModel）：贴图 hoglin/hoglin；headbutt 是顶撞的插值（游戏里按攻击动画剩下的刻数算） */
const HOGLIN: EntityModelDef = {
    id: 'minecraft:hoglin',
    texSize: [128, 64],
    variants: { default: 'minecraft:entity/hoglin/hoglin' },
    space: { kind: 'entity' },
    parts: hoglinParts(),
    controls: { headYaw: 0, ...WALK_CONTROLS, headbutt: 0 },
    apply: hoglinApply,
};

/**
 * 唤魔者的手势（IllagerModel 的 SPELLCASTING、CELEBRATING），armPose 3、4；0–2 同掠夺者。
 * 施法：两臂 xRot = cos(age·0.6662)·0.25，zRot ±3π/4；欢呼：xRot = cos(age·0.6662)·0.05，右臂 zRot 2.670354、左臂 −3π/4
 */
function evokerApply(c: Readonly<Record<string, number>>, p: Record<string, PartState>): void {
  BATCH3['minecraft:pillager']!.apply!(c, p);
  const pose = Math.round(c.armPose ?? 2);
  if (pose !== 3 && pose !== 4) return;
  const age = c.age ?? 0;
  const x = Math.cos(age * 0.6662) * (pose === 3 ? 0.25 : 0.05);
  p.right_arm!.rotation = [x, 0, pose === 3 ? (PI * 3) / 4 : 2.670354];
  p.left_arm!.rotation = [x, 0, (-PI * 3) / 4];
  p.right_arm!.position = [-5, p.right_arm!.position[1], 0];
  p.left_arm!.position = [5, p.left_arm!.position[1], 0];
  p.arms!.visible = false;
  p.right_arm!.visible = true;
  p.left_arm!.visible = true;
}

/** 恼鬼（VexModel.createBodyLayer）：32 × 32，根往上 2.5 像素；身子两层（下面那层缩 0.2），手臂缩 0.1，两片 0 厚的翅膀 */
function vexParts(): ModelPart[] {
  return [
    {
      name: 'root',
      pivot: [0, -2.5, 0],
      boxes: [],
      children: [
        { name: 'head', pivot: [0, 20, 0], boxes: [box([0, 0], [-2.5, -5, -2.5], [5, 5, 5])] },
        {
          name: 'body',
          pivot: [0, 20, 0],
          boxes: [box([0, 10], [-1.5, 0, -1], [3, 4, 2]), box([0, 16], [-1.5, 1, -1], [3, 5, 2], { grow: -0.2 })],
          children: [
            { name: 'right_arm', pivot: [-1.75, 0.25, 0], boxes: [box([23, 0], [-1.25, -0.5, -1], [2, 4, 2], { grow: -0.1 })] },
            { name: 'left_arm', pivot: [1.75, 0.25, 0], boxes: [box([23, 6], [-0.75, -0.5, -1], [2, 4, 2], { grow: -0.1 })] },
            { name: 'left_wing', pivot: [0.5, 1, 1], boxes: [box([16, 14], [0, 0, 0], [0, 5, 8], { mirror: true })] },
            { name: 'right_wing', pivot: [-0.5, 1, 1], boxes: [box([16, 14], [0, 0, 0], [0, 5, 8])] },
          ],
        },
      ],
    },
  ];
}

/**
 * 恼鬼的动作（VexModel.setupAnim）：头 headYaw、headPitch；手臂 zRot ±(π/5 + bob)，bob = cos(age·5.5°)·0.1；
 * 不冲刺时身子前倾 π/20，冲刺（charging 1，空手）时身子直、两臂往前 −1.2217305；
 * 翅膀 yRot = ±(1.0995574 + cos(age·45.836624°)·16.2°)，xRot 0.47123888、zRot ∓0.47123888
 */
function vexApply(c: Readonly<Record<string, number>>, p: Record<string, PartState>): void {
  const age = c.age ?? 0;
  head(c, p);
  const bob = Math.cos(age * 5.5 * deg) * 0.1;
  p.right_arm!.rotation[2] = PI / 5 + bob;
  p.left_arm!.rotation[2] = -(PI / 5 + bob);
  if ((c.charging ?? 0) >= 0.5) {
    p.body!.rotation[0] = 0;
    p.right_arm!.rotation = [-1.2217305, PI / 12, -0.47123888 - bob];
    p.left_arm!.rotation = [-1.2217305, -PI / 12, 0.47123888 + bob];
  } else p.body!.rotation[0] = PI / 20;
  const wing = 1.0995574 + Math.cos(age * 45.836624 * deg) * deg * 16.2;
  p.left_wing!.rotation = [0.47123888, wing, -0.47123888];
  p.right_wing!.rotation = [0.47123888, -wing, 0.47123888];
}

/** 劫掠兽（RavagerModel.createBodyLayer）：128 × 128；脖子 → 头 → 两只角、下巴；身子转 π/2 躺平；四条 8×37×8 的腿 */
function ravagerParts(): ModelPart[] {
  const horn = (name: string, x: number, mirror: boolean): ModelPart => ({ name, pivot: [x, -14, -8], rotation: [1.0995574, 0, 0], boxes: [box([74, 55], [0, -14, -2], [2, 14, 4], { mirror })] });
  const leg = (name: string, x: number, z: number, uv: [number, number], mirror: boolean): ModelPart => ({ name, pivot: [x, -13, z], boxes: [box(uv, [-4, 0, -4], [8, 37, 8], { mirror })] });
  return [
    {
      name: 'neck',
      pivot: [0, -7, 5.5],
      boxes: [box([68, 73], [-5, -1, -18], [10, 10, 18])],
      children: [
        {
          name: 'head',
          pivot: [0, 16, -17],
          boxes: [box([0, 0], [-8, -20, -14], [16, 20, 16]), box([0, 0], [-2, -6, -18], [4, 8, 4])],
          children: [horn('right_horn', -10, false), horn('left_horn', 8, true), { name: 'mouth', pivot: [0, -2, 2], boxes: [box([0, 36], [-8, 0, -16], [16, 3, 16])] }],
        },
      ],
    },
    { name: 'body', pivot: [0, 1, 2], rotation: [PI / 2, 0, 0], boxes: [box([0, 55], [-7, -10, -7], [14, 16, 20]), box([0, 91], [-6, 6, -7], [12, 13, 18])] },
    leg('right_hind_leg', -8, 18, [96, 0], false),
    leg('left_hind_leg', 8, 18, [96, 0], true),
    leg('right_front_leg', -8, -5, [64, 0], false),
    leg('left_front_leg', 8, -5, [64, 0], true),
  ];
}

/**
 * 劫掠兽的动作（RavagerModel.setupAnim）：attack（攻击剩下的刻数，0–10）时脖子往前顶 12·((1 + 三角波)/2)³、张嘴；
 * stunned（眩晕剩下的刻数）时脖子低 0.21991149、左右晃 sin(stunned/40·10)·3、嘴张 0.05π；roar（吼叫的进度）时嘴张 π/2·sin(roar·π/4)；
 * 平时嘴张 0.01π。头 headYaw、headPitch；腿 cos(walk·0.6662 [+π])·0.4·walkAmount，后腿和对角的前腿同相
 */
function ravagerApply(c: Readonly<Record<string, number>>, p: Record<string, PartState>): void {
  const attack = c.attack ?? 0;
  const stunned = c.stunned ?? 0;
  const roar = c.roar ?? 0;
  const neck = p.neck!;
  const mouth = p.mouth!;
  if (attack > 0) {
    const wave = (Math.abs((attack % 10) - 5) - 2.5) / 2.5;
    const k = (1 + wave) * 0.5;
    const push = k * k * k * 12;
    neck.position[2] = -6.5 + push;
    neck.position[1] = -7 - push * Math.sin(neck.rotation[0]);
    mouth.rotation[0] = attack > 5 ? Math.sin((-4 + attack) / 4) * PI * 0.4 : (PI / 20) * Math.sin((PI * attack) / 10);
  } else {
    neck.position = [0, -7 + Math.sin(neck.rotation[0]), 5.5];
    const isStunned = stunned > 0;
    neck.rotation[0] = isStunned ? 0.21991149 : 0;
    mouth.rotation[0] = PI * (isStunned ? 0.05 : 0.01);
    if (isStunned) neck.position[0] = Math.sin((stunned / 40) * 10) * 3;
    else if (roar > 0) mouth.rotation[0] = (PI / 2) * Math.sin(roar * PI * 0.25);
  }
  p.head!.rotation[0] = (c.headPitch ?? 0) * deg;
  p.head!.rotation[1] = (c.headYaw ?? 0) * deg;
  const w = (c.walk ?? 0) * 0.6662;
  const r = 0.4 * (c.walkAmount ?? 0);
  p.right_hind_leg!.rotation[0] = Math.cos(w) * r;
  p.left_hind_leg!.rotation[0] = Math.cos(w + PI) * r;
  p.right_front_leg!.rotation[0] = Math.cos(w + PI) * r;
  p.left_front_leg!.rotation[0] = Math.cos(w) * r;
}

/** 幻翼（PhantomModel.createBodyLayer）：64 × 64；身子低头 0.1，翅膀根、翅膀尖各翘 0.1，尾巴两节，头抬 0.2 */
function phantomParts(): ModelPart[] {
  return [
    {
      name: 'body',
      pivot: [0, 0, 0],
      rotation: [-0.1, 0, 0],
      boxes: [box([0, 8], [-3, -2, -8], [5, 3, 9])],
      children: [
        { name: 'tail_base', pivot: [0, -2, 1], boxes: [box([3, 20], [-2, 0, 0], [3, 2, 6])], children: [{ name: 'tail_tip', pivot: [0, 0.5, 6], boxes: [box([4, 29], [-1, 0, 0], [1, 1, 6])] }] },
        {
          name: 'left_wing_base',
          pivot: [2, -2, -8],
          rotation: [0, 0, 0.1],
          boxes: [box([23, 12], [0, 0, 0], [6, 2, 9])],
          children: [{ name: 'left_wing_tip', pivot: [6, 0, 0], rotation: [0, 0, 0.1], boxes: [box([16, 24], [0, 0, 0], [13, 1, 9])] }],
        },
        {
          name: 'right_wing_base',
          pivot: [-3, -2, -8],
          rotation: [0, 0, -0.1],
          boxes: [box([23, 12], [-6, 0, 0], [6, 2, 9], { mirror: true })],
          children: [{ name: 'right_wing_tip', pivot: [-6, 0, 0], rotation: [0, 0, -0.1], boxes: [box([16, 24], [-13, 0, 0], [13, 1, 9], { mirror: true })] }],
        },
        { name: 'head', pivot: [0, 1, -7], rotation: [0.2, 0, 0], boxes: [box([0, 0], [-4, -2, -5], [7, 3, 5])] },
      ],
    },
  ];
}

/**
 * 幻翼扇翅膀（PhantomModel.setupAnim）：a = age·7.448451°，翅膀根、翅膀尖 zRot = ±cos(a)·16°（盖掉初始的 0.1），
 * 尾巴两节 xRot = −(5 + cos(2a)·5)°。游戏里 age 还加上每只幻翼不同的偏移
 */
function phantomApply(c: Readonly<Record<string, number>>, p: Record<string, PartState>): void {
  const a = (c.age ?? 0) * 7.448451 * deg;
  const wing = Math.cos(a) * 16 * deg;
  p.left_wing_base!.rotation[2] = wing;
  p.left_wing_tip!.rotation[2] = wing;
  p.right_wing_base!.rotation[2] = -wing;
  p.right_wing_tip!.rotation[2] = -wing;
  const tail = -(5 + Math.cos(a * 2) * 5) * deg;
  p.tail_base!.rotation[0] = tail;
  p.tail_tip!.rotation[0] = tail;
}

/** 兔子跳的动画（RabbitAnimation.HOP，26.1.2）：数值照游戏的 posVec / degreeVec 写法录 */
const RABBIT_HOP: KeyframeAnimationDef = {
  length: 0.75,
  looping: true,
  channels: [
    {
      part: 'body',
      target: 'rotation',
      keys: [
        { t: 0, v: degreeVec(0, 0, 0) },
        { t: 0.125, v: degreeVec(0, 0, 0) },
        { t: 0.2083, v: degreeVec(4, 0, 0), interp: 'catmullrom' },
        { t: 0.2917, v: degreeVec(32.5, 0, 0) },
        { t: 0.4167, v: degreeVec(33, 0, 0), interp: 'catmullrom' },
        { t: 0.5833, v: degreeVec(18, 0, 0), interp: 'catmullrom' },
        { t: 0.75, v: degreeVec(0, 0, 0) },
      ],
    },
    {
      part: 'body',
      target: 'position',
      keys: [
        { t: 0, v: posVec(0, 0, 0) },
        { t: 0.75, v: posVec(0, 0, 0) },
      ],
    },
    {
      part: 'head',
      target: 'rotation',
      keys: [
        { t: 0, v: degreeVec(0, 0, 0) },
        { t: 0.125, v: degreeVec(0, 0, 0) },
        { t: 0.2083, v: degreeVec(-4, 0, 0) },
        { t: 0.2917, v: degreeVec(-32.17, 0, 0) },
        { t: 0.375, v: degreeVec(-34.58, 0, 0) },
        { t: 0.5833, v: degreeVec(-20, 0, 0) },
        { t: 0.75, v: degreeVec(0, 0, 0) },
      ],
    },
    {
      part: 'head',
      target: 'position',
      keys: [
        { t: 0, v: posVec(0, 0, 0) },
        { t: 0.125, v: posVec(0, 0, 0) },
        { t: 0.375, v: posVec(0, 0, 0) },
        { t: 0.75, v: posVec(0, 0, 0) },
      ],
    },
    {
      part: 'backlegs',
      target: 'rotation',
      keys: [
        { t: 0, v: degreeVec(0, 0, 0) },
        { t: 0.125, v: degreeVec(0, 0, 0) },
        { t: 0.25, v: degreeVec(125, 0, 0) },
        { t: 0.2917, v: degreeVec(125, 0, 0) },
        { t: 0.375, v: degreeVec(120, 0, 0) },
        { t: 0.4583, v: degreeVec(95, 0, 0) },
        { t: 0.5417, v: degreeVec(42, 0, 0) },
        { t: 0.6667, v: degreeVec(0, 0, 0) },
        { t: 0.75, v: degreeVec(0, 0, 0) },
      ],
    },
    {
      part: 'backlegs',
      target: 'position',
      keys: [
        { t: 0, v: posVec(0, 0, 0) },
        { t: 0.6667, v: posVec(0, 0, 0) },
        { t: 0.75, v: posVec(0, 0, 0) },
      ],
    },
    {
      part: 'frontlegs',
      target: 'rotation',
      keys: [
        { t: 0, v: degreeVec(-0.17, 0, 0) },
        { t: 0.125, v: degreeVec(-0.17, 0, 0) },
        { t: 0.2083, v: degreeVec(25.25, 0, 0) },
        { t: 0.2917, v: degreeVec(-65, 0, 0), interp: 'catmullrom' },
        { t: 0.4583, v: degreeVec(-67.5, 0, 0), interp: 'catmullrom' },
        { t: 0.625, v: degreeVec(-1.25, 0, 0) },
        { t: 0.749, v: degreeVec(-1.25, 0, 0) },
        { t: 0.75, v: degreeVec(0, 0, 0) },
      ],
    },
    {
      part: 'frontlegs',
      target: 'position',
      keys: [
        { t: 0, v: posVec(0, 0, 0) },
        { t: 0.125, v: posVec(0, 0, 0) },
        { t: 0.3333, v: posVec(0, 0.5, 0.6) },
        { t: 0.4167, v: posVec(0, 0.9, 0.4) },
        { t: 0.75, v: posVec(0, 0, 0) },
      ],
    },
    {
      part: 'right_front_leg',
      target: 'rotation',
      keys: [
        { t: 0, v: degreeVec(0, 0, 0), interp: 'catmullrom' },
        { t: 0.125, v: degreeVec(0, 0, 0), interp: 'catmullrom' },
        { t: 0.2083, v: degreeVec(0, 0, 0), interp: 'catmullrom' },
        { t: 0.3333, v: degreeVec(0, 0, -17.5), interp: 'catmullrom' },
        { t: 0.5, v: degreeVec(0, 0, -17.5), interp: 'catmullrom' },
        { t: 0.5833, v: degreeVec(0, 0, -2), interp: 'catmullrom' },
        { t: 0.75, v: degreeVec(0, 0, 0), interp: 'catmullrom' },
      ],
    },
    {
      part: 'right_front_leg',
      target: 'position',
      keys: [
        { t: 0, v: posVec(0, 0, 0) },
        { t: 0.125, v: posVec(0, 0, 0) },
        { t: 0.2083, v: posVec(0, 0, 0) },
        { t: 0.75, v: posVec(0, 0, 0) },
      ],
    },
    {
      part: 'left_front_leg',
      target: 'rotation',
      keys: [
        { t: 0, v: degreeVec(0, 0, 0), interp: 'catmullrom' },
        { t: 0.125, v: degreeVec(0, 0, 0), interp: 'catmullrom' },
        { t: 0.2083, v: degreeVec(0, 0, 0), interp: 'catmullrom' },
        { t: 0.3333, v: degreeVec(0, 0, 20), interp: 'catmullrom' },
        { t: 0.5, v: degreeVec(0, 0, 20), interp: 'catmullrom' },
        { t: 0.5833, v: degreeVec(0, 0, 2), interp: 'catmullrom' },
        { t: 0.75, v: degreeVec(0, 0, 0), interp: 'catmullrom' },
      ],
    },
    {
      part: 'left_front_leg',
      target: 'position',
      keys: [
        { t: 0, v: posVec(0, 0, 0) },
        { t: 0.125, v: posVec(0, 0, 0) },
        { t: 0.2083, v: posVec(0, 0, 0) },
        { t: 0.75, v: posVec(0, 0, 0) },
      ],
    },
    {
      part: 'left_ear',
      target: 'rotation',
      keys: [
        { t: 0, v: degreeVec(0, 0, 0), interp: 'catmullrom' },
        { t: 0.125, v: degreeVec(2.5, 0, 0), interp: 'catmullrom' },
        { t: 0.375, v: degreeVec(-48.5, 0, 0), interp: 'catmullrom' },
        { t: 0.5417, v: degreeVec(-41.24, 0, 0), interp: 'catmullrom' },
        { t: 0.75, v: degreeVec(0, 0, 0) },
      ],
    },
    {
      part: 'left_ear',
      target: 'position',
      keys: [
        { t: 0, v: posVec(-0.025, 0, 0), interp: 'catmullrom' },
        { t: 0.2083, v: posVec(-0.025, -0.2, 0), interp: 'catmullrom' },
        { t: 0.375, v: posVec(-0.02, -0.3, 0), interp: 'catmullrom' },
        { t: 0.75, v: posVec(-0.025, 0, 0), interp: 'catmullrom' },
      ],
    },
    {
      part: 'right_ear',
      target: 'rotation',
      keys: [
        { t: 0, v: degreeVec(0, 0, 0), interp: 'catmullrom' },
        { t: 0.125, v: degreeVec(7.5, 0, 0), interp: 'catmullrom' },
        { t: 0.375, v: degreeVec(-31.5, 0, 0), interp: 'catmullrom' },
        { t: 0.5, v: degreeVec(-35.33, 0, 0), interp: 'catmullrom' },
        { t: 0.75, v: degreeVec(0, 0, 0), interp: 'catmullrom' },
      ],
    },
    {
      part: 'right_ear',
      target: 'position',
      keys: [
        { t: 0, v: posVec(0.025, 0, 0), interp: 'catmullrom' },
        { t: 0.2083, v: posVec(0.025, -0.3, 0), interp: 'catmullrom' },
        { t: 0.375, v: posVec(0.02, -0.23, 0), interp: 'catmullrom' },
        { t: 0.75, v: posVec(0.025, 0, 0), interp: 'catmullrom' },
      ],
    },
    {
      part: 'right_hind_leg',
      target: 'rotation',
      keys: [
        { t: 0, v: degreeVec(0, -2.5, 0) },
        { t: 0.1667, v: degreeVec(0, -2.5, 0) },
        { t: 0.2083, v: degreeVec(47.5, 0, 0), interp: 'catmullrom' },
        { t: 0.4167, v: degreeVec(47.5, 0, 0), interp: 'catmullrom' },
        { t: 0.4583, v: degreeVec(0, 0, 0) },
        { t: 0.75, v: degreeVec(0, -2.5, 0) },
      ],
    },
    {
      part: 'right_hind_leg',
      target: 'position',
      keys: [
        { t: 0, v: posVec(0, 0, 0) },
        { t: 0.6667, v: posVec(0, 0, 0) },
        { t: 0.75, v: posVec(0, 0, 0) },
      ],
    },
    {
      part: 'left_hind_leg',
      target: 'rotation',
      keys: [
        { t: 0, v: degreeVec(0, 0, 0) },
        { t: 0.1667, v: degreeVec(0, 0, 0) },
        { t: 0.2083, v: degreeVec(47.5, 0, 0) },
        { t: 0.4167, v: degreeVec(47.5, 0, 0), interp: 'catmullrom' },
        { t: 0.4583, v: degreeVec(0, 0, 0) },
        { t: 0.75, v: degreeVec(0, 0, 0) },
      ],
    },
    {
      part: 'left_hind_leg',
      target: 'position',
      keys: [
        { t: 0, v: posVec(0, 0, 0) },
        { t: 0.6667, v: posVec(0, 0, 0) },
        { t: 0.75, v: posVec(0, 0, 0) },
      ],
    },
    {
      part: 'tail',
      target: 'rotation',
      keys: [
        { t: 0, v: degreeVec(0, 0, 0) },
        { t: 0.125, v: degreeVec(-25, 0, 0) },
        { t: 0.3333, v: degreeVec(15, 0, 0) },
        { t: 0.375, v: degreeVec(27.5, 0, 0) },
        { t: 0.75, v: degreeVec(0, 0, 0) },
      ],
    },
    {
      part: 'tail',
      target: 'position',
      keys: [
        { t: 0, v: posVec(0, 0, 0) },
        { t: 0.75, v: posVec(0, 0, 0) },
      ],
    },
  ],
};

/** 兔子歪头的待机动画（RabbitAnimation.IDLE_HEAD_TILT，26.1.2；身子的缩放通道全是 1，没录） */
const RABBIT_IDLE_HEAD_TILT: KeyframeAnimationDef = {
  length: 4,
  looping: false,
  channels: [
    {
      part: 'body',
      target: 'rotation',
      keys: [
        { t: 0, v: degreeVec(0, 0, 0) },
        { t: 0.25, v: degreeVec(-62, 0, 0) },
        { t: 0.3333, v: degreeVec(-57, 0, 0) },
        { t: 0.7083, v: degreeVec(-57, 0, 0) },
        { t: 0.875, v: degreeVec(-57, 12, 2) },
        { t: 0.9583, v: degreeVec(-57, 5, 1) },
        { t: 1.5417, v: degreeVec(-57, 5, 1) },
        { t: 1.7083, v: degreeVec(-56.5, -16, -3) },
        { t: 1.7917, v: degreeVec(-57, -7.5, -1.5) },
        { t: 2.5417, v: degreeVec(-57, -7.5, -1.5) },
        { t: 2.7083, v: degreeVec(-57, 11, 2) },
        { t: 2.7917, v: degreeVec(-57, 5, 1) },
        { t: 2.9583, v: degreeVec(-57, 5, 1) },
        { t: 3.1667, v: degreeVec(-57, 5, 1) },
        { t: 3.25, v: degreeVec(-57.5, 5, 1) },
        { t: 3.4583, v: degreeVec(-60, 5, 0.5) },
        { t: 3.5833, v: degreeVec(-60, 5, 0.5) },
        { t: 3.6667, v: degreeVec(-39.5, 3.5, 0.5) },
        { t: 3.8333, v: degreeVec(10, 0, 0) },
        { t: 3.9167, v: degreeVec(0, 0, 0) },
      ],
    },
    {
      part: 'body',
      target: 'position',
      keys: [
        { t: 0, v: posVec(0, 0, 0) },
        { t: 0.1667, v: posVec(0, 0.7, 0) },
        { t: 0.25, v: posVec(0, 0, 0) },
        { t: 3.8333, v: posVec(0, 0, 0) },
        { t: 3.9167, v: posVec(0, 0, 0) },
      ],
    },
    {
      part: 'tail',
      target: 'rotation',
      keys: [
        { t: 0, v: degreeVec(0, 0, 0) },
        { t: 0.0833, v: degreeVec(33, 0, 0), interp: 'catmullrom' },
        { t: 0.2083, v: degreeVec(54.5, 0, 0), interp: 'catmullrom' },
        { t: 0.2917, v: degreeVec(55, 0, 0), interp: 'catmullrom' },
        { t: 0.375, v: degreeVec(55, 0, 0) },
        { t: 0.7083, v: degreeVec(55, 0, 0) },
        { t: 0.8333, v: degreeVec(55, -3.5, -19.5), interp: 'catmullrom' },
        { t: 0.9167, v: degreeVec(55, -6, 7.5), interp: 'catmullrom' },
        { t: 1.0417, v: degreeVec(55, 0, 0) },
        { t: 1.5417, v: degreeVec(55, 0, 0) },
        { t: 1.625, v: degreeVec(55, 2.5, 12.5), interp: 'catmullrom' },
        { t: 1.7083, v: degreeVec(55, 4.5, 25.5), interp: 'catmullrom' },
        { t: 1.7917, v: degreeVec(55, 19.5, -16), interp: 'catmullrom' },
        { t: 1.875, v: degreeVec(55, 0, 0) },
        { t: 2.5417, v: degreeVec(54.5, 0, 0) },
        { t: 3.5833, v: degreeVec(54.5, 0, 0) },
        { t: 3.8333, v: degreeVec(-46, 0, 0), interp: 'catmullrom' },
        { t: 3.9167, v: degreeVec(0, 0, 0), interp: 'catmullrom' },
      ],
    },
    {
      part: 'tail',
      target: 'position',
      keys: [
        { t: 0, v: posVec(0, 0, 0) },
        { t: 0.7083, v: posVec(0, 0, 0) },
        { t: 0.8333, v: posVec(0, 0, 0), interp: 'catmullrom' },
        { t: 0.9167, v: posVec(0, 0, 0), interp: 'catmullrom' },
        { t: 1.0417, v: posVec(0, 0, 0) },
        { t: 1.5417, v: posVec(0, 0, 0) },
        { t: 3.8333, v: posVec(0, 0, 0) },
        { t: 3.9167, v: posVec(0, 0, 0) },
      ],
    },
    {
      part: 'head',
      target: 'rotation',
      keys: [
        { t: 0, v: degreeVec(0, 0, 0) },
        { t: 0.25, v: degreeVec(54.5, 0, 0) },
        { t: 0.3333, v: degreeVec(40, 0, 0) },
        { t: 0.75, v: degreeVec(40, 0, 0) },
        { t: 0.9167, v: degreeVec(40, 20.5, -11), interp: 'catmullrom' },
        { t: 1, v: degreeVec(39.5, 11.5, -6), interp: 'catmullrom' },
        { t: 1.2917, v: degreeVec(39.3, 11.5, -6) },
        { t: 1.75, v: degreeVec(39.5, 11.5, -6) },
        { t: 1.9167, v: degreeVec(36, -28.5, 16.5) },
        { t: 2, v: degreeVec(38, -18.5, 10) },
        { t: 2.625, v: degreeVec(38, -18.5, 10) },
        { t: 2.7083, v: degreeVec(40, 0, 0) },
        { t: 2.7917, v: degreeVec(40, 0, 0) },
        { t: 2.9583, v: degreeVec(40, 0, 0) },
        { t: 3.1667, v: degreeVec(40, 0, 0) },
        { t: 3.25, v: degreeVec(42.5, -0.25, 0) },
        { t: 3.5833, v: degreeVec(45.5, -0.5, 0) },
        { t: 3.8333, v: degreeVec(-20, 0, 0), interp: 'catmullrom' },
        { t: 3.9167, v: degreeVec(0, 0, 0) },
      ],
    },
    {
      part: 'head',
      target: 'position',
      keys: [
        { t: 0, v: posVec(0, 0, 0) },
        { t: 0.25, v: posVec(0, 0, -2.5) },
        { t: 0.3333, v: posVec(0, 0, -2) },
        { t: 0.5833, v: posVec(0, 0, -2) },
        { t: 0.75, v: posVec(0, 0, -2) },
        { t: 1.75, v: posVec(0, 0, -2) },
        { t: 2.7083, v: posVec(0, 0, -2) },
        { t: 3.5833, v: posVec(0, 0, -2) },
        { t: 3.8333, v: posVec(0, -1, 0), interp: 'catmullrom' },
        { t: 3.9167, v: posVec(0, 0, 0) },
      ],
    },
    {
      part: 'left_ear',
      target: 'rotation',
      keys: [
        { t: 0, v: degreeVec(0, 0, 0) },
        { t: 0.2083, v: degreeVec(35, 0, 0) },
        { t: 0.2917, v: degreeVec(19, 0, 0) },
        { t: 0.3333, v: degreeVec(0, 0, 0) },
        { t: 0.75, v: degreeVec(0, 0, 0) },
        { t: 0.9167, v: degreeVec(-15, 0, 7.5) },
        { t: 1, v: degreeVec(-7.5, 0, -5) },
        { t: 1.0833, v: degreeVec(0, 0, 0) },
        { t: 1.6667, v: degreeVec(0, 0, 0) },
        { t: 1.75, v: degreeVec(-3, 1.5, -17) },
        { t: 1.8333, v: degreeVec(0, 0, 0) },
        { t: 1.9167, v: degreeVec(-48.75, 0, 5) },
        { t: 2, v: degreeVec(-65, 2.5, 0.5) },
        { t: 2.0833, v: degreeVec(-45, 0, 0) },
        { t: 2.1667, v: degreeVec(-40, 0, 0) },
        { t: 2.5417, v: degreeVec(-40, 0, 0) },
        { t: 2.625, v: degreeVec(11, 0, 0) },
        { t: 2.7083, v: degreeVec(23.25, 0, 3.75) },
        { t: 2.75, v: degreeVec(25.5, 2, 6) },
        { t: 2.8333, v: degreeVec(10, -0.5, 0.75) },
        { t: 3.625, v: degreeVec(10, -0.5, 0.75) },
        { t: 3.7083, v: degreeVec(-25, 0.25, -1) },
        { t: 3.7917, v: degreeVec(-19, 0, -1) },
        { t: 3.8333, v: degreeVec(2.5, 0.2, -0.5) },
        { t: 3.9167, v: degreeVec(0, 0, 0) },
      ],
    },
    {
      part: 'left_ear',
      target: 'position',
      keys: [
        { t: 0, v: posVec(-0.025, 0, 0) },
        { t: 0.2083, v: posVec(-0.125, -0.6553, 0.1589) },
        { t: 0.3333, v: posVec(-0.025, 0, 0) },
        { t: 0.75, v: posVec(-0.025, 0, 0) },
        { t: 0.9167, v: posVec(-0.0502, -0.1915, -0.0518) },
        { t: 1, v: posVec(-0.2423, -0.1025, 0.0261) },
        { t: 1.0833, v: posVec(-0.025, 0, 0) },
        { t: 1.6667, v: posVec(-0.025, 0, 0) },
        { t: 1.75, v: posVec(-0.3, -0.3, 0) },
        { t: 1.7917, v: posVec(-0.095, -0.15, 0) },
        { t: 1.8333, v: posVec(-0.025, 0, 0) },
        { t: 2, v: posVec(-0.025, -0.575, 0) },
        { t: 2.0833, v: posVec(-0.025, -0.575, 0) },
        { t: 2.1667, v: posVec(-0.025, -0.575, 0) },
        { t: 2.5417, v: posVec(-0.065, -0.575, 0) },
        { t: 2.625, v: posVec(-0.025, -0.25, 0) },
        { t: 2.75, v: posVec(-0.025, -0.25, 0.25) },
        { t: 2.7917, v: posVec(-0.025, -0.25, 0) },
        { t: 2.8333, v: posVec(-0.025, -0.25, 0) },
        { t: 3.625, v: posVec(-0.025, -0.25, 0) },
        { t: 3.9167, v: posVec(-0.025, 0, 0) },
      ],
    },
    {
      part: 'right_ear',
      target: 'rotation',
      keys: [
        { t: 0, v: degreeVec(0, 0, 0) },
        { t: 0.1667, v: degreeVec(35, 0, 0) },
        { t: 0.3333, v: degreeVec(0, 0, 0) },
        { t: 0.75, v: degreeVec(0, 0, 0) },
        { t: 0.9167, v: degreeVec(-22.3423, -2.5587, 5.4476) },
        { t: 1, v: degreeVec(-11.17, -1.28, -21.03) },
        { t: 1.0833, v: degreeVec(-4.1101, 3.0703, -18.1443) },
        { t: 1.125, v: degreeVec(-0.0844, 3.027, -9.5338) },
        { t: 1.5417, v: degreeVec(-0.0844, 3.027, -9.5338) },
        { t: 1.6667, v: degreeVec(0, 0, 0) },
        { t: 1.75, v: degreeVec(-1.5, 1, -14.5) },
        { t: 1.8333, v: degreeVec(0, 0, 0) },
        { t: 1.9167, v: degreeVec(-45, 0, 5) },
        { t: 2, v: degreeVec(-60, 1, 5) },
        { t: 2.0833, v: degreeVec(-50, 0, 0) },
        { t: 2.5417, v: degreeVec(-50, 0, 0) },
        { t: 2.625, v: degreeVec(16, 0, 0) },
        { t: 2.7083, v: degreeVec(25.5, 0, 0) },
        { t: 2.7917, v: degreeVec(5.25, 0.5, -2) },
        { t: 2.8333, v: degreeVec(8.5, 1, -4) },
        { t: 3.625, v: degreeVec(8.5, 1, -4) },
        { t: 3.7083, v: degreeVec(-37.5, 0.25, -1.5) },
        { t: 3.7917, v: degreeVec(-23.5, 0, -1) },
        { t: 3.8333, v: degreeVec(10, 0.25, -0.5) },
        { t: 3.9167, v: degreeVec(0, 0, 0) },
      ],
    },
    {
      part: 'right_ear',
      target: 'position',
      keys: [
        { t: 0, v: posVec(0.025, 0, 0) },
        { t: 0.1667, v: posVec(0.07, -0.59, 0.14) },
        { t: 0.2083, v: posVec(0.075, -0.4587, 0.1769) },
        { t: 0.3333, v: posVec(0.025, 0, 0) },
        { t: 0.75, v: posVec(0.025, 0, 0) },
        { t: 0.875, v: posVec(0.13, -0.15, 0) },
        { t: 0.9167, v: posVec(0.125, -0.2, 0) },
        { t: 1, v: posVec(0.0182, -0.4258, 0.0581) },
        { t: 1.0833, v: posVec(0.02, -0.36, 0.02) },
        { t: 1.125, v: posVec(0.025, -0.175, 0) },
        { t: 1.5417, v: posVec(0.025, -0.175, 0) },
        { t: 1.6667, v: posVec(0.025, 0, 0) },
        { t: 1.75, v: posVec(0.025, 0, 0) },
        { t: 1.8333, v: posVec(0.025, 0, 0) },
        { t: 2, v: posVec(0.1, -0.55, 0) },
        { t: 2.0833, v: posVec(0.025, -0.5, 0) },
        { t: 2.5417, v: posVec(0.025, -0.5, 0) },
        { t: 2.5833, v: posVec(0.025, -0.25, 0) },
        { t: 2.7083, v: posVec(0.025, -0.25, 0) },
        { t: 2.8333, v: posVec(0.025, -0.25, 0) },
        { t: 3.625, v: posVec(0.025, -0.25, 0) },
        { t: 3.9167, v: posVec(0.025, 0, 0) },
      ],
    },
    {
      part: 'right_front_leg',
      target: 'rotation',
      keys: [
        { t: 0, v: degreeVec(0, 0, 0) },
        { t: 0.1667, v: degreeVec(0, 0, 0) },
        { t: 0.3333, v: degreeVec(60, 0, 0) },
        { t: 0.4167, v: degreeVec(40, 0, 0) },
        { t: 0.7083, v: degreeVec(40, 0, 0) },
        { t: 0.8333, v: degreeVec(38.5, 15, -9.5) },
        { t: 0.9167, v: degreeVec(39.5, 7, -4.5) },
        { t: 1, v: degreeVec(40, 0, 0) },
        { t: 1.6667, v: degreeVec(40, 0, 0) },
        { t: 1.75, v: degreeVec(36.5, 28.5, -16) },
        { t: 1.8333, v: degreeVec(38.5, 20, -10.5) },
        { t: 3.5, v: degreeVec(38.5, 20, -10.5) },
        { t: 3.5833, v: degreeVec(40, 0, 0) },
        { t: 3.75, v: degreeVec(12.5, 0, 0) },
        { t: 3.8333, v: degreeVec(0, 0, 0) },
        { t: 3.9167, v: degreeVec(0, 0, 0) },
      ],
    },
    {
      part: 'right_front_leg',
      target: 'position',
      keys: [
        { t: 0, v: posVec(0, 0, 0) },
        { t: 0.1667, v: posVec(0, 0, 0) },
        { t: 0.3333, v: posVec(0, 0.6, 0) },
        { t: 0.4167, v: posVec(0, 0.6, 0) },
        { t: 0.7083, v: posVec(0, 0.6, 0) },
        { t: 1, v: posVec(0, 0.6, 0) },
        { t: 1.6667, v: posVec(0, 0.6, 0) },
        { t: 3.5833, v: posVec(0, 0.6, 0) },
        { t: 3.75, v: posVec(0, 0.5, 0.5) },
        { t: 3.8333, v: posVec(0, 1, -0.5) },
        { t: 3.9167, v: posVec(0, 0, 0) },
      ],
    },
    {
      part: 'left_front_leg',
      target: 'rotation',
      keys: [
        { t: 0, v: degreeVec(0, 0, 0) },
        { t: 0.2083, v: degreeVec(0, 0, 0) },
        { t: 0.375, v: degreeVec(70, 0, 0) },
        { t: 0.4583, v: degreeVec(40, 0, 0) },
        { t: 0.7083, v: degreeVec(40, 0, 0) },
        { t: 0.8333, v: degreeVec(40, 9, -1) },
        { t: 0.9167, v: degreeVec(39.5, 5, -4.5) },
        { t: 1, v: degreeVec(40, 0, 0) },
        { t: 1.6667, v: degreeVec(40, 0, 0) },
        { t: 1.75, v: degreeVec(37.5, -24.5, 13) },
        { t: 1.8333, v: degreeVec(39.5, -15.5, 8) },
        { t: 3.5, v: degreeVec(39.5, -15.5, 8) },
        { t: 3.5833, v: degreeVec(40, 0, 0) },
        { t: 3.75, v: degreeVec(10.5, 0, 0) },
        { t: 3.8333, v: degreeVec(0, 0, 0) },
        { t: 3.9167, v: degreeVec(0, 0, 0) },
      ],
    },
    {
      part: 'left_front_leg',
      target: 'position',
      keys: [
        { t: 0, v: posVec(0, 0, 0) },
        { t: 0.2083, v: posVec(0, 0, 0) },
        { t: 0.375, v: posVec(0, 0.8, 0) },
        { t: 0.4583, v: posVec(0, 0.6, 0) },
        { t: 0.7083, v: posVec(0, 0.6, 0) },
        { t: 1, v: posVec(0, 0.6, 0) },
        { t: 1.6667, v: posVec(0, 0.6, 0) },
        { t: 3.5833, v: posVec(0, 0.6, 0) },
        { t: 3.75, v: posVec(0, 0.5, 0) },
        { t: 3.8333, v: posVec(0, 1, -0.5) },
        { t: 3.9167, v: posVec(0, 0, 0) },
      ],
    },
    {
      part: 'frontlegs',
      target: 'position',
      keys: [
        { t: 0, v: posVec(0, 0, 0) },
        { t: 0.2917, v: posVec(0, 0.1981, 0.0278), interp: 'catmullrom' },
        { t: 1.5, v: posVec(0, 0.2, 0.03), interp: 'catmullrom' },
        { t: 1.8333, v: posVec(-0.0261, 0.005, -0.0061) },
        { t: 3.625, v: posVec(-0.03, 0.01, -0.01) },
        { t: 3.9167, v: posVec(0, 0, 0) },
      ],
    },
  ],
};

/** 兔子（AdultRabbitModel.createBodyLayer）：64 × 64；身子前倾 −0.3927，头、前腿挂在身子上，后腿（大腿）挂在根上 */
function rabbitParts(): ModelPart[] {
  return [
    {
      name: 'body',
      pivot: [0, 23, 4],
      rotation: [-0.3927, 0, 0],
      boxes: [box([0, 0], [-4, -6, -9], [8, 6, 10])],
      children: [
        { name: 'tail', pivot: [0, -4.9916, 0.0125], boxes: [box([20, 16], [-2, -3.0084, -1.0125], [4, 4, 4])] },
        {
          name: 'head',
          pivot: [0, -5.2929, -8.1213],
          rotation: [0.3927, 0, 0],
          boxes: [box([0, 16], [-2.5, -3, -4], [5, 5, 5])],
          children: [
            { name: 'left_ear', pivot: [1.5, -3.7071, -0.8787], boxes: [box([32, 0], [-1, -4.2929, -0.1213], [2, 5, 1])] },
            { name: 'right_ear', pivot: [-1.5, -3.7071, -0.8787], boxes: [box([26, 0], [-1, -4.2929, -0.1213], [2, 5, 1])] },
          ],
        },
        {
          name: 'frontlegs',
          pivot: [0, -1.5349, -6.3108],
          boxes: [],
          children: [
            { name: 'right_front_leg', pivot: [-2, 1.9239, 0.3827], rotation: [0.3927, 0, 0], boxes: [box([36, 18], [-0.9, -1, -0.9], [2, 4, 2])] },
            { name: 'left_front_leg', pivot: [2, 1.9239, 0.4827], rotation: [0.3927, 0, 0], boxes: [box([44, 18], [-1, -1, -1], [2, 4, 2])] },
          ],
        },
      ],
    },
    {
      name: 'backlegs',
      pivot: [0, 23, 4],
      boxes: [],
      children: [
        { name: 'right_hind_leg', pivot: [-3, 0.5, 0], boxes: [], children: [{ name: 'right_haunch', pivot: [0, -0.5, 0], rotation: [0, 0.3927, 0], boxes: [box([20, 24], [-1, 0, -5], [2, 1, 6])] }] },
        { name: 'left_hind_leg', pivot: [3, 0.5, 0], boxes: [], children: [{ name: 'left_haunch', pivot: [0, -0.5, 0], rotation: [0, -0.3927, 0], boxes: [box([36, 24], [-1, 0, -5], [2, 1, 6])] }] },
      ],
    },
  ];
}

/**
 * 兔子的动作（RabbitModel.setupAnim）：没在歪头时头按 headYaw、headPitch（盖掉初始的 0.3927）；
 * hop、tilt 是跳、歪头的动画开始后过了的 tick 数（0 是没在做），按 tick/20 秒取样叠上去（两个都循环）
 */
function rabbitApply(c: Readonly<Record<string, number>>, p: Record<string, PartState>): void {
  const hop = c.hop ?? 0;
  const tilt = c.tilt ?? 0;
  if (!(tilt > 0)) head(c, p);
  if (hop > 0) applyKeyframes(RABBIT_HOP, hop / 20, p);
  if (tilt > 0) applyKeyframes(RABBIT_IDLE_HEAD_TILT, tilt / 20, p);
}

const RABBIT_KINDS = ['brown', 'white', 'black', 'white_splotched', 'gold', 'salt', 'toast', 'caerbannog'] as const;

const OLDER_RABBIT_EAR = 0.2617994;

/** 26.1 以前的兔子（64 × 32，整个模型按 0.6 缩小）：头、耳朵、鼻子各是一个部件，后腿分大腿和脚 */
function olderRabbitParts(): ModelPart[] {
  const tilt = -0.34906584;
  const haunch = (name: string, u: number, x: number): ModelPart => ({ name, pivot: [x, 17.5, 3.7], rotation: [tilt, 0, 0], boxes: [box([u, 15], [-1, 0, 0], [2, 4, 5])] });
  const foot = (name: string, u: number, x: number): ModelPart => ({ name, pivot: [x, 17.5, 3.7], boxes: [box([u, 24], [-1, 5.5, -3.7], [2, 1, 7])] });
  const front = (name: string, u: number, x: number): ModelPart => ({ name, pivot: [x, 17, -1], rotation: [-0.17453292, 0, 0], boxes: [box([u, 15], [-1, 0, -1], [2, 7, 2])] });
  return [
    foot('left_hind_foot', 26, 3),
    foot('right_hind_foot', 8, -3),
    haunch('left_haunch', 30, 3),
    haunch('right_haunch', 16, -3),
    { name: 'body', pivot: [0, 19, 8], rotation: [tilt, 0, 0], boxes: [box([0, 0], [-3, -2, -10], [6, 5, 10])] },
    front('left_front_leg', 8, 3),
    front('right_front_leg', 0, -3),
    { name: 'head', pivot: [0, 16, -1], boxes: [box([32, 0], [-2.5, -4, -5], [5, 4, 5])] },
    { name: 'right_ear', pivot: [0, 16, -1], rotation: [0, -OLDER_RABBIT_EAR, 0], boxes: [box([52, 0], [-2.5, -9, -1], [2, 5, 1])] },
    { name: 'left_ear', pivot: [0, 16, -1], rotation: [0, OLDER_RABBIT_EAR, 0], boxes: [box([58, 0], [0.5, -9, -1], [2, 5, 1])] },
    { name: 'tail', pivot: [0, 20, 7], rotation: [-0.3490659, 0, 0], boxes: [box([52, 6], [-1.5, -1.5, 0], [3, 3, 2])] },
    { name: 'nose', pivot: [0, 16, -1], boxes: [box([32, 9], [-0.5, -2.5, -5.5], [1, 1, 1])] },
  ];
}

/**
 * 旧兔子的动作：头、耳朵、鼻子一起按 headYaw、headPitch 转；跳的时候腿按 sin(π·进度) 摆。
 * hop 的一轮和现在的动画一样长（RABBIT_HOP）；歪头是新模型才有的动作，tilt 不起作用
 */
function olderRabbitApply(c: Readonly<Record<string, number>>, p: Record<string, PartState>): void {
  const x = (c.headPitch ?? 0) * deg;
  const y = (c.headYaw ?? 0) * deg;
  p.head!.rotation = [x, y, 0];
  p.nose!.rotation = [x, y, 0];
  p.right_ear!.rotation = [x, y - OLDER_RABBIT_EAR, 0];
  p.left_ear!.rotation = [x, y + OLDER_RABBIT_EAR, 0];
  const jump = Math.sin(((Math.max(0, c.hop ?? 0) / (RABBIT_HOP.length * 20)) % 1) * PI);
  p.left_haunch!.rotation[0] = p.right_haunch!.rotation[0] = (jump * 50 - 21) * deg;
  p.left_hind_foot!.rotation[0] = p.right_hind_foot!.rotation[0] = jump * 50 * deg;
  p.left_front_leg!.rotation[0] = p.right_front_leg!.rotation[0] = (jump * -40 - 11) * deg;
}

/** 幼狐的尾根系在躯干后端，嘴边物品挂在鼻尖。 */
function foxKitParts(): ModelPart[] {
  const parts: ModelPart[] = [
    {
      name: 'head', pivot: [0, 18.5, -0.75], boxes: [box([0, 0], [-3, -2.5, -4.5], [6, 5, 5])],
      children: [
        { name: 'nose', pivot: [0, 1.25, -4.25], boxes: [box([18, 20], [-1, -1, -2], [2, 2, 2])] },
        { name: 'left_ear', pivot: [1.875, -2.25, -2.75], rotation: [0, 0, 0.14], boxes: [box([22, 11], [-1, -2, -0.5], [2, 2, 1])] },
        { name: 'right_ear', pivot: [-1.875, -2.25, -2.75], rotation: [0, 0, -0.14], boxes: [box([22, 8], [-1, -2, -0.5], [2, 2, 1])] },
      ],
    },
    {
      name: 'body', pivot: [0, 20, 2], boxes: [box([0, 10], [-2.5, -2, -3], [5, 4, 6])],
      children: [{ name: 'tail', pivot: [0, -0.25, 2.75], boxes: [box([0, 20], [-1.5, -1.5, -0.75], [3, 3, 6])] }],
    },
  ];
  for (const side of [-1, 1]) {
    for (const front of [true, false]) {
      parts.push({
        name: (side < 0 ? 'right_' : 'left_') + (front ? 'front_leg' : 'hind_leg'), pivot: [side * 1.5, 22, front ? 0.25 : 3.75],
        boxes: [box([22, side < 0 ? 4 : 0], [-1, 0, -1], [2, 2, 2])],
      });
    }
  }
  return parts;
}

/** 幼狐腿短，坐、睡、蹲按幼年身体的长度安排。步态起伏随步幅衰减，静止时归零。 */
function foxKitApply(c: Readonly<Record<string, number>>, p: Record<string, PartState>): void {
  const pose = Math.round(c.pose ?? 0);
  const age = c.age ?? 0;
  const body = p.body!;
  const hd = p.head!;
  const tail = p.tail!;
  const front = [p.left_front_leg!, p.right_front_leg!];
  const hind = [p.left_hind_leg!, p.right_hind_leg!];
  if (pose === 2) {
    for (const leg of [...front, ...hind]) leg.visible = false;
    body.position = [0.75, 21.5, 1];
    body.rotation[2] = -PI / 2;
    hd.position = [-1.5, 21, -2];
    hd.rotation = [0, -PI / 2, Math.cos(age * 0.03) * 0.04];
    tail.rotation[0] = -2.2;
    return;
  }
  if (pose === 1) {
    head(c, p);
    body.rotation[0] = -PI / 4;
    body.position[1] = 20.25;
    hd.position = [0, 16.75, -0.5];
    tail.rotation[0] = PI / 4;
    tail.position[1] = -0.75;
    for (const leg of front) leg.rotation[0] = -PI / 12;
    for (const leg of hind) {
      leg.position[2] = 2.75;
      leg.rotation[0] = -PI / 2;
    }
    return;
  }
  const planted = (c.faceplant ?? 0) >= 0.5;
  if (planted) quadrupedApply({ walk: age * 0.55, walkAmount: 0.14 }, p);
  else quadrupedApply(c, p);
  const phase = (c.walk ?? 0) * 0.6662;
  const stride = planted ? 0 : clamp01(c.walkAmount);
  const rise = Math.sin(phase) ** 2 * stride;
  const crouch = Math.min(3, Math.max(0, c.crouch ?? 3)) / 3;
  const drop = (pose === 3 ? crouch * 0.75 : 0) - ((c.pounce ?? 0) >= 0.5 ? crouch : 0);
  body.position[1] += drop - rise * 0.35;
  hd.position[1] += drop - rise * 0.25;
  tail.rotation[1] = Math.sin(phase) * stride * 0.25;
  if (pose === 3) {
    body.rotation[1] = Math.cos(age) * 0.05;
    hd.rotation = [0, 0, 0];
  }
}

/** 狐狸（AdultFoxModel.createBodyLayer）：48 × 32；身子转 π/2 躺平，尾巴挂在身子上，四条腿共用两种贴图位置（外扩 0.001） */
function foxParts(): ModelPart[] {
  const leg = (name: string, x: number, z: number, uv: [number, number]): ModelPart => ({ name, pivot: [x, 17.5, z], boxes: [box(uv, [2, 0.5, -1], [2, 6, 2], { grow: 0.001 })] });
  return [
    {
      name: 'head',
      pivot: [-1, 16.5, -3],
      boxes: [box([1, 5], [-3, -2, -5], [8, 6, 6])],
      children: [
        { name: 'right_ear', pivot: [0, 0, 0], boxes: [box([8, 1], [-3, -4, -4], [2, 2, 1])] },
        { name: 'left_ear', pivot: [0, 0, 0], boxes: [box([15, 1], [3, -4, -4], [2, 2, 1])] },
        { name: 'nose', pivot: [0, 0, 0], boxes: [box([6, 18], [-1, 2.01, -8], [4, 2, 3])] },
      ],
    },
    {
      name: 'body',
      pivot: [0, 16, -6],
      rotation: [PI / 2, 0, 0],
      boxes: [box([24, 15], [-3, 3.999, -3.5], [6, 11, 6])],
      children: [{ name: 'tail', pivot: [-4, 15, -1], rotation: [-0.05235988, 0, 0], boxes: [box([30, 0], [2, 0, -1], [4, 9, 5])] }],
    },
    leg('right_hind_leg', -5, 7, [13, 24]),
    leg('left_hind_leg', -1, 7, [4, 24]),
    leg('right_front_leg', -5, 0, [13, 24]),
    leg('left_front_leg', -1, 0, [4, 24]),
  ];
}

/**
 * 狐狸的动作（FoxModel、AdultFoxModel.setupAnim）：pose 0 站、1 坐、2 睡、3 蹲（crouch 是蹲下的量，游戏里蹲稳是 3）。
 * 走路同四足；坐：身子转 π/6、往上 7 往后 3，尾巴 π/4，头往上 6.5 往后 2.75，前腿 −π/12、后腿 −5π/12 往下 4；
 * 睡：腿不画，身子侧躺 −π/2 往下 5，尾巴 −5π/6，头偏 2、往下 2.99、转 −2π/3、按 age 微微晃；
 * 蹲：身子低 6°、按 age 扭 cos(age)·0.05，头和身子往下 crouch。
 * pounce（扑）时头和身子往上 crouch/2；faceplant（栽进雪里）时四条腿按 age 乱蹬，头不跟视线。
 * 不睡、不蹲、没栽进雪里时头按 headYaw、headPitch。扑和栽进雪里整个身子按 pitch 俯仰在 foxRootPose
 */
/**
 * 狐狸嘴里的东西（FoxHeldItemLayer）：挪到头部件当时的位置，绕 y 转 headYaw、绕 x 转 headPitch（游戏还先绕 z 转歪头的角，这里没有歪头），
 * 再挪 (0.06, 0.27, −0.5) 格、绕 x 转 90°；睡着时挪 (0.46, 0.26, 0.22) 格、再多绕 z 转 90°
 */
function foxCarry(c: Readonly<Record<string, number>>, at: (part: string) => Vec3): CarryOp[] {
  const sleeping = Math.round(c.pose ?? 0) === 2;
  const ops: CarryOp[] = [{ t: at('head') }, { ry: (c.headYaw ?? 0) * deg }, { rx: (c.headPitch ?? 0) * deg }];
  ops.push({ t: sleeping ? [0.46 * 16, 0.26 * 16, 0.22 * 16] : [0.06 * 16, 0.27 * 16, -0.5 * 16] }, { rx: PI / 2 });
  if (sleeping) ops.push({ rz: PI / 2 });
  return ops;
}

function foxApply(c: Readonly<Record<string, number>>, p: Record<string, PartState>): void {
  const pose = Math.round(c.pose ?? 0);
  const age = c.age ?? 0;
  const w = c.walk ?? 0;
  const a = c.walkAmount ?? 0;
  const legs = [p.right_hind_leg!, p.left_hind_leg!, p.right_front_leg!, p.left_front_leg!];
  p.right_hind_leg!.rotation[0] = Math.cos(w * 0.6662) * 1.4 * a;
  p.left_hind_leg!.rotation[0] = Math.cos(w * 0.6662 + PI) * 1.4 * a;
  p.right_front_leg!.rotation[0] = Math.cos(w * 0.6662 + PI) * 1.4 * a;
  p.left_front_leg!.rotation[0] = Math.cos(w * 0.6662) * 1.4 * a;
  const body = p.body!;
  const hd = p.head!;
  const tail = p.tail!;
  if (pose === 3) {
    const crouch = c.crouch ?? 3;
    body.rotation[0] += 0.10471976;
    hd.position[1] += crouch;
    const wiggle = Math.cos(age) * 0.05;
    body.rotation[1] = wiggle;
    p.right_hind_leg!.rotation[2] = wiggle;
    p.left_hind_leg!.rotation[2] = wiggle;
    p.right_front_leg!.rotation[2] = wiggle / 2;
    p.left_front_leg!.rotation[2] = wiggle / 2;
    body.position[1] += crouch;
  } else if (pose === 2) {
    for (const l of legs) l.visible = false;
    body.rotation[2] = -PI / 2;
    body.position[1] += 5;
    tail.rotation[0] = (-PI * 5) / 6;
    hd.position[0] += 2;
    hd.position[1] += 2.99;
  } else if (pose === 1) {
    body.rotation[0] = PI / 6;
    body.position[1] -= 7;
    body.position[2] += 3;
    tail.rotation[0] = PI / 4;
    hd.position[1] -= 6.5;
    hd.position[2] += 2.75;
    p.right_front_leg!.rotation[0] = -PI / 12;
    p.left_front_leg!.rotation[0] = -PI / 12;
    for (const l of [p.right_hind_leg!, p.left_hind_leg!]) {
      l.rotation[0] = (-PI * 5) / 12;
      l.position[1] += 4;
      l.position[2] -= 0.25;
    }
    tail.position[2] -= 1;
  }
  const faceplant = (c.faceplant ?? 0) >= 0.5;
  if ((c.pounce ?? 0) >= 0.5) {
    const half = (c.crouch ?? 3) / 2;
    body.position[1] -= half;
    hd.position[1] -= half;
  }
  if (pose !== 2 && pose !== 3 && !faceplant) head(c, p);
  if (pose === 2) hd.rotation = [0, (-PI * 2) / 3, Math.cos(age * 0.027) / 22];
  if (faceplant) {
    // 游戏每画一帧把 legMotionPos 加 0.67（跟帧率走）；这里按每 tick 一帧算，保证画面只看时间
    const m = age * 0.67 * 0.4662;
    p.right_hind_leg!.rotation[0] = Math.cos(m) * 0.1;
    p.left_hind_leg!.rotation[0] = Math.cos(m + PI) * 0.1;
    p.right_front_leg!.rotation[0] = Math.cos(m + PI) * 0.1;
    p.left_front_leg!.rotation[0] = Math.cos(m) * 0.1;
  }
}

/** 狐狸扑、栽进雪里时整个身子按俯仰转（FoxRenderer.setupRotations：XP(−pitch)，pitch 是实体的俯仰，度） */
function foxRootPose(c: Readonly<Record<string, number>>): RootOp[] {
  return (c.pounce ?? 0) >= 0.5 || (c.faceplant ?? 0) >= 0.5 ? [{ rx: -(c.pitch ?? 0) }] : [];
}

/** Mth.rotLerpRad：按最短的方向从 from 转到 to（弧度） */
function rotLerpRad(a: number, from: number, to: number): number {
  let d = (to - from) % (PI * 2);
  if (d < -PI) d += PI * 2;
  if (d >= PI) d -= PI * 2;
  return from + a * d;
}

/** 蜜蜂（AdultBeeModel.createBodyLayer）：64 × 64；全挂在 bone 上，翅膀 0 厚（外扩 0.001），三对腿各是一片 7×2×0 */
function beeParts(): ModelPart[] {
  const legs = (name: string, z: number, v: number): ModelPart => ({ name, pivot: [1.5, 3, z], boxes: [box([26, v], [-5, 0, 0], [7, 2, 0])] });
  return [
    {
      name: 'bone',
      pivot: [0, 19, 0],
      boxes: [],
      children: [
        {
          name: 'body',
          pivot: [0, 0, 0],
          boxes: [box([0, 0], [-3.5, -4, -5], [7, 7, 10])],
          children: [
            { name: 'stinger', pivot: [0, 0, 0], boxes: [box([26, 7], [0, -1, 5], [0, 1, 2])] },
            { name: 'left_antenna', pivot: [0, -2, -5], boxes: [box([2, 0], [1.5, -2, -3], [1, 2, 3])] },
            { name: 'right_antenna', pivot: [0, -2, -5], boxes: [box([2, 3], [-2.5, -2, -3], [1, 2, 3])] },
          ],
        },
        { name: 'right_wing', pivot: [-1.5, -4, -3], rotation: [0, -0.2618, 0], boxes: [box([0, 18], [-9, 0, 0], [9, 0, 6], { grow: 0.001 })] },
        { name: 'left_wing', pivot: [1.5, -4, -3], rotation: [0, 0.2618, 0], boxes: [box([0, 18], [0, 0, 0], [9, 0, 6], { grow: 0.001, mirror: true })] },
        legs('front_legs', -2, 1),
        legs('middle_legs', 0, 3),
        legs('back_legs', 2, 5),
      ],
    },
  ];
}

/**
 * 蜜蜂的动作（BeeModel、AdultBeeModel.setupAnim）：flying（不在地上）时翅膀 zRot ±cos(age·120.32113°)·0.15π、腿 π/4；
 * 飞着又不生气（angry 0）时身子上下浮：s = cos(age·0.18)，bone xRot 0.1 + s·0.025π、往上 cos(age·0.18)·0.9，前后腿、触角跟着摆；
 * roll（0–1，翻身进蜂巢）把 bone 转向 3.0915928；stinger 0 时不画刺
 */
function beeApply(c: Readonly<Record<string, number>>, p: Record<string, PartState>): void {
  const age = c.age ?? 0;
  const flying = (c.flying ?? 1) >= 0.5;
  p.stinger!.visible = (c.stinger ?? 1) >= 0.5;
  if (flying) {
    const sp = age * 120.32113 * deg;
    p.right_wing!.rotation[1] = 0;
    p.right_wing!.rotation[2] = Math.cos(sp) * PI * 0.15;
    p.left_wing!.rotation[0] = p.right_wing!.rotation[0];
    p.left_wing!.rotation[1] = 0;
    p.left_wing!.rotation[2] = -p.right_wing!.rotation[2];
    p.front_legs!.rotation[0] = PI / 4;
    p.middle_legs!.rotation[0] = PI / 4;
    p.back_legs!.rotation[0] = PI / 4;
  }
  if (flying && !((c.angry ?? 0) >= 0.5)) {
    const s = Math.cos(age * 0.18);
    p.bone!.rotation[0] = 0.1 + s * PI * 0.025;
    p.bone!.position[1] -= Math.cos(age * 0.18) * 0.9;
    p.front_legs!.rotation[0] = -s * PI * 0.1 + PI / 8;
    p.back_legs!.rotation[0] = -s * PI * 0.05 + PI / 4;
    p.left_antenna!.rotation[0] = s * PI * 0.03;
    p.right_antenna!.rotation[0] = s * PI * 0.03;
  }
  const roll = clamp01(c.roll);
  if (roll > 0) p.bone!.rotation[0] = rotLerpRad(roll, p.bone!.rotation[0], 3.0915928);
}

/** 羊驼（LlamaModel.createBodyLayer）：128 × 64；头连脖子和两只耳朵，身子躺平，两侧箱子转 π/2，四条腿 4×14×4 */
function llamaParts(g = 0): ModelPart[] {
  const o = g ? { grow: g } : {};
  const leg = (name: string, x: number, z: number): ModelPart => ({ name, pivot: [x, 10, z], boxes: [box([29, 29], [-2, 0, -2], [4, 14, 4], o)] });
  return [
    {
      name: 'head',
      pivot: [0, 7, -6],
      boxes: [box([0, 0], [-2, -14, -10], [4, 4, 9], o), box([0, 14], [-4, -16, -6], [8, 18, 6], o), box([17, 0], [-4, -19, -4], [3, 3, 2], o), box([17, 0], [1, -19, -4], [3, 3, 2], o)],
    },
    { name: 'body', pivot: [0, 5, 2], rotation: [PI / 2, 0, 0], boxes: [box([29, 0], [-6, -10, -7], [12, 18, 10], o)] },
    { name: 'right_chest', pivot: [-8.5, 3, 3], rotation: [0, PI / 2, 0], boxes: [box([45, 28], [-3, 0, 0], [8, 8, 3], o)] },
    { name: 'left_chest', pivot: [5.5, 3, 3], rotation: [0, PI / 2, 0], boxes: [box([45, 41], [-3, 0, 0], [8, 8, 3], o)] },
    leg('right_hind_leg', -3.5, 6),
    leg('left_hind_leg', 3.5, 6),
    leg('right_front_leg', -3.5, -5),
    leg('left_front_leg', 3.5, -5),
  ];
}

const LLAMA_COATS = ['creamy', 'white', 'brown', 'gray'] as const;

/**
 * 羊驼、行商羊驼：变种是毛色，'毛色/颜色' 再铺上那种颜色的地毯（LlamaDecorLayer，同一套网格外扩 0.5，贴图 equipment/llama_body/颜色）；
 * 行商羊驼没铺地毯时铺 trader_llama。走路同四足，chest 1 时两侧挂箱子
 */
function llamaDef(id: string, trader: boolean): EntityModelDef {
  const variants: Record<string, string> = {};
  const decor: Record<string, string> = {};
  for (const coat of LLAMA_COATS) {
    variants[coat] = `minecraft:entity/llama/llama_${coat}`;
    if (trader) decor[coat] = 'minecraft:entity/equipment/llama_body/trader_llama';
    for (const color of SHULKER_COLORS) {
      variants[`${coat}/${color}`] = variants[coat];
      decor[`${coat}/${color}`] = `minecraft:entity/equipment/llama_body/${color}`;
    }
  }
  return {
    id,
    texSize: [128, 64],
    variants,
    space: { kind: 'entity' },
    parts: llamaParts(),
    layers: [{ texture: decor, texSize: [128, 64], boxes: sameBoxes(llamaParts(0.5)) }],
    controls: { ...HEAD_CONTROLS, ...WALK_CONTROLS, chest: 0 },
    apply(c, p) {
      quadrupedApply(c, p);
      const chest = (c.chest ?? 0) >= 0.5;
      p.right_chest!.visible = chest;
      p.left_chest!.visible = chest;
    },
  };
}

/** 小山羊的四肢按前后和左右成对生成。角和耳朵以头为父节点，避免叠画相同的头部。 */
function kidParts(): ModelPart[] {
  const features: ModelPart[] = [];
  const parts: ModelPart[] = [
    { name: 'head', pivot: [0, 15.5, -3], boxes: [box([0, 0], [-2, -3.5, -5], [4, 4, 6])], children: features },
    { name: 'body', pivot: [0, 17.75, 0], boxes: [box([0, 10], [-3, -2.5, -4.5], [6, 5, 9]), box([0, 24], [-2.5, -2, -4], [5, 4, 8])] },
  ];
  for (const side of [-1, 1]) {
    const prefix = side < 0 ? 'right_' : 'left_';
    features.push(
      { name: prefix + 'horn', pivot: [side, -3, -1.25], rotation: [-PI / 8, 0, side * 0.12], boxes: [box([side < 0 ? 20 : 24, 0], [-0.5, -2, -0.5], [1, 2, 1], { mirror: side < 0 })] },
      { name: prefix + 'ear', pivot: [side * 1.75, -2, -0.5], rotation: [0, side * PI / 6, side * 0.15], boxes: [box([0, side < 0 ? 10 : 12], [side - 1, -0.5, -0.5], [2, 1, 1], { mirror: side < 0 })] },
    );
    for (const front of [true, false]) {
      parts.push({
        name: prefix + (front ? 'front_leg' : 'hind_leg'), pivot: [side * 1.625, 19.5, front ? -2.5 : 3],
        boxes: [box([side < 0 ? 21 : 29, front ? 5 : 12], [-1, -0.5, -1], [2, 5, 2])],
      });
    }
  }
  return parts;
}

function goatApply(c: Readonly<Record<string, number>>, p: Record<string, PartState>, baby = false): void {
  quadrupedApply(c, p);
  p.left_horn!.visible = (c.leftHorn ?? 1) >= 0.5;
  p.right_horn!.visible = (c.rightHorn ?? 1) >= 0.5;
  const ram = c.ram ?? 0;
  if (ram !== 0) p.head!.rotation[0] = ram;
  else if (baby) p.head!.rotation[0] = PI / 8;
}

/** 山羊（GoatModel.createBodyLayer）：64 × 64；头上两只耳朵、0 宽的胡子，两只角、鼻子挂在头上；身子两块，后腿只有下半截 */
function goatParts(): ModelPart[] {
  return [
    {
      name: 'head',
      pivot: [1, 14, 0],
      boxes: [box([2, 61], [-6, -11, -10], [3, 2, 1]), box([2, 61], [2, -11, -10], [3, 2, 1], { mirror: true }), box([23, 52], [-0.5, -3, -14], [0, 7, 5])],
      children: [
        { name: 'left_horn', pivot: [0, 0, 0], boxes: [box([12, 55], [-0.01, -16, -10], [2, 7, 2])] },
        { name: 'right_horn', pivot: [0, 0, 0], boxes: [box([12, 55], [-2.99, -16, -10], [2, 7, 2])] },
        { name: 'nose', pivot: [0, -8, -8], rotation: [0.9599, 0, 0], boxes: [box([34, 46], [-3, -4, -8], [5, 7, 10])] },
      ],
    },
    { name: 'body', pivot: [0, 24, 0], boxes: [box([1, 1], [-4, -17, -7], [9, 11, 16]), box([0, 28], [-5, -18, -8], [11, 14, 11])] },
    { name: 'left_hind_leg', pivot: [1, 14, 4], boxes: [box([36, 29], [0, 4, 0], [3, 6, 3])] },
    { name: 'right_hind_leg', pivot: [-3, 14, 4], boxes: [box([49, 29], [0, 4, 0], [3, 6, 3])] },
    { name: 'left_front_leg', pivot: [1, 14, -6], boxes: [box([49, 2], [0, 0, 0], [3, 10, 3])] },
    { name: 'right_front_leg', pivot: [-3, 14, -6], boxes: [box([35, 2], [0, 0, 0], [3, 10, 3])] },
  ];
}

/** 熊猫（PandaModel.createBodyLayer）：64 × 64；头连鼻子、两只耳朵，身子 19×26×13 躺平，四条腿 6×9×6 */
function pandaParts(): ModelPart[] {
  const leg = (name: string, x: number, z: number): ModelPart => ({ name, pivot: [x, 15, z], boxes: [box([40, 0], [-3, 0, -3], [6, 9, 6])] });
  return [
    {
      name: 'head',
      pivot: [0, 11.5, -17],
      boxes: [box([0, 6], [-6.5, -5, -4], [13, 10, 9]), box([45, 16], [-3.5, 0, -6], [7, 5, 2]), box([52, 25], [3.5, -8, -1], [5, 4, 1]), box([52, 25], [-8.5, -8, -1], [5, 4, 1])],
    },
    { name: 'body', pivot: [0, 10, 0], rotation: [PI / 2, 0, 0], boxes: [box([0, 25], [-9.5, -13, -6.5], [19, 26, 13])] },
    leg('right_hind_leg', -5.5, 9),
    leg('left_hind_leg', 5.5, 9),
    leg('right_front_leg', -5.5, -9),
    leg('left_front_leg', 5.5, -9),
  ];
}

/**
 * 熊猫的动作（PandaModel.setupAnim）：走路同四足；
 * unhappy 时头左右摇 0.35·sin(0.6·age)、前腿交替；sneeze（打喷嚏过了的 tick，0 是没打）前 15 tick 头仰到 −π/4，再停 5 tick；
 * sit（0–1）时身子转向 1.7407963、头转向 π/2、四条腿往外撇，坐着 eating 时头按 age 点、前腿抱着，scared 时头 2.1707964、前腿 −0.9；
 * lieOnBack（0–1）时四条腿按 age 蹬，头转向 π/2；rollAmount（0–1，打滚）时头转向 2.0561945、腿按 age 划。
 * 坐、躺、打滚时整个身子怎么转在 pandaRootPose
 */
function pandaApply(c: Readonly<Record<string, number>>, p: Record<string, PartState>): void {
  quadrupedApply(c, p);
  const age = c.age ?? 0;
  const hd = p.head!;
  if ((c.unhappy ?? 0) >= 0.5) {
    hd.rotation[1] = 0.35 * Math.sin(0.6 * age);
    hd.rotation[2] = 0.35 * Math.sin(0.6 * age);
    p.right_front_leg!.rotation[0] = -0.75 * Math.sin(0.3 * age);
    p.left_front_leg!.rotation[0] = 0.75 * Math.sin(0.3 * age);
  } else hd.rotation[2] = 0;
  const sneeze = Math.floor(c.sneeze ?? 0);
  if (sneeze > 0) {
    if (sneeze < 15) hd.rotation[0] = ((-PI / 4) * sneeze) / 14;
    else if (sneeze < 20) hd.rotation[0] = -PI / 4 + (PI / 4) * Math.trunc((sneeze - 15) / 5);
  }
  const sit = clamp01(c.sit);
  if (sit > 0) {
    p.body!.rotation[0] = rotLerpRad(sit, p.body!.rotation[0], 1.7407963);
    hd.rotation[0] = rotLerpRad(sit, hd.rotation[0], PI / 2);
    p.right_front_leg!.rotation[2] = -0.27079642;
    p.left_front_leg!.rotation[2] = 0.27079642;
    p.right_hind_leg!.rotation[2] = 0.5707964;
    p.left_hind_leg!.rotation[2] = -0.5707964;
    if ((c.eating ?? 0) >= 0.5) {
      hd.rotation[0] = PI / 2 + 0.2 * Math.sin(age * 0.6);
      p.right_front_leg!.rotation[0] = -0.4 - 0.2 * Math.sin(age * 0.6);
      p.left_front_leg!.rotation[0] = -0.4 - 0.2 * Math.sin(age * 0.6);
    }
    if ((c.scared ?? 0) >= 0.5) {
      hd.rotation[0] = 2.1707964;
      p.right_front_leg!.rotation[0] = -0.9;
      p.left_front_leg!.rotation[0] = -0.9;
    }
  } else for (const n of ['right_hind_leg', 'left_hind_leg', 'right_front_leg', 'left_front_leg']) p[n]!.rotation[2] = 0;
  const lie = clamp01(c.lieOnBack);
  if (lie > 0) {
    p.right_hind_leg!.rotation[0] = -0.6 * Math.sin(age * 0.15);
    p.left_hind_leg!.rotation[0] = 0.6 * Math.sin(age * 0.15);
    p.right_front_leg!.rotation[0] = 0.3 * Math.sin(age * 0.25);
    p.left_front_leg!.rotation[0] = -0.3 * Math.sin(age * 0.25);
    hd.rotation[0] = rotLerpRad(lie, hd.rotation[0], PI / 2);
  }
  const roll = clamp01(c.rollAmount);
  if (roll > 0) {
    hd.rotation[0] = rotLerpRad(roll, hd.rotation[0], 2.0561945);
    p.right_hind_leg!.rotation[0] = -0.5 * Math.sin(age * 0.5);
    p.left_hind_leg!.rotation[0] = 0.5 * Math.sin(age * 0.5);
    p.right_front_leg!.rotation[0] = 0.5 * Math.sin(age * 0.5);
    p.left_front_leg!.rotation[0] = -0.5 * Math.sin(age * 0.5);
  }
}

/**
 * 熊猫整个身子的转法（PandaRenderer.setupRotations，成年；身体俯仰按 0）：
 * roll 是打滚的计时（tick，0 是没在滚），每 8 tick 转 90°、一圈 32 tick，边转边按 0.8 格的半径抬起来；
 * sit 时往上 0.8·sit、往前翻 90°·sit、再往下 sit 格，坐着 scared 时按 age 微微左右抖；lieOnBack 时往上 1.3 格、翻 180°
 */
function pandaRootPose(c: Readonly<Record<string, number>>): RootOp[] {
  const ops: RootOp[] = [];
  const time = c.roll ?? 0;
  if (time > 0) {
    const frac = time - Math.floor(time);
    const pos = Math.floor(time);
    const next = pos + 1;
    const y = 0.8;
    const angleOf = (from: number, to: number, threshold: number) => (next < threshold ? from + (to - from) * frac : from);
    if (pos < 8) {
      const angle = angleOf((90 * pos) / 7, (90 * next) / 7, 8);
      ops.push({ t: [0, ((y + 0.2) * angle) / 90, 0] }, { rx: -angle });
    } else if (pos < 16) {
      const angle = angleOf(90 + (90 * (pos - 8)) / 7, 90 + (90 * (next - 8)) / 7, 16);
      ops.push({ t: [0, y + 0.2 + ((y - 0.2) * (angle - 90)) / 90, 0] }, { rx: -angle });
    } else if (pos < 24) {
      const angle = angleOf(180 + (90 * (pos - 16)) / 7, 180 + (90 * (next - 16)) / 7, 24);
      ops.push({ t: [0, y + (y * (270 - angle)) / 90, 0] }, { rx: -angle });
    } else if (pos < 32) {
      const angle = angleOf(270 + (90 * (pos - 24)) / 7, 270 + (90 * (next - 24)) / 7, 32);
      ops.push({ t: [0, y * ((360 - angle) / 90), 0] }, { rx: -angle });
    }
  }
  const sit = clamp01(c.sit);
  if (sit > 0) {
    ops.push({ t: [0, 0.8 * sit, 0] }, { rx: 90 * sit }, { t: [0, -sit, 0] });
    // 游戏把弧度大小的数当度传给 rotationDegrees，照抄
    if ((c.scared ?? 0) >= 0.5) ops.push({ ry: Math.cos((c.age ?? 0) * 1.25) * PI * 0.05 });
  }
  const lie = clamp01(c.lieOnBack);
  if (lie > 0) ops.push({ t: [0, 1.3 * lie, 0] }, { rx: 180 * lie });
  return ops;
}

/**
 * 根上的每个部件枢轴乘 f 再往上挪 24.016·(1 − f)，部件整体缩放 f：等于以脚底为中心放大，但根上部件动作里加的位移不跟着放大。
 * 游戏的 MeshTransformer.scaling 只改根部件（位移也放大），等于 space.scale；这个只给鲑鱼的三种大小用（变种要不同的大小，
 * 而 variantScale 会连整体变换里的平移一起放大；鲑鱼根上的部件没有位移动作，两者一样）
 */
function meshScaled(parts: readonly ModelPart[], f: number): ModelPart[] {
  const dy = 24.016 * (1 - f);
  return parts.map((p) => ({ ...p, pivot: [p.pivot[0] * f, p.pivot[1] * f + dy, p.pivot[2] * f] as Vec3, scale: (p.scale ?? 1) * f }));
}

/** 北极熊（PolarBearModel.createBodyLayer）：128 × 64；游戏按 MeshTransformer.scaling(1.2) 放大，写在 space.scale */
function polarBearParts(): ModelPart[] {
  return [
    {
      name: 'head',
      pivot: [0, 10, -16],
      boxes: [box([0, 0], [-3.5, -3, -3], [7, 7, 7]), box([0, 44], [-2.5, 1, -6], [5, 3, 3]), box([26, 0], [-4.5, -4, -1], [2, 2, 1]), box([26, 0], [2.5, -4, -1], [2, 2, 1], { mirror: true })],
    },
    { name: 'body', pivot: [-2, 9, 12], rotation: [PI / 2, 0, 0], boxes: [box([0, 19], [-5, -13, -7], [14, 14, 11]), box([39, 0], [-4, -25, -7], [12, 12, 10])] },
    { name: 'right_hind_leg', pivot: [-4.5, 14, 6], boxes: [box([50, 22], [-2, 0, -2], [4, 10, 8])] },
    { name: 'left_hind_leg', pivot: [4.5, 14, 6], boxes: [box([50, 22], [-2, 0, -2], [4, 10, 8])] },
    { name: 'right_front_leg', pivot: [-3.5, 14, -8], boxes: [box([50, 40], [-2, 0, -2], [4, 10, 6])] },
    { name: 'left_front_leg', pivot: [3.5, 14, -8], boxes: [box([50, 40], [-2, 0, -2], [4, 10, 6])] },
  ];
}

/** 幼熊用水平躯干。把耳朵和鼻子放在头的局部坐标里，便于转头和单独调整。 */
function polarCubParts(): ModelPart[] {
  const parts: ModelPart[] = [
    { name: 'body', pivot: [0, 17.5, 0], boxes: [box([0, 9], [-4, -3.5, -6], [8, 7, 12], { grow: 0.15 })] },
    {
      name: 'head', pivot: [0, 18.625, -5.75], boxes: [box([0, 0], [-3, -3, -3.75], [6, 5, 4], { grow: 0.2 })],
      children: [
        { name: 'muzzle', pivot: [0, 0.75, -3.5], boxes: [box([20, 3], [-2, -1, -2], [4, 2, 2])] },
        { name: 'right_ear', pivot: [-2.5, -2.5, -1.25], rotation: [0, 0, -0.25], boxes: [box([20, 0], [-1, -1.75, -0.5], [2, 2, 1])] },
        { name: 'left_ear', pivot: [2.5, -2.5, -1.25], rotation: [0, 0, 0.25], boxes: [box([26, 0], [-1, -1.75, -0.5], [2, 2, 1])] },
      ],
    },
  ];
  for (const side of [-1, 1]) {
    for (const front of [true, false]) {
      parts.push({
        name: `${side < 0 ? 'right' : 'left'}_${front ? 'front' : 'hind'}_leg`,
        pivot: [side * 2.25, 21.5, front ? -4.5 : 4.5],
        boxes: [box([side < 0 ? 0 : 12, front ? 28 : 34], [-1.5, -0.5, -1.5], [3, 3, 3])],
      });
    }
  }
  return parts;
}

/**
 * 北极熊站起来（PolarBearModel.setupAnim）：走路同四足；stand（0–1）平方后 s：身子往后仰 0.35π·s、往下 2s，
 * 前腿往上 20s、往后 4s、往后转 0.45π·s，头往上 24s、往后 13s、抬 0.15π·s
 */
function polarBearApply(c: Readonly<Record<string, number>>, p: Record<string, PartState>, cub = false): void {
  quadrupedApply(c, p);
  const st = clamp01(c.stand) ** 2;
  const body = p.body!;
  body.rotation[0] -= st * PI * 0.35;
  p.head!.rotation[0] += st * PI * (cub ? 0.04 : 0.15);
  for (const leg of [p.right_front_leg!, p.left_front_leg!]) {
    leg.rotation[0] -= st * PI * (cub ? 0.26 : 0.45);
    // 幼熊抬身时收肘，前爪沿胸口下移，给短口鼻留出空间。
    if (cub) leg.position[2] += st * 2.25;
  }
  if (!cub) {
    body.position[1] += st * 2;
    for (const leg of [p.right_front_leg!, p.left_front_leg!]) {
      leg.position[1] -= st * 20;
      leg.position[2] += st * 4;
    }
    p.head!.position[1] -= st * 24;
    p.head!.position[2] += st * 13;
    return;
  }
  // 幼熊的身子横放，以后腿的髋部为支点抬起。颈部和前腿跟着身子转，后脚始终落在原处。
  const [, hipY, hipZ] = p.right_hind_leg!.position;
  const sin = Math.sin(body.rotation[0]);
  const cos = Math.cos(body.rotation[0]);
  for (const part of [body, p.head!, p.left_front_leg!, p.right_front_leg!]) {
    const dy = part.position[1] - hipY;
    const dz = part.position[2] - hipZ;
    part.position[1] = hipY + dy * cos - dz * sin;
    part.position[2] = hipZ + dy * sin + dz * cos;
  }
}

/** 海龟（AdultTurtleModel.createBodyLayer）：128 × 64；壳和肚子躺平，下蛋前的大肚子（egg_belly）平时不画，鳍是扁片 */
function turtleParts(): ModelPart[] {
  return [
    { name: 'head', pivot: [0, 19, -10], boxes: [box([3, 0], [-3, -1, -3], [6, 5, 6])] },
    { name: 'body', pivot: [0, 11, -10], rotation: [PI / 2, 0, 0], boxes: [box([7, 37], [-9.5, 3, -10], [19, 20, 6]), box([31, 1], [-5.5, 3, -13], [11, 18, 3])] },
    { name: 'egg_belly', pivot: [0, 11, -10], rotation: [PI / 2, 0, 0], boxes: [box([70, 33], [-4.5, 3, -14], [9, 18, 1])] },
    { name: 'right_hind_leg', pivot: [-3.5, 22, 11], boxes: [box([1, 23], [-2, 0, 0], [4, 1, 10])] },
    { name: 'left_hind_leg', pivot: [3.5, 22, 11], boxes: [box([1, 12], [-2, 0, 0], [4, 1, 10])] },
    { name: 'right_front_leg', pivot: [-5, 21, -4], boxes: [box([27, 30], [-13, 0, -2], [13, 1, 5])] },
    { name: 'left_front_leg', pivot: [5, 21, -4], boxes: [box([27, 24], [0, 0, -2], [13, 1, 5])] },
  ];
}

/**
 * 海龟的动作（TurtleModel、AdultTurtleModel.setupAnim）：先同四足（头、腿 xRot），
 * 在岸上（onLand 1）鳍左右划：前鳍 yRot ∓cos(n·walk·5)·8·walkAmount·m，后鳍 ∓cos(walk·5)·3·walkAmount（下蛋时 n = 4、m = 2）；
 * 在水里：s = cos(walk·0.6662·0.6)·0.5·walkAmount，后腿 xRot ±s、前鳍 zRot ∓s。egg 1 时画大肚子，整个往上 1
 */
function turtleApply(c: Readonly<Record<string, number>>, p: Record<string, PartState>): void {
  turtleSwim(c, p);
  const egg = (c.egg ?? 0) >= 0.5;
  p.egg_belly!.visible = egg;
  if (egg) for (const n of ['head', 'body', 'egg_belly', 'right_hind_leg', 'left_hind_leg', 'right_front_leg', 'left_front_leg']) p[n]!.position[1] -= 1;
}

/** 幼年和成年共用陆上划动和游泳。只有成年有腹部附层。 */
function turtleSwim(c: Readonly<Record<string, number>>, p: Record<string, PartState>): void {
  quadrupedApply(c, p);
  const w = c.walk ?? 0;
  const a = c.walkAmount ?? 0;
  if ((c.onLand ?? 1) >= 0.5) {
    const laying = (c.layingEgg ?? 0) >= 0.5;
    const n = laying ? 4 : 1;
    const m = laying ? 2 : 1;
    const front = Math.cos(n * w * 5);
    const hind = Math.cos(w * 5);
    p.right_front_leg!.rotation[1] = -front * 8 * a * m;
    p.left_front_leg!.rotation[1] = front * 8 * a * m;
    p.right_hind_leg!.rotation[1] = -hind * 3 * a;
    p.left_hind_leg!.rotation[1] = hind * 3 * a;
  } else {
    const sw = Math.cos(w * 0.6662 * 0.6) * 0.5 * a;
    p.right_hind_leg!.rotation[0] = sw;
    p.left_hind_leg!.rotation[0] = -sw;
    p.right_front_leg!.rotation[2] = -sw;
    p.left_front_leg!.rotation[2] = sw;
  }
}

/** 小海龟的鳍用双面薄片，两个后鳍从贴图的左边缘开始取样。 */
function hatchlingParts(): ModelPart[] {
  const parts: ModelPart[] = [
    { name: 'body', pivot: [0, 22.9, 1], boxes: [box([0, 0], [-2, -1, -2], [4, 2, 4], { grow: 0.08 })] },
    { name: 'head', pivot: [0, 22.5, -0.75], boxes: [box([0, 6], [-1.5, -1.5, -3], [3, 3, 3])] },
  ];
  for (const side of [-1, 1]) {
    for (const front of [true, false]) {
      const uv: [number, number] = [front ? 8 : -1, (front ? 6 : 0) + (side > 0 ? 1 : 0)];
      parts.push({
        name: (side < 0 ? 'right_' : 'left_') + (front ? 'front_leg' : 'hind_leg'),
        pivot: [side * 1.8, 23.75, front ? -0.375 : 2.375],
        boxes: [box(uv, [side - 1, 0, -0.5], [2, 0, 1])],
      });
    }
  }
  return parts;

}

/** 幼海豚用鼻子作挂点。尾鳍和两侧胸鳍各有自己的枢轴。 */
function dolphinCalfParts(): ModelPart[] {
  const fins = [-1, 1].map((side): ModelPart => ({
    name: side < 0 ? 'right_fin' : 'left_fin',
    pivot: [side * 2.75, 0.5, -1.75], rotation: [PI / 4, 0, side * 0.6 * PI],
    boxes: [box([side < 0 ? 48 : 34, 18], [-0.5, -1.5, -0.75], [1, 3, 6], { mirror: side < 0 })],
  }));
  return [{
    name: 'body', pivot: [0, 21.5, 0], boxes: [box([20, 0], [-3, -2.5, -4], [6, 5, 8])],
    children: [
      ...fins,
      { name: 'back_fin', pivot: [0, -1.75, -0.5], rotation: [PI / 4, 0, 0], boxes: [box([42, 0], [-0.5, -0.75, 0], [1, 3, 4])] },
      {
        name: 'head', pivot: [0, 0, -3.875], boxes: [box([0, 0], [-3, -2.5, -4], [6, 5, 4], { grow: 0.02 })],
        children: [{ name: 'nose', pivot: [0, 1.25, -3.75], boxes: [box([0, 9], [-1, -1, -2], [2, 2, 2])] }],
      },
      {
        name: 'tail', pivot: [0, 0.5, 3.75], boxes: [box([0, 13], [-2, -1.5, -0.25], [4, 3, 7])],
        children: [{ name: 'tail_fin', pivot: [0, 0, 6.5], boxes: [box([22, 13], [-4, -0.5, -1.25], [8, 1, 4])] }],
      },
    ],
  }];
}

/** 海豚（DolphinModel.createBodyLayer）：64 × 64；全挂在身子上：背鳍转 π/3，两侧鳍转 (π/3, 0, ±2π/3)，尾巴两节，头连鼻子 */
function dolphinParts(): ModelPart[] {
  return [
    {
      name: 'body',
      pivot: [0, 22, -5],
      boxes: [box([22, 0], [-4, -7, 0], [8, 7, 13])],
      children: [
        { name: 'back_fin', pivot: [0, 0, 0], rotation: [PI / 3, 0, 0], boxes: [box([51, 0], [-0.5, 0, 8], [1, 4, 5])] },
        { name: 'left_fin', pivot: [2, -2, 4], rotation: [PI / 3, 0, (PI * 2) / 3], boxes: [box([48, 20], [-0.5, -4, 0], [1, 4, 7], { mirror: true })] },
        { name: 'right_fin', pivot: [-2, -2, 4], rotation: [PI / 3, 0, (-PI * 2) / 3], boxes: [box([48, 20], [-0.5, -4, 0], [1, 4, 7])] },
        {
          name: 'tail',
          pivot: [0, -2.5, 11],
          rotation: [-0.10471976, 0, 0],
          boxes: [box([0, 19], [-2, -2.5, 0], [4, 5, 11])],
          children: [{ name: 'tail_fin', pivot: [0, 0, 9], boxes: [box([19, 20], [-5, -0.5, 0], [10, 1, 6])] }],
        },
        { name: 'head', pivot: [0, -4, -3], boxes: [box([0, 0], [-4, -3, -3], [8, 7, 6])], children: [{ name: 'nose', pivot: [0, 0, 0], boxes: [box([0, 13], [-1, 2, -7], [2, 2, 4])] }] },
      ],
    },
  ];
}

/**
 * 海豚的动作（DolphinModel.setupAnim）：整个身子按 headPitch、headYaw 转（游戏用视线方向）；
 * moving 1 时身子再低 0.05 + 0.05·cos(age·0.3)，尾巴 xRot −0.1·cos(age·0.3)、尾鳍 −0.2·cos(age·0.3)
 */
function dolphinApply(c: Readonly<Record<string, number>>, p: Record<string, PartState>): void {
  const body = p.body!;
  body.rotation[0] = (c.headPitch ?? 0) * deg;
  body.rotation[1] = (c.headYaw ?? 0) * deg;
  if ((c.moving ?? 0) >= 0.5) {
    const k = Math.cos((c.age ?? 0) * 0.3);
    body.rotation[0] += -0.05 - 0.05 * k;
    p.tail!.rotation[0] = -0.1 * k;
    p.tail_fin!.rotation[0] = -0.2 * k;
  }
}

/**
 * 海豚嘴里的东西（DolphinCarryingItemLayer）：p = |headPitch| / 60，低头（headPitch < 0）时挪 (0, 1 − 0.5p, −1 + 0.5p) 格，
 * 抬头时 (0, 1 + 0.8p, −1 + 0.2p) 格（游戏用实体的俯仰，这里同身子一样用 headPitch）
 */
function dolphinCarry(c: Readonly<Record<string, number>>): CarryOp[] {
  const pitch = c.headPitch ?? 0;
  const k = Math.abs(pitch) / 60;
  return [{ t: pitch < 0 ? [0, (1 - k * 0.5) * 16, (-1 + k * 0.5) * 16] : [0, (1 + k * 0.8) * 16, (-1 + k * 0.2) * 16] }];
}

/** 蝙蝠飞的动画（BatAnimation.BAT_FLYING，26.1.2）：数值照游戏的 posVec / degreeVec 写法录 */
const BAT_FLYING: KeyframeAnimationDef = {
  length: 0.5,
  looping: true,
  channels: [
    {
      part: 'head',
      target: 'rotation',
      keys: [
        { t: 0, v: degreeVec(0, 0, 0) },
        { t: 0.125, v: degreeVec(20, 0, 0) },
        { t: 0.5, v: degreeVec(0, 0, 0) },
      ],
    },
    {
      part: 'head',
      target: 'position',
      keys: [
        { t: 0, v: posVec(0, 0, 0) },
        { t: 0.125, v: posVec(0, 2, 0) },
        { t: 0.25, v: posVec(0, 1, 0) },
        { t: 0.375, v: posVec(0, 0, 0) },
        { t: 0.4583, v: posVec(0, -1, 0) },
        { t: 0.5, v: posVec(0, 0, 0) },
      ],
    },
    {
      part: 'body',
      target: 'rotation',
      keys: [
        { t: 0, v: degreeVec(40, 0, 0) },
        { t: 0.25, v: degreeVec(52.5, 0, 0) },
        { t: 0.5, v: degreeVec(40, 0, 0) },
      ],
    },
    {
      part: 'body',
      target: 'position',
      keys: [
        { t: 0, v: posVec(0, 0, 0) },
        { t: 0.125, v: posVec(0, 2, 0) },
        { t: 0.25, v: posVec(0, 1, 0) },
        { t: 0.375, v: posVec(0, 0, 0) },
        { t: 0.4583, v: posVec(0, -1, 0) },
        { t: 0.5, v: posVec(0, 0, 0) },
      ],
    },
    {
      part: 'feet',
      target: 'rotation',
      keys: [
        { t: 0, v: degreeVec(10, 0, 0) },
        { t: 0.125, v: degreeVec(-21.25, 0, 0) },
        { t: 0.25, v: degreeVec(-12.5, 0, 0) },
        { t: 0.5, v: degreeVec(10, 0, 0) },
      ],
    },
    {
      part: 'right_wing',
      target: 'rotation',
      keys: [
        { t: 0, v: degreeVec(0, 85, 0) },
        { t: 0.125, v: degreeVec(0, -55, 0) },
        { t: 0.25, v: degreeVec(0, 50, 0) },
        { t: 0.375, v: degreeVec(0, 70, 0) },
        { t: 0.5, v: degreeVec(0, 85, 0) },
      ],
    },
    {
      part: 'right_wing_tip',
      target: 'rotation',
      keys: [
        { t: 0, v: degreeVec(0, 10.5, 0) },
        { t: 0.0417, v: degreeVec(0, 65.5, 0) },
        { t: 0.2083, v: degreeVec(0, -135, 0) },
        { t: 0.5, v: degreeVec(0, 10.5, 0) },
      ],
    },
    {
      part: 'left_wing',
      target: 'rotation',
      keys: [
        { t: 0, v: degreeVec(0, -85, 0) },
        { t: 0.125, v: degreeVec(0, 55, 0) },
        { t: 0.25, v: degreeVec(0, -50, 0) },
        { t: 0.375, v: degreeVec(0, -70, 0) },
        { t: 0.5, v: degreeVec(0, -85, 0) },
      ],
    },
    {
      part: 'left_wing_tip',
      target: 'rotation',
      keys: [
        { t: 0, v: degreeVec(0, -10.5, 0) },
        { t: 0.0417, v: degreeVec(0, -65.5, 0) },
        { t: 0.2083, v: degreeVec(0, 135, 0) },
        { t: 0.5, v: degreeVec(0, -10.5, 0) },
      ],
    },
  ],
};

/** 蝙蝠倒挂的动画（BatAnimation.BAT_RESTING，26.1.2）：数值照游戏的 posVec / degreeVec 写法录 */
const BAT_RESTING: KeyframeAnimationDef = {
  length: 0.5,
  looping: true,
  channels: [
    {
      part: 'head',
      target: 'rotation',
      keys: [
        { t: 0, v: degreeVec(180, 0, 0) },
      ],
    },
    {
      part: 'head',
      target: 'position',
      keys: [
        { t: 0, v: posVec(0, 0.5, 0) },
      ],
    },
    {
      part: 'body',
      target: 'rotation',
      keys: [
        { t: 0, v: degreeVec(180, 0, 0) },
      ],
    },
    {
      part: 'body',
      target: 'position',
      keys: [
        { t: 0, v: posVec(0, 0.5, 0) },
      ],
    },
    {
      part: 'feet',
      target: 'rotation',
      keys: [
        { t: 0, v: degreeVec(0, 0, 0) },
      ],
    },
    {
      part: 'right_wing',
      target: 'rotation',
      keys: [
        { t: 0, v: degreeVec(0, -10, 0) },
      ],
    },
    {
      part: 'right_wing',
      target: 'position',
      keys: [
        { t: 0, v: posVec(0, 0, 1) },
      ],
    },
    {
      part: 'right_wing_tip',
      target: 'rotation',
      keys: [
        { t: 0, v: degreeVec(0, -120, 0) },
      ],
    },
    {
      part: 'left_wing',
      target: 'rotation',
      keys: [
        { t: 0, v: degreeVec(0, 10, 0) },
      ],
    },
    {
      part: 'left_wing',
      target: 'position',
      keys: [
        { t: 0, v: posVec(0, 0, 1) },
      ],
    },
    {
      part: 'left_wing_tip',
      target: 'rotation',
      keys: [
        { t: 0, v: degreeVec(0, 120, 0) },
      ],
    },
  ],
};

/** 蝙蝠（BatModel.createBodyLayer）：32 × 32；翅膀、翅膀尖、耳朵、脚都是 0 厚的面 */
function batParts(): ModelPart[] {
  return [
    {
      name: 'body',
      pivot: [0, 17, 0],
      boxes: [box([0, 0], [-1.5, 0, -1], [3, 5, 2])],
      children: [
        { name: 'right_wing', pivot: [-1.5, 0, 0], boxes: [box([12, 0], [-2, -2, 0], [2, 7, 0])], children: [{ name: 'right_wing_tip', pivot: [-2, 0, 0], boxes: [box([16, 0], [-6, -2, 0], [6, 8, 0])] }] },
        { name: 'left_wing', pivot: [1.5, 0, 0], boxes: [box([12, 7], [0, -2, 0], [2, 7, 0])], children: [{ name: 'left_wing_tip', pivot: [2, 0, 0], boxes: [box([16, 8], [0, -2, 0], [6, 8, 0])] }] },
        { name: 'feet', pivot: [0, 5, 0], boxes: [box([16, 16], [-1.5, 0, 0], [3, 2, 0])] },
      ],
    },
    {
      name: 'head',
      pivot: [0, 17, 0],
      boxes: [box([0, 7], [-2, -3, -1], [4, 3, 2])],
      children: [
        { name: 'right_ear', pivot: [-1.5, -2, 0], boxes: [box([1, 15], [-2.5, -4, 0], [3, 5, 0])] },
        { name: 'left_ear', pivot: [1.1, -3, 0], boxes: [box([8, 15], [-0.1, -3, 0], [3, 5, 0])] },
      ],
    },
  ];
}

/** 1.20.3 以前的蝙蝠（64 × 64，整个模型按 0.35 缩小）：翅膀分两节，都有厚度 */
function olderBatParts(): ModelPart[] {
  return [
    {
      name: 'head',
      pivot: [0, 0, 0],
      boxes: [box([0, 0], [-3, -3, -3], [6, 6, 6])],
      children: [
        { name: 'right_ear', pivot: [0, 0, 0], boxes: [box([24, 0], [-4, -6, -2], [3, 4, 1])] },
        { name: 'left_ear', pivot: [0, 0, 0], boxes: [box([24, 0], [1, -6, -2], [3, 4, 1], { mirror: true })] },
      ],
    },
    {
      name: 'body',
      pivot: [0, 0, 0],
      boxes: [box([0, 16], [-3, 4, -3], [6, 12, 6]), box([0, 34], [-5, 16, 0], [10, 6, 1])],
      children: [
        { name: 'right_wing', pivot: [0, 0, 0], boxes: [box([42, 0], [-12, 1, 1.5], [10, 16, 1])], children: [{ name: 'right_wing_tip', pivot: [-12, 1, 1.5], boxes: [box([24, 16], [-8, 1, 0], [8, 12, 1])] }] },
        {
          name: 'left_wing',
          pivot: [0, 0, 0],
          boxes: [box([42, 0], [2, 1, 1.5], [10, 16, 1], { mirror: true })],
          children: [{ name: 'left_wing_tip', pivot: [12, 1, 1.5], boxes: [box([24, 16], [0, 1, 0], [8, 12, 1], { mirror: true })] }],
        },
      ],
    },
  ];
}

/** 旧蝙蝠的动作：飞的时候翅膀按 cos 扇、身子前后晃；倒挂时翅膀裹在身前 */
function olderBatApply(c: Readonly<Record<string, number>>, p: Record<string, PartState>): void {
  const age = c.age ?? 0;
  let wing = Math.cos(age * 74.48451 * deg) * PI * 0.25;
  let tip = wing * 0.5;
  if ((c.resting ?? 0) >= 0.5) {
    p.head!.rotation = [0, PI - (c.headYaw ?? 0) * deg, PI];
    p.head!.position = [0, -2, 0];
    p.body!.rotation[0] = PI;
    p.right_wing!.position = [-3, 0, 3];
    p.left_wing!.position = [3, 0, 3];
    p.right_wing!.rotation[0] = p.left_wing!.rotation[0] = -0.15707964;
    wing = -1.2566371;
    tip = -1.7278761;
  } else p.body!.rotation[0] = PI / 4 + Math.cos(age * 0.1) * 0.15;
  p.right_wing!.rotation[1] = wing;
  p.left_wing!.rotation[1] = -wing;
  p.right_wing_tip!.rotation[1] = tip;
  p.left_wing_tip!.rotation[1] = -tip;
}

/**
 * 鱼的整体转法（CodRenderer、SalmonRenderer、TropicalFishRenderer 的 setupRotations）：身子绕 y 摆 amp·4.3·sin(ang·0.6·age) 度；
 * inWater < 0.5（离开水）时再挪 out 格、绕 z 转 90° 侧躺。鳕鱼、热带鱼 amp、ang 都是 1，鲑鱼离开水时 1.3、1.7
 */
function fishRootPose(c: Readonly<Record<string, number>>, out: Vec3, amp = 1, ang = 1): RootOp[] {
  const ops: RootOp[] = [{ ry: amp * 4.3 * Math.sin(ang * 0.6 * (c.age ?? 0)) }];
  if ((c.inWater ?? 1) < 0.5) ops.push({ t: out }, { rz: 90 });
  return ops;
}

/** 鳕鱼（CodModel.createBodyLayer）：32 × 32，部件都挂在根上；两片胸鳍各斜 ±π/4，尾鳍、背鳍是没有厚度的片 */
function codParts(): ModelPart[] {
  return [
    { name: 'body', pivot: [0, 22, 0], boxes: [box([0, 0], [-1, -2, 0], [2, 4, 7])] },
    { name: 'head', pivot: [0, 22, 0], boxes: [box([11, 0], [-1, -2, -3], [2, 4, 3])] },
    { name: 'nose', pivot: [0, 22, -3], boxes: [box([0, 0], [-1, -2, -1], [2, 3, 1])] },
    { name: 'right_fin', pivot: [-1, 23, 0], rotation: [0, 0, -PI / 4], boxes: [box([22, 1], [-2, 0, -1], [2, 0, 2])] },
    { name: 'left_fin', pivot: [1, 23, 0], rotation: [0, 0, PI / 4], boxes: [box([22, 4], [0, 0, -1], [2, 0, 2])] },
    { name: 'tail_fin', pivot: [0, 22, 7], boxes: [box([22, 3], [0, -2, 0], [0, 4, 4])] },
    { name: 'top_fin', pivot: [0, 20, 0], boxes: [box([20, -6], [0, -1, -1], [0, 1, 6])] },
  ];
}

/** 鲑鱼（SalmonModel.createBodyLayer）：32 × 32；前后两节身子，后半节带尾鳍和后背鳍，前半节带前背鳍 */
function salmonParts(): ModelPart[] {
  return [
    {
      name: 'body_front',
      pivot: [0, 20, -7.2],
      boxes: [box([0, 0], [-1.5, -2.5, 0], [3, 5, 8])],
      children: [{ name: 'top_front_fin', pivot: [0, -4.5, 5], boxes: [box([2, 1], [0, 0, 0], [0, 2, 3])] }],
    },
    {
      name: 'body_back',
      pivot: [0, 20, 0.8000002],
      boxes: [box([0, 13], [-1.5, -2.5, 0], [3, 5, 8])],
      children: [
        { name: 'back_fin', pivot: [0, 0, 8], boxes: [box([20, 10], [0, -2.5, 0], [0, 5, 6])] },
        { name: 'top_back_fin', pivot: [0, -4.5, -1], boxes: [box([0, 2], [0, 0, 0], [0, 2, 4])] },
      ],
    },
    { name: 'head', pivot: [0, 20, -7.2], boxes: [box([22, 0], [-1, -2, -3], [2, 4, 3])] },
    { name: 'right_fin', pivot: [-1.5, 21.5, -7.2], rotation: [0, 0, -PI / 4], boxes: [box([-4, 0], [-2, 0, 0], [2, 0, 2])] },
    { name: 'left_fin', pivot: [1.5, 21.5, -7.2], rotation: [0, 0, PI / 4], boxes: [box([0, 0], [0, 0, 0], [2, 0, 2])] },
  ];
}

/** 河豚没鼓起来（PufferfishSmallModel.createBodyLayer）：32 × 32 */
function pufferfishSmallParts(): ModelPart[] {
  return [
    { name: 'body', pivot: [0, 23, 0], boxes: [box([0, 27], [-1.5, -2, -1.5], [3, 2, 3])] },
    { name: 'right_eye', pivot: [0, 20, 0], boxes: [box([24, 6], [-1.5, 0, -1.5], [1, 1, 1])] },
    { name: 'left_eye', pivot: [0, 20, 0], boxes: [box([28, 6], [0.5, 0, -1.5], [1, 1, 1])] },
    { name: 'back_fin', pivot: [0, 22, 1.5], boxes: [box([-3, 0], [-1.5, 0, 0], [3, 0, 3])] },
    { name: 'right_fin', pivot: [-1.5, 22, -1.5], boxes: [box([25, 0], [-1, 0, 0], [1, 0, 2])] },
    { name: 'left_fin', pivot: [1.5, 22, -1.5], boxes: [box([25, 0], [0, 0, 0], [1, 0, 2])] },
  ];
}

/** 河豚鼓起一半（PufferfishMidModel.createBodyLayer）：5 × 5 × 5 的身子，八根刺斜 ±π/4 */
function pufferfishMidParts(): ModelPart[] {
  const q = PI / 4;
  return [
    { name: 'body', pivot: [0, 22, 0], boxes: [box([12, 22], [-2.5, -5, -2.5], [5, 5, 5])] },
    { name: 'right_blue_fin', pivot: [-2.5, 18, -1.5], boxes: [box([24, 0], [-2, 0, 0], [2, 0, 2])] },
    { name: 'left_blue_fin', pivot: [2.5, 18, -1.5], boxes: [box([24, 3], [0, 0, 0], [2, 0, 2])] },
    { name: 'top_front_fin', pivot: [0, 17, -2.5], rotation: [q, 0, 0], boxes: [box([19, 17], [-2.5, -1, 0], [5, 1, 0])] },
    { name: 'top_back_fin', pivot: [0, 17, 2.5], rotation: [-q, 0, 0], boxes: [box([11, 17], [-2.5, -1, 0], [5, 1, 0])] },
    { name: 'right_front_fin', pivot: [-2.5, 22, -2.5], rotation: [0, -q, 0], boxes: [box([5, 17], [-1, -5, 0], [1, 5, 0])] },
    { name: 'right_back_fin', pivot: [-2.5, 22, 2.5], rotation: [0, q, 0], boxes: [box([9, 17], [-1, -5, 0], [1, 5, 0])] },
    { name: 'left_back_fin', pivot: [2.5, 22, 2.5], rotation: [0, -q, 0], boxes: [box([1, 17], [0, -5, 0], [1, 5, 0])] },
    { name: 'left_front_fin', pivot: [2.5, 22, -2.5], rotation: [0, q, 0], boxes: [box([1, 17], [0, -5, 0], [1, 5, 0])] },
    { name: 'bottom_back_fin', pivot: [-2.5, 22, 2.5], rotation: [q, 0, 0], boxes: [box([18, 20], [0, 0, 0], [5, 1, 0])] },
    { name: 'bottom_front_fin', pivot: [0, 22, -2.5], rotation: [-q, 0, 0], boxes: [box([17, 19], [-2.5, 0, 0], [5, 1, 1])] },
  ];
}

/** 河豚鼓满（PufferfishBigModel.createBodyLayer）：8 × 8 × 8 的身子，上下各三根、四角各一根刺 */
function pufferfishBigParts(): ModelPart[] {
  const q = PI / 4;
  return [
    { name: 'body', pivot: [0, 22, 0], boxes: [box([0, 0], [-4, -8, -4], [8, 8, 8])] },
    { name: 'right_blue_fin', pivot: [-4, 15, -2], boxes: [box([24, 0], [-2, 0, -1], [2, 1, 2])] },
    { name: 'left_blue_fin', pivot: [4, 15, -2], boxes: [box([24, 3], [0, 0, -1], [2, 1, 2])] },
    { name: 'top_front_fin', pivot: [0, 14, -4], rotation: [q, 0, 0], boxes: [box([15, 17], [-4, -1, 0], [8, 1, 0])] },
    { name: 'top_middle_fin', pivot: [0, 14, 0], boxes: [box([14, 16], [-4, -1, 0], [8, 1, 1])] },
    { name: 'top_back_fin', pivot: [0, 14, 4], rotation: [-q, 0, 0], boxes: [box([23, 18], [-4, -1, 0], [8, 1, 0])] },
    { name: 'right_front_fin', pivot: [-4, 22, -4], rotation: [0, -q, 0], boxes: [box([5, 17], [-1, -8, 0], [1, 8, 0])] },
    { name: 'left_front_fin', pivot: [4, 22, -4], rotation: [0, q, 0], boxes: [box([1, 17], [0, -8, 0], [1, 8, 0])] },
    { name: 'bottom_front_fin', pivot: [0, 22, -4], rotation: [-q, 0, 0], boxes: [box([15, 20], [-4, 0, 0], [8, 1, 0])] },
    { name: 'bottom_middle_fin', pivot: [0, 22, 0], boxes: [box([15, 20], [-4, 0, 0], [8, 1, 0])] },
    { name: 'bottom_back_fin', pivot: [0, 22, 4], rotation: [q, 0, 0], boxes: [box([15, 20], [-4, 0, 0], [8, 1, 0])] },
    { name: 'right_back_fin', pivot: [-4, 22, 4], rotation: [0, q, 0], boxes: [box([9, 17], [-1, -8, 0], [1, 8, 0])] },
    { name: 'left_back_fin', pivot: [4, 22, 4], rotation: [0, -q, 0], boxes: [box([9, 17], [0, -8, 0], [1, 8, 0])] },
  ];
}

/** 热带鱼小的（TropicalFishSmallModel.createBodyLayer，g 是外扩）：32 × 32，tropical_a 那张 */
function tropicalFishSmallParts(g = 0): ModelPart[] {
  return [
    { name: 'body', pivot: [0, 22, 0], boxes: [box([0, 0], [-1, -1.5, -3], [2, 3, 6], { grow: g })] },
    { name: 'tail', pivot: [0, 22, 3], boxes: [box([22, -6], [0, -1.5, 0], [0, 3, 6], { grow: g })] },
    { name: 'right_fin', pivot: [-1, 22.5, 0], rotation: [0, PI / 4, 0], boxes: [box([2, 16], [-2, -1, 0], [2, 2, 0], { grow: g })] },
    { name: 'left_fin', pivot: [1, 22.5, 0], rotation: [0, -PI / 4, 0], boxes: [box([2, 12], [0, -1, 0], [2, 2, 0], { grow: g })] },
    { name: 'top_fin', pivot: [0, 20.5, -3], boxes: [box([10, -5], [0, -3, 0], [0, 3, 6], { grow: g })] },
  ];
}

/** 热带鱼大的（TropicalFishLargeModel.createBodyLayer）：32 × 32，tropical_b 那张；多一片腹鳍 */
function tropicalFishLargeParts(g = 0): ModelPart[] {
  return [
    { name: 'body', pivot: [0, 19, 0], boxes: [box([0, 20], [-1, -3, -3], [2, 6, 6], { grow: g })] },
    { name: 'tail', pivot: [0, 19, 3], boxes: [box([21, 16], [0, -3, 0], [0, 6, 5], { grow: g })] },
    { name: 'right_fin', pivot: [-1, 20, 0], rotation: [0, PI / 4, 0], boxes: [box([2, 16], [-2, 0, 0], [2, 2, 0], { grow: g })] },
    { name: 'left_fin', pivot: [1, 20, 0], rotation: [0, -PI / 4, 0], boxes: [box([2, 12], [0, 0, 0], [2, 2, 0], { grow: g })] },
    { name: 'top_fin', pivot: [0, 16, -3], boxes: [box([20, 11], [0, -4, 0], [0, 4, 6], { grow: g })] },
    { name: 'bottom_fin', pivot: [0, 22, -3], boxes: [box([20, 21], [0, 0, 0], [0, 4, 6], { grow: g })] },
  ];
}

/** 热带鱼的 12 种花纹（TropicalFish.Pattern）：前 6 种是小的（tropical_a_pattern_1–6），后 6 种是大的（tropical_b_pattern_1–6） */
const TROPICAL_SMALL = ['kob', 'sunstreak', 'snooper', 'dasher', 'brinely', 'spotty'] as const;
const TROPICAL_LARGE = ['flopper', 'stripey', 'glitter', 'blockfish', 'betty', 'clayfish'] as const;
/** 控制量里的染料序号（0–15，DyeColor 的顺序）→ 贴图乘色 */
const dyeTint = (i: number | undefined) => DYE_TEXTURE_COLOR[DYE_COLORS[Math.min(15, Math.max(0, Math.round(i ?? 0)))]!];

/** 美西螈（AdultAxolotlModel.createBodyLayer）：64 × 64；头、四条腿、尾巴都挂在身子上，头、腮、腿外扩 0.001，背鳍、尾巴、腮、腿是没有厚度的片 */
function axolotlParts(): ModelPart[] {
  const f = { grow: 0.001 };
  const leftLeg = [box([2, 13], [-1, 0, 0], [3, 5, 0], f)];
  const rightLeg = [box([2, 13], [-2, 0, 0], [3, 5, 0], f)];
  return [
    {
      name: 'body',
      pivot: [0, 19.5, 5],
      boxes: [box([0, 11], [-4, -2, -9], [8, 4, 10]), box([2, 17], [0, -3, -8], [0, 5, 9])],
      children: [
        {
          name: 'head',
          pivot: [0, 0, -9],
          boxes: [box([0, 1], [-4, -3, -5], [8, 5, 5], f)],
          children: [
            { name: 'top_gills', pivot: [0, -3, -1], boxes: [box([3, 37], [-4, -3, 0], [8, 3, 0], f)] },
            { name: 'left_gills', pivot: [-4, 0, -1], boxes: [box([0, 40], [-3, -5, 0], [3, 7, 0], f)] },
            { name: 'right_gills', pivot: [4, 0, -1], boxes: [box([11, 40], [0, -5, 0], [3, 7, 0], f)] },
          ],
        },
        { name: 'right_hind_leg', pivot: [-3.5, 1, -1], boxes: rightLeg },
        { name: 'left_hind_leg', pivot: [3.5, 1, -1], boxes: leftLeg },
        { name: 'right_front_leg', pivot: [-3.5, 1, -8], boxes: rightLeg },
        { name: 'left_front_leg', pivot: [3.5, 1, -8], boxes: leftLeg },
        { name: 'tail', pivot: [0, 0, 1], boxes: [box([2, 19], [0, -3, 0], [0, 5, 12])] },
      ],
    },
  ];
}

/**
 * 美西螈的动作（AdultAxolotlModel.setupAnim）：四个系数 moving、inWater、onGround、playingDead（0–1）混合五种姿势——
 * 水里游（moving·inWater）、水里悬着（不动·inWater）、地上爬（moving·onGround）、地上趴着（不动·onGround）、装死；
 * 左腿算好后右腿按 1 − min(onGround, moving) 镜像过去。身子跟着 headYaw 转，游的时候身子俯仰跟 headPitch
 */
function axolotlApply(c: Readonly<Record<string, number>>, p: Record<string, PartState>): void {
  const age = c.age ?? 0;
  const dead = clamp01(c.playingDead);
  const water = clamp01(c.inWater);
  const ground = clamp01(c.onGround);
  const moving = clamp01(c.moving);
  const still = 1 - moving;
  const body = p.body!;
  const hd = p.head!;
  const tail = p.tail!;
  const top = p.top_gills!;
  const lg = p.left_gills!;
  const rg = p.right_gills!;
  const lh = p.left_hind_leg!;
  const lf = p.left_front_leg!;
  const rh = p.right_hind_leg!;
  const rf = p.right_front_leg!;
  body.rotation[1] += (c.headYaw ?? 0) * deg;
  // 水里游
  let k = Math.min(moving, water);
  if (k > 1e-5) {
    const a = age * 0.33;
    const sn = Math.sin(a);
    const cs = Math.cos(a);
    const sway = 0.13 * sn;
    body.rotation[0] += ((c.headPitch ?? 0) * deg + sway) * k;
    hd.rotation[0] -= sway * 1.8 * k;
    body.position[1] -= 0.45 * cs * k;
    top.rotation[0] += (-0.5 * sn - 0.8) * k;
    const gy = (0.3 * sn + 0.9) * k;
    lg.rotation[1] += gy;
    rg.rotation[1] -= gy;
    tail.rotation[1] += 0.3 * Math.cos(a * 0.9) * k;
    lh.rotation[0] += 1.8849558 * k;
    lh.rotation[1] += -0.4 * sn * k;
    lh.rotation[2] += (PI / 2) * k;
    lf.rotation[0] += 1.8849558 * k;
    lf.rotation[1] += (-0.2 * cs - 0.1) * k;
    lf.rotation[2] += (PI / 2) * k;
  }
  // 水里悬着
  k = Math.min(still, water);
  if (k > 1e-5) {
    const a = age * 0.075;
    const cs = Math.cos(a);
    const sn = Math.sin(a) * 0.15;
    const bx = (-0.15 + 0.075 * cs) * k;
    body.rotation[0] += bx;
    body.position[1] -= sn * k;
    hd.rotation[0] -= bx;
    top.rotation[0] += 0.2 * cs * k;
    const gy = (-0.3 * cs - 0.19) * k;
    lg.rotation[1] += gy;
    rg.rotation[1] -= gy;
    lh.rotation[0] += ((PI * 3) / 4 - cs * 0.11) * k;
    lh.rotation[1] += 0.47123894 * k;
    lh.rotation[2] += 1.7278761 * k;
    lf.rotation[0] += (PI / 4 - cs * 0.2) * k;
    lf.rotation[1] += 2.042035 * k;
    tail.rotation[1] += 0.5 * cs * k;
  }
  // 地上爬
  k = Math.min(moving, ground);
  if (k > 1e-5) {
    const a = age * 0.11;
    const cs = Math.cos(a);
    const hindSway = (cs * cs - 2 * cs) / 5;
    const frontSway = 0.7 * cs;
    const ht = 0.09 * cs * k;
    hd.rotation[1] += ht;
    tail.rotation[1] += ht;
    const g = (0.6 - 0.08 * (cs * cs + 2 * Math.sin(a))) * k;
    top.rotation[0] += g;
    lg.rotation[1] -= g;
    rg.rotation[1] += g;
    lh.rotation[0] += 0.9424779 * k;
    lh.rotation[1] += (1.5 - hindSway) * k;
    lh.rotation[2] += -0.1 * k;
    lf.rotation[0] += 1.0995574 * k;
    lf.rotation[1] += (PI / 2 - frontSway) * k;
    rh.rotation[0] += 0.9424779 * k;
    rh.rotation[1] += (-1 - hindSway) * k;
    rf.rotation[0] += 1.0995574 * k;
    rf.rotation[1] += (-PI / 2 - frontSway) * k;
  }
  // 地上趴着
  k = Math.min(still, ground);
  if (k > 1e-5) {
    const a = age * 0.09;
    const sn = Math.sin(a);
    const cs = Math.cos(a);
    const mv = sn * sn - 2 * sn;
    const mv2 = cs * cs - 3 * sn;
    hd.rotation[0] += -0.09 * mv * k;
    hd.rotation[2] += -0.2 * k;
    tail.rotation[1] += (-0.1 + 0.1 * mv) * k;
    const g = (0.6 + 0.05 * mv2) * k;
    top.rotation[0] += g;
    lg.rotation[1] -= g;
    rg.rotation[1] += g;
    lh.rotation[0] += 1.1 * k;
    lh.rotation[1] += 1 * k;
    lf.rotation[0] += 0.8 * k;
    lf.rotation[1] += 2.3 * k;
    lf.rotation[2] -= 0.5 * k;
  }
  // 装死
  if (dead > 1e-5) {
    lh.rotation[0] += 1.4137167 * dead;
    lh.rotation[1] += 1.0995574 * dead;
    lh.rotation[2] += (PI / 4) * dead;
    lf.rotation[0] += (PI / 4) * dead;
    lf.rotation[1] += 2.042035 * dead;
    body.rotation[0] += -0.15 * dead;
    body.rotation[2] += 0.35 * dead;
  }
  // 右腿照左腿镜像
  const m = 1 - Math.min(ground, moving);
  if (m > 1e-5) {
    rh.rotation[0] += lh.rotation[0] * m;
    rh.rotation[1] += -lh.rotation[1] * m;
    rh.rotation[2] += -lh.rotation[2] * m;
    rf.rotation[0] += lf.rotation[0] * m;
    rf.rotation[1] += -lf.rotation[1] * m;
    rf.rotation[2] += -lf.rotation[2] * m;
  }
}

/** 青蛙跳的动画（FrogAnimation.FROG_JUMP，26.1.2）：数值照游戏的 posVec / degreeVec / scaleVec 写法录 */
const FROG_JUMP: KeyframeAnimationDef = {
  length: 0.5,
  looping: false,
  channels: [
    {
      part: 'body',
      target: 'rotation',
      keys: [
        { t: 0, v: degreeVec(-22.5, 0, 0) },
        { t: 0.5, v: degreeVec(-22.5, 0, 0) },
      ],
    },
    {
      part: 'body',
      target: 'position',
      keys: [
        { t: 0, v: posVec(0, 0, 0) },
        { t: 0.5, v: posVec(0, 0, 0) },
      ],
    },
    {
      part: 'left_arm',
      target: 'rotation',
      keys: [
        { t: 0, v: degreeVec(-56.14, 0, 0) },
        { t: 0.5, v: degreeVec(-56.14, 0, 0) },
      ],
    },
    {
      part: 'left_arm',
      target: 'position',
      keys: [
        { t: 0, v: posVec(0, 1, 0) },
        { t: 0.5, v: posVec(0, 1, 0) },
      ],
    },
    {
      part: 'right_arm',
      target: 'rotation',
      keys: [
        { t: 0, v: degreeVec(-56.14, 0, 0) },
        { t: 0.5, v: degreeVec(-56.14, 0, 0) },
      ],
    },
    {
      part: 'right_arm',
      target: 'position',
      keys: [
        { t: 0, v: posVec(0, 1, 0) },
        { t: 0.5, v: posVec(0, 1, 0) },
      ],
    },
    {
      part: 'left_leg',
      target: 'rotation',
      keys: [
        { t: 0, v: degreeVec(45, 0, 0) },
        { t: 0.5, v: degreeVec(45, 0, 0) },
      ],
    },
    {
      part: 'left_leg',
      target: 'position',
      keys: [
        { t: 0, v: posVec(0, 0, 0) },
        { t: 0.5, v: posVec(0, 0, 0) },
      ],
    },
    {
      part: 'right_leg',
      target: 'rotation',
      keys: [
        { t: 0, v: degreeVec(45, 0, 0) },
        { t: 0.5, v: degreeVec(45, 0, 0) },
      ],
    },
    {
      part: 'right_leg',
      target: 'position',
      keys: [
        { t: 0, v: posVec(0, 0, 0) },
        { t: 0.5, v: posVec(0, 0, 0) },
      ],
    },
  ],
};

/** 青蛙叫（下巴鼓起来）的动画（FrogAnimation.FROG_CROAK，26.1.2）：数值照游戏的 posVec / degreeVec / scaleVec 写法录 */
const FROG_CROAK: KeyframeAnimationDef = {
  length: 3,
  looping: false,
  channels: [
    {
      part: 'croaking_body',
      target: 'position',
      keys: [
        { t: 0, v: posVec(0, 0, 0) },
        { t: 0.375, v: posVec(0, 0, 0) },
        { t: 0.4167, v: posVec(0, 0, 0) },
        { t: 0.4583, v: posVec(0, 1, 0) },
        { t: 2.9583, v: posVec(0, 1, 0) },
        { t: 3, v: posVec(0, 0, 0) },
      ],
    },
    {
      part: 'croaking_body',
      target: 'scale',
      keys: [
        { t: 0, v: scaleVec(0, 0, 0) },
        { t: 0.375, v: scaleVec(0, 0, 0) },
        { t: 0.4167, v: scaleVec(1, 1, 1) },
        { t: 0.4583, v: scaleVec(1, 1, 1) },
        { t: 0.5417, v: scaleVec(1.3, 2.1, 1.6) },
        { t: 0.625, v: scaleVec(1.3, 2.1, 1.6) },
        { t: 0.7083, v: scaleVec(1, 1, 1) },
        { t: 2.25, v: scaleVec(1, 1, 1) },
        { t: 2.3333, v: scaleVec(1.3, 2.1, 1.6) },
        { t: 2.4167, v: scaleVec(1.3, 2.1, 1.6) },
        { t: 2.5, v: scaleVec(1, 1, 1) },
        { t: 2.5833, v: scaleVec(1, 1, 1) },
        { t: 2.6667, v: scaleVec(1.3, 2.1, 1.6) },
        { t: 2.875, v: scaleVec(1.3, 2.1, 1.6) },
        { t: 2.9583, v: scaleVec(1, 1, 1) },
        { t: 3, v: scaleVec(0, 0, 0) },
      ],
    },
  ],
};

/** 青蛙伸舌头（头的缩放通道游戏写成了 degreeVec，照抄）的动画（FrogAnimation.FROG_TONGUE，26.1.2）：数值照游戏的 posVec / degreeVec / scaleVec 写法录 */
const FROG_TONGUE: KeyframeAnimationDef = {
  length: 0.5,
  looping: false,
  channels: [
    {
      part: 'head',
      target: 'rotation',
      keys: [
        { t: 0, v: degreeVec(0, 0, 0) },
        { t: 0.0833, v: degreeVec(-60, 0, 0) },
        { t: 0.4167, v: degreeVec(-60, 0, 0) },
        { t: 0.5, v: degreeVec(0, 0, 0) },
      ],
    },
    {
      part: 'head',
      target: 'scale',
      keys: [
        { t: 0, v: degreeVec(1, 1, 1) },
        { t: 0.0833, v: degreeVec(0.998, 1, 1) },
        { t: 0.4167, v: degreeVec(0.998, 1, 1) },
        { t: 0.5, v: degreeVec(1, 1, 1) },
      ],
    },
    {
      part: 'tongue',
      target: 'rotation',
      keys: [
        { t: 0, v: degreeVec(0, 0, 0) },
        { t: 0.0833, v: degreeVec(0, 0, 0) },
        { t: 0.4167, v: degreeVec(-18, 0, 0) },
        { t: 0.5, v: degreeVec(0, 0, 0) },
      ],
    },
    {
      part: 'tongue',
      target: 'scale',
      keys: [
        { t: 0.0833, v: scaleVec(1, 1, 1) },
        { t: 0.1667, v: scaleVec(0.5, 1, 5) },
        { t: 0.4167, v: scaleVec(1, 1, 1) },
      ],
    },
  ],
};

/** 青蛙游的动画（FrogAnimation.FROG_SWIM，26.1.2）：数值照游戏的 posVec / degreeVec / scaleVec 写法录 */
const FROG_SWIM: KeyframeAnimationDef = {
  length: 1.04167,
  looping: true,
  channels: [
    {
      part: 'body',
      target: 'rotation',
      keys: [
        { t: 0, v: degreeVec(0, 0, 0), interp: 'catmullrom' },
        { t: 0.3333, v: degreeVec(10, 0, 0), interp: 'catmullrom' },
        { t: 0.6667, v: degreeVec(-10, 0, 0), interp: 'catmullrom' },
        { t: 1.0417, v: degreeVec(0, 0, 0), interp: 'catmullrom' },
      ],
    },
    {
      part: 'left_arm',
      target: 'rotation',
      keys: [
        { t: 0, v: degreeVec(90, 22.5, 0), interp: 'catmullrom' },
        { t: 0.4583, v: degreeVec(45, 22.5, 0), interp: 'catmullrom' },
        { t: 0.6667, v: degreeVec(-22.5, -22.5, -22.5), interp: 'catmullrom' },
        { t: 0.875, v: degreeVec(-45, -22.5, 0), interp: 'catmullrom' },
        { t: 0.9583, v: degreeVec(22.5, 0, 22.5), interp: 'catmullrom' },
        { t: 1.0417, v: degreeVec(90, 22.5, 0), interp: 'catmullrom' },
      ],
    },
    {
      part: 'left_arm',
      target: 'position',
      keys: [
        { t: 0, v: posVec(0, -0.64, 2), interp: 'catmullrom' },
        { t: 0.4583, v: posVec(0, -0.64, 0), interp: 'catmullrom' },
        { t: 0.6667, v: posVec(0, 0, 0), interp: 'catmullrom' },
        { t: 0.875, v: posVec(0, -0.27, -1.14), interp: 'catmullrom' },
        { t: 0.9583, v: posVec(0, -1.45, 0.43), interp: 'catmullrom' },
        { t: 1.0417, v: posVec(0, -0.64, 2), interp: 'catmullrom' },
      ],
    },
    {
      part: 'right_arm',
      target: 'rotation',
      keys: [
        { t: 0, v: degreeVec(90, -22.5, 0), interp: 'catmullrom' },
        { t: 0.4583, v: degreeVec(45, -22.5, 0), interp: 'catmullrom' },
        { t: 0.6667, v: degreeVec(-22.5, 22.5, 22.5), interp: 'catmullrom' },
        { t: 0.875, v: degreeVec(-45, 22.5, 0), interp: 'catmullrom' },
        { t: 0.9583, v: degreeVec(22.5, 0, -22.5), interp: 'catmullrom' },
        { t: 1.0417, v: degreeVec(90, -22.5, 0), interp: 'catmullrom' },
      ],
    },
    {
      part: 'right_arm',
      target: 'position',
      keys: [
        { t: 0, v: posVec(0, -0.64, 2), interp: 'catmullrom' },
        { t: 0.4583, v: posVec(0, -0.64, 0), interp: 'catmullrom' },
        { t: 0.6667, v: posVec(0, 0, 0), interp: 'catmullrom' },
        { t: 0.875, v: posVec(0, -0.27, -1.14), interp: 'catmullrom' },
        { t: 0.9583, v: posVec(0, -1.45, 0.43), interp: 'catmullrom' },
        { t: 1.0417, v: posVec(0, -0.64, 2), interp: 'catmullrom' },
      ],
    },
    {
      part: 'left_leg',
      target: 'rotation',
      keys: [
        { t: 0, v: degreeVec(90, 0, 0), interp: 'catmullrom' },
        { t: 0.25, v: degreeVec(90, 0, 0), interp: 'catmullrom' },
        { t: 0.4583, v: degreeVec(67.5, -45, 0), interp: 'catmullrom' },
        { t: 0.7917, v: degreeVec(90, 45, 0), interp: 'catmullrom' },
        { t: 0.9583, v: degreeVec(90, 0, 0), interp: 'catmullrom' },
        { t: 1.0417, v: degreeVec(90, 0, 0), interp: 'catmullrom' },
      ],
    },
    {
      part: 'left_leg',
      target: 'position',
      keys: [
        { t: 0, v: posVec(-2.5, 0, 1), interp: 'catmullrom' },
        { t: 0.25, v: posVec(-2, 0, 1), interp: 'catmullrom' },
        { t: 0.4583, v: posVec(1, -2, -1), interp: 'catmullrom' },
        { t: 0.7917, v: posVec(0.58, 0, -2.83), interp: 'catmullrom' },
        { t: 0.9583, v: posVec(-2.5, 0, 1), interp: 'catmullrom' },
        { t: 1.0417, v: posVec(-2.5, 0, 1), interp: 'catmullrom' },
      ],
    },
    {
      part: 'right_leg',
      target: 'rotation',
      keys: [
        { t: 0, v: degreeVec(90, 0, 0), interp: 'catmullrom' },
        { t: 0.25, v: degreeVec(90, 0, 0), interp: 'catmullrom' },
        { t: 0.4583, v: degreeVec(67.5, 45, 0), interp: 'catmullrom' },
        { t: 0.7917, v: degreeVec(90, -45, 0), interp: 'catmullrom' },
        { t: 0.9583, v: degreeVec(90, 0, 0), interp: 'catmullrom' },
        { t: 1.0417, v: degreeVec(90, 0, 0), interp: 'catmullrom' },
      ],
    },
    {
      part: 'right_leg',
      target: 'position',
      keys: [
        { t: 0, v: posVec(2.5, 0, 1), interp: 'catmullrom' },
        { t: 0.25, v: posVec(2, 0, 1), interp: 'catmullrom' },
        { t: 0.4583, v: posVec(-1, -2, -1), interp: 'catmullrom' },
        { t: 0.7917, v: posVec(-0.58, 0, -2.83), interp: 'catmullrom' },
        { t: 0.9583, v: posVec(2.5, 0, 1), interp: 'catmullrom' },
        { t: 1.0417, v: posVec(2.5, 0, 1), interp: 'catmullrom' },
      ],
    },
  ],
};

/** 青蛙走的动画（FrogAnimation.FROG_WALK，26.1.2）：数值照游戏的 posVec / degreeVec / scaleVec 写法录 */
const FROG_WALK: KeyframeAnimationDef = {
  length: 1.25,
  looping: true,
  channels: [
    {
      part: 'left_arm',
      target: 'rotation',
      keys: [
        { t: 0, v: degreeVec(0, -5, 0) },
        { t: 0.2917, v: degreeVec(7.5, -2.67, -7.5) },
        { t: 0.625, v: degreeVec(0, 0, 0) },
        { t: 0.7917, v: degreeVec(22.5, 0, 0) },
        { t: 1.125, v: degreeVec(-45, 0, 0) },
        { t: 1.25, v: degreeVec(0, -5, 0) },
      ],
    },
    {
      part: 'left_arm',
      target: 'position',
      keys: [
        { t: 0, v: posVec(0, 0.1, -2) },
        { t: 0.2917, v: posVec(-0.5, -0.25, -0.13) },
        { t: 0.625, v: posVec(-0.5, 0.1, 2) },
        { t: 0.9583, v: posVec(0.5, 1, -0.11) },
        { t: 1.25, v: posVec(0, 0.1, -2) },
      ],
    },
    {
      part: 'right_arm',
      target: 'rotation',
      keys: [
        { t: 0, v: degreeVec(0, 0, 0) },
        { t: 0.125, v: degreeVec(22.5, 0, 0) },
        { t: 0.4583, v: degreeVec(-45, 0, 0) },
        { t: 0.625, v: degreeVec(0, 5, 0) },
        { t: 0.9583, v: degreeVec(7.5, 2.33, 7.5) },
        { t: 1.25, v: degreeVec(0, 0, 0) },
      ],
    },
    {
      part: 'right_arm',
      target: 'position',
      keys: [
        { t: 0, v: posVec(0.5, 0.1, 2) },
        { t: 0.2917, v: posVec(-0.5, 1, 0.12) },
        { t: 0.625, v: posVec(0, 0.1, -2) },
        { t: 0.9583, v: posVec(0.5, -0.25, -0.13) },
        { t: 1.25, v: posVec(0.5, 0.1, 2) },
      ],
    },
    {
      part: 'left_leg',
      target: 'rotation',
      keys: [
        { t: 0, v: degreeVec(0, 0, 0) },
        { t: 0.1667, v: degreeVec(0, 0, 0) },
        { t: 0.2917, v: degreeVec(45, 0, 0) },
        { t: 0.625, v: degreeVec(-45, 0, 0) },
        { t: 0.7917, v: degreeVec(0, 0, 0) },
        { t: 1.25, v: degreeVec(0, 0, 0) },
      ],
    },
    {
      part: 'left_leg',
      target: 'position',
      keys: [
        { t: 0, v: posVec(0, 0.1, 1.2) },
        { t: 0.1667, v: posVec(0, 0.1, 2) },
        { t: 0.4583, v: posVec(0, 2, 1.06) },
        { t: 0.7917, v: posVec(0, 0.1, -1) },
        { t: 1.25, v: posVec(0, 0.1, 1.2) },
      ],
    },
    {
      part: 'right_leg',
      target: 'rotation',
      keys: [
        { t: 0, v: degreeVec(-33.75, 0, 0) },
        { t: 0.0417, v: degreeVec(-45, 0, 0) },
        { t: 0.1667, v: degreeVec(0, 0, 0) },
        { t: 0.7917, v: degreeVec(0, 0, 0) },
        { t: 0.9583, v: degreeVec(45, 0, 0) },
        { t: 1.25, v: degreeVec(-33.75, 0, 0) },
      ],
    },
    {
      part: 'right_leg',
      target: 'position',
      keys: [
        { t: 0, v: posVec(0, 1.14, 0.11) },
        { t: 0.1667, v: posVec(0, 0.1, -1) },
        { t: 0.7917, v: posVec(0, 0.1, 2) },
        { t: 1.125, v: posVec(0, 2, 0.95) },
        { t: 1.25, v: posVec(0, 1.14, 0.11) },
      ],
    },
    {
      part: 'body',
      target: 'rotation',
      keys: [
        { t: 0, v: degreeVec(0, 5, 0) },
        { t: 0.2917, v: degreeVec(-7.5, 0.33, 7.5) },
        { t: 0.625, v: degreeVec(0, -5, 0) },
        { t: 0.9583, v: degreeVec(-7.5, 0.33, -7.5) },
        { t: 1.25, v: degreeVec(0, 5, 0) },
      ],
    },
  ],
};

/** 青蛙在水里待着的动画（FrogAnimation.FROG_IDLE_WATER，26.1.2）：数值照游戏的 posVec / degreeVec / scaleVec 写法录 */
const FROG_IDLE_WATER: KeyframeAnimationDef = {
  length: 3,
  looping: true,
  channels: [
    {
      part: 'body',
      target: 'rotation',
      keys: [
        { t: 0, v: degreeVec(0, 0, 0), interp: 'catmullrom' },
        { t: 1.625, v: degreeVec(-10, 0, 0), interp: 'catmullrom' },
        { t: 3, v: degreeVec(0, 0, 0), interp: 'catmullrom' },
      ],
    },
    {
      part: 'left_arm',
      target: 'rotation',
      keys: [
        { t: 0, v: degreeVec(0, 0, -22.5), interp: 'catmullrom' },
        { t: 2.2083, v: degreeVec(0, 0, -45), interp: 'catmullrom' },
        { t: 3, v: degreeVec(0, 0, -22.5), interp: 'catmullrom' },
      ],
    },
    {
      part: 'left_arm',
      target: 'position',
      keys: [
        { t: 0, v: posVec(-1, 0, 0), interp: 'catmullrom' },
        { t: 2.2083, v: posVec(-1, -0.5, 0), interp: 'catmullrom' },
        { t: 3, v: posVec(-1, 0, 0), interp: 'catmullrom' },
      ],
    },
    {
      part: 'right_arm',
      target: 'rotation',
      keys: [
        { t: 0, v: degreeVec(0, 0, 22.5), interp: 'catmullrom' },
        { t: 2.2083, v: degreeVec(0, 0, 45), interp: 'catmullrom' },
        { t: 3, v: degreeVec(0, 0, 22.5), interp: 'catmullrom' },
      ],
    },
    {
      part: 'right_arm',
      target: 'position',
      keys: [
        { t: 0, v: posVec(1, 0, 0), interp: 'catmullrom' },
        { t: 2.2083, v: posVec(1, -0.5, 0), interp: 'catmullrom' },
        { t: 3, v: posVec(1, 0, 0), interp: 'catmullrom' },
      ],
    },
    {
      part: 'left_leg',
      target: 'rotation',
      keys: [
        { t: 0, v: degreeVec(22.5, -22.5, 0), interp: 'catmullrom' },
        { t: 1, v: degreeVec(22.5, -22.5, -45), interp: 'catmullrom' },
        { t: 3, v: degreeVec(22.5, -22.5, 0), interp: 'catmullrom' },
      ],
    },
    {
      part: 'left_leg',
      target: 'position',
      keys: [
        { t: 0, v: posVec(0, 0, 1), interp: 'catmullrom' },
        { t: 1, v: posVec(0, -1, 1), interp: 'catmullrom' },
        { t: 3, v: posVec(0, 0, 1), interp: 'catmullrom' },
      ],
    },
    {
      part: 'right_leg',
      target: 'rotation',
      keys: [
        { t: 0, v: degreeVec(22.5, 22.5, 0), interp: 'catmullrom' },
        { t: 1, v: degreeVec(22.5, 22.5, 45), interp: 'catmullrom' },
        { t: 3, v: degreeVec(22.5, 22.5, 0), interp: 'catmullrom' },
      ],
    },
    {
      part: 'right_leg',
      target: 'position',
      keys: [
        { t: 0, v: posVec(0, 0, 1), interp: 'catmullrom' },
        { t: 1, v: posVec(0, -1, 1), interp: 'catmullrom' },
        { t: 3, v: posVec(0, 0, 1), interp: 'catmullrom' },
      ],
    },
  ],
};

/** 青蛙（FrogModel.createBodyLayer）：48 × 48；部件挂在 root（y = 24）下，身子带头、眼睛、下巴、舌头、两只前爪，两条后腿挂在 root 上 */
function frogParts(): ModelPart[] {
  return [
    {
      name: 'root',
      pivot: [0, 24, 0],
      boxes: [],
      children: [
        {
          name: 'body',
          pivot: [0, -2, 4],
          boxes: [box([3, 1], [-3.5, -2, -8], [7, 3, 9]), box([23, 22], [-3.5, -1, -8], [7, 0, 9])],
          children: [
            {
              name: 'head',
              pivot: [0, -2, -1],
              boxes: [box([23, 13], [-3.5, -1, -7], [7, 0, 9]), box([0, 13], [-3.5, -2, -7], [7, 3, 9])],
              children: [
                {
                  name: 'eyes',
                  pivot: [-0.5, 0, 2],
                  boxes: [],
                  children: [
                    { name: 'right_eye', pivot: [-1.5, -3, -6.5], boxes: [box([0, 0], [-1.5, -1, -1.5], [3, 2, 3])] },
                    { name: 'left_eye', pivot: [2.5, -3, -6.5], boxes: [box([0, 5], [-1.5, -1, -1.5], [3, 2, 3])] },
                  ],
                },
              ],
            },
            { name: 'croaking_body', pivot: [0, -1, -5], boxes: [box([26, 5], [-3.5, -0.1, -2.9], [7, 2, 3], { grow: -0.1 })] },
            { name: 'tongue', pivot: [0, -1.01, 1], boxes: [box([17, 13], [-2, 0, -7.1], [4, 0, 7])] },
            {
              name: 'left_arm',
              pivot: [4, -1, -6.5],
              boxes: [box([0, 32], [-1, 0, -1], [2, 3, 3])],
              children: [{ name: 'left_hand', pivot: [0, 3, -1], boxes: [box([18, 40], [-4, 0.01, -4], [8, 0, 8])] }],
            },
            {
              name: 'right_arm',
              pivot: [-4, -1, -6.5],
              boxes: [box([0, 38], [-1, 0, -1], [2, 3, 3])],
              children: [{ name: 'right_hand', pivot: [0, 3, 0], boxes: [box([2, 40], [-4, 0.01, -5], [8, 0, 8])] }],
            },
          ],
        },
        {
          name: 'left_leg',
          pivot: [3.5, -3, 4],
          boxes: [box([14, 25], [-1, 0, -2], [3, 3, 4])],
          children: [{ name: 'left_foot', pivot: [2, 3, 0], boxes: [box([2, 32], [-4, 0.01, -4], [8, 0, 8])] }],
        },
        {
          name: 'right_leg',
          pivot: [-3.5, -3, 4],
          boxes: [box([0, 25], [-2, 0, -2], [3, 3, 4])],
          children: [{ name: 'right_foot', pivot: [-2, 3, 0], boxes: [box([18, 32], [-4, 0.01, -4], [8, 0, 8])] }],
        },
      ],
    },
  ];
}

/** KeyframeAnimation.applyWalk：时间 = ⌊walk·50·speedFactor⌋ 毫秒，幅度 = min(walkAmount·scaleFactor, 1) */
function applyWalkKeyframes(def: KeyframeAnimationDef, c: Readonly<Record<string, number>>, speedFactor: number, scaleFactor: number, p: Record<string, PartState>): void {
  applyKeyframes(def, Math.floor((c.walk ?? 0) * 50 * speedFactor) / 1000, p, Math.min((c.walkAmount ?? 0) * scaleFactor, 1));
}

/**
 * 青蛙的动作（FrogModel.setupAnim）：jump、croak、tongue、idleWater 是各自动画开始了多少 tick（0 是没在播），
 * 按顺序叠：跳、叫、伸舌头，再按 swimming 选游或走（applyWalk，游 1 倍速、走 1.5 倍速，幅度都乘 2.5），最后是水里待着；
 * 下巴（croaking_body）只在叫的时候显示
 */
function frogApply(c: Readonly<Record<string, number>>, p: Record<string, PartState>): void {
  const jump = c.jump ?? 0;
  const croak = c.croak ?? 0;
  const tongue = c.tongue ?? 0;
  const idle = c.idleWater ?? 0;
  if (jump > 0) applyKeyframes(FROG_JUMP, jump / 20, p);
  if (croak > 0) applyKeyframes(FROG_CROAK, croak / 20, p);
  if (tongue > 0) applyKeyframes(FROG_TONGUE, tongue / 20, p);
  if ((c.swimming ?? 0) >= 0.5) applyWalkKeyframes(FROG_SWIM, c, 1, 2.5, p);
  else applyWalkKeyframes(FROG_WALK, c, 1.5, 2.5, p);
  if (idle > 0) applyKeyframes(FROG_IDLE_WATER, idle / 20, p);
  p.croaking_body!.visible = croak > 0;
}

/** 鹦鹉（ParrotModel.createBodyLayer）：32 × 32；身子、尾巴、两只翅膀、头（带头冠、上下喙、羽毛）、两条腿都挂在根上 */
function parrotParts(): ModelPart[] {
  const leg = [box([14, 18], [-0.5, 0, -0.5], [1, 2, 1])];
  return [
    { name: 'body', pivot: [0, 16.5, -3], rotation: [0.4937, 0, 0], boxes: [box([2, 8], [-1.5, 0, -1.5], [3, 6, 3])] },
    { name: 'tail', pivot: [0, 21.07, 1.16], rotation: [1.015, 0, 0], boxes: [box([22, 1], [-1.5, -1, -1], [3, 4, 1])] },
    { name: 'left_wing', pivot: [1.5, 16.94, -2.76], rotation: [-0.6981, -PI, 0], boxes: [box([19, 8], [-0.5, 0, -1.5], [1, 5, 3])] },
    { name: 'right_wing', pivot: [-1.5, 16.94, -2.76], rotation: [-0.6981, -PI, 0], boxes: [box([19, 8], [-0.5, 0, -1.5], [1, 5, 3])] },
    {
      name: 'head',
      pivot: [0, 15.69, -2.76],
      boxes: [box([2, 2], [-1, -1.5, -1], [2, 3, 2])],
      children: [
        { name: 'head2', pivot: [0, -2, -1], boxes: [box([10, 0], [-1, -0.5, -2], [2, 1, 4])] },
        { name: 'beak1', pivot: [0, -0.5, -1.5], boxes: [box([11, 7], [-0.5, -1, -0.5], [1, 2, 1])] },
        { name: 'beak2', pivot: [0, -1.75, -2.45], boxes: [box([16, 7], [-0.5, 0, -0.5], [1, 2, 1])] },
        { name: 'feather', pivot: [0, -2.15, 0.15], rotation: [-0.2214, 0, 0], boxes: [box([2, 18], [0, -4, -2], [0, 5, 4])] },
      ],
    },
    { name: 'left_leg', pivot: [1, 22, -1.05], rotation: [-0.0299, 0, 0], boxes: leg },
    { name: 'right_leg', pivot: [-1, 22, -1.05], rotation: [-0.0299, 0, 0], boxes: leg },
  ];
}

/**
 * 鹦鹉的动作（ParrotModel.setupAnim、prepare）：pose 0 站着（走路摆腿，加上下面的扇翅膀）、1 飞（腿往后收 2π/9，扇翅膀）、
 * 2 坐着（整体往下 1.9、腿收起来、翅膀合上）、3 跳舞（听唱片：头、身子、翅膀、尾巴按 age 画圈，头左右歪）；
 * flap 是游戏的 flapAngle（(sin(flap) + 1)·flapSpeed）：身子跟着上下 flap·0.3，翅膀张开 0.0873 + flap
 */
function parrotApply(c: Readonly<Record<string, number>>, p: Record<string, PartState>): void {
  const pose = Math.round(c.pose ?? 0);
  const flap = c.flap ?? 0;
  const w = c.walk ?? 0;
  const a = c.walkAmount ?? 0;
  const hd = p.head!;
  const body = p.body!;
  const tail = p.tail!;
  const lw = p.left_wing!;
  const rw = p.right_wing!;
  const ll = p.left_leg!;
  const rl = p.right_leg!;
  if (pose === 1) {
    ll.rotation[0] += (PI * 2) / 9;
    rl.rotation[0] += (PI * 2) / 9;
  } else if (pose === 2) {
    for (const q of [hd, tail, body, lw, rw, ll, rl]) q.position[1] += 1.9;
    tail.rotation[0] += PI / 6;
    lw.rotation[2] = -0.0873;
    rw.rotation[2] = 0.0873;
    ll.rotation[0] += PI / 2;
    rl.rotation[0] += PI / 2;
  } else if (pose === 3) {
    ll.rotation[2] = -PI / 9;
    rl.rotation[2] = PI / 9;
  }
  head(c, p);
  if (pose === 0) {
    ll.rotation[0] += Math.cos(w * 0.6662) * 1.4 * a;
    rl.rotation[0] += Math.cos(w * 0.6662 + PI) * 1.4 * a;
  }
  if (pose === 0 || pose === 1) {
    const bob = flap * 0.3;
    for (const q of [hd, tail, body, lw, rw, ll, rl]) q.position[1] += bob;
    tail.rotation[0] += Math.cos(w * 0.6662) * 0.3 * a;
    lw.rotation[2] = -0.0873 - flap;
    rw.rotation[2] = 0.0873 + flap;
  } else if (pose === 3) {
    const age = c.age ?? 0;
    const x = Math.cos(age);
    const y = Math.sin(age);
    for (const q of [hd, body, lw, rw, tail]) {
      q.position[0] += x;
      q.position[1] += y;
    }
    hd.rotation[0] = 0;
    hd.rotation[1] = 0;
    hd.rotation[2] = Math.sin(age) * 0.4;
    lw.rotation[2] = -0.0873 - flap;
    rw.rotation[2] = 0.0873 + flap;
  }
}

/**
 * 猫科的动作（AdultFelineModel.setupAnim，成年 ageScale 1）：crouching（蹲着走，身子、头往下，尾巴放平）、sprinting（跑，腿换相位、尾巴平伸）；
 * 头跟着 headYaw / headPitch，走路四条腿对角同相，尾巴末节 1.7278761 + π/4·cos(walk)·walkAmount（跑时 π/10，蹲时 0.47123894）。
 * 猫才有的：sitting（坐，身子斜 π/4，腿收起来）、lieDown / lieDownTail（0–1，侧躺：头歪、腿摊开、尾巴收，整个侧倒见猫的 rootPose）、
 * relax（0–1，躺着时头往后仰到 −0.58177644）。游戏的 Mth.rotLerp 按度数绕圈插值，这些角都小于 π，等于直接插值
 */
function felineApply(c: Readonly<Record<string, number>>, p: Record<string, PartState>): void {
  const crouch = (c.crouching ?? 0) >= 0.5;
  const sprint = (c.sprinting ?? 0) >= 0.5;
  const w = c.walk ?? 0;
  const a = c.walkAmount ?? 0;
  const t1 = p.tail1!;
  const t2 = p.tail2!;
  if (crouch) {
    p.body!.position[1] += 1;
    p.head!.position[1] += 2;
    t1.position[1] += 1;
    t2.position[1] += -4;
    t2.position[2] += 2;
    t1.rotation[0] = PI / 2;
    t2.rotation[0] = PI / 2;
  } else if (sprint) {
    t2.position[1] = t1.position[1];
    t2.position[2] += 2;
    t1.rotation[0] = PI / 2;
    t2.rotation[0] = PI / 2;
  }
  head(c, p);
  const sit = (c.sitting ?? 0) >= 0.5;
  const q = w * 0.6662;
  if (sit) {
    const m = (n: string, y: number, z: number) => {
      p[n]!.position[1] += y;
      p[n]!.position[2] += z;
    };
    p.body!.rotation[0] = PI / 4;
    m('body', -4, 5);
    m('head', -3.3, 1);
    m('tail1', 8, -2);
    m('tail2', 2, -0.8);
    t1.rotation[0] = 1.7278761;
    t2.rotation[0] = 2.670354;
    for (const n of ['left_front_leg', 'right_front_leg']) {
      p[n]!.rotation[0] = -PI / 20;
      m(n, 2, -2);
    }
    for (const n of ['left_hind_leg', 'right_hind_leg']) {
      p[n]!.rotation[0] = -PI / 2;
      m(n, 3, -4);
    }
  } else if (sprint) {
    p.body!.rotation[0] = PI / 2;
    p.left_hind_leg!.rotation[0] = Math.cos(q) * a;
    p.right_hind_leg!.rotation[0] = Math.cos(q + 0.3) * a;
    p.left_front_leg!.rotation[0] = Math.cos(q + PI + 0.3) * a;
    p.right_front_leg!.rotation[0] = Math.cos(q + PI) * a;
    t2.rotation[0] = 1.7278761 + (PI / 10) * Math.cos(w) * a;
  } else {
    p.body!.rotation[0] = PI / 2;
    p.left_hind_leg!.rotation[0] = Math.cos(q) * a;
    p.right_hind_leg!.rotation[0] = Math.cos(q + PI) * a;
    p.left_front_leg!.rotation[0] = Math.cos(q + PI) * a;
    p.right_front_leg!.rotation[0] = Math.cos(q) * a;
    t2.rotation[0] = 1.7278761 + (crouch ? 0.47123894 : PI / 4) * Math.cos(w) * a;
  }
  const lie = clamp01(c.lieDown);
  if (lie > 0) {
    const lerp = lerp2;
    const tail = clamp01(c.lieDownTail);
    const hd = p.head!;
    hd.rotation[2] = lerp(hd.rotation[2], -1.2707963, lie);
    hd.rotation[1] = lerp(hd.rotation[1], 1.2707963, lie);
    p.left_front_leg!.rotation[0] = -1.2707963;
    p.right_front_leg!.rotation[0] = -0.47079635;
    p.right_front_leg!.rotation[2] = -0.2;
    p.right_front_leg!.position[0] += 1;
    p.left_hind_leg!.rotation[0] = -0.4;
    p.right_hind_leg!.rotation[0] = 0.5;
    p.right_hind_leg!.rotation[2] = -0.5;
    p.right_hind_leg!.position[0] += 0.8;
    p.right_hind_leg!.position[1] += 2;
    t1.rotation[0] = lerp(t1.rotation[0], 0.8, tail);
    t2.rotation[0] = lerp(t2.rotation[0], -0.4, tail);
  }
  const relax = clamp01(c.relax);
  if (relax > 0) p.head!.rotation[0] = lerp2(p.head!.rotation[0], -0.58177644, relax);
}

function lerp2(x: number, y: number, t: number): number {
  return x + (y - x) * t;
}

/** 雪傀儡（SnowGolemModel.createBodyLayer）：64 × 64，全部内缩 0.5；两条树枝手臂同一块，右手转半圈 */
function snowGolemParts(): ModelPart[] {
  const g = { grow: -0.5 };
  const arm = [box([32, 0], [-1, 0, -1], [12, 2, 2], g)];
  return [
    { name: 'head', pivot: [0, 4, 0], boxes: [box([0, 0], [-4, -8, -4], [8, 8, 8], g)] },
    { name: 'left_arm', pivot: [5, 6, 1], rotation: [0, 0, 1], boxes: arm },
    { name: 'right_arm', pivot: [-5, 6, -1], rotation: [0, PI, -1], boxes: arm },
    { name: 'upper_body', pivot: [0, 13, 0], boxes: [box([0, 16], [-5, -10, -5], [10, 10, 10], g)] },
    { name: 'lower_body', pivot: [0, 24, 0], boxes: [box([0, 36], [-6, -12, -6], [12, 12, 12], g)] },
  ];
}

/** 末影螨（EndermiteModel.createBodyLayer）：64 × 32，前后四节（4×3×2、6×4×5、3×3×1、1×2×1），底面贴地、前后挨着排 */
function endermiteParts(): ModelPart[] {
  const sizes: Vec3[] = [
    [4, 3, 2],
    [6, 4, 5],
    [3, 3, 1],
    [1, 2, 1],
  ];
  const uvs: [number, number][] = [
    [0, 0],
    [0, 5],
    [0, 14],
    [0, 18],
  ];
  let z = -3.5;
  return sizes.map((s, i) => {
    const part: ModelPart = { name: `segment${i}`, pivot: [0, 24 - s[1], z], boxes: [box(uvs[i]!, [s[0] * -0.5, 0, s[2] * -0.5], s)] };
    if (i < 3) z += (s[2] + sizes[i + 1]![2]) * 0.5;
    return part;
  });
}

/** 犰狳走的动画（ArmadilloAnimation.ARMADILLO_WALK，26.1.2）：数值照游戏的 posVec / degreeVec 写法录 */
const ARMADILLO_WALK: KeyframeAnimationDef = {
  length: 1.4583,
  looping: true,
  channels: [
    {
      part: 'body',
      target: 'rotation',
      keys: [
        { t: 0, v: degreeVec(0, 0, 0), interp: 'catmullrom' },
        { t: 0.25, v: degreeVec(0, 0, 4.6), interp: 'catmullrom' },
        { t: 0.2917, v: degreeVec(0, 0, 6.81), interp: 'catmullrom' },
        { t: 0.5, v: degreeVec(0, 0, 0), interp: 'catmullrom' },
        { t: 0.7083, v: degreeVec(0, 0, 0), interp: 'catmullrom' },
        { t: 0.9583, v: degreeVec(0, 0, -4.6), interp: 'catmullrom' },
        { t: 1, v: degreeVec(0, 0, -6.89), interp: 'catmullrom' },
        { t: 1.25, v: degreeVec(0, 0, 0), interp: 'catmullrom' },
        { t: 1.4583, v: degreeVec(0, 0, 0), interp: 'catmullrom' },
      ],
    },
    {
      part: 'body',
      target: 'position',
      keys: [
        { t: 0, v: posVec(0, 0, 0), interp: 'catmullrom' },
        { t: 0.25, v: posVec(0, -0.2, 0), interp: 'catmullrom' },
        { t: 0.5, v: posVec(0, 0, 0), interp: 'catmullrom' },
        { t: 0.7083, v: posVec(0, 0, 0), interp: 'catmullrom' },
        { t: 0.9583, v: posVec(0, -0.2, 0), interp: 'catmullrom' },
        { t: 1.25, v: posVec(0, 0, 0), interp: 'catmullrom' },
        { t: 1.4583, v: posVec(0, 0, 0), interp: 'catmullrom' },
      ],
    },
    {
      part: 'tail',
      target: 'rotation',
      keys: [
        { t: 0, v: degreeVec(0, 0, 0) },
        { t: 0.5, v: degreeVec(-9.17, 0, 0) },
        { t: 0.75, v: degreeVec(5, 0, 0) },
        { t: 1.2083, v: degreeVec(-8.24, 0, 0) },
        { t: 1.4583, v: degreeVec(0, 0, 0) },
      ],
    },
    {
      part: 'right_hind_leg',
      target: 'rotation',
      keys: [
        { t: 0, v: degreeVec(-50, 0, 0) },
        { t: 0.25, v: degreeVec(0, 0, 0) },
        { t: 0.5, v: degreeVec(0, 0, 0) },
        { t: 0.75, v: degreeVec(50, 0, 0) },
        { t: 1, v: degreeVec(50, 0, 0) },
        { t: 1.2917, v: degreeVec(-20, 0, 0) },
        { t: 1.4583, v: degreeVec(-50, 0, 0) },
      ],
    },
    {
      part: 'right_hind_leg',
      target: 'position',
      keys: [
        { t: 0, v: posVec(0, 0, 0) },
        { t: 0.25, v: posVec(0, 0, -0.5) },
        { t: 0.5, v: posVec(0, 0, 0) },
        { t: 1, v: posVec(0, 0, -0.5) },
        { t: 1.2917, v: posVec(0, 1, -0.18) },
        { t: 1.4583, v: posVec(0, 0, 0) },
      ],
    },
    {
      part: 'left_hind_leg',
      target: 'rotation',
      keys: [
        { t: 0, v: degreeVec(50, 0, 0) },
        { t: 0.25, v: degreeVec(50, 0, 0) },
        { t: 0.5417, v: degreeVec(-20, 0, 0) },
        { t: 0.7083, v: degreeVec(-50, 0, 0) },
        { t: 0.9583, v: degreeVec(0, 0, 0) },
        { t: 1.2083, v: degreeVec(0, 0, 0) },
        { t: 1.4583, v: degreeVec(50, 0, 0) },
      ],
    },
    {
      part: 'left_hind_leg',
      target: 'position',
      keys: [
        { t: 0, v: posVec(0, 0, -0.25) },
        { t: 0.25, v: posVec(0, 0, -0.5) },
        { t: 0.5417, v: posVec(0, 1, -0.18) },
        { t: 0.7083, v: posVec(0, 0, 0) },
        { t: 0.9583, v: posVec(0, 0, -0.5) },
        { t: 1.2083, v: posVec(0, 0, 0) },
        { t: 1.4583, v: posVec(0, 0, -0.25) },
      ],
    },
    {
      part: 'right_front_leg',
      target: 'rotation',
      keys: [
        { t: 0, v: degreeVec(50, 0, 0) },
        { t: 0.2917, v: degreeVec(50, 0, 0) },
        { t: 0.5417, v: degreeVec(-20, 0, 0) },
        { t: 0.7083, v: degreeVec(-50, 0, 0) },
        { t: 0.9583, v: degreeVec(0, 0, 0) },
        { t: 1.2083, v: degreeVec(0, 0, 0) },
        { t: 1.4583, v: degreeVec(50, 0, 0) },
      ],
    },
    {
      part: 'right_front_leg',
      target: 'position',
      keys: [
        { t: 0, v: posVec(0, 0, -0.25) },
        { t: 0.25, v: posVec(0, 0, -0.5) },
        { t: 0.5417, v: posVec(0, 1, -0.18) },
        { t: 0.7083, v: posVec(0, 0, 0) },
        { t: 0.9583, v: posVec(0, 0, -0.5) },
        { t: 1.2083, v: posVec(0, 0, 0) },
        { t: 1.4583, v: posVec(0, 0, -0.25) },
      ],
    },
    {
      part: 'left_front_leg',
      target: 'rotation',
      keys: [
        { t: 0, v: degreeVec(-50, 0, 0) },
        { t: 0.25, v: degreeVec(0, 0, 0) },
        { t: 0.5, v: degreeVec(0, 0, 0) },
        { t: 0.75, v: degreeVec(50, 0, 0) },
        { t: 1, v: degreeVec(50, 0, 0) },
        { t: 1.2917, v: degreeVec(-20, 0, 0) },
        { t: 1.4583, v: degreeVec(-50, 0, 0) },
      ],
    },
    {
      part: 'left_front_leg',
      target: 'position',
      keys: [
        { t: 0, v: posVec(0, 0, 0) },
        { t: 0.25, v: posVec(0, 0, -0.5) },
        { t: 0.5, v: posVec(0, 0, 0) },
        { t: 1, v: posVec(0, 0, -0.5) },
        { t: 1.2917, v: posVec(0, 1, -0.18) },
        { t: 1.4583, v: posVec(0, 0, 0) },
      ],
    },
    {
      part: 'head',
      target: 'rotation',
      keys: [
        { t: 0, v: degreeVec(0, 0, 0) },
        { t: 0.25, v: degreeVec(0, 0, -2.5) },
        { t: 0.5, v: degreeVec(0, 0, 0) },
        { t: 0.7083, v: degreeVec(0, 0, 0) },
        { t: 1, v: degreeVec(0, 0, 2.5) },
        { t: 1.25, v: degreeVec(0, 0, 0) },
        { t: 1.4583, v: degreeVec(0, 0, 0) },
      ],
    },
  ],
};

/** 犰狳缩成球的动画（ArmadilloAnimation.ARMADILLO_ROLL_UP，26.1.2）：数值照游戏的 posVec / degreeVec 写法录 */
const ARMADILLO_ROLL_UP: KeyframeAnimationDef = {
  length: 0.5,
  looping: false,
  channels: [
    {
      part: 'body',
      target: 'rotation',
      keys: [
        { t: 0, v: degreeVec(0, 0, 0) },
        { t: 0.1667, v: degreeVec(0, 0, 0) },
      ],
    },
    {
      part: 'body',
      target: 'position',
      keys: [
        { t: 0, v: posVec(0, 0, 0) },
        { t: 0.1667, v: posVec(0, 5, 0) },
        { t: 0.2083, v: posVec(0, 6, -1) },
        { t: 0.25, v: posVec(0, 6, -1) },
        { t: 0.375, v: posVec(0, -1, -1) },
      ],
    },
    {
      part: 'tail',
      target: 'rotation',
      keys: [
        { t: 0, v: degreeVec(0, 0, 0) },
        { t: 0.1667, v: degreeVec(0, 0, 0) },
      ],
    },
    {
      part: 'tail',
      target: 'position',
      keys: [
        { t: 0, v: posVec(0, 0, 0) },
        { t: 0.1667, v: posVec(0, 0, 0) },
        { t: 0.2083, v: posVec(0, 0, -2) },
        { t: 0.25, v: posVec(0, 0, -2) },
      ],
    },
    {
      part: 'head',
      target: 'rotation',
      keys: [
        { t: 0, v: degreeVec(0, 0, 0) },
        { t: 0.1667, v: degreeVec(17.5, 0, 0) },
        { t: 0.25, v: degreeVec(-72.5, 0, 0) },
      ],
    },
    {
      part: 'head',
      target: 'position',
      keys: [
        { t: 0, v: posVec(0, 0, 0) },
        { t: 0.1667, v: posVec(0, -1, 0) },
        { t: 0.2083, v: posVec(0, 2, 1) },
        { t: 0.25, v: posVec(0, 2, 1) },
        { t: 0.2917, v: posVec(0, 2, 6) },
        { t: 0.375, v: posVec(0, 2, 7) },
      ],
    },
    {
      part: 'right_hind_leg',
      target: 'rotation',
      keys: [
        { t: 0, v: degreeVec(0, 0, 0) },
        { t: 0.1667, v: degreeVec(-35, 0, 0) },
      ],
    },
    {
      part: 'right_hind_leg',
      target: 'position',
      keys: [
        { t: 0, v: posVec(0, 0, 0) },
        { t: 0.1667, v: posVec(0, 5, -2) },
        { t: 0.1875, v: posVec(0, 8, -3) },
        { t: 0.2083, v: posVec(0, 8, -2) },
        { t: 0.25, v: posVec(0, 8, -2) },
        { t: 0.375, v: posVec(1, 3, -6) },
      ],
    },
    {
      part: 'left_hind_leg',
      target: 'rotation',
      keys: [
        { t: 0, v: degreeVec(0, 0, 0) },
        { t: 0.1667, v: degreeVec(-45, 0, 0) },
      ],
    },
    {
      part: 'left_hind_leg',
      target: 'position',
      keys: [
        { t: 0, v: posVec(0, 0, 0) },
        { t: 0.1667, v: posVec(0, 5, -2) },
        { t: 0.1875, v: posVec(0, 8, -3) },
        { t: 0.2083, v: posVec(0, 8, -2) },
        { t: 0.25, v: posVec(0, 8, -2) },
        { t: 0.375, v: posVec(-1, 3, -6) },
      ],
    },
    {
      part: 'right_front_leg',
      target: 'rotation',
      keys: [
        { t: 0, v: degreeVec(0, 0, 0) },
        { t: 0.1667, v: degreeVec(-27.5, 0, 0) },
        { t: 0.2083, v: degreeVec(-32.5, 0, 0) },
        { t: 0.25, v: degreeVec(-85, 0, 0) },
      ],
    },
    {
      part: 'right_front_leg',
      target: 'position',
      keys: [
        { t: 0, v: posVec(0, 0, 0) },
        { t: 0.1667, v: posVec(0, 5, 0) },
        { t: 0.1875, v: posVec(-0.5, 11.5, 0.5) },
        { t: 0.2083, v: posVec(-1, 9, -1) },
        { t: 0.25, v: posVec(-1, 9, -1) },
        { t: 0.375, v: posVec(-1, 2, 3) },
      ],
    },
    {
      part: 'left_front_leg',
      target: 'rotation',
      keys: [
        { t: 0, v: degreeVec(0, 0, 0) },
        { t: 0.1667, v: degreeVec(-12.5, 0, 0) },
        { t: 0.2083, v: degreeVec(-35, 0, 0) },
        { t: 0.25, v: degreeVec(-85, 0, 0) },
      ],
    },
    {
      part: 'left_front_leg',
      target: 'position',
      keys: [
        { t: 0, v: posVec(0, 0, 0) },
        { t: 0.1667, v: posVec(0, 5, 0) },
        { t: 0.1875, v: posVec(0.5, 11.5, 0.5) },
        { t: 0.2083, v: posVec(1, 9, -1) },
        { t: 0.25, v: posVec(1, 9, -1) },
        { t: 0.375, v: posVec(1, 2, 3) },
      ],
    },
    {
      part: 'cube',
      target: 'rotation',
      keys: [
        { t: 0, v: degreeVec(0, 0, 0) },
        { t: 0.1667, v: degreeVec(0, 0, 0) },
        { t: 0.4167, v: degreeVec(-2.5, 0, 0) },
        { t: 0.4583, v: degreeVec(5, 0, 0) },
        { t: 0.5, v: degreeVec(0, 0, 0) },
      ],
    },
    {
      part: 'cube',
      target: 'position',
      keys: [
        { t: 0, v: posVec(0, 3, 0) },
        { t: 0.1667, v: posVec(0, 8, 0) },
        { t: 0.2083, v: posVec(0, 7, 0) },
        { t: 0.25, v: posVec(0, 7, 0) },
        { t: 0.375, v: posVec(0, 0, 0) },
        { t: 0.4167, v: posVec(0, 1, 0) },
        { t: 0.4583, v: posVec(0, 0.6, 0) },
        { t: 0.5, v: posVec(0, 0, 0) },
      ],
    },
  ],
};

/** 犰狳从球里出来的动画（ArmadilloAnimation.ARMADILLO_ROLL_OUT，26.1.2）：数值照游戏的 posVec / degreeVec 写法录 */
const ARMADILLO_ROLL_OUT: KeyframeAnimationDef = {
  length: 1.5,
  looping: false,
  channels: [
    {
      part: 'head',
      target: 'rotation',
      keys: [
        { t: 0.1, v: degreeVec(-50, 0, 0) },
        { t: 0.15, v: degreeVec(0, 0, 0) },
        { t: 0.25, v: degreeVec(0, 0, 0) },
        { t: 0.4, v: degreeVec(0, 0, 0) },
        { t: 0.65, v: degreeVec(0, 0, 0) },
        { t: 0.7, v: degreeVec(0, 0, 0) },
        { t: 0.85, v: degreeVec(-2.5, 0, 0) },
        { t: 0.9, v: degreeVec(0, 0, 0) },
        { t: 0.95, v: degreeVec(-7.5, 0, 0) },
        { t: 1.05, v: degreeVec(0, 0, 0) },
        { t: 1.1, v: degreeVec(7.5, 0, 0) },
      ],
    },
    {
      part: 'head',
      target: 'position',
      keys: [
        { t: 0, v: posVec(0, 1, 5) },
        { t: 0.05, v: posVec(0, 1, 0.2) },
        { t: 0.1, v: posVec(0, 1, 0.2) },
        { t: 0.15, v: posVec(0, 2.1, 1.2) },
        { t: 0.25, v: posVec(0, 1.03, 0.13) },
        { t: 0.4, v: posVec(0, 1.03, 0.13) },
        { t: 0.65, v: posVec(0, 1.03, 0.13) },
        { t: 0.7, v: posVec(0, 1.1, 0.2) },
        { t: 0.75, v: posVec(0, 4.1, 2.2) },
        { t: 0.85, v: posVec(0, 5.1, 3.2) },
        { t: 0.9, v: posVec(0, 0.1, 0.2) },
        { t: 0.95, v: posVec(0, 0.9, -0.8) },
        { t: 1.05, v: posVec(0, 0.9, 0) },
        { t: 1.1, v: posVec(0, 2.6, 0.2) },
        { t: 1.15, v: posVec(0, 2.4, 0.2) },
        { t: 1.2, v: posVec(0, 0, 0.2) },
        { t: 1.25, v: posVec(0, 0, 0.2) },
        { t: 1.3, v: posVec(0, 0, 0.2) },
      ],
    },
    {
      part: 'right_hind_leg',
      target: 'rotation',
      keys: [
        { t: 1.1, v: degreeVec(0, 0, 0) },
        { t: 1.3, v: degreeVec(0, 0, 30) },
        { t: 1.4, v: degreeVec(0, 0, 0) },
        { t: 1.45, v: degreeVec(0, 0, 0) },
        { t: 1.5, v: degreeVec(0, 0, 0) },
      ],
    },
    {
      part: 'right_hind_leg',
      target: 'position',
      keys: [
        { t: 1.1, v: posVec(0, 3, -2) },
        { t: 1.2, v: posVec(0, 8, -2) },
        { t: 1.3, v: posVec(-1, 3, 0) },
        { t: 1.4, v: posVec(0, 0, 0) },
        { t: 1.45, v: posVec(0, 0, 0) },
        { t: 1.5, v: posVec(0, 0, 0) },
      ],
    },
    {
      part: 'left_hind_leg',
      target: 'rotation',
      keys: [
        { t: 1.1, v: degreeVec(0, 0, 0) },
        { t: 1.3, v: degreeVec(0, 0, -30) },
        { t: 1.4, v: degreeVec(0, 0, 0) },
        { t: 1.45, v: degreeVec(0, 0, 0) },
        { t: 1.5, v: degreeVec(0, 0, 0) },
      ],
    },
    {
      part: 'left_hind_leg',
      target: 'position',
      keys: [
        { t: 1.1, v: posVec(0, 3, -2) },
        { t: 1.2, v: posVec(0, 8, -2) },
        { t: 1.3, v: posVec(1, 3, 0) },
        { t: 1.35, v: posVec(1, 3, 0) },
        { t: 1.4, v: posVec(0, 0, 0) },
        { t: 1.45, v: posVec(0, 0, 0) },
        { t: 1.5, v: posVec(0, 0, 0) },
      ],
    },
    {
      part: 'right_front_leg',
      target: 'rotation',
      keys: [
        { t: 0, v: degreeVec(-90, 0, 0), interp: 'catmullrom' },
        { t: 0.05, v: degreeVec(-90, 0, 0), interp: 'catmullrom' },
        { t: 0.25, v: degreeVec(-45, 0, 0) },
        { t: 0.55, v: degreeVec(-45, 0, 0) },
        { t: 0.6, v: degreeVec(-92.5, 0, 0), interp: 'catmullrom' },
        { t: 1.1, v: degreeVec(-90, 0, 0), interp: 'catmullrom' },
        { t: 1.3, v: degreeVec(0, 0, 30), interp: 'catmullrom' },
        { t: 1.4, v: degreeVec(0, 0, 0), interp: 'catmullrom' },
        { t: 1.45, v: degreeVec(0, 0, 0) },
        { t: 1.5, v: degreeVec(0, 0, 0), interp: 'catmullrom' },
      ],
    },
    {
      part: 'right_front_leg',
      target: 'position',
      keys: [
        { t: 0, v: posVec(-1, 2, 2) },
        { t: 0.05, v: posVec(-1, 2, 2), interp: 'catmullrom' },
        { t: 0.25, v: posVec(-1, 2, -1) },
        { t: 0.55, v: posVec(-1, 2, -1) },
        { t: 0.7, v: posVec(-1, 2, 2.63), interp: 'catmullrom' },
        { t: 1.1, v: posVec(-1, 2, 2) },
        { t: 1.2, v: posVec(-1, 7, 2) },
        { t: 1.3, v: posVec(-1, 3, 0) },
        { t: 1.4, v: posVec(0, 0, 0) },
        { t: 1.45, v: posVec(0, 0, 0) },
        { t: 1.5, v: posVec(0, 0, 0) },
      ],
    },
    {
      part: 'left_front_leg',
      target: 'rotation',
      keys: [
        { t: 0, v: degreeVec(-90, 0, 0), interp: 'catmullrom' },
        { t: 0.05, v: degreeVec(-90, 0, 0), interp: 'catmullrom' },
        { t: 0.25, v: degreeVec(-45, 0, 0) },
        { t: 0.55, v: degreeVec(-45, 0, 0) },
        { t: 0.6, v: degreeVec(-87.5, 0, 0), interp: 'catmullrom' },
        { t: 1.1, v: degreeVec(-90, 0, 0), interp: 'catmullrom' },
        { t: 1.3, v: degreeVec(0, 0, -30), interp: 'catmullrom' },
        { t: 1.4, v: degreeVec(0, 0, 0), interp: 'catmullrom' },
        { t: 1.45, v: degreeVec(0, 0, 0) },
        { t: 1.5, v: degreeVec(0, 0, 0), interp: 'catmullrom' },
      ],
    },
    {
      part: 'left_front_leg',
      target: 'position',
      keys: [
        { t: 0, v: posVec(1, 2, 2), interp: 'catmullrom' },
        { t: 0.05, v: posVec(1, 2, 2), interp: 'catmullrom' },
        { t: 0.15, v: posVec(1, 2, 0), interp: 'catmullrom' },
        { t: 0.25, v: posVec(1, 2, -1) },
        { t: 0.55, v: posVec(1, 2, -1) },
        { t: 0.7, v: posVec(1, 2, 1.88), interp: 'catmullrom' },
        { t: 0.75, v: posVec(1, 2, 2.67), interp: 'catmullrom' },
        { t: 1.1, v: posVec(1, 2, 2), interp: 'catmullrom' },
        { t: 1.2, v: posVec(1, 8, 2), interp: 'catmullrom' },
        { t: 1.25, v: posVec(1.06, 5.06, 1), interp: 'catmullrom' },
        { t: 1.3, v: posVec(1, 3, 0), interp: 'catmullrom' },
        { t: 1.4, v: posVec(0, 0, 0), interp: 'catmullrom' },
        { t: 1.45, v: posVec(0, 0, 0) },
        { t: 1.5, v: posVec(0, 0, 0), interp: 'catmullrom' },
      ],
    },
    {
      part: 'cube',
      target: 'rotation',
      keys: [
        { t: 0, v: degreeVec(0, 0, 0) },
        { t: 0.05, v: degreeVec(15, 0, 0) },
        { t: 0.15, v: degreeVec(-7.5, 0, 0) },
        { t: 0.25, v: degreeVec(0, 0, 0) },
        { t: 0.7, v: degreeVec(0, 0, 0) },
        { t: 0.75, v: degreeVec(-17.5, 0, 0) },
        { t: 0.85, v: degreeVec(-25, 0, 0) },
        { t: 0.9, v: degreeVec(0, 0, 0) },
        { t: 0.95, v: degreeVec(12.5, 0, 0) },
        { t: 1.05, v: degreeVec(0, 0, 0) },
        { t: 1.1, v: degreeVec(0, 0, 0) },
      ],
    },
    {
      part: 'cube',
      target: 'position',
      keys: [
        { t: 0, v: posVec(0, 0, 0) },
        { t: 0.05, v: posVec(0, 1.6, 0) },
        { t: 0.15, v: posVec(0, 0.5, 0) },
        { t: 0.25, v: posVec(0, 0, 0) },
        { t: 0.7, v: posVec(0, 0, 0) },
        { t: 0.75, v: posVec(0, 1.2, 0) },
        { t: 0.85, v: posVec(0, 1.7, 0) },
        { t: 0.9, v: posVec(0, 0, 0) },
        { t: 0.95, v: posVec(0, 1.3, 0) },
        { t: 1.05, v: posVec(0, 0, 0) },
        { t: 1.2, v: posVec(0, 5, 0) },
        { t: 1.25, v: posVec(0, 8, 0) },
        { t: 1.5, v: posVec(0, 1, 0) },
      ],
    },
    {
      part: 'body',
      target: 'position',
      keys: [
        { t: 1.1, v: posVec(0, 0, 0) },
        { t: 1.2, v: posVec(0, 4, 0) },
        { t: 1.25, v: posVec(0, 5, 0) },
        { t: 1.3, v: posVec(0, 4, 0) },
        { t: 1.4, v: posVec(0, -1, 0) },
        { t: 1.5, v: posVec(0, 0, 0) },
      ],
    },
  ],
};

/** 犰狳从壳里探头的动画（ArmadilloAnimation.ARMADILLO_PEEK，26.1.2）：数值照游戏的 posVec / degreeVec 写法录 */
const ARMADILLO_PEEK: KeyframeAnimationDef = {
  length: 2.5,
  looping: false,
  channels: [
    {
      part: 'head',
      target: 'rotation',
      keys: [
        { t: 0, v: degreeVec(-70, 0, 0) },
        { t: 0.15, v: degreeVec(-65, 0, 0) },
        { t: 0.4, v: degreeVec(-50, 0, 0) },
        { t: 0.5, v: degreeVec(0, 0, 0) },
        { t: 0.7, v: degreeVec(0, 0, 0) },
        { t: 0.9, v: degreeVec(-7.5, 0, 45), interp: 'catmullrom' },
        { t: 1.15, v: degreeVec(-7.5, 0, 45) },
        { t: 1.3, v: degreeVec(-0.8639, -1.4959, -39.1287), interp: 'catmullrom' },
        { t: 1.6, v: degreeVec(-0.8639, -1.4959, -39.1287) },
        { t: 1.75, v: degreeVec(0, 0, 0) },
        { t: 1.8, v: degreeVec(-25, 0, 0) },
        { t: 1.85, v: degreeVec(-70, 0, 0) },
      ],
    },
    {
      part: 'head',
      target: 'position',
      keys: [
        { t: 0, v: posVec(0, 1, 7) },
        { t: 0.05, v: posVec(0, 1, 4) },
        { t: 0.15, v: posVec(0, 1, 4) },
        { t: 0.25, v: posVec(0, 1, 5) },
        { t: 0.35, v: posVec(0, 1, 0.2) },
        { t: 0.4, v: posVec(0, 1, 0.2) },
        { t: 0.5, v: posVec(0, 2.1, 1.2) },
        { t: 0.6, v: posVec(0, 1.1, 0.2) },
        { t: 0.7, v: posVec(0, 1.1, 0.2) },
        { t: 1.75, v: posVec(0, 1.1, 0.2) },
        { t: 1.8, v: posVec(0, 0.1, 0.2) },
        { t: 1.95, v: posVec(0, 0.1, 5.2) },
        { t: 2, v: posVec(0, 0.1, 7.2) },
        { t: 2.15, v: posVec(0, 0.1, 8.2) },
        { t: 2.3, v: posVec(0, 0.1, 5.2) },
      ],
    },
    {
      part: 'right_hind_leg',
      target: 'position',
      keys: [
        { t: 0, v: posVec(0, 3, -2) },
      ],
    },
    {
      part: 'left_hind_leg',
      target: 'position',
      keys: [
        { t: 0, v: posVec(0, 3, -2) },
      ],
    },
    {
      part: 'right_front_leg',
      target: 'rotation',
      keys: [
        { t: 0, v: degreeVec(-90, 0, 0) },
        { t: 0.5833, v: degreeVec(-90, 0, 0), interp: 'catmullrom' },
        { t: 0.8333, v: degreeVec(-45, 0, 0), interp: 'catmullrom' },
        { t: 1, v: degreeVec(-45, 0, 0), interp: 'catmullrom' },
        { t: 1.75, v: degreeVec(-45, 0, 0), interp: 'catmullrom' },
        { t: 1.8, v: degreeVec(-90, 0, 0), interp: 'catmullrom' },
        { t: 1.95, v: degreeVec(-90, 0, 0), interp: 'catmullrom' },
      ],
    },
    {
      part: 'right_front_leg',
      target: 'position',
      keys: [
        { t: 0, v: posVec(-1, 2, 2) },
        { t: 0.5833, v: posVec(-1, 2, 2), interp: 'catmullrom' },
        { t: 0.6667, v: posVec(-1, 2, -2), interp: 'catmullrom' },
        { t: 0.8333, v: posVec(-1, 2, -1), interp: 'catmullrom' },
        { t: 1, v: posVec(-1, 2, -1), interp: 'catmullrom' },
        { t: 1.75, v: posVec(-1, 2, -1), interp: 'catmullrom' },
        { t: 1.95, v: posVec(-1, 2, -1), interp: 'catmullrom' },
        { t: 2, v: posVec(-1, 2, 3), interp: 'catmullrom' },
        { t: 2.15, v: posVec(-1, 3, 4), interp: 'catmullrom' },
      ],
    },
    {
      part: 'left_front_leg',
      target: 'rotation',
      keys: [
        { t: 0, v: degreeVec(-90, 0, 0) },
        { t: 0.6667, v: degreeVec(-90, 0, 0), interp: 'catmullrom' },
        { t: 0.8333, v: degreeVec(-45, 0, 0), interp: 'catmullrom' },
        { t: 1, v: degreeVec(-45, 0, 0), interp: 'catmullrom' },
        { t: 1.75, v: degreeVec(-45, 0, 0), interp: 'catmullrom' },
        { t: 1.8, v: degreeVec(-90, 0, 0), interp: 'catmullrom' },
        { t: 1.95, v: degreeVec(-90, 0, 0), interp: 'catmullrom' },
      ],
    },
    {
      part: 'left_front_leg',
      target: 'position',
      keys: [
        { t: 0, v: posVec(1, 2, 2) },
        { t: 0.6667, v: posVec(1, 2, 2), interp: 'catmullrom' },
        { t: 0.75, v: posVec(1, 2, -2), interp: 'catmullrom' },
        { t: 0.8333, v: posVec(1, 2, -1), interp: 'catmullrom' },
        { t: 1, v: posVec(1, 2, -1), interp: 'catmullrom' },
        { t: 1.75, v: posVec(1, 2, -1), interp: 'catmullrom' },
        { t: 1.95, v: posVec(1, 2, -1), interp: 'catmullrom' },
        { t: 2, v: posVec(1, 2, 3), interp: 'catmullrom' },
        { t: 2.15, v: posVec(1, 3, 4), interp: 'catmullrom' },
      ],
    },
    {
      part: 'cube',
      target: 'rotation',
      keys: [
        { t: 0, v: degreeVec(0, 0, 0) },
        { t: 0.25, v: degreeVec(0, 0, 0) },
        { t: 0.35, v: degreeVec(15, 0, 0) },
        { t: 0.5, v: degreeVec(-7.5, 0, 0) },
        { t: 0.6, v: degreeVec(0, 0, 0) },
        { t: 2, v: degreeVec(0, 0, 0) },
        { t: 2.05, v: degreeVec(-17.5, 0, 0) },
        { t: 2.15, v: degreeVec(-25, 0, 0) },
        { t: 2.25, v: degreeVec(0, 0, 0) },
        { t: 2.3, v: degreeVec(12.5, 0, 0) },
        { t: 2.5, v: degreeVec(0, 0, 0) },
      ],
    },
    {
      part: 'cube',
      target: 'position',
      keys: [
        { t: 0.25, v: posVec(0, 0, 0) },
        { t: 0.35, v: posVec(0, 1.6, 0) },
        { t: 0.5, v: posVec(0, 0.5, 0) },
        { t: 0.6, v: posVec(0, 0, 0) },
        { t: 2, v: posVec(0, 0, 0) },
        { t: 2.05, v: posVec(0, 1.2, 0) },
        { t: 2.15, v: posVec(0, 1.7, 0) },
        { t: 2.25, v: posVec(0, 0, 0) },
        { t: 2.3, v: posVec(0, 1.3, 0) },
        { t: 2.5, v: posVec(0, 0, 0) },
      ],
    },
  ],
};

/** 犰狳（AdultArmadilloModel.createBodyLayer）：64 × 64；身子两层（外扩 0.3 的甲和身子），头、耳朵、尾巴挂在身子上，缩成球时换成 10 × 10 × 10 的 cube */
function armadilloParts(): ModelPart[] {
  return [
    {
      name: 'body',
      pivot: [0, 21, 4],
      boxes: [box([0, 20], [-4, -7, -10], [8, 8, 12], { grow: 0.3 }), box([0, 40], [-4, -7, -10], [8, 8, 12])],
      children: [
        { name: 'tail', pivot: [0, -3, 1], rotation: [0.5061, 0, 0], boxes: [box([44, 53], [-0.5, -0.0865, 0.0933], [1, 6, 1])] },
        {
          name: 'head',
          pivot: [0, -2, -11],
          boxes: [],
          children: [
            { name: 'head_cube', pivot: [0, 0, 0], rotation: [-0.3927, 0, 0], boxes: [box([43, 15], [-1.5, -1, -1], [3, 5, 2])] },
            {
              name: 'right_ear',
              pivot: [-1, -1, 0],
              boxes: [],
              children: [{ name: 'right_ear_cube', pivot: [-0.5, 0, -0.6], rotation: [0.1886, -0.3864, -0.0718], boxes: [box([43, 10], [-2, -3, 0], [2, 5, 0])] }],
            },
            {
              name: 'left_ear',
              pivot: [1, -2, 0],
              boxes: [],
              children: [{ name: 'left_ear_cube', pivot: [0.5, 1, -0.6], rotation: [0.1886, 0.3864, 0.0718], boxes: [box([47, 10], [0, -3, 0], [2, 5, 0])] }],
            },
          ],
        },
      ],
    },
    { name: 'right_hind_leg', pivot: [-2, 21, 4], boxes: [box([51, 31], [-1, 0, -1], [2, 3, 2])] },
    { name: 'left_hind_leg', pivot: [2, 21, 4], boxes: [box([42, 31], [-1, 0, -1], [2, 3, 2])] },
    { name: 'right_front_leg', pivot: [-2, 21, -4], boxes: [box([51, 43], [-1, 0, -1], [2, 3, 2])] },
    { name: 'left_front_leg', pivot: [2, 21, -4], boxes: [box([42, 43], [-1, 0, -1], [2, 3, 2])] },
    { name: 'cube', pivot: [0, 24, 0], boxes: [box([0, 0], [-5, -10, -6], [10, 10, 10])] },
  ];
}

/**
 * 犰狳的动作（ArmadilloModel.setupAnim）：hiding（缩在壳里）时身子不画（头照画）、后腿和尾巴藏起来、显示 cube；
 * 不缩时头跟着 headPitch（−22.5…25°）、headYaw（±32.5°），走路是关键帧（applyWalk 16.5 倍速、幅度乘 2.5）；
 * rollUp、rollOut、peek 是各自动画开始了多少 tick（0 是没在播）
 */
function armadilloApply(c: Readonly<Record<string, number>>, p: Record<string, PartState>): void {
  const hiding = (c.hiding ?? 0) >= 0.5;
  p.body!.skipDraw = hiding;
  p.left_hind_leg!.visible = !hiding;
  p.right_hind_leg!.visible = !hiding;
  p.tail!.visible = !hiding;
  p.cube!.visible = hiding;
  if (!hiding) {
    p.head!.rotation[0] = Math.min(25, Math.max(-22.5, c.headPitch ?? 0)) * deg;
    p.head!.rotation[1] = Math.min(32.5, Math.max(-32.5, c.headYaw ?? 0)) * deg;
    applyWalkKeyframes(ARMADILLO_WALK, c, 16.5, 2.5, p);
  }
  const out = c.rollOut ?? 0;
  const up = c.rollUp ?? 0;
  const peek = c.peek ?? 0;
  if (out > 0) applyKeyframes(ARMADILLO_ROLL_OUT, out / 20, p);
  if (up > 0) applyKeyframes(ARMADILLO_ROLL_UP, up / 20, p);
  if (peek > 0) applyKeyframes(ARMADILLO_PEEK, peek / 20, p);
}

/**
 * 马类的动作（AbstractEquineModel.setupAnim，成年 ageScale 1）：头和脖子一起转（低头 π/6 + headPitch，走得快时随步子点头，左右限 ±20°）；
 * 腿 l = cos(k·walk·0.6662 + π)（k 是 1，inWater 时 0.2）：后腿 ∓0.5·l·walkAmount、前腿 ±0.8·l·walkAmount；尾巴随速度抬起、往后挪；
 * eating（0–1，低头吃草，头按 age 微微动）、standing（0–1，前腿离地立起来，身子后仰 π/4，前腿按 age 蹬）、feeding（0–1，嚼东西）、
 * tailWag（甩尾巴，按 age）
 */
function equineApply(c: Readonly<Record<string, number>>, p: Record<string, PartState>): void {
  const w = c.walk ?? 0;
  const a = c.walkAmount ?? 0;
  const age = c.age ?? 0;
  const yaw = Math.max(-20, Math.min(20, c.headYaw ?? 0)) * deg;
  let hx = (c.headPitch ?? 0) * deg;
  if (a > 0.2) hx += Math.cos(w * 0.8) * 0.15 * a;
  const eat = clamp01(c.eating);
  const stand = clamp01(c.standing);
  const ist = 1 - stand;
  const feed = clamp01(c.feeding);
  const lerp = (t: number, x: number, y: number) => x + (y - x) * t;
  const hp = p.head_parts!;
  const body = p.body!;
  const lf = p.left_front_leg!;
  const rf = p.right_front_leg!;
  const l = Math.cos(((c.inWater ?? 0) >= 0.5 ? 0.2 : 1) * w * 0.6662 + PI);
  const legX = l * 0.8 * a;
  const rest = 1 - Math.max(stand, eat);
  hp.rotation[0] = stand * (PI / 12 + hx) + eat * (2.1816616 + Math.sin(age) * 0.05) + rest * (PI / 6 + hx + feed * Math.sin(age) * 0.05);
  hp.rotation[1] = stand * yaw + rest * yaw;
  hp.position[1] += lerp(eat, lerp(stand, 0, -8), 7);
  hp.position[2] = lerp(stand, hp.position[2], -4);
  body.rotation[0] = stand * (-PI / 4) + ist * body.rotation[0];
  lf.position[1] -= 12 * stand;
  lf.position[2] += 4 * stand;
  rf.position[1] = lf.position[1];
  rf.position[2] = lf.position[2];
  const bob = Math.cos(age * 0.6 + PI);
  p.left_hind_leg!.rotation[0] = (PI / 12) * stand - l * 0.5 * a * ist;
  p.right_hind_leg!.rotation[0] = (PI / 12) * stand + l * 0.5 * a * ist;
  lf.rotation[0] = (-PI / 3 + bob) * stand + legX * ist;
  rf.rotation[0] = (-PI / 3 - bob) * stand - legX * ist;
  const tail = p.tail!;
  tail.rotation[0] = PI / 6 + a * 0.75;
  tail.position[1] += a;
  tail.position[2] += a * 2;
  tail.rotation[1] = (c.tailWag ?? 0) >= 0.5 ? Math.cos(age * 0.7) : 0;
  const ridden = (c.ridden ?? 0) >= 0.5;
  p.left_saddle_line!.visible = ridden;
  p.right_saddle_line!.visible = ridden;
}

/**
 * 驴、骡（DonkeyModel.createBodyLayer）：马的网格换上长耳朵（2×7×1，各歪 π/12）、身子两侧挂箱子（8×8×3，转 ∓π/2），
 * 整个按 MeshTransformer.scaling 缩小（驴 0.87、骡 0.92；那只改根部件，等于整体缩放，写在 space.scale）
 */
function donkeyParts(): ModelPart[] {
  const ear = [box([0, 12], [-1, -7, 0], [2, 7, 1])];
  const chest = [box([26, 21], [-4, 0, -2], [8, 8, 3])];
  const swap = (p: ModelPart): ModelPart => {
    if (p.name === 'head')
      return {
        ...p,
        children: [
          { name: 'left_ear', pivot: [1.25, -10, 4], rotation: [PI / 12, 0, PI / 12], boxes: ear },
          { name: 'right_ear', pivot: [-1.25, -10, 4], rotation: [PI / 12, 0, -PI / 12], boxes: ear },
        ],
      };
    if (p.name === 'body')
      return {
        ...p,
        children: [
          ...(p.children ?? []),
          { name: 'left_chest', pivot: [6, -8, 0], rotation: [0, -PI / 2, 0], boxes: chest },
          { name: 'right_chest', pivot: [-6, -8, 0], rotation: [0, PI / 2, 0], boxes: chest },
        ],
      };
    return p.children ? { ...p, children: p.children.map(swap) } : p;
  };
  return BATCH3['minecraft:horse']!.parts.map(swap);
}

const DONKEY_PARTS = donkeyParts();

/** 骆驼走的动画（CamelAnimation.CAMEL_WALK，26.1.2）：数值照游戏的 posVec / degreeVec 写法录 */
const CAMEL_WALK: KeyframeAnimationDef = {
  length: 1.5,
  looping: true,
  channels: [
    {
      part: 'root',
      target: 'rotation',
      keys: [
        { t: 0, v: degreeVec(0, 0, 2.5), interp: 'catmullrom' },
        { t: 1, v: degreeVec(0, 0, -2.5), interp: 'catmullrom' },
        { t: 1.5, v: degreeVec(0, 0, 2.5), interp: 'catmullrom' },
      ],
    },
    {
      part: 'head',
      target: 'rotation',
      keys: [
        { t: 0, v: degreeVec(2.5, 0, 0), interp: 'catmullrom' },
        { t: 0.375, v: degreeVec(-2.5, 0, 0), interp: 'catmullrom' },
        { t: 0.75, v: degreeVec(2.5, 0, 0), interp: 'catmullrom' },
        { t: 1.125, v: degreeVec(-2.5, 0, 0), interp: 'catmullrom' },
        { t: 1.5, v: degreeVec(2.5, 0, 0), interp: 'catmullrom' },
      ],
    },
    {
      part: 'right_front_leg',
      target: 'rotation',
      keys: [
        { t: 0, v: degreeVec(22.5, 0, 0), interp: 'catmullrom' },
        { t: 0.75, v: degreeVec(-22.5, 0, 0), interp: 'catmullrom' },
        { t: 1.5, v: degreeVec(22.5, 0, 0), interp: 'catmullrom' },
      ],
    },
    {
      part: 'right_front_leg',
      target: 'position',
      keys: [
        { t: 0, v: posVec(0, 0, 0), interp: 'catmullrom' },
        { t: 0.4583, v: posVec(0, 4, 0), interp: 'catmullrom' },
        { t: 0.75, v: posVec(0, 0, 0), interp: 'catmullrom' },
        { t: 1.5, v: posVec(0, 0, 0), interp: 'catmullrom' },
      ],
    },
    {
      part: 'left_front_leg',
      target: 'rotation',
      keys: [
        { t: 0, v: degreeVec(-22.5, 0, 0), interp: 'catmullrom' },
        { t: 0.75, v: degreeVec(22.5, 0, 0), interp: 'catmullrom' },
        { t: 1.5, v: degreeVec(-22.5, 0, 0), interp: 'catmullrom' },
      ],
    },
    {
      part: 'left_front_leg',
      target: 'position',
      keys: [
        { t: 0, v: posVec(0, 0, 0), interp: 'catmullrom' },
        { t: 0.75, v: posVec(0, 0, 0), interp: 'catmullrom' },
        { t: 1.2083, v: posVec(0, 4, 0), interp: 'catmullrom' },
        { t: 1.5, v: posVec(0, 0, 0), interp: 'catmullrom' },
      ],
    },
    {
      part: 'left_hind_leg',
      target: 'rotation',
      keys: [
        { t: 0, v: degreeVec(-20.4, 0, 0), interp: 'catmullrom' },
        { t: 0.75, v: degreeVec(22.5, 0, 0), interp: 'catmullrom' },
        { t: 1.375, v: degreeVec(-22.5, 0, 0) },
        { t: 1.5, v: degreeVec(-20.4, 0, 0) },
      ],
    },
    {
      part: 'left_hind_leg',
      target: 'position',
      keys: [
        { t: 0, v: posVec(0, -0.21, 0), interp: 'catmullrom' },
        { t: 0.75, v: posVec(0, 0, 0), interp: 'catmullrom' },
        { t: 1.0833, v: posVec(0, 4, 0), interp: 'catmullrom' },
        { t: 1.375, v: posVec(0, 0, 0) },
        { t: 1.5, v: posVec(0, -0.21, 0) },
      ],
    },
    {
      part: 'right_hind_leg',
      target: 'rotation',
      keys: [
        { t: 0, v: degreeVec(22.5, 0, 0), interp: 'catmullrom' },
        { t: 0.625, v: degreeVec(-22.5, 0, 0), interp: 'catmullrom' },
        { t: 1.5, v: degreeVec(22.5, 0, 0), interp: 'catmullrom' },
      ],
    },
    {
      part: 'right_hind_leg',
      target: 'position',
      keys: [
        { t: 0, v: posVec(0, 0, 0), interp: 'catmullrom' },
        { t: 0.375, v: posVec(0, 4, 0), interp: 'catmullrom' },
        { t: 0.625, v: posVec(0, 0, 0), interp: 'catmullrom' },
        { t: 1.5, v: posVec(0, 0, 0), interp: 'catmullrom' },
      ],
    },
    {
      part: 'left_ear',
      target: 'rotation',
      keys: [
        { t: 0, v: degreeVec(0, 0, 0), interp: 'catmullrom' },
        { t: 0.375, v: degreeVec(0, 0, -22.5), interp: 'catmullrom' },
        { t: 0.75, v: degreeVec(0, 0, 0), interp: 'catmullrom' },
        { t: 1.125, v: degreeVec(0, 0, -22.5), interp: 'catmullrom' },
        { t: 1.5, v: degreeVec(0, 0, 0), interp: 'catmullrom' },
      ],
    },
    {
      part: 'right_ear',
      target: 'rotation',
      keys: [
        { t: 0, v: degreeVec(0, 0, 0), interp: 'catmullrom' },
        { t: 0.375, v: degreeVec(0, 0, 22.5), interp: 'catmullrom' },
        { t: 0.75, v: degreeVec(0, 0, 0), interp: 'catmullrom' },
        { t: 1.125, v: degreeVec(0, 0, 22.5), interp: 'catmullrom' },
        { t: 1.5, v: degreeVec(0, 0, 0), interp: 'catmullrom' },
      ],
    },
    {
      part: 'tail',
      target: 'rotation',
      keys: [
        { t: 0, v: degreeVec(15.94102, -8.42106, 20.94102), interp: 'catmullrom' },
        { t: 0.75, v: degreeVec(15.94102, 8.42106, -20.94102), interp: 'catmullrom' },
        { t: 1.5, v: degreeVec(15.94102, -8.42106, 20.94102), interp: 'catmullrom' },
      ],
    },
  ],
};

/** 骆驼坐下的动画（CamelAnimation.CAMEL_SIT，26.1.2）：数值照游戏的 posVec / degreeVec 写法录 */
const CAMEL_SIT: KeyframeAnimationDef = {
  length: 2,
  looping: false,
  channels: [
    {
      part: 'body',
      target: 'rotation',
      keys: [
        { t: 0, v: degreeVec(0, 0, 0) },
        { t: 1.3, v: degreeVec(30, 0, 0) },
        { t: 1.8, v: degreeVec(24, 0, 0) },
        { t: 2, v: degreeVec(0, 0, 0) },
      ],
    },
    {
      part: 'body',
      target: 'position',
      keys: [
        { t: 0, v: posVec(0, 0, 0) },
        { t: 1.3, v: posVec(0, 0, 1) },
        { t: 1.8, v: posVec(0, -6, 1) },
        { t: 2, v: posVec(0, -19.9, 0) },
      ],
    },
    {
      part: 'right_front_leg',
      target: 'rotation',
      keys: [
        { t: 0, v: degreeVec(0, 0, 0) },
        { t: 1, v: degreeVec(-30, 0, 0) },
        { t: 1.5, v: degreeVec(-30, 0, 0) },
        { t: 2, v: degreeVec(-90, 10, 0) },
      ],
    },
    {
      part: 'right_front_leg',
      target: 'position',
      keys: [
        { t: 0, v: posVec(0, 0, 0) },
        { t: 1, v: posVec(0, -2, 11) },
        { t: 1.5, v: posVec(0, -2, 11) },
        { t: 1.7, v: posVec(0, -8.4, 11.4) },
        { t: 2, v: posVec(0, -20.6, 12) },
      ],
    },
    {
      part: 'left_front_leg',
      target: 'rotation',
      keys: [
        { t: 0, v: degreeVec(0, 0, 0) },
        { t: 1, v: degreeVec(-30, 0, 0) },
        { t: 1.5, v: degreeVec(-30, 0, 0) },
        { t: 2, v: degreeVec(-90, -10, 0) },
      ],
    },
    {
      part: 'left_front_leg',
      target: 'position',
      keys: [
        { t: 0, v: posVec(0, 0, 0) },
        { t: 1, v: posVec(0, -2, 11) },
        { t: 1.5, v: posVec(0, -2, 11) },
        { t: 1.7, v: posVec(0, -8.4, 11.4) },
        { t: 2, v: posVec(0, -20.6, 12) },
      ],
    },
    {
      part: 'left_hind_leg',
      target: 'rotation',
      keys: [
        { t: 0, v: degreeVec(0, 0, 0) },
        { t: 0.5, v: degreeVec(0, 0, 0) },
        { t: 1.5, v: degreeVec(-10, 0, 0) },
        { t: 1.7, v: degreeVec(-15, -3, 0) },
        { t: 1.9, v: degreeVec(-65, -9, 0) },
        { t: 2, v: degreeVec(-90, -15, 0) },
      ],
    },
    {
      part: 'left_hind_leg',
      target: 'position',
      keys: [
        { t: 0, v: posVec(0, 0, 0) },
        { t: 0.5, v: posVec(0, 0, 0) },
        { t: 1.5, v: posVec(0, 0, 1) },
        { t: 1.7, v: posVec(1, -0.62, 0.25) },
        { t: 1.9, v: posVec(0.5, -11.25, 2.5) },
        { t: 2, v: posVec(1, -20.5, 5) },
      ],
    },
    {
      part: 'right_hind_leg',
      target: 'rotation',
      keys: [
        { t: 0, v: degreeVec(0, 0, 0) },
        { t: 0.5, v: degreeVec(0, 0, 0) },
        { t: 1.5, v: degreeVec(-10, 0, 0) },
        { t: 1.7, v: degreeVec(-15, 3, 0) },
        { t: 1.9, v: degreeVec(-65, 9, 0) },
        { t: 2, v: degreeVec(-90, 15, 0) },
      ],
    },
    {
      part: 'right_hind_leg',
      target: 'position',
      keys: [
        { t: 0, v: posVec(0, 0, 0) },
        { t: 0.5, v: posVec(0, 0, 0) },
        { t: 1.5, v: posVec(0, 0, 1) },
        { t: 1.7, v: posVec(-1, -0.62, 0.25) },
        { t: 1.9, v: posVec(-0.5, -11.25, 2.5) },
        { t: 2, v: posVec(-1, -20.5, 5) },
      ],
    },
    {
      part: 'head',
      target: 'rotation',
      keys: [
        { t: 0, v: degreeVec(0, 0, 0) },
        { t: 0.7, v: degreeVec(-27.5, 0, 0) },
        { t: 1.5, v: degreeVec(-21.25, 0, 0) },
        { t: 2, v: degreeVec(0, 0, 0) },
      ],
    },
    {
      part: 'tail',
      target: 'rotation',
      keys: [
        { t: 0, v: degreeVec(5, 0, 0) },
        { t: 1.7, v: degreeVec(5, 0, 0) },
        { t: 1.9, v: degreeVec(80, 0, 0) },
        { t: 2, v: degreeVec(50, 0, 0) },
      ],
    },
  ],
};

/** 骆驼坐着的动画（CamelAnimation.CAMEL_SIT_POSE，26.1.2）：数值照游戏的 posVec / degreeVec 写法录 */
const CAMEL_SIT_POSE: KeyframeAnimationDef = {
  length: 1,
  looping: false,
  channels: [
    {
      part: 'body',
      target: 'rotation',
      keys: [
        { t: 0, v: degreeVec(0, 0, 0) },
        { t: 1, v: degreeVec(0, 0, 0) },
      ],
    },
    {
      part: 'body',
      target: 'position',
      keys: [
        { t: 0, v: posVec(0, -19.9, 0) },
        { t: 1, v: posVec(0, -19.9, 0) },
      ],
    },
    {
      part: 'right_front_leg',
      target: 'rotation',
      keys: [
        { t: 0, v: degreeVec(-90, 10, 0) },
        { t: 1, v: degreeVec(-90, 10, 0) },
      ],
    },
    {
      part: 'right_front_leg',
      target: 'position',
      keys: [
        { t: 0, v: posVec(0, -20.6, 12) },
        { t: 1, v: posVec(0, -20.6, 12) },
      ],
    },
    {
      part: 'left_front_leg',
      target: 'rotation',
      keys: [
        { t: 0, v: degreeVec(-90, -10, 0) },
        { t: 1, v: degreeVec(-90, -10, 0) },
      ],
    },
    {
      part: 'left_front_leg',
      target: 'position',
      keys: [
        { t: 0, v: posVec(0, -20.6, 12) },
        { t: 1, v: posVec(0, -20.6, 12) },
      ],
    },
    {
      part: 'left_hind_leg',
      target: 'rotation',
      keys: [
        { t: 0, v: degreeVec(-90, -15, 0) },
        { t: 1, v: degreeVec(-90, -15, 0) },
      ],
    },
    {
      part: 'left_hind_leg',
      target: 'position',
      keys: [
        { t: 0, v: posVec(1, -20.5, 5) },
        { t: 1, v: posVec(1, -20.5, 5) },
      ],
    },
    {
      part: 'right_hind_leg',
      target: 'rotation',
      keys: [
        { t: 0, v: degreeVec(-90, 15, 0) },
        { t: 1, v: degreeVec(-90, 15, 0) },
      ],
    },
    {
      part: 'right_hind_leg',
      target: 'position',
      keys: [
        { t: 0, v: posVec(-1, -20.5, 5) },
        { t: 1, v: posVec(-1, -20.5, 5) },
      ],
    },
    {
      part: 'head',
      target: 'rotation',
      keys: [
        { t: 0, v: degreeVec(0, 0, 0) },
        { t: 1, v: degreeVec(0, 0, 0) },
      ],
    },
    {
      part: 'tail',
      target: 'rotation',
      keys: [
        { t: 0, v: degreeVec(50, 0, 0) },
        { t: 1, v: degreeVec(50, 0, 0) },
      ],
    },
  ],
};

/** 骆驼站起来的动画（CamelAnimation.CAMEL_STANDUP，26.1.2）：数值照游戏的 posVec / degreeVec 写法录 */
const CAMEL_STANDUP: KeyframeAnimationDef = {
  length: 2.6,
  looping: false,
  channels: [
    {
      part: 'body',
      target: 'rotation',
      keys: [
        { t: 0, v: degreeVec(0, 0, 0) },
        { t: 0.7, v: degreeVec(-17.5, 0, 0), interp: 'catmullrom' },
        { t: 1.8, v: degreeVec(-17.83, 0, 0), interp: 'catmullrom' },
        { t: 2.3, v: degreeVec(-5.83, 0, 0) },
        { t: 2.6, v: degreeVec(0, 0, 0) },
      ],
    },
    {
      part: 'body',
      target: 'position',
      keys: [
        { t: 0, v: posVec(0, -19.9, 0) },
        { t: 0.7, v: posVec(0, -19.9, -3) },
        { t: 1.4, v: posVec(0, -12.76, -4), interp: 'catmullrom' },
        { t: 1.8, v: posVec(0, -10.1, -4), interp: 'catmullrom' },
        { t: 2.3, v: posVec(0, -2.9, -2) },
        { t: 2.6, v: posVec(0, 0, 0) },
      ],
    },
    {
      part: 'right_front_leg',
      target: 'rotation',
      keys: [
        { t: 0, v: degreeVec(-90, 10, 0) },
        { t: 0.5, v: degreeVec(-90, 10, 0) },
        { t: 1.1, v: degreeVec(-49.06, 10, 0) },
        { t: 1.8, v: degreeVec(-22.5, 10, 0) },
        { t: 2.3, v: degreeVec(-25, 10, 0) },
        { t: 2.6, v: degreeVec(0, 0, 0) },
      ],
    },
    {
      part: 'right_front_leg',
      target: 'position',
      keys: [
        { t: 0, v: posVec(0, -20.6, 12) },
        { t: 0.5, v: posVec(0, -20.6, 8) },
        { t: 1.1, v: posVec(0, -7.14, 4.42) },
        { t: 1.8, v: posVec(0, -1.27, -1.33) },
        { t: 2.3, v: posVec(0, -1.27, -0.33) },
        { t: 2.6, v: posVec(0, 0, 0) },
      ],
    },
    {
      part: 'left_front_leg',
      target: 'rotation',
      keys: [
        { t: 0, v: degreeVec(-90, -10, 0) },
        { t: 0.5, v: degreeVec(-90, -10, 0) },
        { t: 1.1, v: degreeVec(-49.06, -10, 0) },
        { t: 1.8, v: degreeVec(-22.5, -10, 0) },
        { t: 2.3, v: degreeVec(-25, -10, 0) },
        { t: 2.6, v: degreeVec(0, 0, 0) },
      ],
    },
    {
      part: 'left_front_leg',
      target: 'position',
      keys: [
        { t: 0, v: posVec(0, -20.6, 12) },
        { t: 0.5, v: posVec(0, -20.6, 8) },
        { t: 1.1, v: posVec(0, -7.14, 4.42) },
        { t: 1.8, v: posVec(0, -1.27, -1.33) },
        { t: 2.3, v: posVec(0, -1.27, -0.33) },
        { t: 2.6, v: posVec(0, 0, 0) },
      ],
    },
    {
      part: 'left_hind_leg',
      target: 'rotation',
      keys: [
        { t: 0, v: degreeVec(-90, -15, 0) },
        { t: 0.3, v: degreeVec(-90, 0, 0) },
        { t: 0.6, v: degreeVec(-90, 0, 0) },
        { t: 1.1, v: degreeVec(-60, 0, 0) },
        { t: 1.9, v: degreeVec(35, 0, 0) },
        { t: 2.2, v: degreeVec(30, 0, 0) },
        { t: 2.6, v: degreeVec(0, 0, 0) },
      ],
    },
    {
      part: 'left_hind_leg',
      target: 'position',
      keys: [
        { t: 0, v: posVec(1, -20.5, 5) },
        { t: 0.3, v: posVec(-2, -20.5, 3) },
        { t: 0.6, v: posVec(-2, -20.5, 3) },
        { t: 1.1, v: posVec(-2, -10.5, 2) },
        { t: 1.5, v: posVec(-2, -0.4, -3.9) },
        { t: 1.9, v: posVec(-2, -4.3, -9.8) },
        { t: 2.2, v: posVec(-1, -2.5, -5) },
        { t: 2.6, v: posVec(0, 0, 0) },
      ],
    },
    {
      part: 'right_hind_leg',
      target: 'rotation',
      keys: [
        { t: 0, v: degreeVec(-90, 15, 0) },
        { t: 0.3, v: degreeVec(-90, 0, 0) },
        { t: 0.6, v: degreeVec(-90, 0, 0) },
        { t: 1.1, v: degreeVec(-60, 0, 0) },
        { t: 1.9, v: degreeVec(35, 0, 0) },
        { t: 2.2, v: degreeVec(30, 0, 0) },
        { t: 2.6, v: degreeVec(0, 0, 0) },
      ],
    },
    {
      part: 'right_hind_leg',
      target: 'position',
      keys: [
        { t: 0, v: posVec(-1, -20.5, 5) },
        { t: 0.3, v: posVec(2, -20.5, 3) },
        { t: 0.6, v: posVec(2, -20.5, 3) },
        { t: 1.1, v: posVec(2, -10.5, 2) },
        { t: 1.5, v: posVec(2, -0.4, -3.9) },
        { t: 1.9, v: posVec(2, -4.3, -9.8) },
        { t: 2.2, v: posVec(1, -2.5, -5) },
        { t: 2.6, v: posVec(0, 0, 0) },
      ],
    },
    {
      part: 'head',
      target: 'rotation',
      keys: [
        { t: 0, v: degreeVec(0, 0, 0) },
        { t: 0.3, v: degreeVec(0, 0, 0) },
        { t: 0.8, v: degreeVec(55, 0, 0) },
        { t: 2, v: degreeVec(65, 0, 0) },
        { t: 2.4, v: degreeVec(0, 0, 0) },
      ],
    },
    {
      part: 'tail',
      target: 'rotation',
      keys: [
        { t: 0, v: degreeVec(50, 0, 0) },
        { t: 0.4, v: degreeVec(55, 0, 0) },
        { t: 0.9, v: degreeVec(55, 0, 0) },
        { t: 1.5, v: degreeVec(17.5, 0, 0) },
        { t: 2.6, v: degreeVec(5, 0, 0) },
      ],
    },
  ],
};

/** 骆驼待着的动画（CamelAnimation.CAMEL_IDLE，26.1.2）：数值照游戏的 posVec / degreeVec 写法录 */
const CAMEL_IDLE: KeyframeAnimationDef = {
  length: 4,
  looping: false,
  channels: [
    {
      part: 'tail',
      target: 'rotation',
      keys: [
        { t: 0, v: degreeVec(5, 0, 0), interp: 'catmullrom' },
        { t: 1, v: degreeVec(4.98107, 0.43523, -4.98107), interp: 'catmullrom' },
        { t: 3, v: degreeVec(4.9872, -0.29424, 3.36745), interp: 'catmullrom' },
        { t: 4, v: degreeVec(5, 0, 0), interp: 'catmullrom' },
      ],
    },
    {
      part: 'head',
      target: 'rotation',
      keys: [
        { t: 0, v: degreeVec(0, 0, 0), interp: 'catmullrom' },
        { t: 2, v: degreeVec(-2.5, 0, 0), interp: 'catmullrom' },
        { t: 4, v: degreeVec(0, 0, 0), interp: 'catmullrom' },
      ],
    },
    {
      part: 'left_ear',
      target: 'rotation',
      keys: [
        { t: 2.5, v: degreeVec(0, 0, -45), interp: 'catmullrom' },
        { t: 2.625, v: degreeVec(0, 0, 22.5), interp: 'catmullrom' },
        { t: 2.75, v: degreeVec(0, 0, -45), interp: 'catmullrom' },
        { t: 2.875, v: degreeVec(0, 0, 22.5), interp: 'catmullrom' },
        { t: 3, v: degreeVec(0, 0, -45), interp: 'catmullrom' },
      ],
    },
    {
      part: 'right_ear',
      target: 'rotation',
      keys: [
        { t: 2.5, v: degreeVec(0, 0, 45), interp: 'catmullrom' },
        { t: 2.625, v: degreeVec(0, 0, -22.5), interp: 'catmullrom' },
        { t: 2.75, v: degreeVec(0, 0, 45), interp: 'catmullrom' },
        { t: 2.875, v: degreeVec(0, 0, -22.5), interp: 'catmullrom' },
        { t: 3, v: degreeVec(0, 0, 45), interp: 'catmullrom' },
      ],
    },
  ],
};

/** 骆驼冲刺的动画（CamelAnimation.CAMEL_DASH，26.1.2）：数值照游戏的 posVec / degreeVec 写法录 */
const CAMEL_DASH: KeyframeAnimationDef = {
  length: 0.5,
  looping: true,
  channels: [
    {
      part: 'body',
      target: 'rotation',
      keys: [
        { t: 0, v: degreeVec(5, 0, 0) },
        { t: 0.5, v: degreeVec(5, 0, 0) },
      ],
    },
    {
      part: 'tail',
      target: 'rotation',
      keys: [
        { t: 0, v: degreeVec(67.5, 0, 0), interp: 'catmullrom' },
        { t: 0.125, v: degreeVec(112.5, 0, 0), interp: 'catmullrom' },
        { t: 0.25, v: degreeVec(67.5, 0, 0), interp: 'catmullrom' },
        { t: 0.375, v: degreeVec(112.5, 0, 0), interp: 'catmullrom' },
        { t: 0.5, v: degreeVec(67.5, 0, 0), interp: 'catmullrom' },
      ],
    },
    {
      part: 'head',
      target: 'rotation',
      keys: [
        { t: 0, v: degreeVec(10, 0, 0), interp: 'catmullrom' },
        { t: 0.125, v: degreeVec(0, 0, 0), interp: 'catmullrom' },
        { t: 0.25, v: degreeVec(10, 0, 0), interp: 'catmullrom' },
        { t: 0.375, v: degreeVec(0, 0, 0), interp: 'catmullrom' },
        { t: 0.5, v: degreeVec(10, 0, 0), interp: 'catmullrom' },
      ],
    },
    {
      part: 'right_front_leg',
      target: 'rotation',
      keys: [
        { t: 0, v: degreeVec(44.97272, 1.76749, -1.76833), interp: 'catmullrom' },
        { t: 0.125, v: degreeVec(-90, 0, 0), interp: 'catmullrom' },
        { t: 0.25, v: degreeVec(44.97272, 1.76749, -1.76833), interp: 'catmullrom' },
        { t: 0.375, v: degreeVec(-90, 0, 0), interp: 'catmullrom' },
        { t: 0.5, v: degreeVec(44.97272, 1.76749, -1.76833), interp: 'catmullrom' },
      ],
    },
    {
      part: 'left_front_leg',
      target: 'rotation',
      keys: [
        { t: 0, v: degreeVec(-90, 0, 0), interp: 'catmullrom' },
        { t: 0.125, v: degreeVec(44.97272, -1.76749, 1.76833), interp: 'catmullrom' },
        { t: 0.25, v: degreeVec(-90, 0, 0), interp: 'catmullrom' },
        { t: 0.375, v: degreeVec(44.97272, -1.76749, 1.76833), interp: 'catmullrom' },
        { t: 0.5, v: degreeVec(-90, 0, 0), interp: 'catmullrom' },
      ],
    },
    {
      part: 'left_hind_leg',
      target: 'rotation',
      keys: [
        { t: 0, v: degreeVec(90, 0, 0), interp: 'catmullrom' },
        { t: 0.125, v: degreeVec(-45, 0, 0), interp: 'catmullrom' },
        { t: 0.25, v: degreeVec(90, 0, 0), interp: 'catmullrom' },
        { t: 0.375, v: degreeVec(-45, 0, 0), interp: 'catmullrom' },
        { t: 0.5, v: degreeVec(90, 0, 0), interp: 'catmullrom' },
      ],
    },
    {
      part: 'right_hind_leg',
      target: 'rotation',
      keys: [
        { t: 0, v: degreeVec(-45, 0, 0), interp: 'catmullrom' },
        { t: 0.125, v: degreeVec(90, 0, 0), interp: 'catmullrom' },
        { t: 0.25, v: degreeVec(-45, 0, 0), interp: 'catmullrom' },
        { t: 0.375, v: degreeVec(90, 0, 0), interp: 'catmullrom' },
        { t: 0.5, v: degreeVec(-45, 0, 0), interp: 'catmullrom' },
      ],
    },
    {
      part: 'left_ear',
      target: 'rotation',
      keys: [
        { t: 0, v: degreeVec(0, -67.5, 0) },
        { t: 0.5, v: degreeVec(0, -67.5, 0) },
      ],
    },
    {
      part: 'right_ear',
      target: 'rotation',
      keys: [
        { t: 0, v: degreeVec(0, 67.5, 0) },
        { t: 0.5, v: degreeVec(0, 67.5, 0) },
      ],
    },
  ],
};

/** 骆驼（AdultCamelModel.createBodyMesh）：128 × 128；身子带驼峰、尾巴（0 厚）、头（脖子、脑袋、嘴三块，两只耳朵），四条腿挂在根上 */
function camelParts(): ModelPart[] {
  return [
    {
      name: 'body',
      pivot: [0, 4, 9.5],
      boxes: [box([0, 25], [-7.5, -12, -23.5], [15, 12, 27])],
      children: [
        { name: 'hump', pivot: [0, -12, -10], boxes: [box([74, 0], [-4.5, -5, -5.5], [9, 5, 11])] },
        { name: 'tail', pivot: [0, -9, 3.5], boxes: [box([122, 0], [-1.5, 0, 0], [3, 14, 0])] },
        {
          name: 'head',
          pivot: [0, -3, -19.5],
          boxes: [box([60, 24], [-3.5, -7, -15], [7, 8, 19]), box([21, 0], [-3.5, -21, -15], [7, 14, 7]), box([50, 0], [-2.5, -21, -21], [5, 5, 6])],
          children: [
            { name: 'left_ear', pivot: [2.5, -21, -9.5], boxes: [box([45, 0], [-0.5, 0.5, -1], [3, 1, 2])] },
            { name: 'right_ear', pivot: [-2.5, -21, -9.5], boxes: [box([67, 0], [-2.5, 0.5, -1], [3, 1, 2])] },
            // 鞍层的缰绳挂在这个空部件上（CamelSaddleModel，ridden 时才显示）
            { name: 'reins', pivot: [0, 0, 0], boxes: [] },
          ],
        },
      ],
    },
    { name: 'left_hind_leg', pivot: [4.9, 1, 9.5], boxes: [box([58, 16], [-2.5, 2, -2.5], [5, 21, 5])] },
    { name: 'right_hind_leg', pivot: [-4.9, 1, 9.5], boxes: [box([94, 16], [-2.5, 2, -2.5], [5, 21, 5])] },
    { name: 'left_front_leg', pivot: [4.9, 1, -10.5], boxes: [box([0, 0], [-2.5, 2, -2.5], [5, 21, 5])] },
    { name: 'right_front_leg', pivot: [-4.9, 1, -10.5], boxes: [box([0, 26], [-2.5, 2, -2.5], [5, 21, 5])] },
  ];
}

const CAMEL_PARTS = camelParts();

/**
 * 骆驼的动作（CamelModel.setupAnim）：头 yaw 限 ±30°、pitch 限 −25…45°（jumpCooldown（tick，0–55）时再低头 45°·cd/55，上限 70°）；
 * 走路是关键帧（applyWalk 2 倍速、幅度乘 2.5）；sit、sitPose、standup、idle、dash 是各自动画开始了多少 tick（0 是没在播），按这个顺序叠
 */
function camelApply(c: Readonly<Record<string, number>>, p: Record<string, PartState>): void {
  const yaw = Math.max(-30, Math.min(30, c.headYaw ?? 0));
  let pitch = Math.max(-25, Math.min(45, c.headPitch ?? 0));
  const cd = c.jumpCooldown ?? 0;
  if (cd > 0) pitch = Math.max(-25, Math.min(70, pitch + (45 * cd) / 55));
  p.head!.rotation[1] = yaw * deg;
  p.head!.rotation[0] = pitch * deg;
  p.reins!.visible = (c.ridden ?? 0) >= 0.5;
  applyWalkKeyframes(CAMEL_WALK, c, 2, 2.5, p);
  const anims: [string, KeyframeAnimationDef][] = [
    ['sit', CAMEL_SIT],
    ['sitPose', CAMEL_SIT_POSE],
    ['standup', CAMEL_STANDUP],
    ['idle', CAMEL_IDLE],
    ['dash', CAMEL_DASH],
  ];
  for (const [k, a] of anims) {
    const t = c[k] ?? 0;
    if (t > 0) applyKeyframes(a, t / 20, p);
  }
}

/** 嗅探兽走的动画（SnifferAnimation.SNIFFER_WALK，26.1.2）：数值照游戏的 posVec / degreeVec / scaleVec 写法录 */
const SNIFFER_WALK: KeyframeAnimationDef = {
  length: 2,
  looping: true,
  channels: [
    {
      part: 'right_front_leg',
      target: 'rotation',
      keys: [
        { t: 0, v: degreeVec(0, 0, 0) },
        { t: 0.5833, v: degreeVec(35, 0, 0) },
        { t: 1, v: degreeVec(-35, 0, 0) },
        { t: 1.1667, v: degreeVec(0, 0, 0) },
        { t: 2, v: degreeVec(0, 0, 0) },
      ],
    },
    {
      part: 'right_front_leg',
      target: 'position',
      keys: [
        { t: 0, v: posVec(0, 0, 3) },
        { t: 0.75, v: posVec(0, 4, -1) },
        { t: 1, v: posVec(0, 0, 0) },
        { t: 1.1667, v: posVec(0, 0, -1) },
        { t: 2, v: posVec(0, 0, 3) },
      ],
    },
    {
      part: 'right_mid_leg',
      target: 'rotation',
      keys: [
        { t: 0, v: degreeVec(-7, 0, 0) },
        { t: 0.1667, v: degreeVec(-35, 0, 0) },
        { t: 0.3333, v: degreeVec(0, 0, 0) },
        { t: 1, v: degreeVec(0, 0, 0) },
        { t: 1.1667, v: degreeVec(0, 0, 0) },
        { t: 1.75, v: degreeVec(35, 0, 0) },
        { t: 2, v: degreeVec(-7, 0, 0) },
      ],
    },
    {
      part: 'right_mid_leg',
      target: 'position',
      keys: [
        { t: 0, v: posVec(0, 2.67, -0.67) },
        { t: 0.1667, v: posVec(0, 0, 0) },
        { t: 0.3333, v: posVec(0, 0, -2) },
        { t: 1, v: posVec(0, 0, 2) },
        { t: 1.1667, v: posVec(0, 0, 3) },
        { t: 1.9167, v: posVec(0, 4, -1) },
        { t: 2, v: posVec(0, 2.67, -0.67) },
      ],
    },
    {
      part: 'right_hind_leg',
      target: 'rotation',
      keys: [
        { t: 0, v: degreeVec(0, 0, 0) },
        { t: 0.5833, v: degreeVec(0, 0, 0) },
        { t: 1, v: degreeVec(25, 0, 0) },
        { t: 1.1667, v: degreeVec(35, 0, 0) },
        { t: 1.5833, v: degreeVec(-35, 0, 0) },
        { t: 1.75, v: degreeVec(0, 0, 0) },
        { t: 2, v: degreeVec(0, 0, 0) },
      ],
    },
    {
      part: 'right_hind_leg',
      target: 'position',
      keys: [
        { t: 0, v: posVec(0, 0, -0.5) },
        { t: 0.5833, v: posVec(0, 0, 2) },
        { t: 1, v: posVec(0, 2.22, 0.78) },
        { t: 1.3333, v: posVec(0, 4, -1) },
        { t: 1.5833, v: posVec(0, 0, 0) },
        { t: 1.75, v: posVec(0, 0, -2) },
        { t: 2, v: posVec(0, 0, -0.5) },
      ],
    },
    {
      part: 'left_front_leg',
      target: 'rotation',
      keys: [
        { t: 0, v: degreeVec(-35, 0, 0) },
        { t: 0.1667, v: degreeVec(0, 0, 0) },
        { t: 1, v: degreeVec(0, 0, 0) },
        { t: 1.5833, v: degreeVec(35, 0, 0) },
        { t: 2, v: degreeVec(-35, 0, 0) },
      ],
    },
    {
      part: 'left_front_leg',
      target: 'position',
      keys: [
        { t: 0, v: posVec(0, 0, 0) },
        { t: 0.1667, v: posVec(0, 0, -1) },
        { t: 1, v: posVec(0, 0, 3) },
        { t: 1.75, v: posVec(0, 4, -1) },
        { t: 2, v: posVec(0, 0, 0) },
      ],
    },
    {
      part: 'left_mid_leg',
      target: 'rotation',
      keys: [
        { t: 0, v: degreeVec(0, 0, 0) },
        { t: 0.1667, v: degreeVec(0, 0, 0) },
        { t: 0.75, v: degreeVec(35, 0, 0) },
        { t: 1.1667, v: degreeVec(-35, 0, 0) },
        { t: 1.3333, v: degreeVec(0, 0, 0) },
        { t: 2, v: degreeVec(0, 0, 0) },
      ],
    },
    {
      part: 'left_mid_leg',
      target: 'position',
      keys: [
        { t: 0, v: posVec(0, 0, 2) },
        { t: 0.1667, v: posVec(0, 0, 3) },
        { t: 0.9167, v: posVec(0, 4, -1) },
        { t: 1.1667, v: posVec(0, 0, 0) },
        { t: 1.3333, v: posVec(0, 0, -2) },
        { t: 2, v: posVec(0, 0, 2) },
      ],
    },
    {
      part: 'left_hind_leg',
      target: 'rotation',
      keys: [
        { t: 0, v: degreeVec(25, 0, 0) },
        { t: 0.1667, v: degreeVec(35, 0, 0) },
        { t: 0.5833, v: degreeVec(-35, 0, 0) },
        { t: 0.75, v: degreeVec(0, 0, 0) },
        { t: 1, v: degreeVec(0, 0, 0) },
        { t: 1.5833, v: degreeVec(0, 0, 0) },
        { t: 2, v: degreeVec(25, 0, 0) },
      ],
    },
    {
      part: 'left_hind_leg',
      target: 'position',
      keys: [
        { t: 0, v: posVec(0, 2.22, 0.78) },
        { t: 0.3333, v: posVec(0, 4, -1) },
        { t: 0.5833, v: posVec(0, 0, 0) },
        { t: 0.75, v: posVec(0, 0, -2) },
        { t: 1, v: posVec(0, 0, -0.5) },
        { t: 1.5833, v: posVec(0, 0, 2) },
        { t: 2, v: posVec(0, 2.22, 0.78) },
      ],
    },
    {
      part: 'body',
      target: 'rotation',
      keys: [
        { t: 0, v: degreeVec(1, 0, -2.5) },
        { t: 0.5, v: degreeVec(-1, 0, 0) },
        { t: 1, v: degreeVec(1, 0, 2.5) },
        { t: 1.5, v: degreeVec(-1, 0, 0) },
        { t: 2, v: degreeVec(1, 0, -2.5) },
      ],
    },
    {
      part: 'body',
      target: 'position',
      keys: [
        { t: 0, v: posVec(0, 0, 0) },
        { t: 0.2083, v: posVec(0, 0, 0) },
        { t: 0.375, v: posVec(0, -1, 0) },
        { t: 1, v: posVec(0, 0, 0) },
        { t: 1.2083, v: posVec(0, 0, 0) },
        { t: 1.375, v: posVec(0, -1, 0) },
        { t: 2, v: posVec(0, 0, 0) },
      ],
    },
    {
      part: 'head',
      target: 'rotation',
      keys: [
        { t: 0, v: degreeVec(7.5, 0, 0), interp: 'catmullrom' },
        { t: 0.1667, v: degreeVec(9, 0, 0), interp: 'catmullrom' },
        { t: 0.875, v: degreeVec(-1, 0, 0), interp: 'catmullrom' },
        { t: 1.25, v: degreeVec(7, 0, 0), interp: 'catmullrom' },
        { t: 1.75, v: degreeVec(5, 0, 0), interp: 'catmullrom' },
        { t: 2, v: degreeVec(7.5, 0, 0), interp: 'catmullrom' },
      ],
    },
    {
      part: 'left_ear',
      target: 'rotation',
      keys: [
        { t: 0, v: degreeVec(0, 0, -2.5), interp: 'catmullrom' },
        { t: 0.5, v: degreeVec(0, 0, -7.5), interp: 'catmullrom' },
        { t: 1, v: degreeVec(0, 0, -2.5), interp: 'catmullrom' },
        { t: 1.5, v: degreeVec(0, 0, -7.5), interp: 'catmullrom' },
        { t: 2, v: degreeVec(0, 0, -2.5), interp: 'catmullrom' },
      ],
    },
    {
      part: 'right_ear',
      target: 'rotation',
      keys: [
        { t: 0, v: degreeVec(0, 0, 2.5), interp: 'catmullrom' },
        { t: 0.5, v: degreeVec(0, 0, 7.5), interp: 'catmullrom' },
        { t: 1, v: degreeVec(0, 0, 2.5), interp: 'catmullrom' },
        { t: 1.5, v: degreeVec(0, 0, 7.5), interp: 'catmullrom' },
        { t: 2, v: degreeVec(0, 0, 2.5), interp: 'catmullrom' },
      ],
    },
  ],
};

/** 嗅探兽边走边嗅的动画（SnifferAnimation.SNIFFER_SNIFF_SEARCH，26.1.2）：数值照游戏的 posVec / degreeVec / scaleVec 写法录 */
const SNIFFER_SNIFF_SEARCH: KeyframeAnimationDef = {
  length: 2,
  looping: true,
  channels: [
    {
      part: 'right_front_leg',
      target: 'rotation',
      keys: [
        { t: 0, v: degreeVec(0, 0, 0) },
        { t: 0.5833, v: degreeVec(35, 0, 0) },
        { t: 1, v: degreeVec(-35, 0, 0) },
        { t: 1.1667, v: degreeVec(0, 0, 0) },
        { t: 2, v: degreeVec(0, 0, 0) },
      ],
    },
    {
      part: 'right_front_leg',
      target: 'position',
      keys: [
        { t: 0, v: posVec(0, 0, 3) },
        { t: 0.75, v: posVec(0, 4, -1) },
        { t: 1, v: posVec(0, 0, 0) },
        { t: 1.1667, v: posVec(0, 0, -1) },
        { t: 2, v: posVec(0, 0, 3) },
      ],
    },
    {
      part: 'right_mid_leg',
      target: 'rotation',
      keys: [
        { t: 0, v: degreeVec(-7, 0, 0) },
        { t: 0.1667, v: degreeVec(-35, 0, 0) },
        { t: 0.3333, v: degreeVec(0, 0, 0) },
        { t: 1, v: degreeVec(0, 0, 0) },
        { t: 1.1667, v: degreeVec(0, 0, 0) },
        { t: 1.75, v: degreeVec(35, 0, 0) },
        { t: 2, v: degreeVec(-7, 0, 0) },
      ],
    },
    {
      part: 'right_mid_leg',
      target: 'position',
      keys: [
        { t: 0, v: posVec(0, 2.67, -0.67) },
        { t: 0.1667, v: posVec(0, 0, 0) },
        { t: 0.3333, v: posVec(0, 0, -2) },
        { t: 1, v: posVec(0, 0, 2) },
        { t: 1.1667, v: posVec(0, 0, 3) },
        { t: 1.9167, v: posVec(0, 4, -1) },
        { t: 2, v: posVec(0, 2.67, -0.67) },
      ],
    },
    {
      part: 'right_hind_leg',
      target: 'rotation',
      keys: [
        { t: 0, v: degreeVec(0, 0, 0) },
        { t: 0.5833, v: degreeVec(0, 0, 0) },
        { t: 1, v: degreeVec(25, 0, 0) },
        { t: 1.1667, v: degreeVec(35, 0, 0) },
        { t: 1.5833, v: degreeVec(-35, 0, 0) },
        { t: 1.75, v: degreeVec(0, 0, 0) },
        { t: 2, v: degreeVec(0, 0, 0) },
      ],
    },
    {
      part: 'right_hind_leg',
      target: 'position',
      keys: [
        { t: 0, v: posVec(0, 0, -0.5) },
        { t: 0.5833, v: posVec(0, 0, 2) },
        { t: 1, v: posVec(0, 2.22, 0.78) },
        { t: 1.3333, v: posVec(0, 4, -1) },
        { t: 1.5833, v: posVec(0, 0, 0) },
        { t: 1.75, v: posVec(0, 0, -2) },
        { t: 2, v: posVec(0, 0, -0.5) },
      ],
    },
    {
      part: 'left_front_leg',
      target: 'rotation',
      keys: [
        { t: 0, v: degreeVec(-35, 0, 0) },
        { t: 0.1667, v: degreeVec(0, 0, 0) },
        { t: 1, v: degreeVec(0, 0, 0) },
        { t: 1.5833, v: degreeVec(35, 0, 0) },
        { t: 2, v: degreeVec(-35, 0, 0) },
      ],
    },
    {
      part: 'left_front_leg',
      target: 'position',
      keys: [
        { t: 0, v: posVec(0, 0, 0) },
        { t: 0.1667, v: posVec(0, 0, -1) },
        { t: 1, v: posVec(0, 0, 3) },
        { t: 1.75, v: posVec(0, 4, -1) },
        { t: 2, v: posVec(0, 0, 0) },
      ],
    },
    {
      part: 'left_mid_leg',
      target: 'rotation',
      keys: [
        { t: 0, v: degreeVec(0, 0, 0) },
        { t: 0.1667, v: degreeVec(0, 0, 0) },
        { t: 0.75, v: degreeVec(35, 0, 0) },
        { t: 1.1667, v: degreeVec(-35, 0, 0) },
        { t: 1.3333, v: degreeVec(0, 0, 0) },
        { t: 2, v: degreeVec(0, 0, 0) },
      ],
    },
    {
      part: 'left_mid_leg',
      target: 'position',
      keys: [
        { t: 0, v: posVec(0, 0, 2) },
        { t: 0.1667, v: posVec(0, 0, 3) },
        { t: 0.9167, v: posVec(0, 4, -1) },
        { t: 1.1667, v: posVec(0, 0, 0) },
        { t: 1.3333, v: posVec(0, 0, -2) },
        { t: 2, v: posVec(0, 0, 2) },
      ],
    },
    {
      part: 'left_hind_leg',
      target: 'rotation',
      keys: [
        { t: 0, v: degreeVec(25, 0, 0) },
        { t: 0.1667, v: degreeVec(35, 0, 0) },
        { t: 0.5833, v: degreeVec(-35, 0, 0) },
        { t: 0.75, v: degreeVec(0, 0, 0) },
        { t: 1, v: degreeVec(0, 0, 0) },
        { t: 1.5833, v: degreeVec(0, 0, 0) },
        { t: 2, v: degreeVec(25, 0, 0) },
      ],
    },
    {
      part: 'left_hind_leg',
      target: 'position',
      keys: [
        { t: 0, v: posVec(0, 2.22, 0.78) },
        { t: 0.3333, v: posVec(0, 4, -1) },
        { t: 0.5833, v: posVec(0, 0, 0) },
        { t: 0.75, v: posVec(0, 0, -2) },
        { t: 1, v: posVec(0, 0, -0.5) },
        { t: 1.5833, v: posVec(0, 0, 2) },
        { t: 2, v: posVec(0, 2.22, 0.78) },
      ],
    },
    {
      part: 'body',
      target: 'rotation',
      keys: [
        { t: 0, v: degreeVec(2.5, 0, 0) },
        { t: 0.5, v: degreeVec(1.25, 0, 0) },
        { t: 1.5, v: degreeVec(0, 0, 0) },
        { t: 2, v: degreeVec(2.5, 0, 0) },
      ],
    },
    {
      part: 'head',
      target: 'rotation',
      keys: [
        { t: 0, v: degreeVec(35, 0, 0) },
        { t: 0.125, v: degreeVec(33.61503, 11.46526, 9.803) },
        { t: 0.875, v: degreeVec(34.71128, 17.67415, 14.15251) },
        { t: 1.125, v: degreeVec(37.21128, -17.67415, -14.15251) },
        { t: 1.875, v: degreeVec(38.30529, -21.62827, -17.40292) },
        { t: 2, v: degreeVec(35, 0, 0) },
      ],
    },
    {
      part: 'head',
      target: 'position',
      keys: [
        { t: 0, v: posVec(0, -2, 0) },
        { t: 2, v: posVec(0, -2, 0) },
      ],
    },
    {
      part: 'left_ear',
      target: 'rotation',
      keys: [
        { t: 0, v: degreeVec(0, 0, -2.5) },
        { t: 0.25, v: degreeVec(0, 0, -15) },
        { t: 0.5, v: degreeVec(0, 0, -2.5) },
        { t: 0.75, v: degreeVec(0, 0, -15) },
        { t: 1, v: degreeVec(0, 0, -2.5) },
        { t: 1.25, v: degreeVec(0, 0, -15) },
        { t: 1.5, v: degreeVec(0, 0, -2.5) },
        { t: 1.75, v: degreeVec(0, 0, -15) },
        { t: 2, v: degreeVec(0, 0, -2.5) },
      ],
    },
    {
      part: 'right_ear',
      target: 'rotation',
      keys: [
        { t: 0, v: degreeVec(0, 0, 2.5) },
        { t: 0.25, v: degreeVec(0, 0, 15) },
        { t: 0.5, v: degreeVec(0, 0, 2.5) },
        { t: 0.75, v: degreeVec(0, 0, 15) },
        { t: 1, v: degreeVec(0, 0, 2.5) },
        { t: 1.25, v: degreeVec(0, 0, 15) },
        { t: 1.5, v: degreeVec(0, 0, 2.5) },
        { t: 1.75, v: degreeVec(0, 0, 15) },
        { t: 2, v: degreeVec(0, 0, 2.5) },
      ],
    },
    {
      part: 'nose',
      target: 'scale',
      keys: [
        { t: 0, v: scaleVec(1, 1, 1), interp: 'catmullrom' },
        { t: 0.0833, v: scaleVec(1, 1.5, 1), interp: 'catmullrom' },
        { t: 0.2083, v: scaleVec(1, 1, 1), interp: 'catmullrom' },
        { t: 0.375, v: scaleVec(1, 1, 1), interp: 'catmullrom' },
        { t: 0.4583, v: scaleVec(1, 2.5, 1), interp: 'catmullrom' },
        { t: 0.625, v: scaleVec(1, 1, 1), interp: 'catmullrom' },
        { t: 0.8333, v: scaleVec(1, 1, 1), interp: 'catmullrom' },
        { t: 0.9167, v: scaleVec(1, 2.5, 1), interp: 'catmullrom' },
        { t: 1.0833, v: scaleVec(1, 1, 1), interp: 'catmullrom' },
        { t: 1.2917, v: scaleVec(1, 1, 1), interp: 'catmullrom' },
        { t: 1.3333, v: scaleVec(1, 2.5, 1), interp: 'catmullrom' },
        { t: 1.5, v: scaleVec(1, 1, 1), interp: 'catmullrom' },
        { t: 1.625, v: scaleVec(1, 1, 1), interp: 'catmullrom' },
        { t: 1.6667, v: scaleVec(1, 3.5, 1), interp: 'catmullrom' },
        { t: 1.8333, v: scaleVec(1, 1, 1), interp: 'catmullrom' },
        { t: 2, v: scaleVec(1, 1, 1), interp: 'catmullrom' },
      ],
    },
  ],
};

/** 嗅探兽挖的动画（SnifferAnimation.SNIFFER_DIG，26.1.2）：数值照游戏的 posVec / degreeVec / scaleVec 写法录 */
const SNIFFER_DIG: KeyframeAnimationDef = {
  length: 8,
  looping: false,
  channels: [
    {
      part: 'body',
      target: 'rotation',
      keys: [
        { t: 0, v: degreeVec(0, 0, 0) },
        { t: 0.5, v: degreeVec(1.5, 0, 0) },
        { t: 1.3333, v: degreeVec(-5, 0, 0) },
        { t: 1.5, v: degreeVec(0, 0, 0) },
        { t: 2, v: degreeVec(0, 0, 0) },
        { t: 2.5, v: degreeVec(2.5, 0, 0) },
        { t: 3, v: degreeVec(0, 0, 0) },
        { t: 3.5, v: degreeVec(2.5, 0, 0) },
        { t: 4, v: degreeVec(0, 0, 0) },
        { t: 4.5, v: degreeVec(2.5, 0, 0) },
        { t: 5.6667, v: degreeVec(5, 0, 0) },
        { t: 5.8333, v: degreeVec(-2.5, 0, 0) },
        { t: 6, v: degreeVec(0, 0, 0) },
      ],
    },
    {
      part: 'body',
      target: 'position',
      keys: [
        { t: 0, v: posVec(0, 0, 0) },
        { t: 1.3333, v: posVec(0, 1, 0) },
        { t: 1.5, v: posVec(0, -7, 0) },
      ],
    },
    {
      part: 'body',
      target: 'scale',
      keys: [
        { t: 0, v: scaleVec(1, 1, 1) },
        { t: 1.5, v: scaleVec(1, 1, 1) },
        { t: 1.5417, v: scaleVec(1.04, 0.98, 1.02) },
        { t: 1.5833, v: scaleVec(1, 1, 1) },
      ],
    },
    {
      part: 'head',
      target: 'rotation',
      keys: [
        { t: 0, v: degreeVec(0, 0, 0), interp: 'catmullrom' },
        { t: 1.1667, v: degreeVec(10, 0, 0), interp: 'catmullrom' },
        { t: 1.4167, v: degreeVec(-10, 0, 0), interp: 'catmullrom' },
        { t: 1.5, v: degreeVec(0, 0, 0), interp: 'catmullrom' },
        { t: 1.5833, v: degreeVec(0, 0, 0), interp: 'catmullrom' },
        { t: 1.875, v: degreeVec(0, 0, 0), interp: 'catmullrom' },
        { t: 2.0833, v: degreeVec(0, 0, 0), interp: 'catmullrom' },
        { t: 2.5, v: degreeVec(47.5, 0, 0), interp: 'catmullrom' },
        { t: 2.6667, v: degreeVec(38.44, 0, 0), interp: 'catmullrom' },
        { t: 2.875, v: degreeVec(10.95951, 13.57454, -14.93501), interp: 'catmullrom' },
        { t: 3.2083, v: degreeVec(47.5, 0, 0), interp: 'catmullrom' },
        { t: 3.5833, v: degreeVec(55, 0, 0), interp: 'catmullrom' },
        { t: 3.7917, v: degreeVec(4.2932, -16.187, 10.90042), interp: 'catmullrom' },
        { t: 4.125, v: degreeVec(47.5, 0, 0), interp: 'catmullrom' },
        { t: 4.4167, v: degreeVec(54.71135, 7.98009, -5.56662), interp: 'catmullrom' },
        { t: 4.5, v: degreeVec(55.72895, -6.77684, 4.46197), interp: 'catmullrom' },
        { t: 4.5833, v: degreeVec(54.71135, 7.98009, -5.56662), interp: 'catmullrom' },
        { t: 4.6667, v: degreeVec(55.72895, -6.77684, 4.46197), interp: 'catmullrom' },
        { t: 4.75, v: degreeVec(54.71135, 7.98009, -5.56662), interp: 'catmullrom' },
        { t: 4.8333, v: degreeVec(55.72895, -6.77684, 4.46197), interp: 'catmullrom' },
        { t: 5, v: degreeVec(65, 0, 0), interp: 'catmullrom' },
        { t: 5.75, v: degreeVec(65, 0, 0), interp: 'catmullrom' },
        { t: 5.9167, v: degreeVec(-32.5, 0, 0), interp: 'catmullrom' },
        { t: 6.25, v: degreeVec(0, 0, 0) },
      ],
    },
    {
      part: 'head',
      target: 'position',
      keys: [
        { t: 0, v: posVec(0, 0, 0) },
        { t: 0.625, v: posVec(0, 0, 0) },
        { t: 1.375, v: posVec(0, 1, 0) },
        { t: 1.5, v: posVec(0, 1, 0) },
        { t: 1.5833, v: posVec(0, 1, 0) },
        { t: 1.875, v: posVec(0, 1, 0) },
        { t: 2.0833, v: posVec(0, 3, 0) },
        { t: 2.2917, v: posVec(0, 6, 0) },
        { t: 2.6667, v: posVec(0, 0, 0) },
        { t: 3.2083, v: posVec(0, 4, 0) },
        { t: 3.5833, v: posVec(0, 0, 0) },
        { t: 4.125, v: posVec(0, 4, 0) },
        { t: 5, v: posVec(0, 0, 0) },
        { t: 5.75, v: posVec(0, 1, 0) },
        { t: 6, v: posVec(0, 1.5, 0) },
        { t: 6.25, v: posVec(0, 1, 0) },
      ],
    },
    {
      part: 'left_ear',
      target: 'rotation',
      keys: [
        { t: 0, v: degreeVec(0, 0, -2.5) },
        { t: 1.25, v: degreeVec(0, 0, -2.5) },
        { t: 1.4167, v: degreeVec(0, 0, -50) },
        { t: 1.5833, v: degreeVec(0, 0, -30) },
        { t: 5.9167, v: degreeVec(0, 0, -30) },
        { t: 6.0833, v: degreeVec(0, 0, -65) },
        { t: 6.3333, v: degreeVec(0, 0, -30) },
      ],
    },
    {
      part: 'right_ear',
      target: 'rotation',
      keys: [
        { t: 0, v: degreeVec(0, 0, 2.5) },
        { t: 1.25, v: degreeVec(0, 0, 2.5) },
        { t: 1.4167, v: degreeVec(0, 0, 50) },
        { t: 1.5833, v: degreeVec(0, 0, 30) },
        { t: 5.9167, v: degreeVec(0, 0, 30) },
        { t: 6.0833, v: degreeVec(0, 0, 65) },
        { t: 6.3333, v: degreeVec(0, 0, 30) },
      ],
    },
    {
      part: 'right_front_leg',
      target: 'rotation',
      keys: [
        { t: 0, v: degreeVec(0, 0, 0) },
        { t: 1.2083, v: degreeVec(0, 0, 0) },
        { t: 1.375, v: degreeVec(0, 0, 90) },
      ],
    },
    {
      part: 'right_front_leg',
      target: 'position',
      keys: [
        { t: 0, v: posVec(0, 0, 0) },
        { t: 1.2083, v: posVec(0, 0, 0) },
        { t: 1.2917, v: posVec(-2, -0.75, 0) },
        { t: 1.375, v: posVec(-4, -5.5, 0) },
      ],
    },
    {
      part: 'right_mid_leg',
      target: 'rotation',
      keys: [
        { t: 0, v: degreeVec(0, 0, 0) },
        { t: 1.25, v: degreeVec(0, 0, 0) },
        { t: 1.4167, v: degreeVec(0, 0, 90) },
      ],
    },
    {
      part: 'right_mid_leg',
      target: 'position',
      keys: [
        { t: 0, v: posVec(0, 0, 0) },
        { t: 1.25, v: posVec(0, 0, 0) },
        { t: 1.3333, v: posVec(-2, -0.75, 0) },
        { t: 1.4167, v: posVec(-4, -5.5, 0) },
      ],
    },
    {
      part: 'right_hind_leg',
      target: 'rotation',
      keys: [
        { t: 0, v: degreeVec(0, 0, 0) },
        { t: 1.3333, v: degreeVec(0, 0, 0) },
        { t: 1.5, v: degreeVec(0, 0, 90) },
      ],
    },
    {
      part: 'right_hind_leg',
      target: 'position',
      keys: [
        { t: 0, v: posVec(0, 0, 0) },
        { t: 1.3333, v: posVec(0, 0, 0) },
        { t: 1.4167, v: posVec(-2, -0.75, 0) },
        { t: 1.5, v: posVec(-4, -5.5, 0) },
      ],
    },
    {
      part: 'left_front_leg',
      target: 'rotation',
      keys: [
        { t: 0, v: degreeVec(0, 0, 0) },
        { t: 1.2083, v: degreeVec(0, 0, 0) },
        { t: 1.375, v: degreeVec(0, 0, -90) },
      ],
    },
    {
      part: 'left_front_leg',
      target: 'position',
      keys: [
        { t: 0, v: posVec(0, 0, 0) },
        { t: 1.2083, v: posVec(0, 0, 0) },
        { t: 1.2917, v: posVec(2, -0.75, 0) },
        { t: 1.375, v: posVec(4, -5.5, 0) },
      ],
    },
    {
      part: 'left_mid_leg',
      target: 'rotation',
      keys: [
        { t: 0, v: degreeVec(0, 0, 0) },
        { t: 1.25, v: degreeVec(0, 0, 0) },
        { t: 1.4167, v: degreeVec(0, 0, -90) },
      ],
    },
    {
      part: 'left_mid_leg',
      target: 'position',
      keys: [
        { t: 0, v: posVec(0, 0, 0) },
        { t: 1.25, v: posVec(0, 0, 0) },
        { t: 1.3333, v: posVec(2, -0.75, 0) },
        { t: 1.4167, v: posVec(4, -5.5, 0) },
      ],
    },
    {
      part: 'left_hind_leg',
      target: 'rotation',
      keys: [
        { t: 0, v: degreeVec(0, 0, 0) },
        { t: 1.3333, v: degreeVec(0, 0, 0) },
        { t: 1.5, v: degreeVec(0, 0, -90) },
      ],
    },
    {
      part: 'left_hind_leg',
      target: 'position',
      keys: [
        { t: 0, v: posVec(0, 0, 0) },
        { t: 1.3333, v: posVec(0, 0, 0) },
        { t: 1.4167, v: posVec(2, -0.75, 0) },
        { t: 1.5, v: posVec(4, -5.5, 0) },
      ],
    },
  ],
};

/** 嗅探兽长嗅的动画（SnifferAnimation.SNIFFER_LONGSNIFF，26.1.2）：数值照游戏的 posVec / degreeVec / scaleVec 写法录 */
const SNIFFER_LONGSNIFF: KeyframeAnimationDef = {
  length: 1,
  looping: false,
  channels: [
    {
      part: 'nose',
      target: 'scale',
      keys: [
        { t: 0, v: scaleVec(1, 1, 1), interp: 'catmullrom' },
        { t: 0.0833, v: scaleVec(1, 0.7, 1), interp: 'catmullrom' },
        { t: 0.125, v: scaleVec(1, 3, 1), interp: 'catmullrom' },
        { t: 0.25, v: scaleVec(1, 3, 1), interp: 'catmullrom' },
        { t: 0.7083, v: scaleVec(1, 4, 1), interp: 'catmullrom' },
        { t: 0.8333, v: scaleVec(1, 1, 1), interp: 'catmullrom' },
        { t: 1, v: scaleVec(1, 1, 1), interp: 'catmullrom' },
      ],
    },
    {
      part: 'head',
      target: 'rotation',
      keys: [
        { t: 0, v: degreeVec(0, 0, 0) },
        { t: 0.125, v: degreeVec(-5, 0, 0) },
        { t: 0.875, v: degreeVec(-20, 0, 0) },
        { t: 1, v: degreeVec(0, 0, 0) },
      ],
    },
  ],
};

/** 嗅探兽站起来的动画（SnifferAnimation.SNIFFER_STAND_UP，26.1.2）：数值照游戏的 posVec / degreeVec / scaleVec 写法录 */
const SNIFFER_STAND_UP: KeyframeAnimationDef = {
  length: 3,
  looping: false,
  channels: [
    {
      part: 'body',
      target: 'rotation',
      keys: [
        { t: 0.25, v: degreeVec(0, 0, 0) },
        { t: 0.75, v: degreeVec(2.5, 0, 0) },
        { t: 1.5, v: degreeVec(-2.5, 0, 0) },
        { t: 1.7083, v: degreeVec(0, 0, 0) },
      ],
    },
    {
      part: 'body',
      target: 'position',
      keys: [
        { t: 0.25, v: posVec(0, -7, 0) },
        { t: 0.75, v: posVec(0, -7, 0) },
        { t: 1.5, v: posVec(0, 0, 0) },
        { t: 1.7083, v: posVec(0, 0, 0) },
      ],
    },
    {
      part: 'head',
      target: 'rotation',
      keys: [
        { t: 0, v: degreeVec(0, 0, 0) },
        { t: 0.3333, v: degreeVec(-5, 0, 0) },
        { t: 0.7083, v: degreeVec(0, 0, 0) },
        { t: 1, v: degreeVec(10, 0, 0) },
        { t: 1.375, v: degreeVec(0, 0, 0) },
      ],
    },
    {
      part: 'head',
      target: 'position',
      keys: [
        { t: 0, v: posVec(0, 1, 0) },
        { t: 1.375, v: posVec(0, 1, 0) },
      ],
    },
    {
      part: 'left_ear',
      target: 'rotation',
      keys: [
        { t: 0, v: degreeVec(0, 0, -30) },
        { t: 0.9167, v: degreeVec(0, 0, -30) },
        { t: 1.2083, v: degreeVec(0, 0, -5) },
      ],
    },
    {
      part: 'right_ear',
      target: 'rotation',
      keys: [
        { t: 0, v: degreeVec(0, 0, 30) },
        { t: 0.9167, v: degreeVec(0, 0, 30) },
        { t: 1.2083, v: degreeVec(0, 0, 5) },
      ],
    },
    {
      part: 'right_front_leg',
      target: 'rotation',
      keys: [
        { t: 0, v: degreeVec(0, 0, 90), interp: 'catmullrom' },
        { t: 0.4583, v: degreeVec(0, 0, 0), interp: 'catmullrom' },
      ],
    },
    {
      part: 'right_front_leg',
      target: 'position',
      keys: [
        { t: 0, v: posVec(-4, -5.5, 0), interp: 'catmullrom' },
        { t: 0.2083, v: posVec(6, -5.5, 0), interp: 'catmullrom' },
        { t: 0.4583, v: posVec(0, 0, 0), interp: 'catmullrom' },
      ],
    },
    {
      part: 'right_mid_leg',
      target: 'rotation',
      keys: [
        { t: 0.0833, v: degreeVec(0, 0, 90), interp: 'catmullrom' },
        { t: 0.5833, v: degreeVec(0, 0, 0), interp: 'catmullrom' },
      ],
    },
    {
      part: 'right_mid_leg',
      target: 'position',
      keys: [
        { t: 0.0833, v: posVec(-4, -5.5, 0), interp: 'catmullrom' },
        { t: 0.3333, v: posVec(6, -5.5, 0), interp: 'catmullrom' },
        { t: 0.5833, v: posVec(0, 0, 0), interp: 'catmullrom' },
      ],
    },
    {
      part: 'right_hind_leg',
      target: 'rotation',
      keys: [
        { t: 0.1667, v: degreeVec(0, 0, 90), interp: 'catmullrom' },
        { t: 0.6667, v: degreeVec(0, 0, 0), interp: 'catmullrom' },
      ],
    },
    {
      part: 'right_hind_leg',
      target: 'position',
      keys: [
        { t: 0.1667, v: posVec(-4, -5.5, 0), interp: 'catmullrom' },
        { t: 0.4167, v: posVec(6, -5.5, 0), interp: 'catmullrom' },
        { t: 0.6667, v: posVec(0, 0, 0), interp: 'catmullrom' },
      ],
    },
    {
      part: 'left_front_leg',
      target: 'rotation',
      keys: [
        { t: 0, v: degreeVec(0, 0, -90), interp: 'catmullrom' },
        { t: 0.4583, v: degreeVec(0, 0, 0), interp: 'catmullrom' },
      ],
    },
    {
      part: 'left_front_leg',
      target: 'position',
      keys: [
        { t: 0, v: posVec(4, -5.5, 0), interp: 'catmullrom' },
        { t: 0.2083, v: posVec(-6, -5.5, 0), interp: 'catmullrom' },
        { t: 0.4583, v: posVec(0, 0, 0), interp: 'catmullrom' },
      ],
    },
    {
      part: 'left_mid_leg',
      target: 'rotation',
      keys: [
        { t: 0.0833, v: degreeVec(0, 0, -90), interp: 'catmullrom' },
        { t: 0.5833, v: degreeVec(0, 0, 0), interp: 'catmullrom' },
      ],
    },
    {
      part: 'left_mid_leg',
      target: 'position',
      keys: [
        { t: 0.0833, v: posVec(4, -5.5, 0), interp: 'catmullrom' },
        { t: 0.3333, v: posVec(-6, -5.5, 0), interp: 'catmullrom' },
        { t: 0.5833, v: posVec(0, 0, 0), interp: 'catmullrom' },
      ],
    },
    {
      part: 'left_hind_leg',
      target: 'rotation',
      keys: [
        { t: 0.1667, v: degreeVec(0, 0, -90), interp: 'catmullrom' },
        { t: 0.6667, v: degreeVec(0, 0, 0), interp: 'catmullrom' },
      ],
    },
    {
      part: 'left_hind_leg',
      target: 'position',
      keys: [
        { t: 0.1667, v: posVec(4, -5.5, 0), interp: 'catmullrom' },
        { t: 0.4167, v: posVec(-6, -5.5, 0), interp: 'catmullrom' },
        { t: 0.6667, v: posVec(0, 0, 0), interp: 'catmullrom' },
      ],
    },
  ],
};

/** 嗅探兽高兴的动画（SnifferAnimation.SNIFFER_HAPPY，26.1.2）：数值照游戏的 posVec / degreeVec / scaleVec 写法录 */
const SNIFFER_HAPPY: KeyframeAnimationDef = {
  length: 2,
  looping: true,
  channels: [
    {
      part: 'head',
      target: 'rotation',
      keys: [
        { t: 0, v: degreeVec(0, 0, 0) },
        { t: 0.5, v: degreeVec(-32.00206, 19.3546, -11.70092), interp: 'catmullrom' },
        { t: 1, v: degreeVec(0, 0, 0), interp: 'catmullrom' },
        { t: 1.5, v: degreeVec(-32.00206, -19.3546, 11.70092), interp: 'catmullrom' },
        { t: 2, v: degreeVec(0, 0, 0), interp: 'catmullrom' },
      ],
    },
    {
      part: 'left_ear',
      target: 'rotation',
      keys: [
        { t: 0.5, v: degreeVec(0, 0, 0), interp: 'catmullrom' },
        { t: 0.75, v: degreeVec(0, 0, -67.5), interp: 'catmullrom' },
        { t: 0.9583, v: degreeVec(0, 0, 0), interp: 'catmullrom' },
        { t: 1.125, v: degreeVec(0, 0, -67.5), interp: 'catmullrom' },
        { t: 1.2917, v: degreeVec(0, 0, 0), interp: 'catmullrom' },
      ],
    },
    {
      part: 'right_ear',
      target: 'rotation',
      keys: [
        { t: 0.5, v: degreeVec(0, 0, 0), interp: 'catmullrom' },
        { t: 0.75, v: degreeVec(0, 0, 67.5), interp: 'catmullrom' },
        { t: 0.9583, v: degreeVec(0, 0, 0), interp: 'catmullrom' },
        { t: 1.125, v: degreeVec(0, 0, 67.5), interp: 'catmullrom' },
        { t: 1.2917, v: degreeVec(0, 0, 0), interp: 'catmullrom' },
      ],
    },
  ],
};

/** 嗅探兽闻到味道的动画（SnifferAnimation.SNIFFER_SNIFFSNIFF，26.1.2）：数值照游戏的 posVec / degreeVec / scaleVec 写法录 */
const SNIFFER_SNIFFSNIFF: KeyframeAnimationDef = {
  length: 8,
  looping: true,
  channels: [
    {
      part: 'nose',
      target: 'scale',
      keys: [
        { t: 0, v: scaleVec(1, 1, 1) },
        { t: 0.5417, v: scaleVec(1, 1, 1) },
        { t: 0.5833, v: scaleVec(1, 0.5, 1), interp: 'catmullrom' },
        { t: 0.6667, v: scaleVec(1, 2.5, 1), interp: 'catmullrom' },
        { t: 0.7917, v: scaleVec(1, 1, 1), interp: 'catmullrom' },
        { t: 0.9167, v: scaleVec(1, 1, 1), interp: 'catmullrom' },
        { t: 1, v: scaleVec(1, 3, 1), interp: 'catmullrom' },
        { t: 1.125, v: scaleVec(1, 1, 1) },
        { t: 2, v: scaleVec(1, 1, 1) },
      ],
    },
  ],
};

/** 嗅探兽（SnifferModel.createBodyLayer）：192 × 192；部件挂在 bone（y = 5）下：身子三块（毛、外扩 0.5 的苔藓、0 厚的肚皮）带头（耳朵、鼻子、下喙），六条腿 */
function snifferParts(): ModelPart[] {
  const leg = (name: string, uv: [number, number], x: number, z: number): ModelPart => ({ name, pivot: [x, 10, z], boxes: [box(uv, [-3.5, -1, -4], [7, 10, 8])] });
  return [
    {
      name: 'bone',
      pivot: [0, 5, 0],
      boxes: [],
      children: [
        {
          name: 'body',
          pivot: [0, 0, 0],
          boxes: [box([62, 68], [-12.5, -14, -20], [25, 29, 40]), box([62, 0], [-12.5, -14, -20], [25, 24, 40], { grow: 0.5 }), box([87, 68], [-12.5, 12, -20], [25, 0, 40])],
          children: [
            {
              name: 'head',
              pivot: [0, 6.5, -19.48],
              boxes: [box([8, 15], [-6.5, -7.5, -11.5], [13, 18, 11]), box([8, 4], [-6.5, 7.5, -11.5], [13, 0, 11])],
              children: [
                { name: 'left_ear', pivot: [6.51, -7.5, -4.51], boxes: [box([2, 0], [0, 0, -3], [1, 19, 7])] },
                { name: 'right_ear', pivot: [-6.51, -7.5, -4.51], boxes: [box([48, 0], [-1, 0, -3], [1, 19, 7])] },
                { name: 'nose', pivot: [0, -4.5, -11.5], boxes: [box([10, 45], [-6.5, -2, -9], [13, 2, 9])] },
                { name: 'lower_beak', pivot: [0, 2.5, -12.5], boxes: [box([10, 57], [-6.5, -7, -8], [13, 12, 9])] },
              ],
            },
          ],
        },
        leg('right_front_leg', [32, 87], -7.5, -15),
        leg('right_mid_leg', [32, 105], -7.5, 0),
        leg('right_hind_leg', [32, 123], -7.5, 15),
        leg('left_front_leg', [0, 87], 7.5, -15),
        leg('left_mid_leg', [0, 105], 7.5, 0),
        leg('left_hind_leg', [0, 123], 7.5, 15),
      ],
    },
  ];
}

/**
 * 嗅探兽的动作（SnifferModel.setupAnim）：头跟着 headPitch / headYaw；走路是关键帧（applyWalk 9 倍速、幅度乘 100，searching 时换成边走边嗅）；
 * dig、longSniff、standUp、happy、sniffSniff 是各自动画开始了多少 tick（0 是没在播），按这个顺序叠
 */
function snifferApply(c: Readonly<Record<string, number>>, p: Record<string, PartState>): void {
  head(c, p);
  applyWalkKeyframes((c.searching ?? 0) >= 0.5 ? SNIFFER_SNIFF_SEARCH : SNIFFER_WALK, c, 9, 100, p);
  const anims: [string, KeyframeAnimationDef][] = [
    ['dig', SNIFFER_DIG],
    ['longSniff', SNIFFER_LONGSNIFF],
    ['standUp', SNIFFER_STAND_UP],
    ['happy', SNIFFER_HAPPY],
    ['sniffSniff', SNIFFER_SNIFFSNIFF],
  ];
  for (const [k, a] of anims) {
    const t = c[k] ?? 0;
    if (t > 0) applyKeyframes(a, t / 20, p);
  }
}

/** 炽足兽（AdultStriderModel.createBodyLayer）：64 × 128；两条腿、身子（16×14×16），身子两侧各三片 0 厚的鬃毛（右边镜像） */
function striderParts(): ModelPart[] {
  const bristle = (name: string, uv: [number, number], pivot: Vec3, z: number, right: boolean): ModelPart => ({
    name,
    pivot,
    rotation: [0, 0, z],
    boxes: [box(uv, right ? [-12, 0, 0] : [0, 0, 0], [12, 0, 16], right ? { mirror: true } : {})],
  });
  return [
    { name: 'right_leg', pivot: [-4, 8, 0], boxes: [box([0, 32], [-2, 0, -2], [4, 16, 4])] },
    { name: 'left_leg', pivot: [4, 8, 0], boxes: [box([0, 55], [-2, 0, -2], [4, 16, 4])] },
    {
      name: 'body',
      pivot: [0, 1, 0],
      boxes: [box([0, 0], [-8, -6, -8], [16, 14, 16])],
      children: [
        bristle('right_bottom_bristle', [16, 65], [-8, 4, -8], -1.2217305, true),
        bristle('right_middle_bristle', [16, 49], [-8, -1, -8], -1.134464, true),
        bristle('right_top_bristle', [16, 33], [-8, -5, -8], -0.87266463, true),
        bristle('left_top_bristle', [16, 33], [8, -6, -8], 0.87266463, false),
        bristle('left_middle_bristle', [16, 49], [8, -2, -8], 1.134464, false),
        bristle('left_bottom_bristle', [16, 65], [8, 3, -8], 1.2217305, false),
      ],
    },
  ];
}

/**
 * 炽足兽的动作（StriderModel.setupAnim、AdultStriderModel.customAnimations）：身子跟着 headPitch / headYaw 转（ridden 时不转）；
 * 走路幅度 s = min(walkAmount, 0.25)：身子左右晃、上下颠（身子的 y 游戏一直设成 2 再减），两条腿前后、左右摆、上下；
 * 鬃毛跟着步子和 age 飘（上中下三片幅度 0.6、1.2、1.3）
 */
function striderApply(c: Readonly<Record<string, number>>, p: Record<string, PartState>): void {
  const w = c.walk ?? 0;
  const sp = Math.min(c.walkAmount ?? 0, 0.25);
  const age = c.age ?? 0;
  const body = p.body!;
  const ll = p.left_leg!;
  const rl = p.right_leg!;
  const ridden = (c.ridden ?? 0) >= 0.5;
  body.rotation[0] = ridden ? 0 : (c.headPitch ?? 0) * deg;
  body.rotation[1] = ridden ? 0 : (c.headYaw ?? 0) * deg;
  body.rotation[2] = 0.1 * Math.sin(w * 1.5) * 4 * sp;
  ll.rotation[0] = Math.sin(w * 1.5 * 0.5) * 2 * sp;
  rl.rotation[0] = Math.sin(w * 1.5 * 0.5 + PI) * 2 * sp;
  ll.rotation[2] = (PI / 18) * Math.cos(w * 1.5 * 0.5) * sp;
  rl.rotation[2] = (PI / 18) * Math.cos(w * 1.5 * 0.5 + PI) * sp;
  const flow = Math.cos(w * 1.5 + PI) * sp;
  for (const side of ['right', 'left']) {
    const sign = side === 'right' ? -1 : 1;
    const top = p[side + '_top_bristle']!;
    const mid = p[side + '_middle_bristle']!;
    const bot = p[side + '_bottom_bristle']!;
    top.rotation[2] = sign * 0.87266463 + flow * 0.6 + 0.1 * Math.sin(age * 0.4);
    mid.rotation[2] = sign * 1.134464 + flow * 1.2 + 0.1 * Math.sin(age * 0.2);
    bot.rotation[2] = sign * 1.2217305 + flow * 1.3 + 0.05 * Math.sin(age * -0.4);
  }
  body.position[1] = 2 - 2 * Math.cos(w * 1.5) * 2 * sp;
  ll.position[1] = 8 + 2 * Math.sin(w * 1.5 * 0.5 + PI) * 2 * sp;
  rl.position[1] = 8 + 2 * Math.sin(w * 1.5 * 0.5) * 2 * sp;
}

/**
 * 快乐恶魂（HappyGhastModel.createBodyLayer）：64 × 64，16 × 16 × 16 的身子挂九条触手；整体按 MeshTransformer.scaling(4) 放大（只改根部件，写在 space.scale）。
 * 挽具（HappyGhastHarnessModel）是另一套部件：harness（16 × 16 × 16，枢轴在脚底）、goggles（16 × 5 × 5，外扩 0.15），本体里留着空部件，长方体在挽具层上
 */
function happyGhastParts(harnessed: boolean): ModelPart[] {
  const tentacles: [number, number, number][] = [
    [-3.75, -5, 5],
    [1.25, -5, 7],
    [6.25, -5, 4],
    [-6.25, 0, 5],
    [-1.25, 0, 5],
    [3.75, 0, 7],
    [-3.75, 5, 8],
    [1.25, 5, 8],
    [6.25, 5, 5],
  ];
  return [
    {
      name: 'body',
      pivot: [0, 16, 0],
      // 套着挽具时身子缩到 0.9375（HappyGhastModel.setupAnim）
      ...(harnessed ? { scale: 0.9375 } : {}),
      boxes: [box([0, 0], [-8, -8, -8], [16, 16, 16])],
      children: tentacles.map(([x, z, len], i): ModelPart => ({ name: `tentacle${i}`, pivot: [x, 7, z], boxes: [box([0, 0], [-1, 0, -1], [2, len, 2])] })),
    },
    { name: 'harness', pivot: [0, 24, 0], boxes: [] },
    { name: 'goggles', pivot: [0, 14, -5.5], boxes: [] },
  ];
}

const HAPPY_GHAST_HARNESS: Readonly<Record<string, readonly ModelBox[]>> = {
  harness: [box([0, 0], [-8, -16, -8], [16, 16, 16])],
  goggles: [box([0, 32], [-8, -2.5, -2.5], [16, 5, 5], { grow: 0.15 })],
};

/** allay（AllayModel.createBodyLayer）：32 × 32，部件挂在 root（y = 23.5）下：头 5×5×5、身子两层（下面那层缩 0.2）、两只手（缩 0.01）、两片 0 厚的翅膀 */
function allayParts(): ModelPart[] {
  return [
    {
      name: 'root',
      pivot: [0, 23.5, 0],
      boxes: [],
      children: [
        { name: 'head', pivot: [0, -3.99, 0], boxes: [box([0, 0], [-2.5, -5, -2.5], [5, 5, 5])] },
        {
          name: 'body',
          pivot: [0, -4, 0],
          boxes: [box([0, 10], [-1.5, 0, -1], [3, 4, 2]), box([0, 16], [-1.5, 0, -1], [3, 5, 2], { grow: -0.2 })],
          children: [
            { name: 'right_arm', pivot: [-1.75, 0.5, 0], boxes: [box([23, 0], [-0.75, -0.5, -1], [1, 4, 2], { grow: -0.01 })] },
            { name: 'left_arm', pivot: [1.75, 0.5, 0], boxes: [box([23, 6], [-0.25, -0.5, -1], [1, 4, 2], { grow: -0.01 })] },
            { name: 'right_wing', pivot: [-0.5, 0, 0.6], boxes: [box([16, 14], [0, 1, 0], [0, 5, 8])] },
            { name: 'left_wing', pivot: [0.5, 0, 0.6], boxes: [box([16, 14], [0, 1, 0], [0, 5, 8])] },
          ],
        },
      ],
    },
  ];
}

/**
 * allay 的动作（AllayModel.setupAnim）：翅膀按 age 扇（cos(age·20° + walk)·0.15π + walkAmount），飞得快（walkAmount / 0.3）时身子前倾 π/4、
 * 翅膀收平；不飞时整个上下浮（cos(age·9°)·0.25），手臂按 age 摆；holding（0–1）是抬手拿东西；
 * dancing 时整个左右晃、头歪（cos(age·8° + walkAmount)），spinning（0–1）是转圈的进度（root 绕 y 转 4π·spinning，晃和歪随之减弱）
 */
function allayApply(c: Readonly<Record<string, number>>, p: Record<string, PartState>): void {
  const age = c.age ?? 0;
  const speed = c.walkAmount ?? 0;
  const flap = Math.cos(age * 20 * deg + (c.walk ?? 0)) * PI * 0.15 + speed;
  const bob = age * 9 * deg;
  const fly = Math.min(speed / 0.3, 1);
  const idle = 1 - fly;
  const hold = clamp01(c.holding);
  const root = p.root!;
  const hd = p.head!;
  if ((c.dancing ?? 0) >= 0.5) {
    const ds = age * 8 * deg + speed;
    const spin = clamp01(c.spinning);
    if (spin > 0) root.rotation[1] = PI * 4 * spin;
    root.rotation[2] = Math.cos(ds) * 16 * deg * (1 - spin);
    hd.rotation[1] = Math.cos(ds) * 30 * deg * (1 - spin);
    hd.rotation[2] = Math.cos(ds) * 14 * deg * (1 - spin);
  } else head(c, p);
  for (const [side, sign] of [['right', -1], ['left', 1]] as const) {
    const wing = p[side + '_wing']!;
    wing.rotation[0] = 0.43633232 * (1 - fly);
    wing.rotation[1] = sign * (PI / 4) - sign * flap;
  }
  p.body!.rotation[0] = fly * (PI / 4);
  const armX = hold * (-PI / 3 + (-1.134464 + PI / 3) * fly);
  root.position[1] += Math.cos(bob) * 0.25 * idle;
  const armBob = 0.43633232 - Math.cos(bob + (PI * 3) / 2) * PI * 0.075 * idle * (1 - hold);
  p.right_arm!.rotation = [armX, 0.27925268 * hold, armBob];
  p.left_arm!.rotation = [armX, -0.27925268 * hold, -armBob];
}

/** 铜傀儡走的动画（CopperGolemAnimation.COPPER_GOLEM_WALK，26.1.2）：数值照游戏的 posVec / degreeVec / scaleVec 写法录 */
const COPPER_GOLEM_WALK: KeyframeAnimationDef = {
  length: 0.8333,
  looping: true,
  channels: [
    {
      part: 'body',
      target: 'rotation',
      keys: [
        { t: 0, v: degreeVec(10, 15, 0), interp: 'catmullrom' },
        { t: 0.2083, v: degreeVec(10, -1.87, -10), interp: 'catmullrom' },
        { t: 0.4167, v: degreeVec(10, -15, 0), interp: 'catmullrom' },
        { t: 0.625, v: degreeVec(10, -0.82, 10), interp: 'catmullrom' },
        { t: 0.8333, v: degreeVec(10, 15, 0), interp: 'catmullrom' },
      ],
    },
    {
      part: 'head',
      target: 'rotation',
      keys: [
        { t: 0, v: degreeVec(-10, 0, 0), interp: 'catmullrom' },
        { t: 0.2083, v: degreeVec(-10, 1.87, 10), interp: 'catmullrom' },
        { t: 0.4167, v: degreeVec(-10, 0, 0), interp: 'catmullrom' },
        { t: 0.625, v: degreeVec(-10, 0.82, -10), interp: 'catmullrom' },
        { t: 0.8333, v: degreeVec(-10, 0, 0), interp: 'catmullrom' },
      ],
    },
    {
      part: 'right_arm',
      target: 'rotation',
      keys: [
        { t: 0, v: degreeVec(70, 0, 0), interp: 'catmullrom' },
        { t: 0.4167, v: degreeVec(-80, 0, 0), interp: 'catmullrom' },
        { t: 0.8333, v: degreeVec(70, 0, 0), interp: 'catmullrom' },
      ],
    },
    {
      part: 'left_arm',
      target: 'rotation',
      keys: [
        { t: 0, v: degreeVec(-80, 0, 0), interp: 'catmullrom' },
        { t: 0.4167, v: degreeVec(70, 0, 0), interp: 'catmullrom' },
        { t: 0.8333, v: degreeVec(-80, 0, 0), interp: 'catmullrom' },
      ],
    },
    {
      part: 'right_leg',
      target: 'rotation',
      keys: [
        { t: 0, v: degreeVec(-60, 0, 0), interp: 'catmullrom' },
        { t: 0.4167, v: degreeVec(60, 0, 0), interp: 'catmullrom' },
        { t: 0.8333, v: degreeVec(-60, 0, 0), interp: 'catmullrom' },
      ],
    },
    {
      part: 'left_leg',
      target: 'rotation',
      keys: [
        { t: 0, v: degreeVec(60, 0, 0), interp: 'catmullrom' },
        { t: 0.4167, v: degreeVec(-60, 0, 0), interp: 'catmullrom' },
        { t: 0.8333, v: degreeVec(60, 0, 0), interp: 'catmullrom' },
      ],
    },
  ],
};

/** 铜傀儡拿着东西走的动画（CopperGolemAnimation.COPPER_GOLEM_WALK_ITEM，26.1.2）：数值照游戏的 posVec / degreeVec / scaleVec 写法录 */
const COPPER_GOLEM_WALK_ITEM: KeyframeAnimationDef = {
  length: 0.8333,
  looping: true,
  channels: [
    {
      part: 'body',
      target: 'rotation',
      keys: [
        { t: 0, v: degreeVec(10, 7.5, 0), interp: 'catmullrom' },
        { t: 0.2083, v: degreeVec(10, -1.87, -5), interp: 'catmullrom' },
        { t: 0.4167, v: degreeVec(10, -7.5, 0), interp: 'catmullrom' },
        { t: 0.625, v: degreeVec(10, -0.82, 5), interp: 'catmullrom' },
        { t: 0.8333, v: degreeVec(10, 7.5, 0), interp: 'catmullrom' },
      ],
    },
    {
      part: 'head',
      target: 'rotation',
      keys: [
        { t: 0, v: degreeVec(-10, 0, 0), interp: 'catmullrom' },
        { t: 0.2083, v: degreeVec(-10, 1.87, 10), interp: 'catmullrom' },
        { t: 0.4167, v: degreeVec(-10, 0, 0), interp: 'catmullrom' },
        { t: 0.625, v: degreeVec(-10, 0.82, -10), interp: 'catmullrom' },
        { t: 0.8333, v: degreeVec(-10, 0, 0), interp: 'catmullrom' },
      ],
    },
    {
      part: 'right_arm',
      target: 'rotation',
      keys: [
        { t: 0, v: degreeVec(-59.78638, -6.49053, -3.76613) },
      ],
    },
    {
      part: 'left_arm',
      target: 'rotation',
      keys: [
        { t: 0, v: degreeVec(-59.78638, 6.49053, 3.76613) },
      ],
    },
    {
      part: 'left_arm',
      target: 'position',
      keys: [
        { t: 0, v: posVec(-0.21129, -0.0212, -0.07004) },
      ],
    },
    {
      part: 'right_leg',
      target: 'rotation',
      keys: [
        { t: 0, v: degreeVec(-30, 0, 0), interp: 'catmullrom' },
        { t: 0.4167, v: degreeVec(30, 0, 0), interp: 'catmullrom' },
        { t: 0.8333, v: degreeVec(-30, 0, 0), interp: 'catmullrom' },
      ],
    },
    {
      part: 'left_leg',
      target: 'rotation',
      keys: [
        { t: 0, v: degreeVec(30, 0, 0), interp: 'catmullrom' },
        { t: 0.4167, v: degreeVec(-30, 0, 0), interp: 'catmullrom' },
        { t: 0.8333, v: degreeVec(30, 0, 0), interp: 'catmullrom' },
      ],
    },
  ],
};

/** 铜傀儡待机（转头看看）的动画（CopperGolemAnimation.COPPER_GOLEM_IDLE，26.1.2）：数值照游戏的 posVec / degreeVec / scaleVec 写法录 */
const COPPER_GOLEM_IDLE: KeyframeAnimationDef = {
  length: 3.5,
  looping: false,
  channels: [
    {
      part: 'body',
      target: 'rotation',
      keys: [
        { t: 0, v: degreeVec(0, 0, 0) },
        { t: 0.125, v: degreeVec(0, -35, 0) },
        { t: 0.5, v: degreeVec(0, -35, 0) },
        { t: 0.625, v: degreeVec(0, 35, 0) },
        { t: 1.2083, v: degreeVec(0, 35, 0) },
        { t: 2.7083, v: degreeVec(0, 35, 0) },
        { t: 3, v: degreeVec(0, 0, 0) },
        { t: 3.5, v: degreeVec(0, 0, 0) },
      ],
    },
    {
      part: 'head',
      target: 'rotation',
      keys: [
        { t: 0, v: degreeVec(0, 0, 0) },
        { t: 0.125, v: degreeVec(0, 0, 0) },
        { t: 0.5, v: degreeVec(0, 0, 0) },
        { t: 0.625, v: degreeVec(0, 0, 0) },
        { t: 1.2083, v: degreeVec(0, 0, 0) },
        { t: 1.5, v: degreeVec(0, 300, 0) },
        { t: 1.6667, v: degreeVec(0, 300, 0) },
        { t: 1.75, v: degreeVec(-25, 300, 0) },
        { t: 2.7083, v: degreeVec(-25, 300, 0) },
        { t: 3, v: degreeVec(0, 360, 0) },
        { t: 3.5, v: degreeVec(0, 360, 0) },
      ],
    },
  ],
};

/** 铜傀儡空手开箱子拿到东西的动画（CopperGolemAnimation.COPPER_GOLEM_CHEST_INTERACTION_NOITEM_GET，26.1.2）：数值照游戏的 posVec / degreeVec / scaleVec 写法录 */
const COPPER_GOLEM_CHEST_INTERACTION_NOITEM_GET: KeyframeAnimationDef = {
  length: 3,
  looping: true,
  channels: [
    {
      part: 'body',
      target: 'rotation',
      keys: [
        { t: 0, v: degreeVec(0, 0, 0) },
        { t: 0.125, v: degreeVec(0, 0, 0) },
        { t: 0.1667, v: degreeVec(18, 0, 0) },
        { t: 0.2917, v: degreeVec(24, 0, 0) },
        { t: 0.375, v: degreeVec(15, 0, 0) },
        { t: 0.4167, v: degreeVec(12.5, 0, 0) },
        { t: 0.5833, v: degreeVec(12.5, 0, 0) },
        { t: 0.75, v: degreeVec(12.5, 0, 0) },
        { t: 0.8333, v: degreeVec(14.72765, -31.63886, -7.85085) },
        { t: 0.9167, v: degreeVec(14.72765, -31.63886, -7.85085) },
        { t: 1.0417, v: degreeVec(14.72765, -31.63886, -7.85085) },
        { t: 1.2917, v: degreeVec(13.92716, 26.80536, 6.38918) },
        { t: 1.625, v: degreeVec(13.93, 26.81, 6.39) },
        { t: 1.6667, v: degreeVec(21.43, 26.81, 6.39) },
        { t: 1.7917, v: degreeVec(21.43, 26.81, 6.39) },
        { t: 1.8333, v: degreeVec(13.93, 26.81, 6.39) },
        { t: 2.0417, v: degreeVec(13.93, 26.81, 6.39) },
        { t: 2.125, v: degreeVec(12.40725, 0, 0.00783) },
        { t: 2.1667, v: degreeVec(0, 0, 0) },
        { t: 2.25, v: degreeVec(0, 0, 0) },
        { t: 2.2917, v: degreeVec(0, 0, 0) },
        { t: 2.375, v: degreeVec(15, 0, 0) },
        { t: 2.4167, v: degreeVec(17.5, 0, 0) },
        { t: 2.4583, v: degreeVec(22.5, 0, 0) },
        { t: 2.625, v: degreeVec(24.14867, -20.70481, -9.00717) },
        { t: 2.7083, v: degreeVec(24.14867, -20.70481, -9.00717) },
        { t: 2.75, v: degreeVec(22.5, 0, 0) },
        { t: 2.7917, v: degreeVec(0, 0, 0) },
        { t: 2.9583, v: degreeVec(0, 0, 0) },
      ],
    },
    {
      part: 'body',
      target: 'position',
      keys: [
        { t: 0, v: posVec(0, 0, 0) },
        { t: 0.125, v: posVec(0, 0, 0) },
        { t: 0.2083, v: posVec(0, 0.6, 0) },
        { t: 0.4167, v: posVec(0, 0.5, 0) },
        { t: 1.625, v: posVec(0, 0.4, 0) },
        { t: 1.6667, v: posVec(-0.01805, 0.88303, -0.09783) },
        { t: 1.7917, v: posVec(-0.01805, 0.88303, -0.09783) },
        { t: 1.8333, v: posVec(0, 0.6, 0) },
        { t: 2.0417, v: posVec(0, 0.6, 0) },
        { t: 2.1667, v: posVec(0, 0, 0) },
        { t: 2.25, v: posVec(0, 0, 0) },
        { t: 2.2917, v: posVec(0, 0, 0) },
        { t: 2.625, v: posVec(0, 0.46194, -0.19134) },
        { t: 2.7083, v: posVec(0, 0.46194, -0.19134) },
        { t: 2.7917, v: posVec(0, 0, 0) },
        { t: 2.9583, v: posVec(0, 0, 0) },
      ],
    },
    {
      part: 'head',
      target: 'rotation',
      keys: [
        { t: 0, v: degreeVec(0, 0, 0) },
        { t: 0.125, v: degreeVec(0, 0, 0) },
        { t: 0.1667, v: degreeVec(-20, 0, 0) },
        { t: 0.2083, v: degreeVec(-20, 0, 0) },
        { t: 0.25, v: degreeVec(-2.5, 0, 0) },
        { t: 0.2917, v: degreeVec(-5, 0, 0) },
        { t: 0.375, v: degreeVec(0, 0, 0) },
        { t: 0.4167, v: degreeVec(0, 0, 0) },
        { t: 0.5833, v: degreeVec(0, 0, 0) },
        { t: 0.6667, v: degreeVec(0, -20, 0) },
        { t: 0.75, v: degreeVec(0, -20, 0) },
        { t: 0.8333, v: degreeVec(0, 10, 0) },
        { t: 1.0417, v: degreeVec(0, 10, 0) },
        { t: 1.1667, v: degreeVec(0, 10, 0) },
        { t: 1.2083, v: degreeVec(0, 27.5, 0) },
        { t: 1.2917, v: degreeVec(0, 0, 0) },
        { t: 1.4167, v: degreeVec(0, 0, 0) },
        { t: 1.4583, v: degreeVec(0, 0, 0) },
        { t: 1.5, v: degreeVec(0, 0, 0) },
        { t: 1.5833, v: degreeVec(0, 0, 0) },
        { t: 1.625, v: degreeVec(0, -2.5, 0) },
        { t: 1.6667, v: degreeVec(10.16381, -16.71134, -6.35306) },
        { t: 1.8333, v: degreeVec(10.16381, -16.71134, -6.35306) },
        { t: 1.9167, v: degreeVec(10.16381, -16.71134, -6.35306) },
        { t: 1.9583, v: degreeVec(10.16381, -16.71134, -6.35306) },
        { t: 2, v: degreeVec(5.16381, -16.71134, -6.35306) },
        { t: 2.0417, v: degreeVec(0.16381, -16.71134, -6.35306) },
        { t: 2.0833, v: degreeVec(0.15732, -4.21139, -6.31751) },
        { t: 2.125, v: degreeVec(0.07901, 5.3943, -3.15187) },
        { t: 2.1667, v: degreeVec(0, 7.5, 0) },
        { t: 2.2917, v: degreeVec(4.53867, 7.47675, 0.59181) },
        { t: 2.3333, v: degreeVec(-2.53852, 9.99038, -0.44067) },
        { t: 2.4167, v: degreeVec(-12.68664, 9.76061, -2.18558) },
        { t: 2.625, v: degreeVec(-15.19938, 22.36971, -3.52259) },
        { t: 2.6667, v: degreeVec(-3.02173, 22.37156, -2.41802) },
        { t: 2.7083, v: degreeVec(-0.52173, 22.37156, -2.41802) },
        { t: 2.75, v: degreeVec(-12.40598, -0.4674, -1.79838) },
        { t: 2.8333, v: degreeVec(0, 0, 0) },
        { t: 2.9583, v: degreeVec(0, 0, 0) },
      ],
    },
    {
      part: 'head',
      target: 'position',
      keys: [
        { t: 0, v: posVec(0, 0, 0) },
        { t: 0.125, v: posVec(0, 0, 0) },
        { t: 0.1667, v: posVec(0, -0.15451, 0.47553) },
        { t: 0.25, v: posVec(0, 0, 0) },
        { t: 0.4167, v: posVec(0, 0, 0) },
        { t: 1.0417, v: posVec(0, 0, 0) },
        { t: 1.1667, v: posVec(0, 0, 0) },
        { t: 1.2917, v: posVec(0, 0, 0) },
        { t: 1.4167, v: posVec(0, 0, 0) },
        { t: 1.4583, v: posVec(0, 0, 0) },
        { t: 1.5, v: posVec(0, 0, 0) },
        { t: 1.5833, v: posVec(0, 0, 0) },
        { t: 1.625, v: posVec(0, 0, 0) },
        { t: 1.6667, v: posVec(-0.22438, 0.82319, -1.27252) },
        { t: 1.8333, v: posVec(-0.22438, 0.82319, -1.27252) },
        { t: 1.9167, v: posVec(-0.22438, 0.82319, -1.27252) },
        { t: 1.9583, v: posVec(-0.52521, 0.96725, -0.32978) },
        { t: 2, v: posVec(-0.52521, 0.96725, -0.32978) },
        { t: 2.0417, v: posVec(-0.5345, 1.16541, -0.37206) },
        { t: 2.0833, v: posVec(-0.5345, 1.16541, -0.37206) },
        { t: 2.1667, v: posVec(0, 0, 0) },
        { t: 2.3333, v: posVec(0, 0, 0) },
        { t: 2.625, v: posVec(0, 0, 0) },
        { t: 2.8333, v: posVec(0, 0, 0) },
        { t: 2.9583, v: posVec(0, 0, 0) },
      ],
    },
    {
      part: 'right_arm',
      target: 'rotation',
      keys: [
        { t: 0, v: degreeVec(0, 0, 0) },
        { t: 0.125, v: degreeVec(0, 0, 0) },
        { t: 0.1667, v: degreeVec(-7.38733, 1.29876, 9.91615) },
        { t: 0.2917, v: degreeVec(-7.38733, 1.29876, 9.91615) },
        { t: 0.375, v: degreeVec(10, 0, 32.5) },
        { t: 0.4167, v: degreeVec(-34.55418, 11.73507, 36.8361) },
        { t: 0.4583, v: degreeVec(-82.47403, 17.82361, 2.17224) },
        { t: 0.5, v: degreeVec(-85.08388, 14.26971, 1.99595) },
        { t: 0.5417, v: degreeVec(-85.16266, 13.19102, 2.43976) },
        { t: 0.5833, v: degreeVec(-92.79, 0.73, 1.39) },
        { t: 0.75, v: degreeVec(-92.79, 0.73, 1.39) },
        { t: 0.8333, v: degreeVec(-95.83405, 33.18639, -0.40081) },
        { t: 1.25, v: degreeVec(-95.83, 33.19, -0.4) },
        { t: 1.2917, v: degreeVec(-98.33, 33.19, -0.4) },
        { t: 1.5417, v: degreeVec(-56.46674, 3.3853, 14.45894) },
        { t: 1.6667, v: degreeVec(-56.46674, 3.3853, 14.45894) },
        { t: 1.8333, v: degreeVec(-56.46674, 3.3853, 14.45894) },
        { t: 2, v: degreeVec(-56.46674, 3.3853, 14.45894) },
        { t: 2.0417, v: degreeVec(-56.46674, 3.3853, 14.45894) },
        { t: 2.1667, v: degreeVec(-84.12204, 8.95753, 14.11779) },
        { t: 2.2083, v: degreeVec(-84.12204, 8.95753, 14.11779) },
        { t: 2.25, v: degreeVec(-93.6065, 13.90544, 15.98524) },
        { t: 2.3333, v: degreeVec(-124.48661, 66.29146, -7.28605) },
        { t: 2.375, v: degreeVec(-129.4866, 66.29146, -7.28605) },
        { t: 2.4167, v: degreeVec(-108.91607, 1.79762, 20.93924) },
        { t: 2.5, v: degreeVec(-102.18303, 4.35881, 17.40962) },
        { t: 2.5417, v: degreeVec(-98.33642, -0.70114, 4.09322) },
        { t: 2.625, v: degreeVec(-98.39385, 6.71929, 3.00137) },
        { t: 2.6667, v: degreeVec(-98.33981, 1.77244, 3.7307) },
        { t: 2.7083, v: degreeVec(-100.70987, 3.48829, 7.1138) },
        { t: 2.75, v: degreeVec(-97.95, 6.92, 13.88) },
        { t: 2.7917, v: degreeVec(-87.95, 6.92, 13.88) },
        { t: 2.8333, v: degreeVec(-97.95, 6.92, 13.88) },
        { t: 2.875, v: degreeVec(-102.95, 6.92, 13.88) },
        { t: 2.9167, v: degreeVec(-76.475, 3.46, 6.94) },
        { t: 2.9583, v: degreeVec(-26.475, 3.46, 6.94) },
        { t: 3, v: degreeVec(0, 0, 0) },
      ],
    },
    {
      part: 'right_arm',
      target: 'position',
      keys: [
        { t: 0, v: posVec(0, 0, 0) },
        { t: 0.125, v: posVec(0, 0, 0) },
        { t: 0.2917, v: posVec(0, 0, 0) },
        { t: 0.375, v: posVec(0, 0, 0) },
        { t: 0.5833, v: posVec(0, 0, 0) },
        { t: 0.75, v: posVec(0, 0, 0) },
        { t: 0.8333, v: posVec(0.25358, -0.20153, 2.21248) },
        { t: 1.25, v: posVec(0.25, -0.2, 2.21) },
        { t: 1.2917, v: posVec(0.25, -0.2, 2.21) },
        { t: 1.5417, v: posVec(-0.26323, -1.46323, 0.66566) },
        { t: 1.6667, v: posVec(-0.26323, -1.46323, 0.66566) },
        { t: 1.8333, v: posVec(-0.26323, -1.46323, 0.66566) },
        { t: 2, v: posVec(-0.26323, -1.46323, 0.66566) },
        { t: 2.0417, v: posVec(-0.26323, -1.46323, 0.66566) },
        { t: 2.25, v: posVec(-0.51, -0.38, 0.8) },
        { t: 2.3333, v: posVec(-0.51, -0.38, 0.8) },
        { t: 2.375, v: posVec(-0.51, -0.38, 0.8) },
        { t: 2.4167, v: posVec(-2.14094, 0.69619, 1.23422) },
        { t: 2.4583, v: posVec(-0.97932, 0.38244, 0.12884) },
        { t: 2.5417, v: posVec(-1.55232, 1.79904, 0.37956) },
        { t: 2.625, v: posVec(-1.53125, 1.64598, 1.41168) },
        { t: 2.6667, v: posVec(-1.57256, 1.05375, 1.32469) },
        { t: 2.75, v: posVec(-1.33, 0.16, 1.02) },
        { t: 2.7917, v: posVec(-1.33, 0.16, 1.02) },
        { t: 2.8333, v: posVec(-1.33, 0.16, 1.02) },
        { t: 2.875, v: posVec(-1.33, 0.16, 1.02) },
        { t: 2.9167, v: posVec(-0.5748, 0.38848, 1.45646) },
        { t: 2.9583, v: posVec(-0.67, 0.08, 0.51) },
        { t: 3, v: posVec(0, 0, 0) },
      ],
    },
    {
      part: 'left_arm',
      target: 'rotation',
      keys: [
        { t: 0, v: degreeVec(0, 0, 0) },
        { t: 0.125, v: degreeVec(0, 0, 0) },
        { t: 0.2083, v: degreeVec(25, 0, -37.5) },
        { t: 0.25, v: degreeVec(-21.59341, -12.60837, -45.69252) },
        { t: 0.2917, v: degreeVec(-120.7755, -5.21988, -2.02064) },
        { t: 0.375, v: degreeVec(-98.27419, -1.79323, -1.15048) },
        { t: 0.4167, v: degreeVec(-93.27, -1.79, -1.15) },
        { t: 0.5417, v: degreeVec(-93.27419, -1.79323, -1.15048) },
        { t: 0.5833, v: degreeVec(-93.55693, -22.3224, 3.64383) },
        { t: 0.7083, v: degreeVec(-93.55693, -22.3224, 3.64383) },
        { t: 1.1667, v: degreeVec(-93.55693, -22.3224, 3.64383) },
        { t: 1.2083, v: degreeVec(-95.75, -2.42, 5.97) },
        { t: 1.25, v: degreeVec(-98.4029, -17.39503, 6.85104) },
        { t: 1.2917, v: degreeVec(-101.24523, -29.87096, 7.69993) },
        { t: 1.5833, v: degreeVec(-101.25, -29.87, 7.7) },
        { t: 1.6667, v: degreeVec(-88.17772, -42.09094, 10.96195) },
        { t: 1.8333, v: degreeVec(-88.17772, -42.09094, 10.96195) },
        { t: 1.9583, v: degreeVec(-88.17772, -42.09094, 10.96195) },
        { t: 2.1667, v: degreeVec(-88.17772, -42.09094, 10.96195) },
        { t: 2.2083, v: degreeVec(-88.58526, -17.10045, 11.7676) },
        { t: 2.3333, v: degreeVec(-88.59, -17.1, 11.77) },
        { t: 2.4167, v: degreeVec(-46.59531, -16.13694, -3.85578) },
        { t: 2.5, v: degreeVec(-24.5317, -19.0214, -13.70805) },
        { t: 2.8333, v: degreeVec(0, 0, 0) },
        { t: 2.9583, v: degreeVec(0, 0, 0) },
      ],
    },
    {
      part: 'left_arm',
      target: 'position',
      keys: [
        { t: 0, v: posVec(0, 0, 0) },
        { t: 0.125, v: posVec(0, 0, 0) },
        { t: 0.2083, v: posVec(0, 0, 0) },
        { t: 0.4167, v: posVec(0, 0, 0) },
        { t: 1.2083, v: posVec(0, 0, 0) },
        { t: 1.5833, v: posVec(0, 0, 0) },
        { t: 1.6667, v: posVec(-0.00677, -0.76064, 3.19059) },
        { t: 2.3333, v: posVec(0.0512, -0.76176, 3.12882) },
        { t: 2.8333, v: posVec(0, 0, 0) },
        { t: 2.9583, v: posVec(0, 0, 0) },
      ],
    },
    {
      part: 'right_leg',
      target: 'rotation',
      keys: [
        { t: 0, v: degreeVec(0, 0, 0) },
        { t: 0.125, v: degreeVec(0, 0, 0) },
        { t: 0.2083, v: degreeVec(7.5, 0, 0) },
        { t: 2.2917, v: degreeVec(7.5, 0, 0) },
        { t: 2.7083, v: degreeVec(7.5, 0, 0) },
        { t: 2.7917, v: degreeVec(5, 0, 0) },
        { t: 2.8333, v: degreeVec(5, 0, 0) },
        { t: 2.875, v: degreeVec(0, 0, 0) },
        { t: 2.9583, v: degreeVec(0, 0, 0) },
      ],
    },
    {
      part: 'right_leg',
      target: 'position',
      keys: [
        { t: 0, v: posVec(0, 0, 0) },
        { t: 0.125, v: posVec(0, 0, 0) },
        { t: 0.2083, v: posVec(0, 0, 0) },
        { t: 2.2917, v: posVec(0, 0, 0) },
        { t: 2.7083, v: posVec(0, 0, 0) },
        { t: 2.7917, v: posVec(0, 0.09, -0.11) },
        { t: 2.8333, v: posVec(0, 0, 0) },
        { t: 2.9583, v: posVec(0, 0, 0) },
      ],
    },
    {
      part: 'left_leg',
      target: 'rotation',
      keys: [
        { t: 0, v: degreeVec(0, 0, 0) },
        { t: 0.125, v: degreeVec(0, 0, 0) },
        { t: 0.2083, v: degreeVec(-10, 0, 0) },
        { t: 2.0417, v: degreeVec(-10, 0, 0) },
        { t: 2.25, v: degreeVec(-10, 0, 0) },
        { t: 2.3333, v: degreeVec(-10, 0, 0) },
        { t: 2.4167, v: degreeVec(-10, 0, 0) },
        { t: 2.4583, v: degreeVec(-10, 0, 0) },
        { t: 2.5, v: degreeVec(-10, 0, 0) },
        { t: 2.625, v: degreeVec(-10, 0, 0) },
        { t: 2.9583, v: degreeVec(0, 0, 0) },
      ],
    },
    {
      part: 'left_leg',
      target: 'position',
      keys: [
        { t: 0, v: posVec(0, 0, 0) },
        { t: 0.125, v: posVec(0, 0, 0) },
        { t: 0.2083, v: posVec(0, 0, 0) },
        { t: 2.0417, v: posVec(0, 0, 0) },
        { t: 2.25, v: posVec(0, 0, 0) },
        { t: 2.3333, v: posVec(0, 0, 0) },
        { t: 2.4167, v: posVec(0, 0, 0) },
        { t: 2.4583, v: posVec(0, 0, 0) },
        { t: 2.5, v: posVec(0, 0, 0) },
        { t: 2.625, v: posVec(0, 0, 0) },
        { t: 2.9583, v: posVec(0, 0, 0) },
      ],
    },
  ],
};

/** 铜傀儡空手开箱子没拿到的动画（CopperGolemAnimation.COPPER_GOLEM_CHEST_INTERACTION_NOITEM_NOGET，26.1.2）：数值照游戏的 posVec / degreeVec / scaleVec 写法录 */
const COPPER_GOLEM_CHEST_INTERACTION_NOITEM_NOGET: KeyframeAnimationDef = {
  length: 3,
  looping: true,
  channels: [
    {
      part: 'body',
      target: 'rotation',
      keys: [
        { t: 0, v: degreeVec(0, 0, 0) },
        { t: 0.125, v: degreeVec(0, 0, 0) },
        { t: 0.1667, v: degreeVec(18, 0, 0) },
        { t: 0.2917, v: degreeVec(24, 0, 0) },
        { t: 0.375, v: degreeVec(15, 0, 0) },
        { t: 0.4167, v: degreeVec(12.5, 0, 0) },
        { t: 0.5833, v: degreeVec(12.5, 0, 0) },
        { t: 0.75, v: degreeVec(12.5, 0, 0) },
        { t: 0.8333, v: degreeVec(14.72765, -31.63886, -7.85085) },
        { t: 0.9167, v: degreeVec(14.72765, -31.63886, -7.85085) },
        { t: 1.0417, v: degreeVec(14.72765, -31.63886, -7.85085) },
        { t: 1.2917, v: degreeVec(13.92716, 26.80536, 6.38918) },
        { t: 1.625, v: degreeVec(13.93, 26.81, 6.39) },
        { t: 1.7083, v: degreeVec(12.40725, 0.00444, 0.00783) },
        { t: 2.0417, v: degreeVec(12.40725, 0.00444, 0.00783) },
        { t: 2.125, v: degreeVec(12.40725, 0, 0.00783) },
        { t: 2.25, v: degreeVec(0, 0, 0) },
        { t: 2.4583, v: degreeVec(0, 0, 0) },
        { t: 2.5, v: degreeVec(0, 0, 0) },
        { t: 2.6667, v: degreeVec(0, 0, 0) },
        { t: 2.9583, v: degreeVec(0, 0, 0) },
      ],
    },
    {
      part: 'body',
      target: 'position',
      keys: [
        { t: 0, v: posVec(0, 0, 0) },
        { t: 0.125, v: posVec(0, 0, 0) },
        { t: 0.2083, v: posVec(0, 0.6, 0) },
        { t: 0.4167, v: posVec(0, 0.5, 0) },
        { t: 1.625, v: posVec(0, 0.4, 0) },
        { t: 1.7083, v: posVec(0, 0.34, 0) },
        { t: 2.0417, v: posVec(0, 0.34, 0) },
        { t: 2.25, v: posVec(0, 0, 0) },
        { t: 2.4583, v: posVec(0, 0, 0) },
        { t: 2.5, v: posVec(0, 0, 0) },
        { t: 2.6667, v: posVec(0, 0, 0) },
        { t: 2.9583, v: posVec(0, 0, 0) },
      ],
    },
    {
      part: 'head',
      target: 'rotation',
      keys: [
        { t: 0, v: degreeVec(0, 0, 0) },
        { t: 0.125, v: degreeVec(0, 0, 0) },
        { t: 0.1667, v: degreeVec(-20, 0, 0) },
        { t: 0.2083, v: degreeVec(-20, 0, 0) },
        { t: 0.25, v: degreeVec(-2.5, 0, 0) },
        { t: 0.2917, v: degreeVec(-5, 0, 0) },
        { t: 0.375, v: degreeVec(0, 0, 0) },
        { t: 0.4167, v: degreeVec(0, 0, 0) },
        { t: 0.5833, v: degreeVec(0, 0, 0) },
        { t: 0.6667, v: degreeVec(0, -20, 0) },
        { t: 0.75, v: degreeVec(0, -20, 0) },
        { t: 0.8333, v: degreeVec(0, 10, 0) },
        { t: 1.0417, v: degreeVec(0, 10, 0) },
        { t: 1.1667, v: degreeVec(0, 10, 0) },
        { t: 1.2083, v: degreeVec(0, 27.5, 0) },
        { t: 1.2917, v: degreeVec(0, 0, 0) },
        { t: 1.4167, v: degreeVec(0, 0, 0) },
        { t: 1.4583, v: degreeVec(0, 0, 0) },
        { t: 1.5, v: degreeVec(0, 0, 0) },
        { t: 1.5833, v: degreeVec(0, 0, 0) },
        { t: 1.625, v: degreeVec(0, -2.5, 0) },
        { t: 1.7083, v: degreeVec(0.57, -1.25, 0.07) },
        { t: 1.75, v: degreeVec(0.89798, -18.12465, -0.16276) },
        { t: 1.7917, v: degreeVec(1.21328, -21.15422, -0.2148) },
        { t: 1.875, v: degreeVec(1.21328, -21.15422, -0.2148) },
        { t: 2, v: degreeVec(1.21328, -21.15422, -0.2148) },
        { t: 2.0417, v: degreeVec(2.56546, 0.76525, 0.57246) },
        { t: 2.2917, v: degreeVec(4.53867, 7.47675, 0.59181) },
        { t: 2.5, v: degreeVec(4.53867, 7.47675, 0.59181) },
        { t: 2.5417, v: degreeVec(0, 0, 0) },
        { t: 2.9583, v: degreeVec(0, -360, 0) },
        { t: 3, v: degreeVec(0, 0, 0) },
      ],
    },
    {
      part: 'head',
      target: 'position',
      keys: [
        { t: 0, v: posVec(0, 0, 0) },
        { t: 0.125, v: posVec(0, 0, 0) },
        { t: 0.1667, v: posVec(0, -0.15451, 0.47553) },
        { t: 0.25, v: posVec(0, 0, 0) },
        { t: 0.4167, v: posVec(0, 0, 0) },
        { t: 1.0417, v: posVec(0, 0, 0) },
        { t: 1.1667, v: posVec(0, 0, 0) },
        { t: 1.2917, v: posVec(0, 0, 0) },
        { t: 1.4167, v: posVec(0, 0, 0) },
        { t: 1.4583, v: posVec(0, 0, 0) },
        { t: 1.5, v: posVec(0, 0, 0) },
        { t: 1.5833, v: posVec(0, 0, 0) },
        { t: 1.625, v: posVec(0, 0, 0) },
        { t: 1.7083, v: posVec(0, 0, 0) },
        { t: 2.5417, v: posVec(0, 0, 0) },
        { t: 2.9583, v: posVec(0, -0.01, -0.03) },
        { t: 3, v: posVec(0, 0, 0) },
      ],
    },
    {
      part: 'right_arm',
      target: 'rotation',
      keys: [
        { t: 0, v: degreeVec(0, 0, 0) },
        { t: 0.125, v: degreeVec(0, 0, 0) },
        { t: 0.1667, v: degreeVec(-7.38733, 1.29876, 9.91615) },
        { t: 0.2917, v: degreeVec(-7.38733, 1.29876, 9.91615) },
        { t: 0.375, v: degreeVec(10, 0, 32.5) },
        { t: 0.4167, v: degreeVec(-34.55418, 11.73507, 36.8361) },
        { t: 0.4583, v: degreeVec(-82.47403, 17.82361, 2.17224) },
        { t: 0.5, v: degreeVec(-85.08388, 14.26971, 1.99595) },
        { t: 0.5417, v: degreeVec(-85.16266, 13.19102, 2.43976) },
        { t: 0.5833, v: degreeVec(-92.79, 0.73, 1.39) },
        { t: 0.75, v: degreeVec(-92.79, 0.73, 1.39) },
        { t: 0.8333, v: degreeVec(-95.83405, 33.18639, -0.40081) },
        { t: 1.25, v: degreeVec(-95.83, 33.19, -0.4) },
        { t: 1.2917, v: degreeVec(-98.33, 33.19, -0.4) },
        { t: 1.5417, v: degreeVec(-56.46674, 3.3853, 14.45894) },
        { t: 1.6667, v: degreeVec(-56.46674, 3.3853, 14.45894) },
        { t: 1.8333, v: degreeVec(-56.46674, 3.3853, 14.45894) },
        { t: 2, v: degreeVec(-56.46674, 3.3853, 14.45894) },
        { t: 2.0417, v: degreeVec(-56.46674, 3.3853, 14.45894) },
        { t: 2.1667, v: degreeVec(0, 0, 0) },
        { t: 2.5, v: degreeVec(0, 0, 0) },
        { t: 2.5417, v: degreeVec(3.9, -4.38, 3.36) },
        { t: 2.9167, v: degreeVec(3.9, -4.38, 3.36) },
        { t: 2.9583, v: degreeVec(3.90089, -4.3843, 3.35549) },
        { t: 3, v: degreeVec(0, 0, 0) },
      ],
    },
    {
      part: 'right_arm',
      target: 'position',
      keys: [
        { t: 0, v: posVec(0, 0, 0) },
        { t: 0.125, v: posVec(0, 0, 0) },
        { t: 0.2917, v: posVec(0, 0, 0) },
        { t: 0.375, v: posVec(0, 0, 0) },
        { t: 0.5833, v: posVec(0, 0, 0) },
        { t: 0.75, v: posVec(0, 0, 0) },
        { t: 0.8333, v: posVec(0.25358, -0.20153, 2.21248) },
        { t: 1.25, v: posVec(0.25, -0.2, 2.21) },
        { t: 1.2917, v: posVec(0.25, -0.2, 2.21) },
        { t: 1.5417, v: posVec(-0.26323, -1.46323, 0.66566) },
        { t: 1.6667, v: posVec(-0.26323, -1.46323, 0.66566) },
        { t: 1.8333, v: posVec(-0.26323, -1.46323, 0.66566) },
        { t: 2, v: posVec(-0.26323, -1.46323, 0.66566) },
        { t: 2.0417, v: posVec(-0.26323, -1.46323, 0.66566) },
        { t: 2.1667, v: posVec(0, 0, 0) },
        { t: 2.5, v: posVec(0, 0, 0) },
        { t: 2.5417, v: posVec(-0.46, -0.88, -0.3) },
        { t: 2.9167, v: posVec(-0.46, -0.88, -0.3) },
        { t: 2.9583, v: posVec(-0.46, 0.1159, -0.30086) },
        { t: 3, v: posVec(0, 0, 0) },
      ],
    },
    {
      part: 'left_arm',
      target: 'rotation',
      keys: [
        { t: 0, v: degreeVec(-2.5, 0, 0) },
        { t: 0.125, v: degreeVec(0, 0, 0) },
        { t: 0.2083, v: degreeVec(25, 0, -37.5) },
        { t: 0.25, v: degreeVec(-21.59341, -12.60837, -45.69252) },
        { t: 0.2917, v: degreeVec(-120.7755, -5.21988, -2.02064) },
        { t: 0.375, v: degreeVec(-98.27419, -1.79323, -1.15048) },
        { t: 0.4167, v: degreeVec(-93.27, -1.79, -1.15) },
        { t: 0.5417, v: degreeVec(-93.27419, -1.79323, -1.15048) },
        { t: 0.5833, v: degreeVec(-93.55693, -22.3224, 3.64383) },
        { t: 0.7083, v: degreeVec(-93.55693, -22.3224, 3.64383) },
        { t: 1.1667, v: degreeVec(-93.55693, -22.3224, 3.64383) },
        { t: 1.2083, v: degreeVec(-95.75, -2.42, 5.97) },
        { t: 1.25, v: degreeVec(-98.4029, -17.39503, 6.85104) },
        { t: 1.2917, v: degreeVec(-101.24523, -29.87096, 7.69993) },
        { t: 1.5833, v: degreeVec(-101.25, -29.87, 7.7) },
        { t: 1.6667, v: degreeVec(-88.17772, -42.09094, 10.96195) },
        { t: 1.8333, v: degreeVec(-88.17772, -42.09094, 10.96195) },
        { t: 2.0833, v: degreeVec(-88.17772, -42.09094, 10.96195) },
        { t: 2.1667, v: degreeVec(-88.17772, -42.09094, 10.96195) },
        { t: 2.2083, v: degreeVec(-88.58526, -17.10045, 11.7676) },
        { t: 2.3333, v: degreeVec(-88.59, -17.1, 11.77) },
        { t: 2.4167, v: degreeVec(-46.59531, -16.13694, -3.85578) },
        { t: 2.4583, v: degreeVec(-24.5317, -19.0214, -13.70805) },
        { t: 2.5, v: degreeVec(-24.5317, -19.0214, -13.70805) },
        { t: 2.5417, v: degreeVec(2.41, -0.65, -5.01) },
        { t: 2.9167, v: degreeVec(2.41, -0.65, -5.01) },
        { t: 2.9583, v: degreeVec(2.41492, -0.64686, -5.01363) },
        { t: 3, v: degreeVec(0, 0, 0) },
      ],
    },
    {
      part: 'left_arm',
      target: 'position',
      keys: [
        { t: 0, v: posVec(0, 0, 0) },
        { t: 0.125, v: posVec(0, 0, 0) },
        { t: 0.2083, v: posVec(0, 0, 0) },
        { t: 0.4167, v: posVec(0, 0, 0) },
        { t: 1.2083, v: posVec(0, 0, 0) },
        { t: 1.5833, v: posVec(0, 0, 0) },
        { t: 1.6667, v: posVec(-0.00677, -0.76064, 3.19059) },
        { t: 2.3333, v: posVec(0.0512, -0.76176, 3.12882) },
        { t: 2.4583, v: posVec(0.03, -0.51, 2.09) },
        { t: 2.5, v: posVec(0.03, -0.51, 2.09) },
        { t: 2.5417, v: posVec(0.03, -1.28, -0.07) },
        { t: 2.9167, v: posVec(0.03, -1.28, -0.07) },
        { t: 2.9583, v: posVec(0.03, -0.28229, -0.07133) },
        { t: 3, v: posVec(0, 0, 0) },
      ],
    },
    {
      part: 'right_leg',
      target: 'rotation',
      keys: [
        { t: 0, v: degreeVec(0, 0, 0) },
        { t: 0.125, v: degreeVec(0, 0, 0) },
        { t: 0.2083, v: degreeVec(7.5, 0, 0) },
        { t: 2.2917, v: degreeVec(7.5, 0, 0) },
        { t: 2.3333, v: degreeVec(0, 0, 0) },
        { t: 2.9583, v: degreeVec(0, 0, 0) },
      ],
    },
    {
      part: 'right_leg',
      target: 'position',
      keys: [
        { t: 0, v: posVec(0, 0, 0) },
        { t: 0.125, v: posVec(0, 0, 0) },
        { t: 0.2083, v: posVec(0, 0, 0) },
        { t: 2.2917, v: posVec(0, 0, 0) },
        { t: 2.3333, v: posVec(0, 0, 0) },
        { t: 2.9583, v: posVec(0, 0, 0) },
      ],
    },
    {
      part: 'left_leg',
      target: 'rotation',
      keys: [
        { t: 0, v: degreeVec(0, 0, 0) },
        { t: 0.125, v: degreeVec(0, 0, 0) },
        { t: 0.2083, v: degreeVec(-10, 0, 0) },
        { t: 2.0417, v: degreeVec(-10, 0, 0) },
        { t: 2.2917, v: degreeVec(-10, 0, 0) },
        { t: 2.3333, v: degreeVec(0, 0, 0) },
        { t: 2.9583, v: degreeVec(0, 0, 0) },
      ],
    },
    {
      part: 'left_leg',
      target: 'position',
      keys: [
        { t: 0, v: posVec(0, 0, 0) },
        { t: 0.125, v: posVec(0, 0, 0) },
        { t: 0.2083, v: posVec(0, 0, 0) },
        { t: 2.0417, v: posVec(0, 0, 0) },
        { t: 2.2917, v: posVec(0, 0, 0) },
        { t: 2.3333, v: posVec(0, 0, 0) },
        { t: 2.9583, v: posVec(0, 0, 0) },
      ],
    },
  ],
};

/** 铜傀儡拿着东西开箱子放进去的动画（CopperGolemAnimation.COPPER_GOLEM_CHEST_INTERACTION_ITEM_DROP，26.1.2）：数值照游戏的 posVec / degreeVec / scaleVec 写法录 */
const COPPER_GOLEM_CHEST_INTERACTION_ITEM_DROP: KeyframeAnimationDef = {
  length: 3,
  looping: true,
  channels: [
    {
      part: 'body',
      target: 'rotation',
      keys: [
        { t: 0, v: degreeVec(0, 0, 0) },
        { t: 0.125, v: degreeVec(0, 0, 0) },
        { t: 0.1667, v: degreeVec(18, 0, 0) },
        { t: 0.2917, v: degreeVec(24, 0, 0) },
        { t: 0.375, v: degreeVec(15, 0, 0) },
        { t: 0.4167, v: degreeVec(12.5, 0, 0) },
        { t: 0.5833, v: degreeVec(12.5, 0, 0) },
        { t: 0.75, v: degreeVec(12.5, 0, 0) },
        { t: 0.8333, v: degreeVec(14.72765, -31.63886, -7.85085) },
        { t: 0.9167, v: degreeVec(14.72765, -31.63886, -7.85085) },
        { t: 1.0417, v: degreeVec(14.72765, -31.63886, -7.85085) },
        { t: 1.2917, v: degreeVec(13.92716, 26.80536, 6.38918) },
        { t: 1.625, v: degreeVec(13.93, 26.81, 6.39) },
        { t: 1.6667, v: degreeVec(21.43, 26.81, 6.39) },
        { t: 1.7917, v: degreeVec(21.43, 26.81, 6.39) },
        { t: 1.8333, v: degreeVec(13.93, 26.81, 6.39) },
        { t: 2.0417, v: degreeVec(13.93, 26.81, 6.39) },
        { t: 2.125, v: degreeVec(12.40725, 0, 0.00783) },
        { t: 2.1667, v: degreeVec(0, 0, 0) },
        { t: 2.2917, v: degreeVec(0, 0, 0) },
        { t: 2.375, v: degreeVec(-7.5, 0, 0) },
        { t: 2.4167, v: degreeVec(-10, 0, 0) },
        { t: 2.4583, v: degreeVec(-10, 0, 0) },
        { t: 2.5417, v: degreeVec(0, 0, 0) },
        { t: 2.625, v: degreeVec(15, 0, 0) },
        { t: 2.6667, v: degreeVec(17.5, 0, 0) },
        { t: 2.7083, v: degreeVec(22.5, 0, 0) },
        { t: 2.875, v: degreeVec(0, 0, 0) },
        { t: 3, v: degreeVec(0, 0, 0) },
      ],
    },
    {
      part: 'body',
      target: 'position',
      keys: [
        { t: 0, v: posVec(0, 0, 0) },
        { t: 0.125, v: posVec(0, 0, 0) },
        { t: 0.2083, v: posVec(0, 0.6, 0) },
        { t: 0.4167, v: posVec(0, 0.5, 0) },
        { t: 1.625, v: posVec(0, 0.4, 0) },
        { t: 1.6667, v: posVec(-0.01805, 0.88303, -0.09783) },
        { t: 1.7917, v: posVec(-0.01805, 0.88303, -0.09783) },
        { t: 1.8333, v: posVec(0, 0.6, 0) },
        { t: 2.0417, v: posVec(0, 0.6, 0) },
        { t: 2.1667, v: posVec(0, 0, 0) },
        { t: 2.2917, v: posVec(0, 0, 0) },
        { t: 2.375, v: posVec(0, 0, -1) },
        { t: 2.4583, v: posVec(0, 0, -1) },
        { t: 2.5417, v: posVec(0, 0, 0) },
        { t: 2.875, v: posVec(0, 0, 0) },
        { t: 3, v: posVec(0, 0, 0) },
      ],
    },
    {
      part: 'head',
      target: 'rotation',
      keys: [
        { t: 0, v: degreeVec(0, 0, 0) },
        { t: 0.125, v: degreeVec(0, 0, 0) },
        { t: 0.1667, v: degreeVec(-20, 0, 0) },
        { t: 0.2083, v: degreeVec(-20, 0, 0) },
        { t: 0.25, v: degreeVec(-2.5, 0, 0) },
        { t: 0.2917, v: degreeVec(-5, 0, 0) },
        { t: 0.375, v: degreeVec(0, 0, 0) },
        { t: 0.4167, v: degreeVec(0, 0, 0) },
        { t: 0.5833, v: degreeVec(0, 0, 0) },
        { t: 0.6667, v: degreeVec(0, -20, 0) },
        { t: 0.75, v: degreeVec(0, -20, 0) },
        { t: 0.8333, v: degreeVec(0, 10, 0) },
        { t: 1.0417, v: degreeVec(0, 10, 0) },
        { t: 1.1667, v: degreeVec(0, 10, 0) },
        { t: 1.2083, v: degreeVec(0, 27.5, 0) },
        { t: 1.2917, v: degreeVec(0, 0, 0) },
        { t: 1.4167, v: degreeVec(0, 0, 0) },
        { t: 1.4583, v: degreeVec(0, 0, 0) },
        { t: 1.5, v: degreeVec(0, -2.5, 0) },
        { t: 1.625, v: degreeVec(0, -2.5, 0) },
        { t: 1.6667, v: degreeVec(9.73588, -1.93433, -3.73384) },
        { t: 1.7083, v: degreeVec(9.73588, -1.93433, -3.73384) },
        { t: 1.7917, v: degreeVec(10.15255, -1.93433, -3.73384) },
        { t: 1.8333, v: degreeVec(17.86088, -1.93433, -3.73384) },
        { t: 1.875, v: degreeVec(17.23588, -1.93433, -3.73384) },
        { t: 1.9167, v: degreeVec(17.23588, -1.93433, -3.73384) },
        { t: 2.0417, v: degreeVec(17.23588, -1.93433, -3.73384) },
        { t: 2.0833, v: degreeVec(-0.26, -1.93, -3.73) },
        { t: 2.1667, v: degreeVec(0, 0, 0) },
        { t: 2.4583, v: degreeVec(-10, 0, 0) },
        { t: 2.5417, v: degreeVec(-15, 0, 0) },
        { t: 2.6667, v: degreeVec(-15, 0, 0) },
        { t: 2.7083, v: degreeVec(-5, 0, 0) },
        { t: 2.875, v: degreeVec(0, 0, 0) },
        { t: 3, v: degreeVec(0, 0, 0) },
      ],
    },
    {
      part: 'head',
      target: 'position',
      keys: [
        { t: 0, v: posVec(0, 0, 0) },
        { t: 0.125, v: posVec(0, 0, 0) },
        { t: 0.1667, v: posVec(0, -0.15451, 0.47553) },
        { t: 0.25, v: posVec(0, 0, 0) },
        { t: 0.4167, v: posVec(0, 0, 0) },
        { t: 1.0417, v: posVec(0, 0, 0) },
        { t: 1.1667, v: posVec(0, 0, 0) },
        { t: 1.2917, v: posVec(0, 0, 0) },
        { t: 1.4167, v: posVec(0, 0, 0) },
        { t: 1.4583, v: posVec(0, 0, 0) },
        { t: 1.5, v: posVec(0, 0, 0) },
        { t: 1.625, v: posVec(0, 0, 0) },
        { t: 1.6667, v: posVec(-0.22438, 0.82319, -1.27252) },
        { t: 1.875, v: posVec(-0.22438, 0.82319, -1.27252) },
        { t: 1.9167, v: posVec(-0.22438, 0.82319, -1.27252) },
        { t: 2.0417, v: posVec(-0.22438, 0.82319, -1.27252) },
        { t: 2.0833, v: posVec(-0.39, 0.52, -2.21) },
        { t: 2.1667, v: posVec(0, 0, 0) },
        { t: 2.4583, v: posVec(0, 0, 0) },
        { t: 2.6667, v: posVec(0, 0, 0) },
        { t: 2.875, v: posVec(0, 0, 0) },
        { t: 3, v: posVec(0, 0, 0) },
      ],
    },
    {
      part: 'right_arm',
      target: 'rotation',
      keys: [
        { t: 0, v: degreeVec(0, 0, 0) },
        { t: 0.125, v: degreeVec(0, 0, 0) },
        { t: 0.1667, v: degreeVec(-7.38733, 1.29876, 9.91615) },
        { t: 0.2917, v: degreeVec(-7.38733, 1.29876, 9.91615) },
        { t: 0.375, v: degreeVec(10, 0, 32.5) },
        { t: 0.4167, v: degreeVec(-34.55418, 11.73507, 36.8361) },
        { t: 0.4583, v: degreeVec(-117.82767, 2.94538, 0.22703) },
        { t: 0.5417, v: degreeVec(-97.7902, 0.73403, 1.39387) },
        { t: 0.5833, v: degreeVec(-92.79, 0.73, 1.39) },
        { t: 0.75, v: degreeVec(-92.79, 0.73, 1.39) },
        { t: 0.8333, v: degreeVec(-95.83405, 33.18639, -0.40081) },
        { t: 1.5, v: degreeVec(-95.83, 33.19, -0.4) },
        { t: 1.5833, v: degreeVec(-44.60123, 10.14454, 8.66307) },
        { t: 1.8333, v: degreeVec(-4.31506, 6.54961, 13.21388) },
        { t: 2.0833, v: degreeVec(-4.31506, 6.54961, 13.21388) },
        { t: 2.125, v: degreeVec(-4.31506, 6.54961, 13.21388) },
        { t: 2.2083, v: degreeVec(-113.7629, 21.38835, 15.48184) },
        { t: 2.4583, v: degreeVec(-113.76, 21.39, 15.48) },
        { t: 2.5417, v: degreeVec(-39.99304, 7.3511, 14.05666) },
        { t: 2.625, v: degreeVec(68.07913, -3.61348, 1.39182) },
        { t: 2.6667, v: degreeVec(193.16708, -1.90441, -0.43495) },
        { t: 2.7083, v: degreeVec(250.66708, -1.90441, -0.43495) },
        { t: 2.7917, v: degreeVec(264.19006, -4.41519, -0.66792) },
        { t: 2.8333, v: degreeVec(270.53693, 16.03493, 0.47968) },
        { t: 2.875, v: degreeVec(319.31668, 17.97846, 1.34328) },
        { t: 2.9167, v: degreeVec(0, -5, 0) },
        { t: 3, v: degreeVec(0, 0, 0) },
      ],
    },
    {
      part: 'right_arm',
      target: 'position',
      keys: [
        { t: 0, v: posVec(0, 0, 0) },
        { t: 0.125, v: posVec(0, 0, 0) },
        { t: 0.2917, v: posVec(0, 0, 0) },
        { t: 0.375, v: posVec(0, 0, 0) },
        { t: 0.5833, v: posVec(0, 0, 0) },
        { t: 0.75, v: posVec(0, 0, 0) },
        { t: 0.8333, v: posVec(0.25358, -0.20153, 2.21248) },
        { t: 1.5, v: posVec(0.25, -0.2, 2.21) },
        { t: 1.5417, v: posVec(-0.79739, -0.10573, 1.70592) },
        { t: 1.5833, v: posVec(-0.26323, -1.46323, 0.66566) },
        { t: 1.8333, v: posVec(-0.51052, -0.38088, 0.79745) },
        { t: 2.0833, v: posVec(-0.51052, -0.38088, 0.79745) },
        { t: 2.125, v: posVec(-0.51052, -0.38088, 0.79745) },
        { t: 2.4583, v: posVec(-0.51, -0.38, 0.8) },
        { t: 2.875, v: posVec(0, 0, 0) },
        { t: 3, v: posVec(0, 0, 0) },
      ],
    },
    {
      part: 'left_arm',
      target: 'rotation',
      keys: [
        { t: 0, v: degreeVec(0, 0, 0) },
        { t: 0.125, v: degreeVec(0, 0, 0) },
        { t: 0.2083, v: degreeVec(25, 0, -37.5) },
        { t: 0.25, v: degreeVec(-21.59341, -12.60837, -45.69252) },
        { t: 0.2917, v: degreeVec(-120.7755, -5.21988, -2.02064) },
        { t: 0.375, v: degreeVec(-98.27419, -1.79323, -1.15048) },
        { t: 0.4167, v: degreeVec(-93.27, -1.79, -1.15) },
        { t: 0.5417, v: degreeVec(-93.27419, -1.79323, -1.15048) },
        { t: 0.5833, v: degreeVec(-93.55693, -22.3224, 3.64383) },
        { t: 0.7083, v: degreeVec(-93.55693, -22.3224, 3.64383) },
        { t: 1.1667, v: degreeVec(-93.55693, -22.3224, 3.64383) },
        { t: 1.2083, v: degreeVec(-95.75, -2.42, 5.97) },
        { t: 1.25, v: degreeVec(-98.4029, -17.39503, 6.85104) },
        { t: 1.2917, v: degreeVec(-101.24523, -29.87096, 7.69993) },
        { t: 1.5833, v: degreeVec(-101.25, -29.87, 7.7) },
        { t: 1.6667, v: degreeVec(-88.17772, -42.09094, 10.96195) },
        { t: 1.8333, v: degreeVec(-88.17772, -42.09094, 10.96195) },
        { t: 2.0417, v: degreeVec(-88.17772, -42.09094, 10.96195) },
        { t: 2.25, v: degreeVec(-88.17772, -42.09094, 10.96195) },
        { t: 2.2917, v: degreeVec(-88.17772, -42.09094, 10.96195) },
        { t: 2.3333, v: degreeVec(-88.58526, -17.10045, 11.7676) },
        { t: 2.4583, v: degreeVec(-88.59, -17.1, 11.77) },
        { t: 2.5417, v: degreeVec(-46.59531, -16.13694, -3.85578) },
        { t: 2.875, v: degreeVec(0, 0, 0) },
        { t: 3, v: degreeVec(0, 0, 0) },
      ],
    },
    {
      part: 'left_arm',
      target: 'position',
      keys: [
        { t: 0, v: posVec(0, 0, 0) },
        { t: 0.125, v: posVec(0, 0, 0) },
        { t: 0.2083, v: posVec(0, 0, 0) },
        { t: 0.4167, v: posVec(0, 0, 0) },
        { t: 1.2083, v: posVec(0, 0, 0) },
        { t: 1.5833, v: posVec(0, 0, 0) },
        { t: 1.6667, v: posVec(-0.00677, -0.76064, 3.19059) },
        { t: 2.4583, v: posVec(0.0512, -0.76176, 3.12882) },
        { t: 2.875, v: posVec(0, 0, 0) },
        { t: 3, v: posVec(0, 0, 0) },
      ],
    },
    {
      part: 'right_leg',
      target: 'rotation',
      keys: [
        { t: 0, v: degreeVec(0, 0, 0) },
        { t: 0.125, v: degreeVec(0, 0, 0) },
        { t: 0.2083, v: degreeVec(7.5, 0, 0) },
        { t: 2.125, v: degreeVec(7.5, 0, 0) },
        { t: 2.1667, v: degreeVec(0, 0, 0) },
        { t: 2.2917, v: degreeVec(0, 0, 0) },
        { t: 2.375, v: degreeVec(2.5, 0, 0) },
        { t: 2.4583, v: degreeVec(5, 0, 0) },
        { t: 2.5417, v: degreeVec(5, 0, 0) },
        { t: 2.5833, v: degreeVec(5, 0, 0) },
        { t: 2.625, v: degreeVec(0, 0, 0) },
        { t: 2.875, v: degreeVec(0, 0, 0) },
        { t: 3, v: degreeVec(0, 0, 0) },
      ],
    },
    {
      part: 'right_leg',
      target: 'position',
      keys: [
        { t: 0, v: posVec(0, 0, 0) },
        { t: 0.125, v: posVec(0, 0, 0) },
        { t: 0.2083, v: posVec(0, 0, 0) },
        { t: 2.125, v: posVec(0, 0, 0) },
        { t: 2.1667, v: posVec(0, 0, 0) },
        { t: 2.2917, v: posVec(0, 0, 0) },
        { t: 2.375, v: posVec(0, 0.0909, -0.10834) },
        { t: 2.4583, v: posVec(0, 0.09, -0.11) },
        { t: 2.5417, v: posVec(0, 0.09, -0.11) },
        { t: 2.875, v: posVec(0, 0, 0) },
        { t: 3, v: posVec(0, 0, 0) },
      ],
    },
    {
      part: 'left_leg',
      target: 'rotation',
      keys: [
        { t: 0, v: degreeVec(0, 0, 0) },
        { t: 0.125, v: degreeVec(0, 0, 0) },
        { t: 0.2083, v: degreeVec(-10, 0, 0) },
        { t: 2.125, v: degreeVec(-10, 0, 0) },
        { t: 2.1667, v: degreeVec(0, 0, 0) },
        { t: 2.2917, v: degreeVec(0, 0, 0) },
        { t: 2.375, v: degreeVec(2.5, 0, 0) },
        { t: 2.4583, v: degreeVec(5, 0, 0) },
        { t: 2.5417, v: degreeVec(5, 0, 0) },
        { t: 2.5833, v: degreeVec(5, 0, 0) },
        { t: 2.625, v: degreeVec(0, 0, 0) },
        { t: 3, v: degreeVec(0, 0, 0) },
      ],
    },
    {
      part: 'left_leg',
      target: 'position',
      keys: [
        { t: 0, v: posVec(0, 0, 0) },
        { t: 0.125, v: posVec(0, 0, 0) },
        { t: 0.2083, v: posVec(0, 0, 0) },
        { t: 2.125, v: posVec(0, 0, 0) },
        { t: 2.1667, v: posVec(0, 0, 0) },
        { t: 2.2917, v: posVec(0, 0, 0) },
        { t: 2.375, v: posVec(0, 0.0909, -0.10834) },
        { t: 2.4583, v: posVec(0, 0.09, -0.11) },
        { t: 2.5417, v: posVec(0, 0.09, -0.11) },
        { t: 3, v: posVec(0, 0, 0) },
      ],
    },
  ],
};

/** 铜傀儡拿着东西开箱子放不进去的动画（CopperGolemAnimation.COPPER_GOLEM_CHEST_INTERACTION_ITEM_NODROP，26.1.2）：数值照游戏的 posVec / degreeVec / scaleVec 写法录 */
const COPPER_GOLEM_CHEST_INTERACTION_ITEM_NODROP: KeyframeAnimationDef = {
  length: 3,
  looping: true,
  channels: [
    {
      part: 'body',
      target: 'rotation',
      keys: [
        { t: 0, v: degreeVec(0, 0, 0) },
        { t: 0.125, v: degreeVec(0, 0, 0) },
        { t: 0.1667, v: degreeVec(18, 0, 0) },
        { t: 0.2917, v: degreeVec(24, 0, 0) },
        { t: 0.375, v: degreeVec(15, 0, 0) },
        { t: 0.4167, v: degreeVec(12.5, 0, 0) },
        { t: 0.5833, v: degreeVec(12.5, 0, 0) },
        { t: 0.75, v: degreeVec(12.5, 0, 0) },
        { t: 0.8333, v: degreeVec(14.72765, -31.63886, -7.85085) },
        { t: 0.9167, v: degreeVec(14.72765, -31.63886, -7.85085) },
        { t: 1.0417, v: degreeVec(14.72765, -31.63886, -7.85085) },
        { t: 1.2917, v: degreeVec(13.92716, 26.80536, 6.38918) },
        { t: 1.625, v: degreeVec(13.93, 26.81, 6.39) },
        { t: 1.6667, v: degreeVec(21.43, 26.81, 6.39) },
        { t: 1.7917, v: degreeVec(21.43, 26.81, 6.39) },
        { t: 1.8333, v: degreeVec(13.93, 26.81, 6.39) },
        { t: 2.0417, v: degreeVec(13.93, 26.81, 6.39) },
        { t: 2.1667, v: degreeVec(12.40725, 0, 0.00783) },
        { t: 2.25, v: degreeVec(0, 0, 0) },
        { t: 2.3333, v: degreeVec(-2.5, 0, 0) },
        { t: 2.5, v: degreeVec(0, 0, 0) },
        { t: 2.875, v: degreeVec(0, 0, 0) },
        { t: 3, v: degreeVec(0, 0, 0) },
      ],
    },
    {
      part: 'body',
      target: 'position',
      keys: [
        { t: 0, v: posVec(0, 0, 0) },
        { t: 0.125, v: posVec(0, 0, 0) },
        { t: 0.2083, v: posVec(0, 0.6, 0) },
        { t: 0.4167, v: posVec(0, 0.5, 0) },
        { t: 1.625, v: posVec(0, 0.4, 0) },
        { t: 1.6667, v: posVec(-0.01805, 0.88303, -0.09783) },
        { t: 1.7917, v: posVec(-0.01805, 0.88303, -0.09783) },
        { t: 1.8333, v: posVec(0, 0.6, 0) },
        { t: 2.0417, v: posVec(0, 0.6, 0) },
        { t: 2.25, v: posVec(0, 0, 0) },
        { t: 2.3333, v: posVec(0, 0, 0) },
        { t: 2.5, v: posVec(0, 0, 0) },
        { t: 2.875, v: posVec(0, 0, 0) },
        { t: 3, v: posVec(0, 0, 0) },
      ],
    },
    {
      part: 'head',
      target: 'rotation',
      keys: [
        { t: 0, v: degreeVec(0, 0, 0) },
        { t: 0.125, v: degreeVec(0, 0, 0) },
        { t: 0.1667, v: degreeVec(-20, 0, 0) },
        { t: 0.2083, v: degreeVec(-20, 0, 0) },
        { t: 0.25, v: degreeVec(-2.5, 0, 0) },
        { t: 0.2917, v: degreeVec(-5, 0, 0) },
        { t: 0.375, v: degreeVec(0, 0, 0) },
        { t: 0.4167, v: degreeVec(0, 0, 0) },
        { t: 0.5833, v: degreeVec(0, 0, 0) },
        { t: 0.6667, v: degreeVec(0, -20, 0) },
        { t: 0.75, v: degreeVec(0, -20, 0) },
        { t: 0.8333, v: degreeVec(0, 10, 0) },
        { t: 1.0417, v: degreeVec(0, 10, 0) },
        { t: 1.1667, v: degreeVec(0, 10, 0) },
        { t: 1.2083, v: degreeVec(0, 27.5, 0) },
        { t: 1.2917, v: degreeVec(0, 0, 0) },
        { t: 1.4167, v: degreeVec(0, 0, 0) },
        { t: 1.4583, v: degreeVec(0, 0, 0) },
        { t: 1.5, v: degreeVec(0, -2.5, 0) },
        { t: 1.625, v: degreeVec(0, -2.5, 0) },
        { t: 1.6667, v: degreeVec(9.73588, -1.93433, -3.73384) },
        { t: 1.7083, v: degreeVec(9.73588, -1.93433, -3.73384) },
        { t: 1.7917, v: degreeVec(10.15255, -1.93433, -3.73384) },
        { t: 1.8333, v: degreeVec(17.86088, -1.93433, -3.73384) },
        { t: 1.875, v: degreeVec(17.23588, -1.93433, -3.73384) },
        { t: 1.9167, v: degreeVec(17.23588, -1.93433, -3.73384) },
        { t: 2.0417, v: degreeVec(17.23588, -1.93433, -3.73384) },
        { t: 2.0833, v: degreeVec(-0.26, -1.93, -3.73) },
        { t: 2.25, v: degreeVec(0, 0, 0) },
        { t: 2.2917, v: degreeVec(1.25, 0, 0) },
        { t: 2.3333, v: degreeVec(2.5, 0, 0) },
        { t: 2.6667, v: degreeVec(0, 0, 0) },
        { t: 2.9583, v: degreeVec(0, -360, 0) },
        { t: 3, v: degreeVec(0, 0, 0) },
      ],
    },
    {
      part: 'head',
      target: 'position',
      keys: [
        { t: 0, v: posVec(0, 0, 0) },
        { t: 0.125, v: posVec(0, 0, 0) },
        { t: 0.1667, v: posVec(0, -0.15451, 0.47553) },
        { t: 0.25, v: posVec(0, 0, 0) },
        { t: 0.4167, v: posVec(0, 0, 0) },
        { t: 1.0417, v: posVec(0, 0, 0) },
        { t: 1.1667, v: posVec(0, 0, 0) },
        { t: 1.2917, v: posVec(0, 0, 0) },
        { t: 1.4167, v: posVec(0, 0, 0) },
        { t: 1.4583, v: posVec(0, 0, 0) },
        { t: 1.5, v: posVec(0, 0, 0) },
        { t: 1.625, v: posVec(0, 0, 0) },
        { t: 1.6667, v: posVec(-0.22438, 0.82319, -1.27252) },
        { t: 1.875, v: posVec(-0.22438, 0.82319, -1.27252) },
        { t: 1.9167, v: posVec(-0.22438, 0.82319, -1.27252) },
        { t: 2.0417, v: posVec(-0.22438, 0.82319, -1.27252) },
        { t: 2.0833, v: posVec(-0.39, 0.52, -2.21) },
        { t: 2.25, v: posVec(0, 0, 0.5) },
        { t: 2.2917, v: posVec(0, -0.01091, -0.02988) },
        { t: 2.3333, v: posVec(0, -0.01, -0.03) },
        { t: 2.6667, v: posVec(0, -0.01, -0.03) },
        { t: 2.9583, v: posVec(0, -0.01, -0.03) },
        { t: 3, v: posVec(0, 0, 0) },
      ],
    },
    {
      part: 'right_arm',
      target: 'rotation',
      keys: [
        { t: 0, v: degreeVec(0, 0, 0) },
        { t: 0.125, v: degreeVec(0, 0, 0) },
        { t: 0.1667, v: degreeVec(-7.38733, 1.29876, 9.91615) },
        { t: 0.2917, v: degreeVec(-7.38733, 1.29876, 9.91615) },
        { t: 0.375, v: degreeVec(10, 0, 32.5) },
        { t: 0.4167, v: degreeVec(-34.55418, 11.73507, 36.8361) },
        { t: 0.4583, v: degreeVec(-117.82767, 2.94538, 0.22703) },
        { t: 0.5417, v: degreeVec(-97.7902, 0.73403, 1.39387) },
        { t: 0.5833, v: degreeVec(-92.79, 0.73, 1.39) },
        { t: 0.75, v: degreeVec(-92.79, 0.73, 1.39) },
        { t: 0.8333, v: degreeVec(-95.83405, 33.18639, -0.40081) },
        { t: 1.5, v: degreeVec(-95.83, 33.19, -0.4) },
        { t: 1.5833, v: degreeVec(-44.60123, 10.14454, 8.66307) },
        { t: 1.8333, v: degreeVec(-4.31506, 6.54961, 13.21388) },
        { t: 2.0833, v: degreeVec(-4.31506, 6.54961, 13.21388) },
        { t: 2.1667, v: degreeVec(-4.31506, 6.54961, 13.21388) },
        { t: 2.25, v: degreeVec(-6.53898, 13.96898, 14.34786) },
        { t: 2.3333, v: degreeVec(3.50393, -4.70737, 8.3608) },
        { t: 2.4583, v: degreeVec(3.50393, -4.70737, 8.3608) },
        { t: 2.5, v: degreeVec(3.90089, -4.3843, 3.35549) },
        { t: 2.5417, v: degreeVec(3.9, -4.38, 3.36) },
        { t: 2.9167, v: degreeVec(3.9, -4.38, 3.36) },
        { t: 2.9583, v: degreeVec(3.90089, -4.3843, 3.35549) },
        { t: 3, v: degreeVec(0, 0, 0) },
      ],
    },
    {
      part: 'right_arm',
      target: 'position',
      keys: [
        { t: 0, v: posVec(0, 0, 0) },
        { t: 0.125, v: posVec(0, 0, 0) },
        { t: 0.2917, v: posVec(0, 0, 0) },
        { t: 0.375, v: posVec(0, 0, 0) },
        { t: 0.5833, v: posVec(0, 0, 0) },
        { t: 0.75, v: posVec(0, 0, 0) },
        { t: 0.8333, v: posVec(0.25358, -0.20153, 2.21248) },
        { t: 1.5, v: posVec(0.25, -0.2, 2.21) },
        { t: 1.5417, v: posVec(-0.79739, -0.10573, 1.70592) },
        { t: 1.5833, v: posVec(-0.26323, -1.46323, 0.66566) },
        { t: 1.8333, v: posVec(-0.51052, -0.38088, 0.79745) },
        { t: 2.0833, v: posVec(-0.51052, -0.38088, 0.79745) },
        { t: 2.1667, v: posVec(-0.51052, -0.38088, 0.79745) },
        { t: 2.25, v: posVec(-0.46, -0.34, 0.72) },
        { t: 2.3333, v: posVec(-0.46, 0.1159, -0.30086) },
        { t: 2.4583, v: posVec(-0.46, 0.1159, -0.30086) },
        { t: 2.5, v: posVec(-0.46, 0.1159, -0.30086) },
        { t: 2.5417, v: posVec(-0.46, -0.88, -0.3) },
        { t: 2.9167, v: posVec(-0.46, -0.88, -0.3) },
        { t: 2.9583, v: posVec(-0.46, 0.1159, -0.30086) },
        { t: 3, v: posVec(0, 0, 0) },
      ],
    },
    {
      part: 'left_arm',
      target: 'rotation',
      keys: [
        { t: 0, v: degreeVec(0, 0, 0) },
        { t: 0.125, v: degreeVec(0, 0, 0) },
        { t: 0.2083, v: degreeVec(25, 0, -37.5) },
        { t: 0.25, v: degreeVec(-21.59341, -12.60837, -45.69252) },
        { t: 0.2917, v: degreeVec(-120.7755, -5.21988, -2.02064) },
        { t: 0.375, v: degreeVec(-98.27419, -1.79323, -1.15048) },
        { t: 0.4167, v: degreeVec(-93.27, -1.79, -1.15) },
        { t: 0.5417, v: degreeVec(-93.27419, -1.79323, -1.15048) },
        { t: 0.5833, v: degreeVec(-93.55693, -22.3224, 3.64383) },
        { t: 0.7083, v: degreeVec(-93.55693, -22.3224, 3.64383) },
        { t: 1.1667, v: degreeVec(-93.55693, -22.3224, 3.64383) },
        { t: 1.2083, v: degreeVec(-95.75, -2.42, 5.97) },
        { t: 1.25, v: degreeVec(-98.4029, -17.39503, 6.85104) },
        { t: 1.2917, v: degreeVec(-101.24523, -29.87096, 7.69993) },
        { t: 1.5833, v: degreeVec(-101.25, -29.87, 7.7) },
        { t: 1.6667, v: degreeVec(-88.17772, -42.09094, 10.96195) },
        { t: 1.8333, v: degreeVec(-88.17772, -42.09094, 10.96195) },
        { t: 2.0417, v: degreeVec(-88.17772, -42.09094, 10.96195) },
        { t: 2.25, v: degreeVec(0, 0, -20) },
        { t: 2.3333, v: degreeVec(2.47864, -0.32621, -12.50706) },
        { t: 2.4583, v: degreeVec(2.47864, -0.32621, -12.50706) },
        { t: 2.5, v: degreeVec(2.41492, -0.64686, -5.01363) },
        { t: 2.5417, v: degreeVec(2.41, -0.65, -5.01) },
        { t: 2.9167, v: degreeVec(2.41, -0.65, -5.01) },
        { t: 2.9583, v: degreeVec(2.41492, -0.64686, -5.01363) },
        { t: 3, v: degreeVec(0, 0, 0) },
      ],
    },
    {
      part: 'left_arm',
      target: 'position',
      keys: [
        { t: 0, v: posVec(0, 0, 0) },
        { t: 0.125, v: posVec(0, 0, 0) },
        { t: 0.2083, v: posVec(0, 0, 0) },
        { t: 0.4167, v: posVec(0, 0, 0) },
        { t: 1.2083, v: posVec(0, 0, 0) },
        { t: 1.5833, v: posVec(0, 0, 0) },
        { t: 1.6667, v: posVec(-0.00677, -0.76064, 3.19059) },
        { t: 1.8333, v: posVec(-0.00677, -0.76064, 3.19059) },
        { t: 2.0417, v: posVec(-0.00677, -0.76064, 3.19059) },
        { t: 2.25, v: posVec(0.03, -0.76, 0.45) },
        { t: 2.3333, v: posVec(0.03, -0.28229, -0.07133) },
        { t: 2.4583, v: posVec(0.03, -0.28229, -0.07133) },
        { t: 2.5, v: posVec(0.03, -0.28229, -0.07133) },
        { t: 2.5417, v: posVec(0.03, -1.28, -0.07) },
        { t: 2.9167, v: posVec(0.03, -1.28, -0.07) },
        { t: 2.9583, v: posVec(0.03, -0.28229, -0.07133) },
        { t: 3, v: posVec(0, 0, 0) },
      ],
    },
    {
      part: 'right_leg',
      target: 'rotation',
      keys: [
        { t: 0, v: degreeVec(0, 0, 0) },
        { t: 0.125, v: degreeVec(0, 0, 0) },
        { t: 0.2083, v: degreeVec(7.5, 0, 0) },
        { t: 2.1667, v: degreeVec(7.5, 0, 0) },
        { t: 2.25, v: degreeVec(0, 0, 0) },
        { t: 2.3333, v: degreeVec(0, 0, 0) },
        { t: 2.5, v: degreeVec(0, 0, 0) },
        { t: 2.875, v: degreeVec(0, 0, 0) },
        { t: 3, v: degreeVec(0, 0, 0) },
      ],
    },
    {
      part: 'right_leg',
      target: 'position',
      keys: [
        { t: 0, v: posVec(0, 0, 0) },
        { t: 0.125, v: posVec(0, 0, 0) },
        { t: 0.2083, v: posVec(0, 0, 0) },
        { t: 2.1667, v: posVec(0, 0, 0) },
        { t: 2.25, v: posVec(0, 0, 0) },
        { t: 2.3333, v: posVec(0, 0, 0) },
        { t: 2.5, v: posVec(0, 0, 0) },
        { t: 2.875, v: posVec(0, 0, 0) },
        { t: 3, v: posVec(0, 0, 0) },
      ],
    },
    {
      part: 'left_leg',
      target: 'rotation',
      keys: [
        { t: 0.125, v: degreeVec(0, 0, 0) },
        { t: 0.2083, v: degreeVec(-10, 0, 0) },
        { t: 2.1667, v: degreeVec(-10, 0, 0) },
        { t: 2.25, v: degreeVec(0, 0, 0) },
      ],
    },
    {
      part: 'left_leg',
      target: 'position',
      keys: [
        { t: 0, v: posVec(0, 0, 0) },
        { t: 0.125, v: posVec(0, 0, 0) },
        { t: 0.2083, v: posVec(0, 0, 0) },
        { t: 2.1667, v: posVec(0, 0, 0) },
        { t: 2.25, v: posVec(0, 0, 0) },
        { t: 3, v: posVec(0, 0, 0) },
      ],
    },
  ],
};

/** 铜傀儡（会动的，CopperGolemModel.createBodyLayer）：网格同雕像的站姿，根上的部件往下挪 24（MeshDefinition.transformed 的 translated(0, 24, 0)） */
function copperGolemParts(): ModelPart[] {
  return GOLEM_POSE_PARTS.standing.map((p): ModelPart => ({ ...p, pivot: [p.pivot[0], p.pivot[1] + 24, p.pivot[2]] }));
}

/**
 * 铜傀儡的动作（CopperGolemModel.setupAnim）：头跟着 headPitch / headYaw；走路是关键帧（applyWalk 2 倍速、幅度乘 2.5），
 * holding 时换成拿着东西走，手臂至少抬到端着的样子（poseHeldItemArmsIfStill）；idle 和四种开箱子是各自动画开始了多少 tick（0 是没在播）
 */
function copperGolemApply(c: Readonly<Record<string, number>>, p: Record<string, PartState>): void {
  head(c, p);
  const holding = (c.holding ?? 0) >= 0.5;
  applyWalkKeyframes(holding ? COPPER_GOLEM_WALK_ITEM : COPPER_GOLEM_WALK, c, 2, 2.5, p);
  if (holding) {
    const r = p.right_arm!.rotation;
    const l = p.left_arm!.rotation;
    r[0] = Math.min(r[0], -0.87266463);
    l[0] = Math.min(l[0], -0.87266463);
    r[1] = Math.min(r[1], -0.1134464);
    l[1] = Math.max(l[1], 0.1134464);
    r[2] = Math.min(r[2], -0.064577185);
    l[2] = Math.max(l[2], 0.064577185);
  }
  const anims: [string, KeyframeAnimationDef][] = [
    ['idle', COPPER_GOLEM_IDLE],
    ['getItem', COPPER_GOLEM_CHEST_INTERACTION_NOITEM_GET],
    ['getNoItem', COPPER_GOLEM_CHEST_INTERACTION_NOITEM_NOGET],
    ['dropItem', COPPER_GOLEM_CHEST_INTERACTION_ITEM_DROP],
    ['dropNoItem', COPPER_GOLEM_CHEST_INTERACTION_ITEM_NODROP],
  ];
  for (const [k, a] of anims) {
    const t = c[k] ?? 0;
    if (t > 0) applyKeyframes(a, t / 20, p);
  }
}

/** 嘎枝走的动画（CreakingAnimation.CREAKING_WALK，26.1.2）：数值照游戏的 posVec / degreeVec / scaleVec 写法录 */
const CREAKING_WALK: KeyframeAnimationDef = {
  length: 1.125,
  looping: true,
  channels: [
    {
      part: 'upper_body',
      target: 'rotation',
      keys: [
        { t: 0, v: degreeVec(26.8802, -23.399, -9.0616) },
        { t: 0.125, v: degreeVec(-2.2093, 5.9119, 0.0675) },
        { t: 0.5417, v: degreeVec(23.0778, 14.2906, 4.6066) },
        { t: 0.7083, v: degreeVec(-10, 0, 0) },
        { t: 0.875, v: degreeVec(7.5, 0, 0) },
        { t: 1.125, v: degreeVec(26.8802, -23.399, -9.0616) },
      ],
    },
    {
      part: 'head',
      target: 'rotation',
      keys: [
        { t: 0, v: degreeVec(0, 0, 0) },
        { t: 0.0417, v: degreeVec(-17.5, -62.5, 0) },
        { t: 0.0833, v: degreeVec(0, 0, 0) },
        { t: 0.4167, v: degreeVec(0, 0, 0) },
        { t: 0.4583, v: degreeVec(0, 15, 0) },
        { t: 0.5, v: degreeVec(0, 0, 0) },
        { t: 1.0417, v: degreeVec(0, 0, 0) },
        { t: 1.0833, v: degreeVec(-37.1532, 81.1131, -28.3621) },
        { t: 1.125, v: degreeVec(0, 0, 0) },
      ],
    },
    {
      part: 'right_arm',
      target: 'rotation',
      keys: [
        { t: 0, v: degreeVec(12.5, 0, 0) },
        { t: 0.25, v: degreeVec(-32, 0, 0) },
        { t: 0.875, v: degreeVec(12, 0, 0) },
        { t: 1.125, v: degreeVec(-15, 0, 0) },
      ],
    },
    {
      part: 'left_arm',
      target: 'rotation',
      keys: [
        { t: 0, v: degreeVec(-15, 0, 0) },
        { t: 0.125, v: degreeVec(10, 0, 0) },
        { t: 0.5417, v: degreeVec(-25, 0, 0) },
        { t: 0.75, v: degreeVec(-9.0923, 0, 0) },
        { t: 0.7917, v: degreeVec(-15.137, -66.7758, 13.9603) },
        { t: 0.8333, v: degreeVec(-9.0923, 0, 0) },
        { t: 1, v: degreeVec(10, 0, 0) },
        { t: 1.125, v: degreeVec(-15, 0, 0) },
      ],
    },
    {
      part: 'left_leg',
      target: 'rotation',
      keys: [
        { t: 0, v: degreeVec(0, 0, 0) },
        { t: 0.25, v: degreeVec(30, 0, 0) },
        { t: 0.375, v: degreeVec(49.8924, -3.8282, 3.2187) },
        { t: 0.5, v: degreeVec(17.5, 0, 0) },
        { t: 0.625, v: degreeVec(-56.5613, -12.2403, -8.7374) },
        { t: 0.9167, v: degreeVec(0, 0, 0) },
        { t: 1.125, v: degreeVec(0, 0, 0) },
      ],
    },
    {
      part: 'left_leg',
      target: 'position',
      keys: [
        { t: 0, v: posVec(0, 0, 2) },
        { t: 0.25, v: posVec(0, 0.1846, 0.5979) },
        { t: 0.375, v: posVec(0, -0.0665, -2.2177) },
        { t: 0.5, v: posVec(0, 1.3563, -4.3474) },
        { t: 0.625, v: posVec(0, 0.1047, -1.6556) },
        { t: 0.9167, v: posVec(0, 0, -1) },
        { t: 1.125, v: posVec(0, 0, 2) },
      ],
    },
    {
      part: 'right_leg',
      target: 'rotation',
      keys: [
        { t: 0, v: degreeVec(25.5305, 11.3125, 5.3525) },
        { t: 0.125, v: degreeVec(-49.5628, 7.3556, 6.7933) },
        { t: 0.25, v: degreeVec(0, 0, 0) },
        { t: 0.4583, v: degreeVec(0, 0, 0) },
        { t: 0.9167, v: degreeVec(30, 0, 0) },
        { t: 1.0417, v: degreeVec(55, 0, 0) },
        { t: 1.125, v: degreeVec(25.5305, 11.3125, 5.3525) },
      ],
    },
    {
      part: 'right_leg',
      target: 'position',
      keys: [
        { t: 0, v: posVec(0, 0.9674, -3.6578) },
        { t: 0.125, v: posVec(0, -0.2979, -0.9411) },
        { t: 0.25, v: posVec(0, -0.3, -0.94) },
        { t: 0.4583, v: posVec(0, -0.3, 1.06) },
        { t: 1.125, v: posVec(0, 0.9674, -3.6578) },
      ],
    },
  ],
};

/** 嘎枝攻击的动画（CreakingAnimation.CREAKING_ATTACK，26.1.2）：数值照游戏的 posVec / degreeVec / scaleVec 写法录 */
const CREAKING_ATTACK: KeyframeAnimationDef = {
  length: 0.7083,
  looping: true,
  channels: [
    {
      part: 'upper_body',
      target: 'rotation',
      keys: [
        { t: 0, v: degreeVec(0, 0, 0) },
        { t: 0.0833, v: degreeVec(0, 45, 0) },
        { t: 0.1667, v: degreeVec(-115, 67.5, -90) },
        { t: 0.375, v: degreeVec(67.5, 0, 0) },
        { t: 0.5417, v: degreeVec(0, 45, 0) },
        { t: 0.7083, v: degreeVec(0, 0, 0) },
      ],
    },
    {
      part: 'upper_body',
      target: 'position',
      keys: [
        { t: 0, v: posVec(0, 0, 0) },
        { t: 0.0833, v: posVec(0, 0, 0) },
        { t: 0.2917, v: posVec(0, -2.7716, -1.1481) },
        { t: 0.375, v: posVec(0, 0, 0) },
        { t: 0.5417, v: posVec(0, 0, 0) },
        { t: 0.7083, v: posVec(0, 0, 0) },
      ],
    },
    {
      part: 'head',
      target: 'rotation',
      keys: [
        { t: 0, v: degreeVec(0, 0, 0) },
        { t: 0.1667, v: degreeVec(0, -45, 0) },
        { t: 0.25, v: degreeVec(-11.25, -45, 0) },
        { t: 0.2917, v: degreeVec(-117.3939, 76.6331, -130.1483) },
        { t: 0.4167, v: degreeVec(-45, -45, 0) },
        { t: 0.5, v: degreeVec(60, -45, 0) },
        { t: 0.5833, v: degreeVec(60, -45, 0) },
        { t: 0.625, v: degreeVec(0, -45, 0) },
        { t: 0.7083, v: degreeVec(0, 0, 0) },
      ],
    },
    {
      part: 'head',
      target: 'position',
      keys: [
        { t: 0, v: posVec(0, 0, 0) },
        { t: 0.1667, v: posVec(0, 0, 0) },
        { t: 0.4167, v: posVec(0, 0, 0) },
        { t: 0.5, v: posVec(0.3827, 0.5133, -0.7682) },
        { t: 0.5833, v: posVec(0.3827, 0.5133, -0.7682) },
        { t: 0.625, v: posVec(0, 0, 0) },
        { t: 0.7083, v: posVec(0, 0, 0) },
      ],
    },
    {
      part: 'head',
      target: 'scale',
      keys: [
        { t: 0.1667, v: scaleVec(1, 1, 1) },
        { t: 0.4167, v: scaleVec(1, 1, 1) },
        { t: 0.5, v: scaleVec(1, 1.3, 1) },
        { t: 0.625, v: scaleVec(1, 1, 1) },
      ],
    },
    {
      part: 'right_arm',
      target: 'rotation',
      keys: [
        { t: 0, v: degreeVec(0, 0, 0) },
        { t: 0.1667, v: degreeVec(0, 0, 0) },
        { t: 0.25, v: degreeVec(7.5, 0, 0) },
        { t: 0.4583, v: degreeVec(55, 0, 0) },
        { t: 0.625, v: degreeVec(0, 0, 0) },
        { t: 0.7083, v: degreeVec(0, 0, 0) },
      ],
    },
    {
      part: 'right_arm',
      target: 'position',
      keys: [
        { t: 0, v: posVec(0, 0, 0) },
        { t: 0.1667, v: posVec(0, 0, 0) },
        { t: 0.625, v: posVec(0, 0, 0) },
        { t: 0.7083, v: posVec(0, 0, 0) },
      ],
    },
    {
      part: 'left_leg',
      target: 'rotation',
      keys: [
        { t: 0, v: degreeVec(0, 0, 0) },
        { t: 0.1667, v: degreeVec(0, 0, 0) },
        { t: 0.625, v: degreeVec(0, 0, 0) },
        { t: 0.7083, v: degreeVec(0, 0, 0) },
      ],
    },
    {
      part: 'left_leg',
      target: 'position',
      keys: [
        { t: 0, v: posVec(0, 0, 0) },
        { t: 0.1667, v: posVec(0, 0, -2) },
        { t: 0.625, v: posVec(0, 0, -2) },
        { t: 0.7083, v: posVec(0, 0, 0) },
      ],
    },
    {
      part: 'right_leg',
      target: 'rotation',
      keys: [
        { t: 0, v: degreeVec(0, 0, 0) },
        { t: 0.1667, v: degreeVec(0, 45, 0) },
        { t: 0.625, v: degreeVec(0, 45, 0) },
        { t: 0.7083, v: degreeVec(0, 0, 0) },
      ],
    },
    {
      part: 'right_leg',
      target: 'position',
      keys: [
        { t: 0, v: posVec(0, 0, 0) },
        { t: 0.1667, v: posVec(0.7071, 0, 0) },
        { t: 0.625, v: posVec(0.7071, 0, 0) },
        { t: 0.7083, v: posVec(0, 0, 0) },
      ],
    },
    {
      part: 'left_arm',
      target: 'rotation',
      keys: [
        { t: 0, v: degreeVec(0, 0, 0) },
        { t: 0.1667, v: degreeVec(0, 0, 0) },
        { t: 0.25, v: degreeVec(10.3453, 14.7669, 2.664) },
        { t: 0.4583, v: degreeVec(57.5, 0, 0) },
        { t: 0.625, v: degreeVec(0, 0, 0) },
        { t: 0.7083, v: degreeVec(0, 0, 0) },
      ],
    },
    {
      part: 'left_arm',
      target: 'position',
      keys: [
        { t: 0, v: posVec(0, 0, 0) },
        { t: 0.7083, v: posVec(0, 0, 0) },
      ],
    },
  ],
};

/** 嘎枝挨打（树心还在时不掉血）的动画（CreakingAnimation.CREAKING_INVULNERABLE，26.1.2）：数值照游戏的 posVec / degreeVec / scaleVec 写法录 */
const CREAKING_INVULNERABLE: KeyframeAnimationDef = {
  length: 0.2917,
  looping: false,
  channels: [
    {
      part: 'upper_body',
      target: 'rotation',
      keys: [
        { t: 0, v: degreeVec(0, 0, 0) },
        { t: 0.0833, v: degreeVec(-5, 0, 0) },
        { t: 0.1667, v: degreeVec(5, 0, 0) },
        { t: 0.25, v: degreeVec(0, 0, 0) },
      ],
    },
    {
      part: 'upper_body',
      target: 'position',
      keys: [
        { t: 0, v: posVec(0, 0, 0) },
        { t: 0.0833, v: posVec(0, 0, 0) },
        { t: 0.25, v: posVec(0, 0, 0) },
      ],
    },
    {
      part: 'right_arm',
      target: 'rotation',
      keys: [
        { t: 0, v: degreeVec(0, 0, 0) },
        { t: 0.0833, v: degreeVec(17.5, 0, 0) },
        { t: 0.1667, v: degreeVec(-15, 0, 0) },
        { t: 0.25, v: degreeVec(0, 0, 0) },
      ],
    },
    {
      part: 'right_arm',
      target: 'position',
      keys: [
        { t: 0, v: posVec(0, 0, 0) },
        { t: 0.25, v: posVec(0, 0, 0) },
      ],
    },
    {
      part: 'left_arm',
      target: 'rotation',
      keys: [
        { t: 0, v: degreeVec(0, 0, 0) },
        { t: 0.0833, v: degreeVec(20, 0, 0) },
        { t: 0.1667, v: degreeVec(-15, 0, 0) },
        { t: 0.25, v: degreeVec(0, 0, 0) },
      ],
    },
    {
      part: 'left_arm',
      target: 'position',
      keys: [
        { t: 0, v: posVec(0, 0, 0) },
        { t: 0.25, v: posVec(0, 0, 0) },
      ],
    },
  ],
};

/** 嘎枝死的动画（CreakingAnimation.CREAKING_DEATH，26.1.2）：数值照游戏的 posVec / degreeVec / scaleVec 写法录 */
const CREAKING_DEATH: KeyframeAnimationDef = {
  length: 2.25,
  looping: false,
  channels: [
    {
      part: 'upper_body',
      target: 'rotation',
      keys: [
        { t: 0, v: degreeVec(0, 0, 0) },
        { t: 0.0833, v: degreeVec(-40, 0, 0) },
        { t: 0.1667, v: degreeVec(-5, 0, 0) },
        { t: 0.2917, v: degreeVec(7.5, 0, 0) },
        { t: 0.5833, v: degreeVec(16.25, 0, 0) },
        { t: 0.6667, v: degreeVec(29.0814, 62.5516, 26.5771) },
        { t: 0.75, v: degreeVec(12.2115, 0, 0) },
        { t: 1, v: degreeVec(10.25, 0, 0) },
        { t: 1.0417, v: degreeVec(-47.64, 0, 0) },
        { t: 1.125, v: degreeVec(21.96, 0, 0) },
        { t: 1.25, v: degreeVec(12.5, 0, 0) },
        { t: 2.25, v: degreeVec(17.3266, 7.9022, -0.1381) },
      ],
    },
    {
      part: 'upper_body',
      target: 'position',
      keys: [
        { t: 0, v: posVec(0, 0, 0) },
        { t: 0.0833, v: posVec(0, 0.557, 1.2659) },
        { t: 0.1667, v: posVec(0, -2.0889, -0.3493) },
        { t: 0.2917, v: posVec(0, 0, 0) },
      ],
    },
    {
      part: 'upper_body',
      target: 'scale',
      keys: [
        { t: 0, v: scaleVec(1, 1, 1) },
        { t: 0.0833, v: scaleVec(1, 1.1, 1) },
        { t: 0.1667, v: scaleVec(1, 0.9, 1) },
        { t: 0.2917, v: scaleVec(1, 1, 1) },
      ],
    },
    {
      part: 'right_arm',
      target: 'rotation',
      keys: [
        { t: 0, v: degreeVec(0, 0, 0) },
        { t: 0.2917, v: degreeVec(-10, 0, 0) },
        { t: 0.5, v: degreeVec(0, 0, 0) },
        { t: 1.25, v: degreeVec(-10, 0, 0) },
        { t: 1.5417, v: degreeVec(-10, 0, 0) },
        { t: 1.5833, v: degreeVec(-12.1479, -34.3927, 6.9326) },
        { t: 1.6667, v: degreeVec(-10, 0, 0) },
      ],
    },
    {
      part: 'right_arm',
      target: 'position',
      keys: [
        { t: 0, v: posVec(0, 0, 0) },
        { t: 0.2917, v: posVec(0, 0, 0) },
      ],
    },
    {
      part: 'left_arm',
      target: 'rotation',
      keys: [
        { t: 0, v: degreeVec(0, 0, 0) },
        { t: 0.2917, v: degreeVec(-10, 0, 0) },
        { t: 0.5, v: degreeVec(0, 0, 0) },
        { t: 0.8333, v: degreeVec(-4.4444, 0, 0) },
        { t: 0.875, v: degreeVec(-26.7402, -78.831, 26.3025) },
        { t: 0.9583, v: degreeVec(-5.5556, 0, 0) },
        { t: 1.25, v: degreeVec(-10, 0, 0) },
      ],
    },
    {
      part: 'left_arm',
      target: 'position',
      keys: [
        { t: 0, v: posVec(0, 0, 0) },
        { t: 0.2917, v: posVec(0, 0, 0) },
      ],
    },
    {
      part: 'head',
      target: 'rotation',
      keys: [
        { t: 0, v: degreeVec(0, 0, 0) },
        { t: 0.0833, v: degreeVec(-5, 0, 0) },
        { t: 0.2917, v: degreeVec(10, 0, 0) },
        { t: 0.5, v: degreeVec(2.5, 0, 0) },
        { t: 0.5417, v: degreeVec(5.5, 0, 0) },
        { t: 0.5833, v: degreeVec(-67.4168, -12.9552, -8.0231) },
        { t: 0.6667, v: degreeVec(8.5, 0, 0) },
        { t: 1, v: degreeVec(10.773, -29.5608, -5.3627) },
        { t: 1.25, v: degreeVec(10, 0, 0) },
        { t: 1.7917, v: degreeVec(10, 0, 0) },
        { t: 1.8333, v: degreeVec(12.9625, 39.2735, 8.2901) },
        { t: 1.9167, v: degreeVec(10, 0, 0) },
      ],
    },
    {
      part: 'head',
      target: 'position',
      keys: [
        { t: 0, v: posVec(0, 0, 0) },
        { t: 0.2917, v: posVec(0, 0, 0) },
      ],
    },
  ],
};

/** 嘎枝（CreakingModel.createMesh）：64 × 64，root（y = 24）下 upper_body 挂头（两片 0 厚的枝杈）、身子、两条胳膊，两条腿直接挂 root */
function creakingParts(): ModelPart[] {
  return [
    {
      name: 'root',
      pivot: [0, 24, 0],
      boxes: [],
      children: [
        {
          name: 'upper_body',
          pivot: [-1, -19, 0],
          boxes: [],
          children: [
            {
              name: 'head',
              pivot: [-3, -11, 0],
              boxes: [box([0, 0], [-3, -10, -3], [6, 10, 6]), box([28, 31], [-3, -13, -3], [6, 3, 6]), box([12, 40], [3, -13, 0], [9, 14, 0]), box([34, 12], [-12, -14, 0], [9, 14, 0])],
            },
            { name: 'body', pivot: [0, -7, 1], boxes: [box([0, 16], [0, -3, -3], [6, 13, 5]), box([24, 0], [-6, -4, -3], [6, 7, 5])] },
            { name: 'right_arm', pivot: [-7, -9.5, 1.5], boxes: [box([22, 13], [-2, -1.5, -1.5], [3, 21, 3]), box([46, 0], [-2, 19.5, -1.5], [3, 4, 3])] },
            {
              name: 'left_arm',
              pivot: [6, -9, 0.5],
              boxes: [box([30, 40], [0, -1, -1.5], [3, 16, 3]), box([52, 12], [0, -5, -1.5], [3, 4, 3]), box([52, 19], [0, 15, -1.5], [3, 4, 3])],
            },
          ],
        },
        { name: 'left_leg', pivot: [1.5, -16, 0.5], boxes: [box([42, 40], [-1.5, 0, -1.5], [3, 16, 3]), box([45, 55], [-1.5, 15.7, -4.5], [5, 0, 9])] },
        {
          name: 'right_leg',
          pivot: [-1, -17.5, 0.5],
          boxes: [box([0, 34], [-3, -1.5, -1.5], [3, 19, 3]), box([45, 46], [-5, 17.2, -4.5], [5, 0, 9]), box([12, 34], [-3, -4.5, -1.5], [3, 3, 3])],
        },
      ],
    },
  ];
}

/**
 * 嘎枝的动作（CreakingModel.setupAnim）：头跟着 headPitch / headYaw；canMove（有人看着时 0，不动）时才播走路的关键帧（applyWalk 1 倍速、幅度 1）；
 * attack、invulnerable、death 是各自动画开始了多少 tick（0 是没在播）
 */
function creakingApply(c: Readonly<Record<string, number>>, p: Record<string, PartState>): void {
  head(c, p);
  if ((c.canMove ?? 1) >= 0.5) applyWalkKeyframes(CREAKING_WALK, c, 1, 1, p);
  const anims: [string, KeyframeAnimationDef][] = [
    ['attack', CREAKING_ATTACK],
    ['invulnerable', CREAKING_INVULNERABLE],
    ['death', CREAKING_DEATH],
  ];
  for (const [k, a] of anims) {
    const t = c[k] ?? 0;
    if (t > 0) applyKeyframes(a, t / 20, p);
  }
}

/** 鹦鹉螺游的动画（NautilusAnimation.SWIMMING，26.1.2）：数值照游戏的 posVec / degreeVec 写法录 */
const NAUTILUS_SWIMMING: KeyframeAnimationDef = {
  length: 1,
  looping: true,
  channels: [
    {
      part: 'body',
      target: 'scale',
      keys: [
        { t: 0, v: scaleVec(1, 1, 1) },
        { t: 0.5, v: scaleVec(1, 1, 1.2) },
        { t: 0.75, v: scaleVec(1, 1, 0.9) },
        { t: 0.875, v: scaleVec(1, 1, 1) },
        { t: 1, v: scaleVec(1, 1, 1) },
      ],
    },
    {
      part: 'upper_mouth',
      target: 'rotation',
      keys: [
        { t: 0, v: degreeVec(0, 0, 0) },
        { t: 0.5, v: degreeVec(30, 0, 0) },
        { t: 0.75, v: degreeVec(0, 0, 0) },
        { t: 0.875, v: degreeVec(0, 0, 0) },
        { t: 1, v: degreeVec(0, 0, 0) },
      ],
    },
    {
      part: 'upper_mouth',
      target: 'scale',
      keys: [
        { t: 0, v: scaleVec(1, 1, 1) },
        { t: 0.5, v: scaleVec(1, 1, 1.4) },
        { t: 0.75, v: scaleVec(1, 1, 0.9) },
        { t: 0.875, v: scaleVec(1, 1, 1) },
        { t: 1, v: scaleVec(1, 1, 1) },
      ],
    },
    {
      part: 'inner_mouth',
      target: 'scale',
      keys: [
        { t: 0, v: scaleVec(1, 1, 1) },
        { t: 0.5, v: scaleVec(0.8, 0.8, 1) },
        { t: 0.75, v: scaleVec(1, 1, 0.9) },
        { t: 0.875, v: scaleVec(1, 1, 1) },
        { t: 1, v: scaleVec(1, 1, 1) },
      ],
    },
    {
      part: 'lower_mouth',
      target: 'rotation',
      keys: [
        { t: 0, v: degreeVec(0, 0, 0) },
        { t: 0.5, v: degreeVec(-30, 0, 0) },
        { t: 0.75, v: degreeVec(0, 0, 0) },
        { t: 0.875, v: degreeVec(0, 0, 0) },
        { t: 1, v: degreeVec(0, 0, 0) },
      ],
    },
    {
      part: 'lower_mouth',
      target: 'scale',
      keys: [
        { t: 0, v: scaleVec(1, 1, 1) },
        { t: 0.5, v: scaleVec(1, 1, 1.4) },
        { t: 0.75, v: scaleVec(1, 1, 0.9) },
        { t: 0.875, v: scaleVec(1, 1, 1) },
        { t: 1, v: scaleVec(1, 1, 1) },
      ],
    },
  ],
};

/**
 * 鹦鹉螺（NautilusModel.createBodyMesh）：128 × 128，root（0, 29, −6）下挂壳（三块）和身子（带上嘴、里嘴、下嘴），嘴朝 +z。
 * coral 时是僵尸鹦鹉螺的暖水变种（ZombieNautilusCoralModel）：壳上多挂一组珊瑚（黄、粉、蓝、红，都是 0 厚的面）
 */
function nautilusParts(coral: boolean): ModelPart[] {
  const plane = (name: string, uv: [number, number], pivot: Vec3, ry: number, from: Vec3, size: Vec3): ModelPart => ({ name, pivot, rotation: [0, ry, 0], boxes: [box(uv, from, size)] });
  const corals: ModelPart = {
    name: 'corals',
    pivot: [8, 4.5, -8],
    boxes: [],
    children: [
      {
        name: 'yellow_coral',
        pivot: [0, -11, 11],
        boxes: [],
        children: [plane('yellow_coral_second', [0, 85], [0, 0, 2], -0.7854, [-4.5, -3.5, 0], [6, 8, 0]), plane('yellow_coral_first', [0, 85], [0, 0, 0], 0.7854, [-4.5, -3.5, 0], [6, 8, 0])],
      },
      {
        name: 'pink_coral',
        pivot: [-12.5, -18, 11],
        boxes: [box([-8, 94], [-4.5, 4.5, 0], [6, 0, 8])],
        children: [{ name: 'pink_coral_second', pivot: [-1.5, 4.5, 4], rotation: [0, 0, 1.5708], boxes: [box([-8, 94], [-3, 0, -4], [6, 0, 8])] }],
      },
      {
        name: 'blue_coral',
        pivot: [-14, 0, 5.5],
        boxes: [],
        children: [plane('blue_second', [0, 102], [0, 0, -2], 0.7854, [-3.5, -5.5, 0], [5, 10, 0]), plane('blue_first', [0, 102], [0, 0, 0], -0.7854, [-3.5, -5.5, 0], [5, 10, 0])],
      },
      {
        name: 'red_coral',
        pivot: [0, 0, 0],
        boxes: [],
        children: [plane('red_coral_second', [0, 112], [-0.5, -1, 1.5], -0.829, [-2.5, -5.5, 0], [4, 10, 0]), plane('red_coral_first', [0, 112], [0, 0, 0], 0.7854, [-4.5, -5.5, 0], [6, 10, 0])],
      },
    ],
  };
  return [
    {
      name: 'root',
      pivot: [0, 29, -6],
      boxes: [],
      children: [
        {
          name: 'shell',
          pivot: [0, -13, 5],
          boxes: [box([0, 0], [-7, -10, -7], [14, 10, 16]), box([0, 26], [-7, 0, -7], [14, 8, 20]), box([48, 26], [-7, 0, 6], [14, 8, 0])],
          ...(coral ? { children: [corals] } : {}),
        },
        {
          name: 'body',
          pivot: [0, -8.5, 12.3],
          boxes: [box([0, 54], [-5, -4.51, -3], [10, 8, 14]), box([0, 76], [-5, -4.51, 7], [10, 8, 0])],
          children: [
            { name: 'upper_mouth', pivot: [0, -2.51, 7], boxes: [box([54, 54], [-5, -2, 0], [10, 4, 4], { grow: -0.001 })] },
            { name: 'inner_mouth', pivot: [0, -0.51, 7.5], boxes: [box([54, 70], [-3, -2, -0.5], [6, 4, 4])] },
            { name: 'lower_mouth', pivot: [0, 1.49, 7], boxes: [box([54, 62], [-5, -1.98, 0], [10, 4, 4], { grow: -0.001 })] },
          ],
        },
      ],
    },
  ];
}

/**
 * 鹦鹉螺的动作（NautilusModel.setupAnim）：身子跟着 headYaw / headPitch 转（各限 ±10°）；游的关键帧一直在播：
 * applyWalk(walk + age / 5, walkAmount + 0.2, 2, 3)
 */
function nautilusApply(c: Readonly<Record<string, number>>, p: Record<string, PartState>): void {
  const lim = (v: number | undefined) => Math.max(-10, Math.min(10, v ?? 0)) * deg;
  p.body!.rotation[1] = lim(c.headYaw);
  p.body!.rotation[0] = lim(c.headPitch);
  applyWalkKeyframes(NAUTILUS_SWIMMING, { ...c, walk: (c.walk ?? 0) + (c.age ?? 0) / 5, walkAmount: (c.walkAmount ?? 0) + 0.2 }, 2, 3, p);
}

/**
 * 焦骸（SkeletonModel.createSingleModelDualBodyLayer）：64 × 64，一张贴图上两层：细条的骷髅身子、外面套一层（头外扩 0.2、身子外扩 0.025，
 * 手臂和腿外面一圈 3 × 12 × 3）；帽子层是空的
 */
function parchedParts(): ModelPart[] {
  return [
    { name: 'head', pivot: [0, 0, 0], boxes: [box([0, 0], [-4, -8, -4], [8, 8, 8]), box([0, 32], [-4, -8, -4], [8, 8, 8], { grow: 0.2 })], children: [{ name: 'hat', pivot: [0, 0, 0], boxes: [] }] },
    { name: 'body', pivot: [0, 0, 0], boxes: [box([16, 16], [-4, 0, -2], [8, 12, 4]), box([28, 0], [-4, 10, -2], [8, 1, 4]), box([16, 48], [-4, 0, -2], [8, 12, 4], { grow: 0.025 })] },
    { name: 'right_arm', pivot: [-5.5, 2, 0], boxes: [box([40, 16], [-1, -2, -1], [2, 12, 2]), box([42, 33], [-1.55, -2.025, -1.5], [3, 12, 3])] },
    { name: 'left_arm', pivot: [5.5, 2, 0], boxes: [box([56, 16], [-1, -2, -1], [2, 12, 2]), box([40, 48], [-1.45, -2.025, -1.5], [3, 12, 3])] },
    { name: 'right_leg', pivot: [-2, 12, 0], boxes: [box([0, 16], [-1, 0, -1], [2, 12, 2]), box([0, 49], [-1.5, 0, -1.5], [3, 12, 3])] },
    { name: 'left_leg', pivot: [2, 12, 0], boxes: [box([0, 16], [-1, 0, -1], [2, 12, 2]), box([4, 49], [-1.5, 0, -1.5], [3, 12, 3])] },
  ];
}

/**
 * 幻术师的手势（IllagerModel）：0–4 同唤魔者，5 是拉弓（BOW_AND_ARROW：右臂 xRot −π/2 + 头的 xRot、yRot −0.1 + 头的 yRot，
 * 左臂 xRot −0.9424779 + 头的 xRot、yRot 头的 yRot − 0.4、zRot π/2）
 */
/** 分身的位移控制量：clone0x … clone3z（格，游戏的 Illusioner.getIllusionOffsets；游戏里随机挪，模板自己给） */
const ILLUSION_CONTROLS: Readonly<Record<string, number>> = Object.fromEntries([0, 1, 2, 3].flatMap((i) => ['x', 'y', 'z'].map((k) => [`clone${i}${k}`, 0])));

/**
 * 幻术师的分身（IllusionerRenderer.submit）：invisible ≥ 0.5 时画四份，第 i 份挪 cloneI(x, y, z) 再加
 * (cos(i + age·0.5)·0.025, cos(i + age·0.75)·0.0125, cos(i + age·0.7)·0.025)；不隐身时照常一份
 */
function illusionCopies(c: Readonly<Record<string, number>>): Vec3[] {
  if ((c.invisible ?? 0) < 0.5) return [];
  const age = c.age ?? 0;
  return [0, 1, 2, 3].map((i): Vec3 => [
    (c[`clone${i}x`] ?? 0) + Math.cos(i + age * 0.5) * 0.025,
    (c[`clone${i}y`] ?? 0) + Math.cos(i + age * 0.75) * 0.0125,
    (c[`clone${i}z`] ?? 0) + Math.cos(i + age * 0.7) * 0.025,
  ]);
}

function illusionerApply(c: Readonly<Record<string, number>>, p: Record<string, PartState>): void {
  evokerApply(c, p);
  if (Math.round(c.armPose ?? 2) !== 5) return;
  const hx = p.head!.rotation[0];
  const hy = p.head!.rotation[1];
  p.right_arm!.rotation = [-PI / 2 + hx, -0.1 + hy, 0];
  p.left_arm!.rotation = [-0.9424779 + hx, hy - 0.4, PI / 2];
  p.arms!.visible = false;
  p.right_arm!.visible = true;
  p.left_arm!.visible = true;
}

/** 鞍层：saddle ≥ 0.5 时画（游戏里有鞍才有这一层） */
function saddled(c: Readonly<Record<string, number>>): number {
  return (c.saddle ?? 0) >= 0.5 ? 1 : 0;
}

/** 两套长方体按部件名合起来（装备层：整套模型的长方体加上装备自己多出来的） */
function mergeBoxes(...sets: Readonly<Record<string, readonly ModelBox[]>>[]): Record<string, readonly ModelBox[]> {
  const out: Record<string, ModelBox[]> = {};
  for (const set of sets) for (const [k, bs] of Object.entries(set)) (out[k] ??= []).push(...bs);
  return out;
}

/**
 * 马类的鞍（EquineSaddleModel.createSaddleLayer）：马的整套网格加上鞍（10×9×9，外扩 0.5）、嘴边的两个扣、笼头（外扩 0.22、0.2），
 * 缰绳两片（0 厚，挂在 left_saddle_line / right_saddle_line，转 −π/6，ridden 时才显示）
 */
function equineSaddleBoxes(parts: readonly ModelPart[]): Record<string, readonly ModelBox[]> {
  return mergeBoxes(sameBoxes(parts), {
    body: [box([26, 0], [-5, -8, -9], [10, 9, 9], { grow: 0.5 })],
    head_parts: [
      box([29, 5], [2, -9, -6], [1, 2, 2]),
      box([29, 5], [-3, -9, -6], [1, 2, 2]),
      box([1, 1], [-3, -11, -1.9], [6, 5, 6], { grow: 0.22 }),
      box([19, 0], [-2, -11, -4], [4, 5, 2], { grow: 0.2 }),
    ],
    left_saddle_line: [box([32, 2], [3.1, -6, -8], [0, 3, 16])],
    right_saddle_line: [box([32, 2], [-3.1, -6, -8], [0, 3, 16])],
  });
}

/** 马类的鞍层：贴图 equipment/<kind>_saddle/saddle */
function equineSaddleLayer(kind: string, parts: readonly ModelPart[]): ModelLayer {
  return { texture: `minecraft:entity/equipment/${kind}_saddle/saddle`, texSize: [64, 64], boxes: equineSaddleBoxes(parts), opacity: saddled };
}

/**
 * 骆驼的鞍（CamelSaddleModel.createSaddleLayer）：骆驼的整套网格加上鞍（三块，外扩 0.05）、笼头（挂头上）、
 * 缰绳（reins，0 厚的三片，ridden 时才显示）
 */
function camelSaddleBoxes(parts: readonly ModelPart[]): Record<string, readonly ModelBox[]> {
  const g = { grow: 0.05 };
  return mergeBoxes(sameBoxes(parts), {
    body: [box([74, 64], [-4.5, -17, -15.5], [9, 5, 11], g), box([92, 114], [-3.5, -20, -15.5], [7, 3, 11], g), box([0, 89], [-7.5, -12, -23.5], [15, 12, 27], g)],
    reins: [box([98, 42], [3.51, -18, -17], [0, 7, 15]), box([84, 57], [-3.5, -18, -2], [7, 7, 0]), box([98, 42], [-3.51, -18, -17], [0, 7, 15])],
    head: [
      box([60, 87], [-3.5, -7, -15], [7, 8, 19], g),
      box([21, 64], [-3.5, -21, -15], [7, 14, 7], g),
      box([50, 64], [-2.5, -21, -21], [5, 5, 6], g),
      box([74, 70], [2.5, -19, -18], [1, 2, 2]),
      box([74, 70], [-3.5, -19, -18], [1, 2, 2], { mirror: true }),
    ],
  });
}

/** 马铠的材料（armor 控制量 1–6；0 是没穿）：同游戏 equipment 里有 horse_body 层的六种 */
export const HORSE_ARMOR_MATERIALS = ['leather', 'copper', 'iron', 'gold', 'diamond', 'netherite'] as const;

/**
 * 马铠层（equipment/<材料>.json 的 horse_body）：马的整套网格外扩 0.1（AbstractEquineModel.createBodyMesh(0.1)）；
 * 皮革是染色的底层（不写 EntityOptions.color 时 #A06540）加一层不染色的 leather_overlay
 */
function horseArmorLayers(parts: readonly ModelPart[]): ModelLayer[] {
  const boxes = grown(parts, 0.1);
  const on = (k: number) => (c: Readonly<Record<string, number>>) => (Math.round(c.armor ?? 0) === k ? 1 : 0);
  const tex = (n: string) => `minecraft:entity/equipment/horse_body/${n}`;
  return [
    { texture: tex('leather'), texSize: [64, 64], boxes, tint: '#A06540', opacity: on(1) },
    { texture: tex('leather_overlay'), texSize: [64, 64], boxes, opacity: on(1) },
    ...HORSE_ARMOR_MATERIALS.slice(1).map((m, i): ModelLayer => ({ texture: tex(m), texSize: [64, 64], boxes, opacity: on(i + 2) })),
  ];
}

/**
 * 狼铠（WolfArmorLayer，equipment/armadillo_scute.json 的 wolf_body）：狼的整套网格外扩 0.2（AdultWolfModel.createBodyLayer(0.2)），
 * 犰狳鳞甲的底层加一层染色的 overlay（染了色才画：armorDyed ≥ 0.5，颜色是 EntityOptions.color）；
 * armorCracks 1–3 再叠一层半透明的裂纹（wolf/wolf_armor_crackiness_low / medium / high）。幼年不画（游戏同）
 */
function wolfArmorLayers(parts: readonly ModelPart[]): ModelLayer[] {
  const boxes = grown(parts, 0.2);
  const armored = (c: Readonly<Record<string, number>>) => (c.armor ?? 0) >= 0.5;
  const tex = (n: string) => `minecraft:entity/equipment/wolf_body/${n}`;
  return [
    { texture: tex('armadillo_scute'), texSize: [64, 32], boxes, opacity: (c) => (armored(c) ? 1 : 0) },
    { texture: tex('armadillo_scute_overlay'), texSize: [64, 32], boxes, tint: '#FFFFFF', opacity: (c) => (armored(c) && (c.armorDyed ?? 0) >= 0.5 ? 1 : 0) },
    ...(['low', 'medium', 'high'] as const).map(
      (k, i): ModelLayer => ({ texture: `minecraft:entity/wolf/wolf_armor_crackiness_${k}`, texSize: [64, 32], boxes, kind: 'translucent', opacity: (c) => (armored(c) && Math.round(c.armorCracks ?? 0) === i + 1 ? 1 : 0) }),
    ),
  ];
}

/** 项圈层（WolfCollarLayer、CatCollarLayer）：collar 是染料颜色的序号 + 1（1–16，0 是没有项圈），贴图按 DyeColor 的 textureDiffuseColor 染 */
function collarLayer(texture: string, texSize: readonly [number, number], boxes: Readonly<Record<string, readonly ModelBox[]>>): ModelLayer {
  return { texture, texSize, boxes, tintOf: (c) => dyeTint((c.collar ?? 1) - 1), opacity: (c) => ((c.collar ?? 0) >= 0.5 ? 1 : 0) };
}

/**
 * 幼年的狼（BabyWolfModel、WOLF_BABY，32 × 32）：贴图 wolf_<种>[_tame|_angry]_baby；项圈层同网格，贴图 wolf_collar_baby（32 × 32）；
 * 狼铠只画成年的（WolfArmorLayer 跳过幼年）。头带两只耳朵和鼻子，身子不横躺；尾巴的 xRot 每帧被 tailAngle 盖掉（野生的 π/5），
 * 网格里写的 −0.5236 不会出现，这里直接写 π/5，同成年。走路、摇尾巴同成年（WolfModel）
 */
function babyWolf(): BabyModelDef {
  const leg = (name: string, uv: [number, number], x: number, z: number): ModelPart => ({ name, pivot: [x, 21, z], boxes: [box(uv, [-1, 0, -1], [2, 3, 2])] });
  const parts: ModelPart[] = [
    {
      name: 'head',
      pivot: [0, 18.25, -4],
      boxes: [box([0, 12], [-2.99, -3.25, -3], [6, 5, 5], { grow: 0.025 }), box([17, 12], [-1.5, -0.24, -5], [3, 2, 2])],
      children: [
        { name: 'right_ear', pivot: [-2, -4.25, -0.5], boxes: [box([0, 5], [-1, -1, -0.5], [2, 2, 1])] },
        { name: 'left_ear', pivot: [2, -4.25, -0.5], boxes: [box([20, 5], [-1, -1, -0.5], [2, 2, 1])] },
      ],
    },
    { name: 'body', pivot: [0, 19, 0], boxes: [box([0, 0], [-3, -2, -4], [6, 4, 8])] },
    leg('right_hind_leg', [0, 22], -1.5, 3),
    leg('left_hind_leg', [8, 22], 1.5, 3),
    leg('right_front_leg', [0, 0], -1.5, -3),
    leg('left_front_leg', [20, 0], 1.5, -3),
    {
      name: 'tail',
      pivot: [0, 19, 3],
      rotation: [PI / 5, 0, 0],
      boxes: [],
      children: [{ name: 'tail_r1', pivot: [0, -0.6, 0.2], rotation: [-3.1, 0, 0], boxes: [box([22, 16], [-1, -5.7, -1], [2, 6, 2])] }],
    },
  ];
  return { texSize: [32, 32], parts, layers: [collarLayer('minecraft:entity/wolf/wolf_collar_baby', [32, 32], sameBoxes(parts))] };
}

/** 猫的项圈网格（AdultFelineModel.createBodyMesh(0.01)）：除了尾巴末节（−0.02 不变）都外扩 0.01 */
function catCollarBoxes(parts: readonly ModelPart[]): Record<string, readonly ModelBox[]> {
  const b = grown(parts, 0.01);
  return { ...b, tail2: sameBoxes(parts).tail2! };
}

/** 鹦鹉螺护甲的材料（armor 控制量 1–5；0 是没穿）：equipment 里有 nautilus_body 层的五种 */
export const NAUTILUS_ARMOR_MATERIALS = ['copper', 'iron', 'gold', 'diamond', 'netherite'] as const;

/** 鹦鹉螺护甲（NautilusArmorModel.createBodyLayer）：只有壳，前两块外扩 0.01；贴图 equipment/nautilus_body/<材料> */
function nautilusArmorLayers(): ModelLayer[] {
  const boxes = { shell: [box([0, 0], [-7, -10, -7], [14, 10, 16], { grow: 0.01 }), box([0, 26], [-7, 0, -7], [14, 8, 20], { grow: 0.01 }), box([48, 26], [-7, 0, 6], [14, 8, 0])] };
  return NAUTILUS_ARMOR_MATERIALS.map((m, i): ModelLayer => ({
    texture: `minecraft:entity/equipment/nautilus_body/${m}`,
    texSize: [128, 128],
    boxes,
    opacity: (c) => (Math.round(c.armor ?? 0) === i + 1 ? 1 : 0),
  }));
}

/** 马的花纹（markings 控制量 1–4；0 是没有）：HorseMarkingLayer 的 white、whitefield、whitedots、blackdots */
export const HORSE_MARKINGS = ['white', 'whitefield', 'whitedots', 'blackdots'] as const;

/** 马的花纹层（HorseMarkingLayer）：本体同一套网格，半透明（entityTranslucent），贴图 horse/horse_markings_<花纹> */
function horseMarkingLayers(parts: readonly ModelPart[]): ModelLayer[] {
  const boxes = sameBoxes(parts);
  return HORSE_MARKINGS.map((m, i): ModelLayer => ({
    texture: `minecraft:entity/horse/horse_markings_${m}`,
    texSize: [64, 64],
    boxes,
    kind: 'translucent',
    opacity: (c) => (Math.round(c.markings ?? 0) === i + 1 ? 1 : 0),
  }));
}

/** 只留部件的骨架（枢轴、转角、子部件），去掉长方体：整个模型改由一层画时用（allay 的半透明） */
function bonesOnly(parts: readonly ModelPart[]): ModelPart[] {
  return parts.map((p) => ({ ...p, boxes: [], ...(p.children ? { children: bonesOnly(p.children) } : {}) }));
}

/**
 * 熊猫爪子里的东西（PandaHoldsItemLayer）：坐着、没受惊时才画，挪 (0.1, 1.4, −0.6) 格；
 * eating 时 z 再减 0.2·sin(age·0.6) + 0.2、y 减 0.09·sin(age·0.6)
 */
function pandaCarry(c: Readonly<Record<string, number>>): CarryOp[] | null {
  if ((c.sit ?? 0) < 0.5 || (c.scared ?? 0) >= 0.5) return null;
  let z = -0.6;
  let y = 1.4;
  if ((c.eating ?? 0) >= 0.5) {
    const s = Math.sin((c.age ?? 0) * 0.6);
    z -= 0.2 * s + 0.2;
    y -= 0.09 * s;
  }
  return [{ t: [0.1 * 16, y * 16, z * 16] }];
}

function resized(base: EntityModelDef, id: string, texture: string, scale: number): EntityModelDef {
  return { ...base, id, variants: { default: texture }, space: { kind: 'entity', scale } };
}

// ---- 头颅（游戏的 SkullModel、PiglinHeadModel、DragonHeadModel；贴图是各生物本体的贴图，玩家头是皮肤） ----

/** 头颅的头：8 × 8 × 8，底面在 y = 0；人形的贴图（64 × 64）有帽子层，外扩 0.25（比生物身上的 0.5 小） */
function skullParts(hat: boolean): ModelPart[] {
  const head: ModelPart = { name: 'head', pivot: [0, 0, 0], boxes: [box([0, 0], [-4, -8, -4], [8, 8, 8])] };
  return [hat ? { ...head, children: [{ name: 'hat', pivot: [0, 0, 0], boxes: [box([32, 0], [-4, -8, -4], [8, 8, 8], { grow: 0.25 })] }] } : head];
}
function skullDef(id: string, texture: string, hat: boolean): EntityModelDef {
  return { id, texSize: [64, hat ? 64 : 32], variants: { default: texture }, space: { kind: 'skull' }, parts: skullParts(hat), controls: {} };
}

/** 头颅的方块 ID → 模型（物品、方块、戴在头上的都用这一份） */
export const SKULL_MODELS: Readonly<Record<string, EntityModelDef>> = {
  'minecraft:skeleton_skull': skullDef('minecraft:skeleton_skull', 'minecraft:entity/skeleton/skeleton', false),
  'minecraft:wither_skeleton_skull': skullDef('minecraft:wither_skeleton_skull', 'minecraft:entity/skeleton/wither_skeleton', false),
  'minecraft:creeper_head': skullDef('minecraft:creeper_head', 'minecraft:entity/creeper/creeper', false),
  'minecraft:zombie_head': skullDef('minecraft:zombie_head', 'minecraft:entity/zombie/zombie', true),
  // 玩家头：不给皮肤时是默认的粗手臂皮肤
  'minecraft:player_head': skullDef('minecraft:player_head', 'minecraft:entity/player/wide/steve', true),
  'minecraft:piglin_head': {
    id: 'minecraft:piglin_head',
    texSize: [64, 64],
    variants: { default: 'minecraft:entity/piglin/piglin' },
    space: { kind: 'skull' },
    parts: [
      {
        name: 'head',
        pivot: [0, 0, 0],
        boxes: [box([0, 0], [-5, -8, -4], [10, 8, 8]), box([31, 1], [-2, -4, -5], [4, 4, 1]), box([2, 4], [2, -2, -5], [1, 2, 1]), box([2, 0], [-3, -2, -5], [1, 2, 1])],
        children: [
          { name: 'left_ear', pivot: [4.5, -6, 0], boxes: [box([51, 6], [0, 0, -2], [1, 5, 4])] },
          { name: 'right_ear', pivot: [-4.5, -6, 0], boxes: [box([39, 6], [-1, 0, -2], [1, 5, 4])] },
        ],
      },
    ],
    // animation：游戏里通着红石时一直走的刻数（物品、不通电时是 0），耳朵按它扇
    controls: { animation: 0 },
    apply(c, p) {
      const a = (c.animation ?? 0) * PI * 0.2;
      p.left_ear!.rotation[2] = -(Math.cos(a * 1.2) + 2.5) * 0.2;
      p.right_ear!.rotation[2] = (Math.cos(a) + 2.5) * 0.2;
    },
  },
  'minecraft:dragon_head': {
    id: 'minecraft:dragon_head',
    texSize: [256, 256],
    variants: { default: 'minecraft:entity/enderdragon/dragon' },
    space: { kind: 'skull' },
    parts: [
      {
        name: 'head',
        pivot: [0, -7.986666, 0],
        scale: 0.75,
        boxes: [
          box([176, 44], [-6, -1, -24], [12, 5, 16]),
          box([112, 30], [-8, -8, -10], [16, 16, 16]),
          box([0, 0], [-5, -12, -4], [2, 4, 6], { mirror: true }),
          box([112, 0], [-5, -3, -22], [2, 2, 4], { mirror: true }),
          box([0, 0], [3, -12, -4], [2, 4, 6]),
          box([112, 0], [3, -3, -22], [2, 2, 4]),
        ],
        children: [{ name: 'jaw', pivot: [0, 4, -8], boxes: [box([176, 65], [-6, 0, -16], [12, 4, 16])] }],
      },
    ],
    // animation 同猪灵头：下巴按它开合，0 时张开 0.2 弧度
    controls: { animation: 0 },
    apply(c, p) {
      p.jaw!.rotation[0] = (Math.sin((c.animation ?? 0) * PI * 0.2) + 1) * 0.2;
    },
  },
};

// ---- 床、旗帜、盾牌（游戏的 BedRenderer、BannerModel / BannerFlagModel、ShieldModel）：物品、结构里的方块和 entity() 都用 ----

export const DYE_COLORS = SHULKER_COLORS;
export type DyeColorName = (typeof DYE_COLORS)[number];
/** 染料的贴图乘色（游戏 DyeColor 的 textureDiffuseColor）：旗帜、盾牌的图案按它染 */
export const DYE_TEXTURE_COLOR: Readonly<Record<DyeColorName, string>> = {
  white: '#F9FFFE',
  orange: '#F9801D',
  magenta: '#C74EBD',
  light_blue: '#3AB3DA',
  yellow: '#FED83D',
  lime: '#80C71F',
  pink: '#F38BAA',
  gray: '#474F52',
  light_gray: '#9D9D97',
  cyan: '#169C9C',
  purple: '#8932B8',
  blue: '#3C44AA',
  brown: '#835432',
  green: '#5E7C16',
  red: '#B02E26',
  black: '#1D1D21',
};

/** 旗帜图案的一层：图案名（贴图 entity/banner/<名>.png）和染料 */
export interface BannerLayer {
  pattern: string;
  color: DyeColorName;
}
/** 不祥旗帜（白色的旗帜加八层图案，游戏的 Raid.getBannerComponentPatch） */
export const OMINOUS_BANNER_LAYERS: readonly BannerLayer[] = [
  { pattern: 'rhombus', color: 'cyan' },
  { pattern: 'stripe_bottom', color: 'light_gray' },
  { pattern: 'stripe_center', color: 'gray' },
  { pattern: 'border', color: 'light_gray' },
  { pattern: 'stripe_middle', color: 'black' },
  { pattern: 'half_horizontal', color: 'light_gray' },
  { pattern: 'circle', color: 'light_gray' },
  { pattern: 'border', color: 'black' },
];

const raw = (id: string, texture: string, parts: ModelPart[], controls: Record<string, number> = {}, apply?: EntityModelDef['apply']): EntityModelDef => ({
  id,
  texSize: [64, 64],
  variants: { default: texture },
  space: { kind: 'raw' },
  parts,
  controls,
  ...(apply ? { apply } : {}),
});

/** 旗帜：standing 是插在地上的（有旗杆），否则挂在墙上；flag 跟着 phase（0–1，游戏里按位置和时间走）轻轻摆 */
function bannerParts(standing: boolean): ModelPart[] {
  const y = standing ? -44 : -20.5;
  return [
    ...(standing ? [{ name: 'pole', pivot: [0, 0, 0] as Vec3, boxes: [box([44, 0], [-1, -42, -1], [2, 42, 2])] }] : []),
    { name: 'bar', pivot: [0, 0, 0], boxes: [box([0, 42], [-10, y, standing ? -1 : 9.5], [20, 2, 2])] },
    { name: 'flag', pivot: [0, y, standing ? 0 : 10.5], boxes: [box([0, 0], [-10, 0, -2], [20, 40, 1])] },
  ];
}
const bannerApply: EntityModelDef['apply'] = (c, p) => {
  p.flag!.rotation[0] = (-0.0125 + 0.01 * Math.cos(2 * PI * (c.phase ?? 0))) * PI;
};

/** EntityModelDef.copies 最多几份（幻术师是四份） */
export const MAX_ENTITY_COPIES = 4;

/** 实体渲染的方块、物品的部件（不在 entity() 里） */
export const BLOCK_ENTITY_MODELS: Readonly<Record<string, EntityModelDef>> = {
  // 床头、床尾：身子 16 × 16 × 6，床头不画上面（y 大的那面）、床尾不画下面；床腿 3 × 3 × 3 不画下面，各自转过
  bed_head: raw('bed_head', 'minecraft:entity/bed/red', [
    { name: 'main', pivot: [0, 0, 0], boxes: [box([0, 0], [0, 0, 0], [16, 16, 6], { hide: ['up'] })] },
    { name: 'left_leg', pivot: [0, 0, 0], rotation: [PI / 2, 0, PI / 2], boxes: [box([50, 6], [0, 6, 0], [3, 3, 3], { hide: ['down'] })] },
    { name: 'right_leg', pivot: [0, 0, 0], rotation: [PI / 2, 0, PI], boxes: [box([50, 18], [-16, 6, 0], [3, 3, 3], { hide: ['down'] })] },
  ]),
  bed_foot: raw('bed_foot', 'minecraft:entity/bed/red', [
    { name: 'main', pivot: [0, 0, 0], boxes: [box([0, 22], [0, 0, 0], [16, 16, 6], { hide: ['down'] })] },
    { name: 'left_leg', pivot: [0, 0, 0], rotation: [PI / 2, 0, 0], boxes: [box([50, 0], [0, 6, -16], [3, 3, 3], { hide: ['down'] })] },
    { name: 'right_leg', pivot: [0, 0, 0], rotation: [PI / 2, 0, (PI * 3) / 2], boxes: [box([50, 12], [-16, 6, -16], [3, 3, 3], { hide: ['down'] })] },
  ]),
  banner: raw('banner', 'minecraft:entity/banner/banner_base', bannerParts(true), { phase: 0 }, bannerApply),
  wall_banner: raw('wall_banner', 'minecraft:entity/banner/banner_base', bannerParts(false), { phase: 0 }, bannerApply),
  shield: raw('shield', 'minecraft:entity/shield/shield_base_nopattern', [
    { name: 'plate', pivot: [0, 0, 0], boxes: [box([0, 0], [-6, -11, -2], [12, 22, 1])] },
    { name: 'handle', pivot: [0, 0, 0], boxes: [box([26, 0], [-1, -3, -1], [2, 6, 6])] },
  ]),
};

/**
 * 旗帜图案的几层（游戏的 BannerRenderer.submitPatterns）：先是底色（图案 base 按底色染），再按顺序最多 16 层；
 * 都是旗面那一块，按图案贴图的透明度叠上去
 */
export function bannerLayers(base: DyeColorName, layers: readonly BannerLayer[], standing = true): ModelLayer[] {
  return patternLayers('banner', { flag: bannerParts(standing).find((p) => p.name === 'flag')!.boxes }, base, layers);
}

/** 图案层（旗帜、盾牌通用）：先是底色（图案 base 按底色染），再按顺序最多 16 层；贴图在 entity/<dir>/<图案名> */
export function patternLayers(dir: 'banner' | 'shield', boxes: Readonly<Record<string, readonly ModelBox[]>>, base: DyeColorName, layers: readonly BannerLayer[]): ModelLayer[] {
  return [{ pattern: 'base', color: base }, ...layers.slice(0, 16)].map((l) => ({
    texture: `minecraft:entity/${dir}/${l.pattern}`,
    texSize: [64, 64] as const,
    boxes,
    kind: 'translucent' as const,
    tint: DYE_TEXTURE_COLOR[l.color],
  }));
}

const dyeVariants = (texture: (c: DyeColorName) => string) => Object.fromEntries(DYE_COLORS.map((c) => [c, texture(c)])) as Record<DyeColorName, string>;
const SHIELD_PLATE = BLOCK_ENTITY_MODELS.shield!.parts[0]!.boxes;

/** 整张床（两格长，平放）：床头、床尾各按游戏朝南放的样子（BedRenderer 的变换）摆好，底面中心在原点、床头朝 +z */
function wholeBed(): ModelPart[] {
  const half = (name: 'head' | 'foot', z: number): ModelPart => ({
    name,
    // 游戏的 translation(0, 9/16, 0) · rotate(X 90°) · rotateAround(Z 180°) 合起来：(x, y, z) → (16 − x, 9 − z, 16 − y)，再把 x 挪到以 0 为中心
    pivot: [8, 9, z],
    rotation: [-PI / 2, 0, PI],
    boxes: [],
    children: BLOCK_ENTITY_MODELS[`bed_${name}`]!.parts.map((p) => ({ ...p, name: `${name}_${p.name}` })),
  });
  return [half('head', 16), half('foot', 0)];
}

/** 给模板的 entity() 用的床、旗帜、盾牌 */
const PUBLIC_BLOCK_ENTITIES: Readonly<Record<string, EntityModelDef>> = {
  'minecraft:bed': { id: 'minecraft:bed', texSize: [64, 64], variants: dyeVariants((c) => `minecraft:entity/bed/${c}`), space: { kind: 'raw' }, parts: wholeBed(), controls: {} },
  'minecraft:banner': {
    ...BLOCK_ENTITY_MODELS.banner!,
    id: 'minecraft:banner',
    variants: dyeVariants(() => 'minecraft:entity/banner/banner_base'),
    space: { kind: 'skull', scale: 2 / 3 },
    patterns: { dir: 'banner', boxes: { flag: bannerParts(true).find((p) => p.name === 'flag')!.boxes } },
  },
  'minecraft:wall_banner': {
    ...BLOCK_ENTITY_MODELS.wall_banner!,
    id: 'minecraft:wall_banner',
    variants: dyeVariants(() => 'minecraft:entity/banner/banner_base'),
    space: { kind: 'skull', scale: 2 / 3 },
    patterns: { dir: 'banner', boxes: { flag: bannerParts(false).find((p) => p.name === 'flag')!.boxes } },
  },
  'minecraft:shield': {
    ...BLOCK_ENTITY_MODELS.shield!,
    id: 'minecraft:shield',
    variants: { default: 'minecraft:entity/shield/shield_base_nopattern', ...dyeVariants(() => 'minecraft:entity/shield/shield_base') },
    space: { kind: 'skull', offset: [0, 11 / 16, 0] },
    patterns: { dir: 'shield', boxes: { plate: SHIELD_PLATE } },
  },
};

// ---- 潮涌核心、饰纹陶罐、钟、铜傀儡雕像（游戏的 ConduitRenderer、DecoratedPotRenderer、BellModel、CopperGolemModel 的雕像姿势） ----

const G = -0.015;
const ARM_R = (from: Vec3) => box([36, 16], from, [3, 10, 4]);
const ARM_L = (from: Vec3) => box([50, 16], from, [3, 10, 4]);
const LEG_R = (from: Vec3) => box([0, 27], from, [4, 5, 4]);
const LEG_L = (from: Vec3) => box([16, 27], from, [4, 5, 4]);
/** 铜傀儡站着的头：脸 8 × 5 × 10（外扩 face）、鼻子、天线杆、天线头 */
const golemHead = (face: number): ModelBox[] => [
  box([0, 0], [-4, -5, -5], [8, 5, 10], face ? { grow: face } : {}),
  box([56, 0], [-1, -2, -6], [2, 3, 2]),
  box([37, 8], [-1, -9, -1], [2, 4, 2], { grow: G }),
  box([37, 0], [-2, -13, -2], [4, 4, 4], { grow: G }),
];

/** 铜傀儡雕像的四种姿势（模型像素 y 朝下、脸朝 −z，脚底在 y = 0；数值按游戏 CopperGolemModel 各姿势的层） */
export const COPPER_GOLEM_POSES = ['standing', 'running', 'sitting', 'star'] as const;
export type CopperGolemPose = (typeof COPPER_GOLEM_POSES)[number];
const GOLEM_POSE_PARTS: Readonly<Record<CopperGolemPose, ModelPart[]>> = {
  standing: [
    {
      name: 'body',
      pivot: [0, -5, 0],
      boxes: [box([0, 15], [-4, -6, -3], [8, 6, 6])],
      children: [
        { name: 'head', pivot: [0, -6, 0], boxes: golemHead(0.015) },
        { name: 'right_arm', pivot: [-4, -6, 0], boxes: [ARM_R([-3, -1, -2])] },
        { name: 'left_arm', pivot: [4, -6, 0], boxes: [ARM_L([0, -1, -2])] },
      ],
    },
    { name: 'right_leg', pivot: [0, -5, 0], boxes: [LEG_R([-4, 0, -2])] },
    { name: 'left_leg', pivot: [0, -5, 0], boxes: [LEG_L([0, 0, -2])] },
  ],
  running: [
    {
      name: 'body',
      pivot: [-1.064, -5, 0],
      boxes: [],
      children: [
        { name: 'body_r1', pivot: [1.1, 0.1, 0.7], rotation: [0.1204, -0.0064, -0.0779], boxes: [box([0, 15], [-4.02, -6.116, -3.5], [8, 6, 6])] },
        {
          name: 'head',
          pivot: [0.7, -5.6, -1.8],
          boxes: [box([0, 0], [-4, -5.1, -5], [8, 5, 10]), box([56, 0], [-1.02, -2.1, -6], [2, 3, 2]), box([37, 8], [-1.02, -9.1, -1], [2, 4, 2], { grow: G }), box([37, 0], [-2, -13.1, -2], [4, 4, 4], { grow: G })],
        },
        { name: 'right_arm', pivot: [-4, -6, 0], boxes: [], children: [{ name: 'right_arm_r1', pivot: [0.7, -0.248, -1.62], rotation: [1.0036, 0, 0], boxes: [ARM_R([-3.052, -1.11, -2.036])] }] },
        { name: 'left_arm', pivot: [4, -6, 0], boxes: [], children: [{ name: 'left_arm_r1', pivot: [0.732, 0, 0], rotation: [-0.8715, -0.0535, -0.0449], boxes: [ARM_L([0.032, -1.1, -2])] }] },
      ],
    },
    { name: 'right_leg', pivot: [-3.064, -5, 0], boxes: [], children: [{ name: 'right_leg_r1', pivot: [1.048, 0, -0.9], rotation: [-0.8727, 0, 0], boxes: [LEG_R([-1.856, -0.1, -1.09])] }] },
    { name: 'left_leg', pivot: [0.936, -5, 0], boxes: [], children: [{ name: 'left_leg_r1', pivot: [1, 0, 0], rotation: [0.7854, 0, 0], boxes: [LEG_L([-2.088, -0.1, -2])] }] },
  ],
  sitting: [
    {
      name: 'body',
      pivot: [0, -3, 2.325],
      boxes: [box([3, 19], [-3, -4, -4.525], [6, 1, 6]), box([0, 15], [-4, -3, -3.525], [8, 6, 6])],
      children: [
        { name: 'body_r1', pivot: [0, -1, -4.325], rotation: [0, 0, -3.1416], boxes: [box([3, 18], [-4, -3, -2.2], [8, 6, 3])] },
        {
          name: 'head',
          pivot: [0, -6, -0.2],
          boxes: [box([37, 8], [-1, -7, -3.3], [2, 4, 2], { grow: G }), box([37, 0], [-2, -11, -4.3], [4, 4, 4], { grow: G }), box([0, 0], [-4, -3, -7.325], [8, 5, 10]), box([56, 0], [-1, 0, -8.325], [2, 3, 2])],
        },
        { name: 'right_arm', pivot: [-4, -5.6, -1.8], rotation: [0.4363, 0, 0], boxes: [], children: [{ name: 'right_arm_r1', pivot: [0, 0.0893, 0.1198], rotation: [-1.0472, 0, 0], boxes: [ARM_R([-3.075, -0.9733, -1.9966])] }] },
        { name: 'left_arm', pivot: [4, -5.6, -1.7], rotation: [0.4363, 0, 0], boxes: [], children: [{ name: 'left_arm_r1', pivot: [0, -0.0015, -0.0808], rotation: [-1.0472, 0, 0], boxes: [ARM_L([0.075, -1.0443, -1.8997])] }] },
      ],
    },
    { name: 'right_leg', pivot: [-2.1, -2.1, -2.075], boxes: [], children: [{ name: 'right_leg_r1', pivot: [0.05, -1.9, 1.075], rotation: [-1.5708, 0, 0], boxes: [LEG_R([-2, 0.975, 0])] }] },
    { name: 'left_leg', pivot: [2, -2, -2.075], boxes: [], children: [{ name: 'left_leg_r1', pivot: [0.05, -2, 1.075], rotation: [-1.5708, 0, 0], boxes: [LEG_L([-2, 0.975, 0])] }] },
  ],
  star: [
    {
      name: 'body',
      pivot: [0, -5, 0],
      boxes: [box([0, 15], [-4, -6, -3], [8, 6, 6])],
      children: [
        { name: 'head', pivot: [0, -6, 0], boxes: golemHead(0) },
        { name: 'right_arm', pivot: [-4, -6, 0], boxes: [], children: [{ name: 'right_arm_r1', pivot: [1, 1, 0], rotation: [0, 0, 1.9199], boxes: [ARM_R([-1.5, -5, -2])] }] },
        { name: 'left_arm', pivot: [4, -6, 0], boxes: [], children: [{ name: 'left_arm_r1', pivot: [-1, 1, 0], rotation: [0, 0, -1.9199], boxes: [ARM_L([-1.5, -5, -2])] }] },
      ],
    },
    { name: 'right_leg', pivot: [-3, -5, 0], boxes: [], children: [{ name: 'right_leg_r1', pivot: [0.35, 2, 0.01], rotation: [0, 0, 0.2618], boxes: [LEG_R([-2, -2.5, -2])] }] },
    { name: 'left_leg', pivot: [1, -5, 0], boxes: [], children: [{ name: 'left_leg_r1', pivot: [1.65, 2, 0], rotation: [0, 0, -0.2618], boxes: [LEG_L([-2, -2.5, -2])] }] },
  ],
};
/** 氧化程度 → 贴图（游戏的 CopperGolemOxidationLevels） */
export const COPPER_GOLEM_TEXTURES: Readonly<Record<'unaffected' | 'exposed' | 'weathered' | 'oxidized', string>> = {
  unaffected: 'minecraft:entity/copper_golem/copper_golem',
  exposed: 'minecraft:entity/copper_golem/copper_golem_exposed',
  weathered: 'minecraft:entity/copper_golem/copper_golem_weathered',
  oxidized: 'minecraft:entity/copper_golem/copper_golem_oxidized',
};
/** 铜傀儡雕像（物品、结构里的方块用）：游戏的雕像模型把根部件 y 置 0、绕 z 转半圈（y 朝上、x 左右翻），再由调用方放 */
export function copperGolemStatue(pose: CopperGolemPose): EntityModelDef {
  return raw(`copper_golem_statue_${pose}`, COPPER_GOLEM_TEXTURES.unaffected, [{ name: 'root', pivot: [0, 0, 0], rotation: [0, 0, PI], boxes: [], children: GOLEM_POSE_PARTS[pose] }]);
}

/** 饰纹陶罐的四面（各一块 14 × 16 的面片，只画北面）：叠在 front、back、left、right 部件上的层 */
const POT_SIDE_BOX = [box([1, 0], [0, 0, 0], [14, 16, 0], { hide: ['down', 'up', 'west', 'east', 'south'] })];
export const DECORATED_POT_SIDES = ['front', 'back', 'left', 'right'] as const;
export type DecoratedPotSide = (typeof DECORATED_POT_SIDES)[number];
/** 饰纹陶罐四面的层：陶片的图案名（'angler'…，贴图 entity/decorated_pot/<名>_pottery_pattern），没有时是素面 */
export function decoratedPotLayers(sides: Partial<Record<DecoratedPotSide, string>> = {}): ModelLayer[] {
  return DECORATED_POT_SIDES.map((side) => ({
    texture: sides[side] ? `minecraft:entity/decorated_pot/${sides[side]}_pottery_pattern` : 'minecraft:entity/decorated_pot/decorated_pot_side',
    texSize: [16, 16] as const,
    boxes: { [side]: POT_SIDE_BOX },
  }));
}
const potSide = (name: DecoratedPotSide, pivot: Vec3, rotation: Vec3): ModelPart => ({ name, pivot, rotation, boxes: [] });
/** 饰纹陶罐：方块坐标（y 朝上，0–16），瓶颈转半圈；顶、底是 14 × 14 的面片 */
const DECORATED_POT: EntityModelDef = {
  ...raw('decorated_pot', 'minecraft:entity/decorated_pot/decorated_pot_base', [
    { name: 'neck', pivot: [0, 37, 16], rotation: [PI, 0, 0], boxes: [box([0, 0], [4, 17, 4], [8, 3, 8], { grow: -0.1 }), box([0, 5], [5, 20, 5], [6, 1, 6], { grow: 0.2 })] },
    { name: 'top', pivot: [1, 16, 1], boxes: [box([-14, 13], [0, 0, 0], [14, 0, 14])] },
    { name: 'bottom', pivot: [1, 0, 1], boxes: [box([-14, 13], [0, 0, 0], [14, 0, 14])] },
    potSide('back', [15, 16, 1], [0, 0, PI]),
    potSide('left', [1, 16, 1], [0, -PI / 2, PI]),
    potSide('right', [15, 16, 15], [0, PI / 2, PI]),
    potSide('front', [1, 16, 15], [PI, 0, 0]),
  ]),
  texSize: [32, 32],
};
/** 潮涌核心（没激活的样子）：6 × 6 × 6 的壳，中心在原点 */
const CONDUIT_SHELL: EntityModelDef = { ...raw('conduit', 'minecraft:entity/conduit/base', [{ name: 'shell', pivot: [0, 0, 0], boxes: [box([0, 0], [-3, -3, -3], [6, 6, 6])] }]), texSize: [32, 16] };
/** 钟的钟身：方块坐标（y 朝上），挂在 (8, 12, 8) */
const BELL: EntityModelDef = {
  ...raw('bell', 'minecraft:entity/bell/bell_body', [
    { name: 'bell_body', pivot: [8, 12, 8], boxes: [box([0, 0], [-3, -6, -3], [6, 7, 6])], children: [{ name: 'bell_base', pivot: [-8, -12, -8], boxes: [box([0, 13], [4, 4, 4], [8, 2, 8])] }] },
  ]),
  texSize: [32, 32],
};
/**
 * 附魔台和讲台上的书（游戏的 BookModel）：模型像素、中心在书脊；open 是张开的角度（弧度），flip1、flip2 是两张翻页的进度（0–1）
 */
const BOOK: EntityModelDef = {
  ...raw(
    'book',
    'minecraft:entity/enchantment/enchanting_table_book',
    [
      { name: 'left_lid', pivot: [0, 0, -1], boxes: [box([0, 0], [-6, -5, -0.005], [6, 10, 0.005])] },
      { name: 'right_lid', pivot: [0, 0, 1], boxes: [box([16, 0], [0, -5, -0.005], [6, 10, 0.005])] },
      { name: 'seam', pivot: [0, 0, 0], rotation: [0, PI / 2, 0], boxes: [box([12, 0], [-1, -5, 0], [2, 10, 0.005])] },
      { name: 'left_pages', pivot: [0, 0, 0], boxes: [box([0, 10], [0, -4, -0.99], [5, 8, 1])] },
      { name: 'right_pages', pivot: [0, 0, 0], boxes: [box([12, 10], [0, -4, -0.01], [5, 8, 1])] },
      { name: 'flip_page1', pivot: [0, 0, 0], boxes: [box([24, 10], [0, -4, 0], [5, 8, 0.005])] },
      { name: 'flip_page2', pivot: [0, 0, 0], boxes: [box([24, 10], [0, -4, 0], [5, 8, 0.005])] },
    ],
    { open: 0, flip1: 0, flip2: 0 },
    (c, p) => {
      const o = c.open ?? 0;
      p.left_lid!.rotation[1] = PI + o;
      p.right_lid!.rotation[1] = -o;
      p.left_pages!.rotation[1] = o;
      p.right_pages!.rotation[1] = -o;
      p.flip_page1!.rotation[1] = o - o * 2 * (c.flip1 ?? 0);
      p.flip_page2!.rotation[1] = o - o * 2 * (c.flip2 ?? 0);
      for (const n of ['left_pages', 'right_pages', 'flip_page1', 'flip_page2']) p[n]!.position[0] = Math.sin(o);
    },
  ),
  texSize: [64, 32],
};
/** 告示牌的木头种类（游戏的 WoodType，贴图 entity/signs/<名>、entity/signs/hanging/<名>） */
export const SIGN_WOODS = ['oak', 'spruce', 'birch', 'acacia', 'cherry', 'jungle', 'dark_oak', 'pale_oak', 'mangrove', 'bamboo', 'crimson', 'warped'] as const;
export type SignWood = (typeof SIGN_WOODS)[number];
const signBoard = (standing: boolean): ModelPart[] => [
  { name: 'sign', pivot: [0, 0, 0], boxes: [box([0, 0], [-12, -14, -1], [24, 12, 2])] },
  ...(standing ? [{ name: 'stick', pivot: [0, 0, 0] as Vec3, boxes: [box([0, 14], [-1, -2, -1], [2, 14, 2])] }] : []),
];
const hangingChain = (name: string, uv: [number, number], x: number, yRot: number): ModelPart => ({ name, pivot: [x, -6, 0], rotation: [0, yRot, 0], boxes: [box(uv, [-1.5, 0, 0], [3, 6, 0])] });
/** 悬挂的告示牌（游戏的 HangingSignRenderer.createHangingSignLayer）：wall 挂墙（有横木）、ceiling 吊顶、ceiling_middle 吊在中间（V 形链子） */
const hangingSign = (type: 'wall' | 'ceiling' | 'ceiling_middle'): ModelPart[] => [
  { name: 'board', pivot: [0, 0, 0], boxes: [box([0, 12], [-7, 0, -1], [14, 10, 2])] },
  ...(type === 'wall' ? [{ name: 'plank', pivot: [0, 0, 0] as Vec3, boxes: [box([0, 0], [-8, -6, -2], [16, 2, 4])] }] : []),
  ...(type !== 'ceiling_middle'
    ? [
        {
          name: 'normalChains',
          pivot: [0, 0, 0] as Vec3,
          boxes: [],
          children: [hangingChain('chainL1', [0, 6], -5, -PI / 4), hangingChain('chainL2', [6, 6], -5, PI / 4), hangingChain('chainR1', [0, 6], 5, -PI / 4), hangingChain('chainR2', [6, 6], 5, PI / 4)],
        },
      ]
    : [{ name: 'vChains', pivot: [0, 0, 0] as Vec3, boxes: [box([14, 6], [-6, -6, 0], [12, 6, 0])] }]),
];
const sign = (id: string, texture: string, parts: ModelPart[]): EntityModelDef => ({ ...raw(id, texture, parts), texSize: [64, 32] });
/** 告示牌的几种模型（贴图按木头换，调用方给） */
export const SIGN_MODELS: Readonly<Record<'standing' | 'wall' | 'hanging_wall' | 'hanging_ceiling' | 'hanging_ceiling_middle', EntityModelDef>> = {
  standing: sign('sign_standing', 'minecraft:entity/signs/oak', signBoard(true)),
  wall: sign('sign_wall', 'minecraft:entity/signs/oak', signBoard(false)),
  hanging_wall: sign('hanging_sign_wall', 'minecraft:entity/signs/hanging/oak', hangingSign('wall')),
  hanging_ceiling: sign('hanging_sign_ceiling', 'minecraft:entity/signs/hanging/oak', hangingSign('ceiling')),
  hanging_ceiling_middle: sign('hanging_sign_ceiling_middle', 'minecraft:entity/signs/hanging/oak', hangingSign('ceiling_middle')),
};

/** 物品和结构用的（各自按游戏的放法摆） */
export const MORE_BLOCK_ENTITY_MODELS: Readonly<Record<'conduit' | 'decorated_pot' | 'bell' | 'book', EntityModelDef>> = { conduit: CONDUIT_SHELL, decorated_pot: DECORATED_POT, bell: BELL, book: BOOK };

// 给模板的 entity() 用的：底面中心在原点、正面朝 +z。铜傀儡雕像的变种是姿势，氧化了的写成 'exposed/sitting' 这样
const golemVariants: Record<string, string> = {};
const golemParts: Record<string, readonly ModelPart[]> = {};
for (const [ox, tex] of Object.entries(COPPER_GOLEM_TEXTURES))
  for (const pose of COPPER_GOLEM_POSES) {
    const key = ox === 'unaffected' ? pose : `${ox}/${pose}`;
    golemVariants[key] = tex;
    golemParts[key] = GOLEM_POSE_PARTS[pose];
  }
const PUBLIC_MORE: Readonly<Record<string, EntityModelDef>> = {
  'minecraft:conduit': { ...CONDUIT_SHELL, id: 'minecraft:conduit', space: { kind: 'skull', offset: [0, 3 / 16, 0] } },
  'minecraft:decorated_pot': { ...DECORATED_POT, id: 'minecraft:decorated_pot', space: { kind: 'block-up' }, layers: decoratedPotLayers() },
  'minecraft:bell': { ...BELL, id: 'minecraft:bell', space: { kind: 'block-up' } },
  'minecraft:copper_golem_statue': {
    id: 'minecraft:copper_golem_statue',
    texSize: [64, 64],
    variants: golemVariants,
    variantParts: golemParts,
    space: { kind: 'skull' },
    parts: GOLEM_POSE_PARTS.standing,
    controls: {},
  },
  ...OBJECT_MODELS,
};

export const ALL_ENTITY_MODELS: Readonly<Record<string, EntityModelDef>> = {
  ...ENTITY_MODELS,
  ...BATCH2,
  ...BATCH3,
  ...BOSSES,
  ...SKULL_MODELS,
  ...PUBLIC_BLOCK_ENTITIES,
  ...PUBLIC_MORE,
  'minecraft:drowned': {
    id: 'minecraft:drowned',
    texSize: [64, 64],
    variants: { default: 'minecraft:entity/zombie/drowned' },
    space: { kind: 'entity' },
    parts: drownedParts(),
    armor: 'humanoid',
    hands: HUMANOID_HANDS,
    head: HEAD_DEFAULT,
    // 外层：同一套长方体外扩 0.25（帽子层一共 0.75）
    layers: [{ texture: 'minecraft:entity/zombie/drowned_outer_layer', texSize: [64, 64], boxes: grown(drownedParts(), 0.25) }],
    controls: { ...HEAD_CONTROLS, ...WALK_CONTROLS, aggressive: 0, age: 0 },
    apply: humanoidApply(true),
  },
  'minecraft:stray': {
    ...ENTITY_MODELS['minecraft:skeleton']!,
    id: 'minecraft:stray',
    variants: { default: 'minecraft:entity/skeleton/stray' },
    layers: [{ texture: 'minecraft:entity/skeleton/stray_overlay', texSize: [64, 32], boxes: STRAY_OUTER }],
  },
  'minecraft:husk': resized(ENTITY_MODELS['minecraft:zombie']!, 'minecraft:husk', 'minecraft:entity/zombie/husk', 1.0625),
  'minecraft:wither_skeleton': resized(ENTITY_MODELS['minecraft:skeleton']!, 'minecraft:wither_skeleton', 'minecraft:entity/skeleton/wither_skeleton', 1.2),
  'minecraft:cave_spider': resized(ENTITY_MODELS['minecraft:spider']!, 'minecraft:cave_spider', 'minecraft:entity/spider/cave_spider', 0.7),
  // 僵尸猪灵（ZombifiedPiglinRenderer、AdultZombifiedPiglinModel）：几何同猪灵，贴图 piglin/zombified_piglin，僵尸平举双手
  'minecraft:zombified_piglin': { ...BATCH2['minecraft:piglin']!, id: 'minecraft:zombified_piglin', variants: { default: 'minecraft:entity/piglin/zombified_piglin' }, controls: { ...HEAD_CONTROLS, ...WALK_CONTROLS, age: 0, aggressive: 0 }, apply: piglinApply(true) },
  // 猪灵蛮兵（PiglinRenderer 的 isBrute）：几何、动作同猪灵，贴图 piglin/piglin_brute
  'minecraft:piglin_brute': { ...BATCH2['minecraft:piglin']!, id: 'minecraft:piglin_brute', variants: { default: 'minecraft:entity/piglin/piglin_brute' } },
  // 疣猪兽（HoglinModel）
  'minecraft:hoglin': HOGLIN,
  // 僵尸疣猪兽（ZoglinRenderer）：几何、动作同疣猪兽，贴图 hoglin/zoglin
  'minecraft:zoglin': { ...HOGLIN, id: 'minecraft:zoglin', variants: { default: 'minecraft:entity/hoglin/zoglin' } },
  // 卫道士（VindicatorRenderer、IllagerModel）：几何同掠夺者，贴图 illager/vindicator；平时交叉双手（armPose 默认 2）
  'minecraft:vindicator': {
    ...BATCH3['minecraft:pillager']!,
    id: 'minecraft:vindicator',
    variants: { default: 'minecraft:entity/illager/vindicator' },
    // 游戏只在 aggressive 时画手里的东西：这里按 armPose 不是交叉双手
    hands: { ...HUMANOID_HANDS, when: (c) => Math.round(c.armPose ?? 2) !== 2 },
    controls: { ...BATCH3['minecraft:pillager']!.controls, armPose: 2 },
  },
  // 唤魔者（EvokerRenderer、IllagerModel）：几何同掠夺者，贴图 illager/evoker；armPose 默认 2 交叉双手，3 施法、4 欢呼（按 age 摆）
  'minecraft:evoker': {
    ...BATCH3['minecraft:pillager']!,
    id: 'minecraft:evoker',
    variants: { default: 'minecraft:entity/illager/evoker' },
    // 游戏只在施法时画手里的东西
    hands: { ...HUMANOID_HANDS, when: (c) => Math.round(c.armPose ?? 2) === 3 },
    controls: { ...BATCH3['minecraft:pillager']!.controls, armPose: 2, age: 0 },
    apply: evokerApply,
  },
  // 恼鬼（VexRenderer、VexModel）：贴图 illager/vex，冲刺时的贴图是变种 charging（姿势另用控制量 charging）
  'minecraft:vex': {
    id: 'minecraft:vex',
    texSize: [32, 32],
    variants: { default: 'minecraft:entity/illager/vex', charging: 'minecraft:entity/illager/vex_charging' },
    space: { kind: 'entity' },
    parts: vexParts(),
    controls: { ...HEAD_CONTROLS, age: 0, charging: 0 },
    apply: vexApply,
  },
  // 劫掠兽（RavagerRenderer、RavagerModel）：贴图 illager/ravager
  'minecraft:ravager': {
    id: 'minecraft:ravager',
    texSize: [128, 128],
    variants: { default: 'minecraft:entity/illager/ravager' },
    space: { kind: 'entity' },
    parts: ravagerParts(),
    controls: { ...HEAD_CONTROLS, ...WALK_CONTROLS, attack: 0, stunned: 0, roar: 0 },
    apply: ravagerApply,
  },
  // 幻翼（PhantomRenderer、PhantomModel、PhantomEyesLayer）：贴图 phantom/phantom，眼睛层 phantom_eyes 发光；
  // 渲染时往下挪 1.3125 格、往后 0.1875 格；size（幻翼的大小，自然生成的是 0）整体放大 1 + 0.15·size，挪的距离跟着放大（PhantomRenderer.scale）
  'minecraft:phantom': {
    id: 'minecraft:phantom',
    texSize: [64, 64],
    variants: { default: 'minecraft:entity/phantom/phantom' },
    space: { kind: 'entity', offset: [0, -1.3125, -0.1875] },
    parts: phantomParts(),
    layers: [{ texture: 'minecraft:entity/phantom/phantom_eyes', texSize: [64, 64], kind: 'eyes', boxes: sameBoxes(phantomParts()) }],
    controls: { age: 0, size: 0 },
    apply: phantomApply,
    rootPose: (c) => [{ s: 1 + 0.15 * (c.size ?? 0) }],
  },
  // 兔子（RabbitRenderer、AdultRabbitModel）：七种毛色，加上杀手兔（caerbannog）；Toast 是起名 Toast 的那只
  'minecraft:rabbit': {
    id: 'minecraft:rabbit',
    texSize: [64, 64],
    variants: Object.fromEntries(RABBIT_KINDS.map((k) => [k, `minecraft:entity/rabbit/rabbit_${k}`])),
    space: { kind: 'entity' },
    parts: rabbitParts(),
    controls: { ...HEAD_CONTROLS, hop: 0, tilt: 0 },
    apply: rabbitApply,
    older: {
      texSize: [64, 32],
      variants: Object.fromEntries(RABBIT_KINDS.map((k) => [k, `minecraft:entity/rabbit/${k}`])),
      space: { kind: 'entity', scale: 0.6 },
      parts: olderRabbitParts(),
      apply: olderRabbitApply,
    },
  },
  // 狐狸（FoxRenderer、AdultFoxModel）：红狐、雪狐；睡着时游戏换成 *_sleep 的贴图（闭眼），这里是变种 red_sleeping、snow_sleeping，配 pose 2 用
  'minecraft:fox': {
    id: 'minecraft:fox',
    texSize: [48, 32],
    variants: { red: 'minecraft:entity/fox/fox', snow: 'minecraft:entity/fox/fox_snow', red_sleeping: 'minecraft:entity/fox/fox_sleep', snow_sleeping: 'minecraft:entity/fox/fox_snow_sleep' },
    space: { kind: 'entity' },
    parts: foxParts(),
    controls: { ...HEAD_CONTROLS, ...WALK_CONTROLS, age: 0, pose: 0, crouch: 3, pounce: 0, faceplant: 0, pitch: 0 },
    apply: foxApply,
    carry: foxCarry,
    rootPose: foxRootPose,
    baby: {
      texSize: [32, 32], parts: foxKitParts(), apply: foxKitApply, carryPart: 'nose',
      carry: () => [{ t: [0, 0.75, -2] }, { rx: PI / 2 }],
    },
  },
  // 蜜蜂（BeeRenderer、AdultBeeModel）：变种是贴图（生气、带花粉）；生气时不上下浮另用控制量 angry
  'minecraft:bee': {
    id: 'minecraft:bee',
    texSize: [64, 64],
    variants: { default: 'minecraft:entity/bee/bee', angry: 'minecraft:entity/bee/bee_angry', nectar: 'minecraft:entity/bee/bee_nectar', angry_nectar: 'minecraft:entity/bee/bee_angry_nectar' },
    space: { kind: 'entity' },
    parts: beeParts(),
    controls: { age: 0, flying: 1, angry: 0, roll: 0, stinger: 1 },
    apply: beeApply,
  },
  // 羊驼（LlamaRenderer、LlamaModel、LlamaDecorLayer）：四种毛色，可以铺 16 色地毯
  'minecraft:llama': llamaDef('minecraft:llama', false),
  // 行商羊驼：同羊驼，没铺地毯时铺 trader_llama
  'minecraft:trader_llama': llamaDef('minecraft:trader_llama', true),
  // 山羊（GoatRenderer、GoatModel）：走路同四足；两只角各自可以没有（leftHorn、rightHorn），ram 是冲撞时低头的角度（弧度，不是 0 时盖掉头的俯仰）
  'minecraft:goat': {
    id: 'minecraft:goat',
    texSize: [64, 64],
    variants: { default: 'minecraft:entity/goat/goat' },
    space: { kind: 'entity' },
    parts: goatParts(),
    controls: { ...HEAD_CONTROLS, ...WALK_CONTROLS, leftHorn: 1, rightHorn: 1, ram: 0 },
    apply: goatApply,
    baby: { parts: kidParts(), apply: (c, p) => goatApply(c, p, true) },
  },
  // 熊猫（PandaRenderer、PandaModel）：变种是七种性格（贴图）
  'minecraft:panda': {
    id: 'minecraft:panda',
    texSize: [64, 64],
    variants: Object.fromEntries(['normal', 'lazy', 'worried', 'playful', 'brown', 'weak', 'aggressive'].map((k) => [k, k === 'normal' ? 'minecraft:entity/panda/panda' : `minecraft:entity/panda/panda_${k}`])),
    space: { kind: 'entity' },
    parts: pandaParts(),
    controls: { ...HEAD_CONTROLS, ...WALK_CONTROLS, age: 0, unhappy: 0, sneeze: 0, sit: 0, eating: 0, scared: 0, lieOnBack: 0, roll: 0, rollAmount: 0 },
    apply: pandaApply,
    rootPose: pandaRootPose,
    carry: pandaCarry,
  },
  // 北极熊（PolarBearRenderer、PolarBearModel）
  'minecraft:polar_bear': {
    id: 'minecraft:polar_bear',
    texSize: [128, 64],
    variants: { default: 'minecraft:entity/bear/polarbear' },
    space: { kind: 'entity', scale: 1.2 },
    parts: polarBearParts(),
    controls: { ...HEAD_CONTROLS, ...WALK_CONTROLS, stand: 0 },
    apply: polarBearApply,
    baby: { texSize: [64, 64], space: { kind: 'entity' }, parts: polarCubParts(), apply: (c, p) => polarBearApply(c, p, true) },
  },
  // 海龟（TurtleRenderer、AdultTurtleModel）
  'minecraft:turtle': {
    id: 'minecraft:turtle',
    texSize: [128, 64],
    variants: { default: 'minecraft:entity/turtle/turtle' },
    space: { kind: 'entity' },
    parts: turtleParts(),
    controls: { ...HEAD_CONTROLS, ...WALK_CONTROLS, onLand: 1, layingEgg: 0, egg: 0 },
    apply: turtleApply,
    baby: { texSize: [16, 16], parts: hatchlingParts(), apply: turtleSwim },
  },
  // 海豚（DolphinRenderer、DolphinModel）
  'minecraft:dolphin': {
    id: 'minecraft:dolphin',
    texSize: [64, 64],
    variants: { default: 'minecraft:entity/dolphin/dolphin' },
    space: { kind: 'entity' },
    parts: dolphinParts(),
    controls: { ...HEAD_CONTROLS, age: 0, moving: 0 },
    apply: dolphinApply,
    carry: dolphinCarry,
    baby: { parts: dolphinCalfParts(), carryPart: 'nose', carry: () => [{ t: [0, 0.5, -2] }] },
  },
  // 蝙蝠（BatRenderer、BatModel）：飞（BAT_FLYING）、倒挂（resting 1，BAT_RESTING）两段关键帧动画按 age 循环；倒挂时头按 headYaw 转
  'minecraft:bat': {
    id: 'minecraft:bat',
    texSize: [32, 32],
    variants: { default: 'minecraft:entity/bat/bat' },
    space: { kind: 'entity' },
    parts: batParts(),
    controls: { headYaw: 0, age: 0, resting: 0 },
    apply(c, p) {
      const resting = (c.resting ?? 0) >= 0.5;
      if (resting) p.head!.rotation[1] = (c.headYaw ?? 0) * deg;
      applyKeyframes(resting ? BAT_RESTING : BAT_FLYING, (c.age ?? 0) / 20, p);
    },
    older: {
      opaqueAt: [1.5 / 32, 12.5 / 32],
      texSize: [64, 64],
      variants: { default: 'minecraft:entity/bat/bat' },
      space: { kind: 'entity', scale: 0.35 },
      parts: olderBatParts(),
      apply: olderBatApply,
      rootPose: (c) => [{ t: [0, (c.resting ?? 0) >= 0.5 ? -0.1 : Math.cos((c.age ?? 0) * 0.3) * 0.1, 0] }],
    },
  },
  // 鳕鱼（CodRenderer、CodModel）：贴图 fish/cod；尾鳍 yRot = −amp·0.45·sin(0.6·age)（离开水时 amp 1.5），整体摆动和侧躺在 fishRootPose
  'minecraft:cod': {
    id: 'minecraft:cod',
    texSize: [32, 32],
    variants: { default: 'minecraft:entity/fish/cod' },
    space: { kind: 'entity' },
    parts: codParts(),
    controls: { age: 0, inWater: 1 },
    apply: (c, p) => {
      p.tail_fin!.rotation[1] = -((c.inWater ?? 1) < 0.5 ? 1.5 : 1) * 0.45 * Math.sin(0.6 * (c.age ?? 0));
    },
    rootPose: (c) => fishRootPose(c, [0.1, 0.1, -0.1]),
  },
  // 鲑鱼（SalmonRenderer、SalmonModel）：贴图 fish/salmon；三种大小是三份网格（MeshTransformer.scaling 0.5、1、1.5）；
  // 后半节 yRot = −amp·0.25·sin(ang·0.6·age)，离开水时 amp 1.3、ang 1.7，整体摆动和侧躺在 fishRootPose
  'minecraft:salmon': {
    id: 'minecraft:salmon',
    texSize: [32, 32],
    variants: { medium: 'minecraft:entity/fish/salmon', small: 'minecraft:entity/fish/salmon', large: 'minecraft:entity/fish/salmon' },
    space: { kind: 'entity' },
    parts: salmonParts(),
    variantParts: { small: meshScaled(salmonParts(), 0.5), large: meshScaled(salmonParts(), 1.5) },
    controls: { age: 0, inWater: 1 },
    apply: (c, p) => {
      const out = (c.inWater ?? 1) < 0.5;
      p.body_back!.rotation[1] = -(out ? 1.3 : 1) * 0.25 * Math.sin((out ? 1.7 : 1) * 0.6 * (c.age ?? 0));
    },
    rootPose: (c) => ((c.inWater ?? 1) < 0.5 ? fishRootPose(c, [0.2, 0.1, 0], 1.3, 1.7) : fishRootPose(c, [0.2, 0.1, 0])),
  },
  // 河豚（PufferfishRenderer、PufferfishSmall/Mid/BigModel）：贴图 fish/pufferfish；鼓起的三档是三套网格（变种 small、mid、big）；
  // 两片胸鳍 zRot = ∓(0.2 − 0.4·sin(0.2·age))，整个身子按 age 上下浮 cos(0.05·age)·0.08 格
  'minecraft:pufferfish': {
    id: 'minecraft:pufferfish',
    texSize: [32, 32],
    variants: { small: 'minecraft:entity/fish/pufferfish', mid: 'minecraft:entity/fish/pufferfish', big: 'minecraft:entity/fish/pufferfish' },
    space: { kind: 'entity' },
    parts: pufferfishSmallParts(),
    variantParts: { mid: pufferfishMidParts(), big: pufferfishBigParts() },
    controls: { age: 0 },
    apply: (c, p) => {
      const f = 0.4 * Math.sin((c.age ?? 0) * 0.2);
      const right = p.right_fin ?? p.right_blue_fin;
      const left = p.left_fin ?? p.left_blue_fin;
      if (right) right.rotation[2] = -0.2 + f;
      if (left) left.rotation[2] = 0.2 - f;
    },
    rootPose: (c) => [{ t: [0, Math.cos((c.age ?? 0) * 0.05) * 0.08, 0] }],
  },
  // 热带鱼（TropicalFishRenderer、TropicalFishSmall/LargeModel、TropicalFishPatternLayer）：变种是 12 种花纹，小的 6 种用 tropical_a、大的用 tropical_b 和大的网格；
  // 本体按 baseColor 染色、花纹层（同一套网格外扩 0.008）按 patternColor 染色，两个控制量都是染料序号 0–15（DyeColor 的顺序）；
  // 尾巴 yRot = −amp·0.45·sin(0.6·age)（离开水时 amp 1.5），整体摆动和侧躺在 fishRootPose
  'minecraft:tropical_fish': {
    id: 'minecraft:tropical_fish',
    texSize: [32, 32],
    variants: Object.fromEntries([...TROPICAL_SMALL.map((n) => [n, 'minecraft:entity/fish/tropical_a']), ...TROPICAL_LARGE.map((n) => [n, 'minecraft:entity/fish/tropical_b'])]),
    space: { kind: 'entity' },
    parts: tropicalFishSmallParts(),
    variantParts: Object.fromEntries(TROPICAL_LARGE.map((n) => [n, tropicalFishLargeParts()])),
    layers: [
      { texture: Object.fromEntries(TROPICAL_SMALL.map((n, i) => [n, `minecraft:entity/fish/tropical_a_pattern_${i + 1}`])), texSize: [32, 32], boxes: sameBoxes(tropicalFishSmallParts(0.008)), tintOf: (c) => dyeTint(c.patternColor) },
      { texture: Object.fromEntries(TROPICAL_LARGE.map((n, i) => [n, `minecraft:entity/fish/tropical_b_pattern_${i + 1}`])), texSize: [32, 32], boxes: sameBoxes(tropicalFishLargeParts(0.008)), tintOf: (c) => dyeTint(c.patternColor) },
    ],
    // 默认是橙底白纹（游戏里常见的那一种 kob）
    controls: { age: 0, inWater: 1, baseColor: 1, patternColor: 0 },
    tint: (c) => dyeTint(c.baseColor),
    apply: (c, p) => {
      p.tail!.rotation[1] = -((c.inWater ?? 1) < 0.5 ? 1.5 : 1) * 0.45 * Math.sin(0.6 * (c.age ?? 0));
    },
    rootPose: (c) => fishRootPose(c, [0.2, 0.1, 0]),
  },
  // 美西螈（AxolotlRenderer、AdultAxolotlModel）：五种颜色 axolotl/axolotl_<颜色>；动作见 axolotlApply（幼年另有模型，以后补）
  'minecraft:axolotl': {
    id: 'minecraft:axolotl',
    texSize: [64, 64],
    variants: Object.fromEntries(['lucy', 'wild', 'gold', 'cyan', 'blue'].map((v) => [v, `minecraft:entity/axolotl/axolotl_${v}`])),
    space: { kind: 'entity' },
    parts: axolotlParts(),
    controls: { ...HEAD_CONTROLS, age: 0, moving: 0, inWater: 1, onGround: 0, playingDead: 0 },
    apply: axolotlApply,
  },
  // 蝌蚪（TadpoleRenderer、TadpoleModel）：16 × 16，贴图 tadpole/tadpole；尾巴 yRot = −amp·0.25·sin(0.3·age)（离开水时 amp 1.5）
  'minecraft:tadpole': {
    id: 'minecraft:tadpole',
    texSize: [16, 16],
    variants: { default: 'minecraft:entity/tadpole/tadpole' },
    space: { kind: 'entity' },
    parts: [
      { name: 'body', pivot: [0, 22, -3], boxes: [box([0, 0], [-1.5, -1, 0], [3, 2, 3])] },
      { name: 'tail', pivot: [0, 22, 0], boxes: [box([0, 0], [0, -1, 0], [0, 2, 7])] },
    ],
    controls: { age: 0, inWater: 1 },
    apply: (c, p) => {
      p.tail!.rotation[1] = -((c.inWater ?? 1) < 0.5 ? 1.5 : 1) * 0.25 * Math.sin(0.3 * (c.age ?? 0));
    },
  },
  // 青蛙（FrogRenderer、FrogModel）：三种 frog/frog_<temperate|warm|cold>；动作是游戏的六段关键帧动画，见 frogApply
  'minecraft:frog': {
    id: 'minecraft:frog',
    texSize: [48, 48],
    variants: { temperate: 'minecraft:entity/frog/frog_temperate', warm: 'minecraft:entity/frog/frog_warm', cold: 'minecraft:entity/frog/frog_cold' },
    space: { kind: 'entity' },
    parts: frogParts(),
    controls: { ...WALK_CONTROLS, swimming: 0, jump: 0, croak: 0, tongue: 0, idleWater: 0 },
    apply: frogApply,
  },
  // 鹦鹉（ParrotRenderer、ParrotModel）：五种 parrot/parrot_<颜色>（灰的贴图叫 grey）；动作见 parrotApply
  'minecraft:parrot': {
    id: 'minecraft:parrot',
    texSize: [32, 32],
    variants: { red_blue: 'minecraft:entity/parrot/parrot_red_blue', blue: 'minecraft:entity/parrot/parrot_blue', green: 'minecraft:entity/parrot/parrot_green', yellow_blue: 'minecraft:entity/parrot/parrot_yellow_blue', gray: 'minecraft:entity/parrot/parrot_grey' },
    space: { kind: 'entity' },
    parts: parrotParts(),
    controls: { ...HEAD_CONTROLS, ...WALK_CONTROLS, age: 0, pose: 0, flap: 0 },
    apply: parrotApply,
  },
  // 豹猫（OcelotRenderer、AdultOcelotModel）：网格同猫（AdultFelineModel，但没有猫的 0.8 缩放），贴图 cat/ocelot；动作见 felineApply
  'minecraft:ocelot': {
    id: 'minecraft:ocelot',
    texSize: [64, 32],
    variants: { default: 'minecraft:entity/cat/ocelot' },
    space: { kind: 'entity' },
    parts: BATCH3['minecraft:cat']!.parts,
    controls: { ...HEAD_CONTROLS, ...WALK_CONTROLS, crouching: 0, sprinting: 0 },
    apply: felineApply,
  },
  // 雪傀儡（SnowGolemRenderer、SnowGolemModel、SnowGolemHeadLayer）：贴图 snow_golem/snow_golem；变种 pumpkin 头上套雕刻南瓜（方块模型，
  // 挂在头上：往上 0.34375 格、转半圈、缩到 0.625），sheared 是剪掉南瓜的；上半身跟着头转 1/4，两只手跟着上半身转
  'minecraft:snow_golem': {
    id: 'minecraft:snow_golem',
    texSize: [64, 64],
    variants: { pumpkin: 'minecraft:entity/snow_golem/snow_golem', sheared: 'minecraft:entity/snow_golem/snow_golem' },
    space: { kind: 'entity' },
    parts: snowGolemParts(),
    blocks: { block: { pumpkin: 'minecraft:carved_pumpkin' }, at: [{ part: 'head', ops: [{ t: [0, -0.34375, 0] }, { ry: 180 }, { s: [0.625, -0.625, -0.625] }] }] },
    controls: { ...HEAD_CONTROLS },
    apply: (c, p) => {
      head(c, p);
      const y = (c.headYaw ?? 0) * deg * 0.25;
      const sn = Math.sin(y);
      const cs = Math.cos(y);
      p.upper_body!.rotation[1] = y;
      p.left_arm!.rotation[1] = y;
      p.right_arm!.rotation[1] = y + PI;
      p.left_arm!.position[0] = cs * 5;
      p.left_arm!.position[2] = -sn * 5;
      p.right_arm!.position[0] = -cs * 5;
      p.right_arm!.position[2] = sn * 5;
    },
  },
  // 末影螨（EndermiteRenderer、EndermiteModel）：贴图 endermite/endermite；四节按 age 扭：
  // 第 i 节 yRot = cos(0.9·age + 0.15π·i)·0.01π·(1 + |i − 2|)，x = sin(同上)·0.1π·|i − 2|
  'minecraft:endermite': {
    id: 'minecraft:endermite',
    texSize: [64, 32],
    variants: { default: 'minecraft:entity/endermite/endermite' },
    space: { kind: 'entity' },
    parts: endermiteParts(),
    controls: { age: 0 },
    apply: (c, p) => {
      for (let i = 0; i < 4; i++) {
        const a = (c.age ?? 0) * 0.9 + i * 0.15 * PI;
        const seg = p[`segment${i}`]!;
        seg.rotation[1] = Math.cos(a) * PI * 0.01 * (1 + Math.abs(i - 2));
        seg.position[0] = Math.sin(a) * PI * 0.1 * Math.abs(i - 2);
      }
    },
  },
  // 流浪商人（WanderingTraderRenderer、VillagerModel）：网格同村民（含 0.9375 的缩放），贴图 wandering_trader/wandering_trader，没有衣服、职业层；
  // unhappy 时摇头（zRot 0.3·sin(0.45·age)、xRot 0.4）。手里的东西（CrossedArmsItemLayer）没做
  'minecraft:wandering_trader': {
    id: 'minecraft:wandering_trader',
    texSize: [64, 64],
    variants: { default: 'minecraft:entity/wandering_trader/wandering_trader' },
    space: { kind: 'entity', scale: 0.9375 },
    head: HEAD_DEFAULT,
    parts: villagerParts,
    controls: { ...HEAD_CONTROLS, ...WALK_CONTROLS, age: 0, unhappy: 0 },
    apply: (c, p) => {
      villagerWalk(c, p);
      if ((c.unhappy ?? 0) >= 0.5) {
        p.head!.rotation[2] = 0.3 * Math.sin(0.45 * (c.age ?? 0));
        p.head!.rotation[0] = 0.4;
      }
    },
  },
  // 犰狳（ArmadilloRenderer、AdultArmadilloModel）：贴图 armadillo/armadillo；动作见 armadilloApply（幼年另有模型，以后补）
  'minecraft:armadillo': {
    id: 'minecraft:armadillo',
    texSize: [64, 64],
    variants: { default: 'minecraft:entity/armadillo/armadillo' },
    space: { kind: 'entity' },
    parts: armadilloParts(),
    controls: { ...HEAD_CONTROLS, ...WALK_CONTROLS, hiding: 0, rollUp: 0, rollOut: 0, peek: 0 },
    apply: armadilloApply,
  },
  // 驴（DonkeyRenderer、DonkeyModel）：贴图 horse/donkey；网格见 donkeyParts（缩小 0.87），chest 时两侧挂箱子；动作见 equineApply
  'minecraft:donkey': {
    id: 'minecraft:donkey',
    texSize: [64, 64],
    variants: { default: 'minecraft:entity/horse/donkey' },
    space: { kind: 'entity', scale: 0.87 },
    parts: DONKEY_PARTS,
    layers: [equineSaddleLayer('donkey', DONKEY_PARTS)],
    controls: { ...EQUINE_CONTROLS, chest: 0 },
    apply: (c, p) => {
      equineApply(c, p);
      const chest = (c.chest ?? 0) >= 0.5;
      p.left_chest!.visible = chest;
      p.right_chest!.visible = chest;
    },
  },
  // 骡（DonkeyRenderer、DonkeyModel）：贴图 horse/mule；网格见 donkeyParts（缩小 0.92），chest 时两侧挂箱子；动作见 equineApply
  'minecraft:mule': {
    id: 'minecraft:mule',
    texSize: [64, 64],
    variants: { default: 'minecraft:entity/horse/mule' },
    space: { kind: 'entity', scale: 0.92 },
    parts: DONKEY_PARTS,
    layers: [equineSaddleLayer('mule', DONKEY_PARTS)],
    controls: { ...EQUINE_CONTROLS, chest: 0 },
    apply: (c, p) => {
      equineApply(c, p);
      const chest = (c.chest ?? 0) >= 0.5;
      p.left_chest!.visible = chest;
      p.right_chest!.visible = chest;
    },
  },
  // 骷髅马（UndeadHorseRenderer、HorseModel）：网格同马但没有马的 1.1 缩放，贴图 horse/horse_skeleton；动作见 equineApply
  'minecraft:skeleton_horse': {
    id: 'minecraft:skeleton_horse',
    texSize: [64, 64],
    variants: { default: 'minecraft:entity/horse/horse_skeleton' },
    space: { kind: 'entity' },
    parts: BATCH3['minecraft:horse']!.parts,
    // 鞍、马铠（UNDEAD_HORSE_ARMOR：同马铠，不放大）
    layers: [equineSaddleLayer('skeleton_horse', BATCH3['minecraft:horse']!.parts), ...horseArmorLayers(BATCH3['minecraft:horse']!.parts)],
    controls: { ...EQUINE_CONTROLS, armor: 0 },
    apply: equineApply,
  },
  // 僵尸马（UndeadHorseRenderer、HorseModel）：网格同马但没有马的 1.1 缩放，贴图 horse/horse_zombie；动作见 equineApply
  'minecraft:zombie_horse': {
    id: 'minecraft:zombie_horse',
    texSize: [64, 64],
    variants: { default: 'minecraft:entity/horse/horse_zombie' },
    space: { kind: 'entity' },
    parts: BATCH3['minecraft:horse']!.parts,
    // 鞍、马铠（UNDEAD_HORSE_ARMOR：同马铠，不放大）
    layers: [equineSaddleLayer('zombie_horse', BATCH3['minecraft:horse']!.parts), ...horseArmorLayers(BATCH3['minecraft:horse']!.parts)],
    controls: { ...EQUINE_CONTROLS, armor: 0 },
    apply: equineApply,
  },
  // 骆驼（CamelRenderer、AdultCamelModel）：贴图 camel/camel；动作见 camelApply（幼年另有模型，以后补）
  'minecraft:camel': {
    id: 'minecraft:camel',
    texSize: [128, 128],
    variants: { default: 'minecraft:entity/camel/camel' },
    space: { kind: 'entity' },
    parts: CAMEL_PARTS,
    layers: [{ texture: 'minecraft:entity/equipment/camel_saddle/saddle', texSize: [128, 128], boxes: camelSaddleBoxes(CAMEL_PARTS), opacity: saddled }],
    controls: { ...HEAD_CONTROLS, ...WALK_CONTROLS, jumpCooldown: 0, sit: 0, sitPose: 0, standup: 0, idle: 0, dash: 0, saddle: 0, ridden: 0 },
    apply: camelApply,
  },
  // 骆驼尸壳（CamelHuskRenderer、AdultCamelModel）：贴图 camel/camel_husk；动作见 camelApply（没有幼年）
  'minecraft:camel_husk': {
    id: 'minecraft:camel_husk',
    texSize: [128, 128],
    variants: { default: 'minecraft:entity/camel/camel_husk' },
    space: { kind: 'entity' },
    parts: CAMEL_PARTS,
    layers: [{ texture: 'minecraft:entity/equipment/camel_husk_saddle/saddle', texSize: [128, 128], boxes: camelSaddleBoxes(CAMEL_PARTS), opacity: saddled }],
    controls: { ...HEAD_CONTROLS, ...WALK_CONTROLS, jumpCooldown: 0, sit: 0, sitPose: 0, standup: 0, idle: 0, dash: 0, saddle: 0, ridden: 0 },
    apply: camelApply,
  },
  // 嗅探兽（SnifferRenderer、SnifferModel）：192 × 192，贴图 sniffer/sniffer；动作见 snifferApply（幼年 snifflet 另有模型，以后补）
  'minecraft:sniffer': {
    id: 'minecraft:sniffer',
    texSize: [192, 192],
    variants: { default: 'minecraft:entity/sniffer/sniffer' },
    space: { kind: 'entity' },
    parts: snifferParts(),
    controls: { ...HEAD_CONTROLS, ...WALK_CONTROLS, searching: 0, dig: 0, longSniff: 0, standUp: 0, happy: 0, sniffSniff: 0 },
    apply: snifferApply,
  },
  // 炽足兽（StriderRenderer、AdultStriderModel）：贴图 strider/strider，离开岩浆冻着时是 strider_cold；动作见 striderApply；
  // shaking（冻着时游戏让身子抖：身体朝向加 cos(⌊age⌋·3.25)·0.4π 度）在 rootPose。鞍没做
  'minecraft:strider': {
    id: 'minecraft:strider',
    texSize: [64, 128],
    variants: { default: 'minecraft:entity/strider/strider', cold: 'minecraft:entity/strider/strider_cold' },
    space: { kind: 'entity' },
    parts: striderParts(),
    // 鞍（STRIDER_SADDLE：炽足兽同一套网格，贴图 equipment/strider_saddle/saddle）
    layers: [{ texture: 'minecraft:entity/equipment/strider_saddle/saddle', texSize: [64, 128], boxes: sameBoxes(striderParts()), opacity: saddled }],
    controls: { ...HEAD_CONTROLS, ...WALK_CONTROLS, age: 0, ridden: 0, shaking: 0, saddle: 0 },
    apply: striderApply,
    rootPose: (c) => ((c.shaking ?? 0) >= 0.5 ? [{ ry: -Math.cos(Math.floor(c.age ?? 0) * 3.25) * PI * 0.4 }] : []),
  },
  // 快乐恶魂（HappyGhastRenderer、HappyGhastModel、HappyGhastHarnessModel）：贴图 ghast/happy_ghast，放大 4 倍；变种 default 是没套挽具，
  // 16 种颜色是套着那个颜色的挽具（equipment/happy_ghast_body/<颜色>_harness，身子缩到 0.9375）；
  // 触手 xRot = 0.2·sin(0.3·age + i) + 0.4；护目镜没人骑时翻上去（xRot −0.7854、y 9），ridden 时放下来（y 14）。拴绳层没做
  'minecraft:happy_ghast': {
    id: 'minecraft:happy_ghast',
    texSize: [64, 64],
    variants: { default: 'minecraft:entity/ghast/happy_ghast', ...dyeVariants(() => 'minecraft:entity/ghast/happy_ghast') },
    space: { kind: 'entity', scale: 4 },
    parts: happyGhastParts(false),
    variantParts: Object.fromEntries(DYE_COLORS.map((c) => [c, happyGhastParts(true)])),
    layers: [
      { texture: dyeVariants((c) => `minecraft:entity/equipment/happy_ghast_body/${c}_harness`), texSize: [64, 64], boxes: HAPPY_GHAST_HARNESS },
      // 绳子（RopesLayer，HAPPY_GHAST_ROPES：快乐恶魂的网格外扩 0.2，贴图 ghast/happy_ghast_ropes）：套着挽具、ropes（拴着别的东西）时才画
      { texture: dyeVariants(() => 'minecraft:entity/ghast/happy_ghast_ropes'), texSize: [64, 64], boxes: grown(happyGhastParts(false), 0.2), opacity: (c) => ((c.ropes ?? 0) >= 0.5 ? 1 : 0) },
    ],
    controls: { age: 0, ridden: 0, ropes: 0 },
    apply: (c, p) => {
      for (let i = 0; i < 9; i++) p[`tentacle${i}`]!.rotation[0] = 0.2 * Math.sin((c.age ?? 0) * 0.3 + i) + 0.4;
      const ridden = (c.ridden ?? 0) >= 0.5;
      p.goggles!.rotation[0] = ridden ? 0 : -0.7854;
      p.goggles!.position[1] = ridden ? 14 : 9;
    },
  },
  // allay（AllayRenderer、AllayModel）：贴图 allay/allay；动作见 allayApply。游戏按半透明画（entityTranslucent）、方块光照恒为 15：
  // 本体只留骨架，长方体全在一层 translucent 上（同一张贴图）；满亮见 docs/decisions.md。手里的东西没做
  'minecraft:allay': {
    id: 'minecraft:allay',
    texSize: [32, 32],
    variants: { default: 'minecraft:entity/allay/allay' },
    space: { kind: 'entity' },
    parts: bonesOnly(allayParts()),
    layers: [{ texture: 'minecraft:entity/allay/allay', texSize: [32, 32], kind: 'translucent', boxes: sameBoxes(allayParts()) }],
    controls: { ...HEAD_CONTROLS, ...WALK_CONTROLS, age: 0, holding: 0, dancing: 0, spinning: 0 },
    apply: allayApply,
  },
  // 铜傀儡（CopperGolemRenderer、CopperGolemModel）：变种是氧化程度（贴图 copper_golem/copper_golem[_exposed|_weathered|_oxidized]），
  // 眼睛层 copper_golem_eyes[_…] 不受光（RenderTypes.eyes）；动作见 copperGolemApply。手里的东西、天线上的方块没做
  'minecraft:copper_golem': {
    id: 'minecraft:copper_golem',
    texSize: [64, 64],
    variants: COPPER_GOLEM_TEXTURES,
    space: { kind: 'entity' },
    parts: copperGolemParts(),
    layers: [
      {
        texture: Object.fromEntries(Object.keys(COPPER_GOLEM_TEXTURES).map((k) => [k, k === 'unaffected' ? 'minecraft:entity/copper_golem/copper_golem_eyes' : `minecraft:entity/copper_golem/copper_golem_eyes_${k}`])),
        texSize: [64, 64],
        kind: 'eyes',
        boxes: sameBoxes(copperGolemParts()),
      },
    ],
    controls: { ...HEAD_CONTROLS, ...WALK_CONTROLS, holding: 0, idle: 0, getItem: 0, getNoItem: 0, dropItem: 0, dropNoItem: 0 },
    apply: copperGolemApply,
  },
  // 嘎枝（CreakingRenderer、CreakingModel）：贴图 creaking/creaking；眼睛层 creaking_eyes 只有头（createEyesLayer），
  // 不受光（RenderTypes.eyes），eyesGlowing（激活了、或树心在时）才亮；动作见 creakingApply
  'minecraft:creaking': {
    id: 'minecraft:creaking',
    texSize: [64, 64],
    variants: { default: 'minecraft:entity/creaking/creaking' },
    space: { kind: 'entity' },
    parts: creakingParts(),
    layers: [{ texture: 'minecraft:entity/creaking/creaking_eyes', texSize: [64, 64], kind: 'eyes', boxes: pickBoxes(creakingParts(), ['head']), opacity: (c) => ((c.eyesGlowing ?? 0) >= 0.5 ? 1 : 0) }],
    controls: { ...HEAD_CONTROLS, ...WALK_CONTROLS, canMove: 1, eyesGlowing: 0, attack: 0, invulnerable: 0, death: 0 },
    apply: creakingApply,
  },
  // 鹦鹉螺（NautilusRenderer、NautilusModel）：128 × 128，贴图 nautilus/nautilus；动作见 nautilusApply。鞍和护甲层没做，幼年另有模型（以后补）
  'minecraft:nautilus': {
    id: 'minecraft:nautilus',
    texSize: [128, 128],
    variants: { default: 'minecraft:entity/nautilus/nautilus' },
    space: { kind: 'entity' },
    parts: nautilusParts(false),
    // 鞍（NautilusSaddleModel：只有壳的第一块，外扩 0.2，贴图 equipment/nautilus_saddle/saddle）
    layers: [...nautilusArmorLayers(), { texture: 'minecraft:entity/equipment/nautilus_saddle/saddle', texSize: [128, 128], boxes: { shell: [box([0, 0], [-7, -10, -7], [14, 10, 16], { grow: 0.2 })] }, opacity: saddled }],
    controls: { ...HEAD_CONTROLS, ...WALK_CONTROLS, age: 0, saddle: 0, armor: 0 },
    apply: nautilusApply,
  },
  // 僵尸鹦鹉螺（ZombieNautilusRenderer）：变种照 zombie_nautilus_variant：temperate 是鹦鹉螺的网格、贴图 nautilus/zombie_nautilus，
  // warm 是壳上长珊瑚的网格（ZombieNautilusCoralModel，套了护甲时珊瑚不画，没做护甲）、贴图 zombie_nautilus_coral；动作同鹦鹉螺
  'minecraft:zombie_nautilus': {
    id: 'minecraft:zombie_nautilus',
    texSize: [128, 128],
    variants: { temperate: 'minecraft:entity/nautilus/zombie_nautilus', warm: 'minecraft:entity/nautilus/zombie_nautilus_coral' },
    space: { kind: 'entity' },
    parts: nautilusParts(false),
    // 鞍（NautilusSaddleModel：只有壳的第一块，外扩 0.2，贴图 equipment/nautilus_saddle/saddle）
    layers: [...nautilusArmorLayers(), { texture: 'minecraft:entity/equipment/nautilus_saddle/saddle', texSize: [128, 128], boxes: { shell: [box([0, 0], [-7, -10, -7], [14, 10, 16], { grow: 0.2 })] }, opacity: saddled }],
    variantParts: { warm: nautilusParts(true) },
    controls: { ...HEAD_CONTROLS, ...WALK_CONTROLS, age: 0, saddle: 0, armor: 0 },
    apply: (c, p) => {
      nautilusApply(c, p);
      if (p.corals) p.corals.visible = Math.round(c.armor ?? 0) === 0;
    },
  },
  // 焦骸（ParchedRenderer、SkeletonModel 的 createSingleModelDualBodyLayer）：贴图 skeleton/parched；动作同骷髅
  'minecraft:parched': {
    ...ENTITY_MODELS['minecraft:skeleton']!,
    id: 'minecraft:parched',
    texSize: [64, 64],
    variants: { default: 'minecraft:entity/skeleton/parched' },
    parts: parchedParts(),
  },
  // 幻术师（IllusionerRenderer、IllagerModel）：几何同掠夺者，加上帽子层（IllagerModel 的 hat，外扩 0.45；只有幻术师画）；
  // 贴图 illager/illusioner；手势见 illusionerApply；隐身时的分身见 illusionCopies
  'minecraft:illusioner': {
    ...BATCH3['minecraft:pillager']!,
    id: 'minecraft:illusioner',
    variants: { default: 'minecraft:entity/illager/illusioner' },
    parts: BATCH3['minecraft:pillager']!.parts.map((p) =>
      p.name === 'head' ? { ...p, children: [...(p.children ?? []), { name: 'hat', pivot: [0, 0, 0], boxes: [box([32, 0], [-4, -10, -4], [8, 12, 8], { grow: 0.45 })] }] } : p,
    ),
    // 游戏只在施法或 aggressive（拉弓）时画手里的东西
    hands: { ...HUMANOID_HANDS, when: (c) => [3, 5].includes(Math.round(c.armPose ?? 2)) },
    controls: { ...BATCH3['minecraft:pillager']!.controls, armPose: 2, age: 0, invisible: 0, ...ILLUSION_CONTROLS },
    apply: illusionerApply,
    copies: illusionCopies,
  },
  // 巨人（GiantMobRenderer、GiantZombieModel）：僵尸的网格和贴图（zombie/zombie），整体放大 6 倍；动作同僵尸
  // 巨人的渲染器（GiantMobRenderer）没有 CustomHeadLayer：头上不戴东西
  'minecraft:giant': { ...resized(ENTITY_MODELS['minecraft:zombie']!, 'minecraft:giant', 'minecraft:entity/zombie/zombie', 6), head: undefined },
  // 马的鞍层（HORSE_SADDLE）、马铠层（HORSE_ARMOR，网格同本体放大 1.1；游戏先画马铠再画鞍，两层不重叠）：马的定义在前面，部件要先有才能算鞍的长方体，所以在这里补上
  'minecraft:horse': {
    ...BATCH3['minecraft:horse']!,
    // 游戏的顺序：花纹、马铠、鞍
    layers: [...horseMarkingLayers(BATCH3['minecraft:horse']!.parts), ...horseArmorLayers(BATCH3['minecraft:horse']!.parts), equineSaddleLayer('horse', BATCH3['minecraft:horse']!.parts)],
    controls: { ...BATCH3['minecraft:horse']!.controls, armor: 0, markings: 0 },
  },
  // 狼的装备层（定义在前面，部件要先有才能算层的长方体，所以在这里补上）
  'minecraft:wolf': { ...BATCH3['minecraft:wolf']!, layers: [...wolfArmorLayers(BATCH3['minecraft:wolf']!.parts), collarLayer('minecraft:entity/wolf/wolf_collar', [64, 32], sameBoxes(BATCH3['minecraft:wolf']!.parts))], controls: { ...BATCH3['minecraft:wolf']!.controls, armor: 0, armorDyed: 0, armorCracks: 0, collar: 0 }, baby: babyWolf() },
  // 猫的项圈层（CAT_COLLAR，网格同本体放大 0.8；定义在前面，所以在这里补上）
  'minecraft:cat': {
    ...BATCH3['minecraft:cat']!,
    layers: [collarLayer('minecraft:entity/cat/cat_collar', [64, 32], catCollarBoxes(BATCH3['minecraft:cat']!.parts))],
    controls: { ...BATCH3['minecraft:cat']!.controls, collar: 0 },
  },
  // 沼骸（BoggedModel、BoggedRenderer）：骷髅的身体，头上长六片蘑菇（0 厚的面），外衣 bogged_overlay 同流浪者
  'minecraft:bogged': {
    ...ENTITY_MODELS['minecraft:skeleton']!,
    id: 'minecraft:bogged',
    variants: { default: 'minecraft:entity/skeleton/bogged' },
    parts: ENTITY_MODELS['minecraft:skeleton']!.parts.map((p) => (p.name === 'head' ? { ...p, children: [...(p.children ?? []), boggedMushrooms()] } : p)),
    layers: [{ texture: 'minecraft:entity/skeleton/bogged_overlay', texSize: [64, 32], boxes: STRAY_OUTER }],
  },
  // 旋风人（BreezeModel、BreezeRenderer）：本体（头、三根棒）用 breeze（32 × 32）；下面的旋风是另一层 breeze_wind（128 × 128，半透明，
  // 按 age 横向滚贴图，BreezeWindLayer：u = age · 0.02），眼睛是 breeze_eyes（半透明、不受光）。
  // age（tick）同时放待机动画（BreezeAnimation.IDLE，2 秒一圈）：旋风的上、中两段绕圈晃，头上下浮 1 像素，三根棒绕 y 转三圈、上下浮
  'minecraft:breeze': {
    id: 'minecraft:breeze',
    texSize: [32, 32],
    variants: { default: 'minecraft:entity/breeze/breeze' },
    space: { kind: 'entity' },
    parts: breezeParts(),
    layers: [
      {
        texture: 'minecraft:entity/breeze/breeze_wind',
        texSize: [128, 128],
        kind: 'translucent',
        scroll: { control: 'age', u: 0.02, v: 0 },
        boxes: {
          wind_bottom: [box([1, 83], [-2.5, -7, -2.5], [5, 7, 5])],
          wind_mid: [box([74, 28], [-6, -6, -6], [12, 6, 12]), box([78, 32], [-4, -6, -4], [8, 6, 8]), box([49, 71], [-2.5, -6, -2.5], [5, 6, 5])],
          wind_top: [box([0, 0], [-9, -8, -9], [18, 8, 18]), box([6, 6], [-6, -8, -6], [12, 8, 12]), box([105, 57], [-2.5, -8, -2.5], [5, 8, 5])],
        },
      },
      { texture: 'minecraft:entity/breeze/breeze_eyes', texSize: [32, 32], kind: 'emissive', boxes: { eyes: BREEZE_HEAD } },
    ],
    controls: { age: 0 },
    apply(c, p) {
      applyKeyframes(BREEZE_IDLE, (c.age ?? 0) / 20, p);
    },
  },
  // 蠹虫（SilverfishModel）：七节身子排成一串，三片背甲（layer0–2）各跟着一节
  'minecraft:silverfish': {
    id: 'minecraft:silverfish',
    texSize: [64, 32],
    variants: { default: 'minecraft:entity/silverfish/silverfish' },
    space: { kind: 'entity' },
    parts: silverfishParts(),
    // age（tick）：身子左右扭 —— 第 i 节 yRot = cos(0.9·age + 0.15πi)·0.05π·(1 + |i − 2|)、x = sin(…)·0.2π·|i − 2|；背甲跟着第 2、4、1 节
    controls: { age: 0 },
    apply(c, p) {
      const age = c.age ?? 0;
      for (let i = 0; i < 7; i++) {
        const a = age * 0.9 + i * 0.15 * PI;
        p[`segment${i}`]!.rotation[1] = Math.cos(a) * PI * 0.05 * (1 + Math.abs(i - 2));
        p[`segment${i}`]!.position[0] = Math.sin(a) * PI * 0.2 * Math.abs(i - 2);
      }
      p.layer0!.rotation[1] = p.segment2!.rotation[1];
      p.layer1!.rotation[1] = p.segment4!.rotation[1];
      p.layer1!.position[0] = p.segment4!.position[0];
      p.layer2!.rotation[1] = p.segment1!.rotation[1];
      p.layer2!.position[0] = p.segment1!.position[0];
    },
  },
};
