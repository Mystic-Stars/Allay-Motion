// 供检查器、选框与 Worker 共用的角色规格。只记录公开部件名和静止时估算的宽、高、深（格）。
import { CREATURE_RIGS, CREATURES, joinVariant, JOINTS, splitVariant, type Creature, type Flag, type Joint, type Pick, type Rig } from './creatures';

export { CREATURES, JOINTS };
const PLAYER = {
  parts: { head: 'head', body: 'body', rightArm: 'rightArm', leftArm: 'leftArm', rightLeg: 'rightLeg', leftLeg: 'leftLeg' }, size: [1.05, 2, 0.55], variants: [],
} as const satisfies Rig;
export const ROLES: Readonly<Record<'player' | Creature, Rig>> = { player: PLAYER, ...CREATURE_RIGS };
export type RoleLayer = { type: 'player' } | { type: 'entity'; entity: Creature; variant?: string; baby?: boolean };
export const rigOf = (layer: RoleLayer): Rig => ROLES[layer.type === 'player' ? 'player' : layer.entity];
/** 静止时占多大（格） */
export const roleSize = (layer: RoleLayer) => {
  const rig = rigOf(layer);
  return (layer.type === 'entity' && ((layer.baby && rig.baby) || rig.sized?.[layer.variant ?? ''])) || rig.size;
};
/** 能单独转的部件 */
export const jointsOf = (layer: RoleLayer): Joint[] => {
  const { parts, babyLacks } = rigOf(layer);
  return JOINTS.filter((j) => parts[j] !== undefined && !(layer.type === 'entity' && layer.baby && babyLacks?.includes(j)));
};
/** 这个角色有哪些部位能挂东西 */
export const socketsOf = (layer: RoleLayer): Socket[] => {
  const joints = jointsOf(layer);
  return (Object.keys(SOCKETS) as Socket[]).filter((s) => joints.includes(SOCKETS[s][0]));
};
export const AXES = ['X', 'Y', 'Z'] as const;
export const ROTATIONS = JOINTS.flatMap((joint) => AXES.map((axis) => `${joint}${axis}` as const));
/** 弯肘、弯膝（度，0–150）：只对人形的角色起作用 */
export const BENDS = ['rightElbow', 'leftElbow', 'rightKnee', 'leftKnee'] as const;
/** 关节 → 它那一段的弯曲 */
export const BEND_OF: Partial<Record<Joint, typeof BENDS[number]>> = { rightArm: 'rightElbow', leftArm: 'leftElbow', rightLeg: 'rightKnee', leftLeg: 'leftKnee' };
export const HANDS = ['mainHand', 'offHand'] as const;
export const GRIP_PARTS = ['X', 'Y', 'Z', 'RotX', 'RotY', 'RotZ', 'Scale'] as const;
/** 手里东西的微调：两只手各七条，绕握着的地方，在游戏的放法之后加 */
export const GRIPS = HANDS.flatMap((hand) => GRIP_PARTS.map((part) => `${hand}${part}` as const));
/** 能指定目标的手脚 → 它属于哪个关节 */
export const LIMBS = { rightHand: 'rightArm', leftHand: 'leftArm', rightFoot: 'rightLeg', leftFoot: 'leftLeg' } as const;
export type Limb = keyof typeof LIMBS;
/** 图层能挂在哪些部位上（docs/animation-editor.md 6.27）→ 它属于哪个关节、量关节上的哪一点 */
export const SOCKETS = {
  head: ['head', 'center'], neck: ['head', 'under'], body: ['body', 'center'], rightHand: ['rightArm', 'end'], leftHand: ['leftArm', 'end'], rightFoot: ['rightLeg', 'end'], leftFoot: ['leftLeg', 'end'],
  tail: ['tail', 'end'], rightWing: ['rightWing', 'end'], leftWing: ['leftWing', 'end'], jaw: ['jaw', 'end'],
} as const satisfies Record<string, readonly [Joint, 'center' | 'end' | 'under']>;
export type Socket = keyof typeof SOCKETS;
/** 新接上的绳子握在哪里（docs/animation-editor.md 13.4）：玩家是主手，生物是脖子；都没有时接在图层的原点 */
export const ropePart = (layer: { type: string }): Socket | undefined => {
  if (layer.type === 'player') return 'rightHand';
  return layer.type === 'entity' && socketsOf(layer as RoleLayer).includes('neck') ? 'neck' : undefined;
};
export const LIMB_NAMES = Object.keys(LIMBS) as [Limb, ...Limb[]];
/** 每只手脚五条：够到目标的强度（0–1）、目标点、肘或膝绕连线转多少度 */
export const IK_PARTS = ['Ik', 'GoalX', 'GoalY', 'GoalZ', 'Pole'] as const;
export const IK_PROPS = LIMB_NAMES.flatMap((limb) => IK_PARTS.map((part) => `${limb}${part}` as const));
export const isIk = (p: string): p is typeof IK_PROPS[number] => IK_PROPS.some((k) => k === p);
/** 头看向目标（6.28）：强度（0–1）、目标点 */
export const GAZE_PROPS = ['gaze', 'gazeX', 'gazeY', 'gazeZ'] as const;
export const isGaze = (p: string): p is typeof GAZE_PROPS[number] => GAZE_PROPS.some((k) => k === p);
export const hasGaze = (layer: RoleLayer): boolean => jointsOf(layer).includes('head');
/** 玩家的表情（6.29）：眼珠、眼皮、眉毛、嘴 */
export const FACE_PROPS = ['eyeX', 'eyeY', 'lidRight', 'lidLeft', 'browRight', 'browLeft', 'browTilt', 'mouthOpen', 'mouthWide', 'smile'] as const;
export type FaceProp = (typeof FACE_PROPS)[number];
export const isFace = (p: string): p is FaceProp => FACE_PROPS.some((k) => k === p);
/** 眼皮和张嘴是 0–1，其余 −1–1 */
export const faceMin = (p: FaceProp) => (p === 'mouthOpen' || p.startsWith('lid') ? 0 : -1);
export const EXPRESSIONS = {
  neutral: {},
  happy: { smile: 1, mouthWide: 0.3, browRight: 0.35, browLeft: 0.35, lidRight: 0.2, lidLeft: 0.2 },
  laugh: { smile: 0.9, mouthOpen: 0.75, mouthWide: 0.4, browRight: 0.6, browLeft: 0.6, lidRight: 0.45, lidLeft: 0.45 },
  surprised: { mouthOpen: 0.7, mouthWide: -0.5, browRight: 1, browLeft: 1 },
  angry: { browTilt: 1, browRight: -0.4, browLeft: -0.4, smile: -0.7, mouthWide: 0.1, lidRight: 0.25, lidLeft: 0.25 },
  sad: { browTilt: -1, browRight: 0.2, browLeft: 0.2, smile: -0.9, eyeY: -0.6, lidRight: 0.3, lidLeft: 0.3 },
} as const satisfies Record<string, Partial<Record<FaceProp, number>>>;
/** 皮肤上五官的默认位置（史蒂夫的脸），和引擎的 FACE_DEFAULTS 一样 */
export const FACE_RECTS = { rightEye: [1, 4, 2, 1], leftEye: [5, 4, 2, 1], mouth: [3, 6, 2, 1] } as const;
export const FACE_COLORS = ['iris', 'white', 'lid', 'brow', 'mouth'] as const;
/** 受击变红、倒下（6.31），都是 0–1；倒下可以稍微过头 */
export const HIT_PROPS = ['hurt', 'fall'] as const;
export const isHit = (p: string): p is typeof HIT_PROPS[number] => HIT_PROPS.some((k) => k === p);
export const FALLS = ['right', 'left', 'back', 'front'] as const;
/** 动作叠加层最多四层，各有一条强度（docs/animation-editor.md 6.22.2） */
export const OVERLAY_SLOTS = 4;
export const OVERLAY_PROPS = ['overlay1', 'overlay2', 'overlay3', 'overlay4'] as const;
export const isOverlay = (p: string): p is typeof OVERLAY_PROPS[number] => OVERLAY_PROPS.some((k) => k === p);
export const ROLE_DEFAULTS = {
  ...Object.fromEntries(IK_PROPS.map((key) => [key, key.endsWith('Ik') ? 1 : 0])) as Record<typeof IK_PROPS[number], number>,
  ...Object.fromEntries([...ROTATIONS, ...BENDS].map((key) => [key, 0])) as Record<typeof ROTATIONS[number] | typeof BENDS[number], number>,
  ...Object.fromEntries(GRIPS.map((key) => [key, key.endsWith('Scale') ? 1 : 0])) as Record<typeof GRIPS[number], number>,
  stride: 1,
  hurt: 0, fall: 0,
  gaze: 1, gazeX: 0, gazeY: 0, gazeZ: 0,
  ...Object.fromEntries(FACE_PROPS.map((key) => [key, 0])) as Record<FaceProp, number>,
  overlay1: 1, overlay2: 1, overlay3: 1, overlay4: 1,
};
/** 姿势：动作片段存、放的是这些 */
export const POSE_PROPS = [...ROTATIONS, ...BENDS, ...GRIPS, 'stride'] as const;
export const ROLE_PROPS = [...POSE_PROPS, ...IK_PROPS, ...GAZE_PROPS, ...FACE_PROPS, ...HIT_PROPS, ...OVERLAY_PROPS] as const;
export const isRotation = (p: string): p is typeof ROTATIONS[number] => ROTATIONS.some((r) => r === p);
export const isGrip = (p: string): p is typeof GRIPS[number] => GRIPS.some((g) => g === p);
export const isRoleProp = (p: string): p is typeof ROLE_PROPS[number] => Object.hasOwn(ROLE_DEFAULTS, p);
/** 有手有脚、和玩家一样站着的 */
export const isHumanoid = (id: Creature) => ROLES[id].human === true;
export const ARMOR = ['leather', 'chainmail', 'iron', 'gold', 'diamond', 'netherite', 'copper'] as const;
export const ACTIONS = ['still', 'idle', 'walk', 'run'] as const;

