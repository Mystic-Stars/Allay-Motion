// 供检查器、选框与 Worker 共用的角色规格。只记录公开部件名和静止时估算的宽、高、深（格）。
const humanoid = { head: 'head', body: 'body', rightArm: 'right_arm', leftArm: 'left_arm', rightLeg: 'right_leg', leftLeg: 'left_leg' };
const animal = { head: 'head', body: 'body', rightArm: 'right_front_leg', leftArm: 'left_front_leg', rightLeg: 'right_hind_leg', leftLeg: 'left_hind_leg' };
const climate = ['temperate', 'cold', 'warm'];
export const CREATURES = ['minecraft:pig', 'minecraft:cow', 'minecraft:sheep', 'minecraft:fox', 'minecraft:zombie', 'minecraft:skeleton'] as const;
export const ROLES = {
  player: { parts: { head: 'head', body: 'body', rightArm: 'rightArm', leftArm: 'leftArm', rightLeg: 'rightLeg', leftLeg: 'leftLeg' }, size: [1.05, 2, 0.55] },
  'minecraft:pig': { parts: animal, size: [0.7, 1, 1.6], baby: [0.45, 0.63, 0.85], variants: climate },
  'minecraft:cow': { parts: animal, size: [0.9, 1.5, 1.75], baby: [0.55, 1, 1], variants: climate },
  'minecraft:sheep': { parts: animal, size: [0.85, 1.4, 1.6], baby: [0.45, 0.82, 0.9], variants: ['default'] },
  'minecraft:fox': { parts: animal, size: [0.55, 0.78, 1.9], baby: [0.4, 0.55, 1], variants: ['red', 'snow'] },
  'minecraft:zombie': { parts: humanoid, size: [1, 2, 1.1], baby: [0.5, 1, 0.55], variants: ['default'] },
  'minecraft:skeleton': { parts: humanoid, size: [0.85, 2, 0.55], baby: [0.425, 1, 0.275], variants: ['default'] },
} as const;
export const JOINTS = ['head', 'body', 'rightArm', 'leftArm', 'rightLeg', 'leftLeg'] as const;
export const AXES = ['X', 'Y', 'Z'] as const;
export const ROTATIONS = JOINTS.flatMap((joint) => AXES.map((axis) => `${joint}${axis}` as const));
/** 弯肘、弯膝（度，0–150）：只对人形的角色起作用 */
export const BENDS = ['rightElbow', 'leftElbow', 'rightKnee', 'leftKnee'] as const;
/** 关节 → 它那一段的弯曲 */
export const BEND_OF: Partial<Record<typeof JOINTS[number], typeof BENDS[number]>> = { rightArm: 'rightElbow', leftArm: 'leftElbow', rightLeg: 'rightKnee', leftLeg: 'leftKnee' };
export const HANDS = ['mainHand', 'offHand'] as const;
export const GRIP_PARTS = ['X', 'Y', 'Z', 'RotX', 'RotY', 'RotZ', 'Scale'] as const;
/** 手里东西的微调：两只手各七条，绕握着的地方，在游戏的放法之后加 */
export const GRIPS = HANDS.flatMap((hand) => GRIP_PARTS.map((part) => `${hand}${part}` as const));
/** 能指定目标的手脚 → 它属于哪个关节 */
export const LIMBS = { rightHand: 'rightArm', leftHand: 'leftArm', rightFoot: 'rightLeg', leftFoot: 'leftLeg' } as const;
export type Limb = keyof typeof LIMBS;
export const LIMB_NAMES = Object.keys(LIMBS) as [Limb, ...Limb[]];
/** 每只手脚五条：够到目标的强度（0–1）、目标点、肘或膝绕连线转多少度 */
export const IK_PARTS = ['Ik', 'GoalX', 'GoalY', 'GoalZ', 'Pole'] as const;
export const IK_PROPS = LIMB_NAMES.flatMap((limb) => IK_PARTS.map((part) => `${limb}${part}` as const));
export const isIk = (p: string): p is typeof IK_PROPS[number] => IK_PROPS.some((k) => k === p);
export const ROLE_DEFAULTS = {
  ...Object.fromEntries(IK_PROPS.map((key) => [key, key.endsWith('Ik') ? 1 : 0])) as Record<typeof IK_PROPS[number], number>,
  ...Object.fromEntries([...ROTATIONS, ...BENDS].map((key) => [key, 0])) as Record<typeof ROTATIONS[number] | typeof BENDS[number], number>,
  ...Object.fromEntries(GRIPS.map((key) => [key, key.endsWith('Scale') ? 1 : 0])) as Record<typeof GRIPS[number], number>,
  stride: 1,
};
/** 姿势：动作片段存、放的是这些 */
export const POSE_PROPS = [...ROTATIONS, ...BENDS, ...GRIPS, 'stride'] as const;
export const ROLE_PROPS = [...POSE_PROPS, ...IK_PROPS] as const;
export const isRotation = (p: string): p is typeof ROTATIONS[number] => ROTATIONS.some((r) => r === p);
export const isGrip = (p: string): p is typeof GRIPS[number] => GRIPS.some((g) => g === p);
export const isRoleProp = (p: string): p is typeof ROLE_PROPS[number] => Object.hasOwn(ROLE_DEFAULTS, p);
export const isHumanoid = (id: typeof CREATURES[number]) => ROLES[id].parts.rightArm === 'right_arm';
export const ARMOR = ['leather', 'chainmail', 'iron', 'gold', 'diamond', 'netherite', 'copper'] as const;
export const ACTIONS = ['still', 'idle', 'walk', 'run'] as const;