/** 变种名缺省是每一段的第一个 */
export const defaultVariant = (id: Creature) => joinVariant(ROLES[id].variants.map((axis) => axis[0]!));
export const hasVariant = (id: Creature, variant: string) => splitVariant(id, variant) !== null;

/** 生物图层里随种类变化的字段（与 schema 的 entity 分支一致） */
export interface CreatureFields {
  entity: Creature;
  baby?: boolean;
  variant?: string;
  color?: string;
  action?: typeof ACTIONS[number];
  controls?: Partial<Record<Flag, boolean> & Record<Pick | 'pose', number>>;
  items?: { mainHand?: unknown; offHand?: unknown };
  armor?: { head?: unknown };
  ik?: unknown;
  gaze?: unknown;
}

/** 这个控制量能不能写、写这个值对不对。幼年的只有姿势和攻击姿势 */
export function allowsControl(layer: { entity: Creature; baby?: boolean }, key: string, value: unknown): boolean {
  const rig = ROLES[layer.entity];
  if (key === 'pose') return typeof value === 'number' && value < (rig.poses?.length ?? 0);
  if (layer.baby && key !== 'aggressive') return false;
  if (rig.flags && Object.hasOwn(rig.flags, key)) return typeof value === 'boolean';
  const pick = rig.picks?.[key as Pick];
  return pick !== undefined && typeof value === 'number' && value < pick[0].length;
}

/** 头上戴的是物品（不是盔甲） */
const isHeadItem = (piece: unknown) => typeof piece === 'object' && piece !== null && 'item' in piece;
/** 能不能穿这一套：盔甲只给人形怪，村民和灾厄村民只能在头上戴物品，巨人反过来 */
export function allowsArmor(id: Creature, armor: object): boolean {
  const rig = ROLES[id];
  return Object.entries(armor).every(([slot, piece]) => piece === undefined || (slot === 'head' && isHeadItem(piece) ? rig.hat === true : rig.armor === true));
}

const moves = (action: unknown) => action === 'walk' || action === 'run';
/** 现在这个姿势 */
export const poseOf = (layer: { entity: Creature; controls?: CreatureFields['controls'] | undefined }) => ROLES[layer.entity].poses?.[layer.controls?.pose ?? 0];
/** 能选的动作：不会走的、这个姿势不走的，只有静止和待机 */
export const actionsOf = (layer: { type: 'player' } | { type: 'entity'; entity: Creature; controls?: CreatureFields['controls'] | undefined }): readonly typeof ACTIONS[number][] =>
  (layer.type === 'player' || (ROLES[layer.entity].gait && poseOf(layer)?.mode !== 'act') ? ACTIONS : ACTIONS.filter((a) => !moves(a)));