type Creature = typeof CREATURES[number];
/** 生物图层里随种类变化的字段（与 schema 的 entity 分支一致） */
export interface CreatureFields {
  entity: Creature;
  baby?: boolean;
  variant?: string;
  color?: string;
  controls?: { aggressive?: boolean; saddle?: boolean; pose?: number };
  items?: { mainHand?: unknown; offHand?: unknown };
  armor?: unknown;
  ik?: unknown;
}

/**
 * 换成另一种生物（或改年龄）后，去掉新种类不支持的字段，其余保留：
 * 僵尸↔骷髅保留装备和攻击姿势；换到狐狸只留主手物品；换到其他四足动物清空装备；
 * 变种只在新种类也有时保留（猪↔牛的气候）；羊毛颜色只给羊；鞍只给成年猪；姿势只给狐狸。
 * 命令层（animUpdateLayer）在改 entity 或 baby 时调用，检查器也只传 { entity }。纯函数，不改入参。
 */
export function retargetCreature<T extends CreatureFields>(layer: T, entity: Creature = layer.entity): T {
  const next: T = { ...layer, entity };
  const humanoid = isHumanoid(entity);
  const fox = entity === 'minecraft:fox';
  const drop = (key: keyof CreatureFields) => delete (next as Partial<CreatureFields>)[key];
  if (next.variant !== undefined && !ROLES[entity].variants.some((v) => v === next.variant)) drop('variant');
  if (entity !== 'minecraft:sheep') drop('color');
  if (next.controls) {
    const { aggressive, saddle, pose } = next.controls;
    const controls = {
      ...(aggressive !== undefined && humanoid && { aggressive }),
      ...(saddle !== undefined && entity === 'minecraft:pig' && !next.baby && { saddle }),
      ...(pose !== undefined && fox && { pose }),
    };
    if (Object.keys(controls).length) next.controls = controls;
    else drop('controls');
  }
  if (next.items && !humanoid) {
    if (fox && next.items.mainHand !== undefined) next.items = { mainHand: next.items.mainHand };
    else drop('items');
  }
  if (!humanoid) {
    drop('armor');
    drop('ik');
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

/** 狐狸坐下（pose 1）或睡觉（pose 2）：不播放步态，动作和速度不起作用 */
export const isResting = (layer: { entity: Creature; controls?: { pose?: number } }) => layer.entity === 'minecraft:fox' && (layer.controls?.pose === 1 || layer.controls?.pose === 2);

/**
 * animUpdateLayer 改了生物图层的 entity 或 baby 时调用：按 retargetCreature 去掉不兼容的字段，就地改 next。
 * 这次补丁里显式给出的字段不动，不合法时照常被 schema 拒绝。
 */
export function fitCreaturePatch(before: CreatureFields, next: Record<string, unknown>, fields: Readonly<Record<string, unknown>>): void {
  if (next.type !== 'entity' || (next.entity === before.entity && (next.baby ?? false) === (before.baby ?? false))) return;
  if (!CREATURES.some((c) => c === next.entity)) return;
  const fitted = retargetCreature(next as unknown as CreatureFields) as unknown as Record<string, unknown>;
  for (const k of ['variant', 'color', 'controls', 'items', 'armor', 'ik']) {
    if (k in fields) continue;
    if (fitted[k] === undefined) delete next[k];
    else next[k] = fitted[k];
  }
}