/**
 * 换成另一种生物（或改年龄）后，去掉新种类不支持的字段，其余保留：
 * 都有手的保留手里的东西，都能穿盔甲的保留盔甲；都能指定手脚目标的保留目标；换到用嘴叼的只留主手物品；变种、开关只在新种类也有时保留；
 * 姿势和几选一的编号在每种生物里意思不同，换种类就去掉；羊毛颜色只给羊；不会走的把行走、奔跑换成待机。
 * 命令层（animUpdateLayer）在改 entity 或 baby 时调用，检查器也只传 { entity }。纯函数，不改入参。
 */
export function retargetCreature<T extends CreatureFields>(layer: T, entity: Creature = layer.entity): T {
  const next: T = { ...layer, entity };
  const rig = ROLES[entity];
  const drop = (key: keyof CreatureFields) => delete (next as Partial<CreatureFields>)[key];
  if (next.variant !== undefined && !hasVariant(entity, next.variant)) drop('variant');
  if (entity !== 'minecraft:sheep') drop('color');
  if (!rig.gait && moves(next.action)) next.action = 'idle';
  if (next.controls) {
    const numbered = (key: string, value: unknown) => typeof value === 'number' && entity !== layer.entity && (key === 'pose' || ROLES[layer.entity].picks?.[key as Pick]?.[0] !== rig.picks?.[key as Pick]?.[0]);
    const controls = Object.fromEntries(Object.entries(next.controls).filter(([key, value]) => value !== undefined && allowsControl(next, key, value) && !numbered(key, value)));
    if (Object.keys(controls).length) next.controls = controls;
    else drop('controls');
  }
  if (next.items && !rig.hands) {
    if (rig.mouth && next.items.mainHand !== undefined) next.items = { mainHand: next.items.mainHand };
    else drop('items');
  }
  if (!rig.reach) drop('ik');
  if (!hasGaze({ type: 'entity', entity, baby: next.baby ?? false })) drop('gaze');
  if (next.armor && !allowsArmor(entity, next.armor)) {
    const { head, ...rest } = next.armor;
    const kept = { ...(rig.armor && rest), ...(head !== undefined && allowsArmor(entity, { head }) && { head }) };
    if (Object.keys(kept).length) next.armor = kept;
    else drop('armor');
  }
  return next;
}

/** 原版 16 种染料色（羊毛颜色），顺序与色值同 @allay/ui 的 dye 色板 */
export const WOOL_COLORS = [
  { key: 'white', hex: '#F9FFFE' }, { key: 'orange', hex: '#F9801D' }, { key: 'magenta', hex: '#C74EBD' }, { key: 'light_blue', hex: '#3AB3DA' },
  { key: 'yellow', hex: '#FED83D' }, { key: 'lime', hex: '#80C71F' }, { key: 'pink', hex: '#F38BAA' }, { key: 'gray', hex: '#474F52' },
  { key: 'light_gray', hex: '#9D9D97' }, { key: 'cyan', hex: '#169C9C' }, { key: 'purple', hex: '#8932B8' }, { key: 'blue', hex: '#3C44AA' },
  { key: 'brown', hex: '#835432' }, { key: 'green', hex: '#5E7C16' }, { key: 'red', hex: '#B02E26' }, { key: 'black', hex: '#1D1D21' },
] as const;
export const isWoolColor = (hex: string) => WOOL_COLORS.some((c) => c.hex === hex.toUpperCase());

/** 这个姿势完全不动（坐下、睡觉、缩进壳里）：动作和速度不起作用 */
export const isResting = (layer: { entity: Creature; controls?: CreatureFields['controls'] | undefined }) => poseOf(layer)?.mode === 'hold';

/**
 * animUpdateLayer 改了生物图层的 entity 或 baby 时调用：按 retargetCreature 去掉不兼容的字段，就地改 next。
 * 这次补丁里显式给出的字段不动，不合法时照常被 schema 拒绝。
 */
export function fitCreaturePatch(before: CreatureFields, next: Record<string, unknown>, fields: Readonly<Record<string, unknown>>): void {
  if (next.type !== 'entity' || (next.entity === before.entity && (next.baby ?? false) === (before.baby ?? false))) return;
  if (!CREATURES.some((c) => c === next.entity)) return;
  const from = { ...next, entity: before.entity } as unknown as CreatureFields;
  const fitted = retargetCreature(from, next.entity as Creature) as unknown as Record<string, unknown>;
  for (const k of ['variant', 'color', 'action', 'controls', 'items', 'armor', 'ik', 'gaze']) {
    if (k in fields) continue;
    if (fitted[k] === undefined) delete next[k];
    else next[k] = fitted[k];
  }
}
