// 自带的动作片段（docs/animation-editor.md 6.22）。全部是自己按人的动作写的，没有参照任何游戏或第三方的动画文件。
//
// 关节的方向（角色自己的左右）：
// - 手臂、腿的 X：负是往前抬，正是往后；Z：右侧正、左侧负是往外张；手臂抬平以后 Y：右侧负、左侧正是往里收。
// - 头、躯干的 X 正是低头、前倾，Y 正是往右转。肘、膝只有正值。
// - 手里的东西和前臂垂直，前臂抬高时会往后倒：mainHandRotX 正是往前转。
// - 整个角色：y 往上、z 往前，单位是格，都相对开头；rotX 负是往后仰。绕角色中心转，倒下时脚不离地靠 y、z 补。
// 腿的比例：大腿、小腿各 6 像素、粗 4 像素。大腿抬 a、屈膝 2a 时脚在胯正下方，最低的脚沿离胯 12cos a + 2sin a，重心就降 (12 − 它) / 16 格。
import { ANIMALS } from './clip-animals';
import { IN, IO, OUT, type Built, type Row } from './clip-build';
import { MOVES } from './clip-moves';
import { isHumanoid, jointsOf, type RoleLayer } from './roles';
import type { ClipKey, ClipTracks } from './schema';

type Rows = Partial<Record<keyof ClipTracks, readonly Row[]>>;

const clip = (length: number, rows: Rows, stay = false): Built => ({
  length,
  stay,
  loop: false,
  keep: [],
  tracks: Object.fromEntries(Object.entries(rows).map(([p, list]) => [p, list.map(([t, v, ease]): ClipKey => (ease === undefined ? { t, v } : { t, v, ease }))])) as ClipTracks,
});

const BASICS = {
  /** 挥剑：举过肩，斜着劈下来 */
  swing: clip(0.6, {
    rightArmX: [[0, 0, OUT], [0.16, -165, IN], [0.3, -34, OUT], [0.38, -20, IO], [0.6, 0]],
    mainHandRotX: [[0, 0], [0.16, 0, IN], [0.3, 48, OUT], [0.38, 54, IO], [0.6, 0]],
    rightArmZ: [[0, 0, OUT], [0.16, 16, IN], [0.3, -26, OUT], [0.38, -30, IO], [0.6, 0]],
    rightElbow: [[0, 0, OUT], [0.16, 62, IN], [0.3, 6, OUT], [0.38, 10, IO], [0.6, 0]],
    leftArmX: [[0, 0, OUT], [0.16, -28, IN], [0.3, 24, IO], [0.6, 0]],
    leftElbow: [[0, 0, OUT], [0.16, 34, IO], [0.6, 0]],
    bodyY: [[0, 0, OUT], [0.16, 10, IN], [0.3, -10, IO], [0.6, 0]],
    headX: [[0, 0, OUT], [0.16, -6, IN], [0.3, 8, IO], [0.6, 0]],
    rightLegX: [[0, 0, IO], [0.3, 16, IO], [0.6, 0]],
    leftLegX: [[0, 0, IO], [0.3, -18, IO], [0.6, 0]],
    leftKnee: [[0, 0, IO], [0.3, 14, IO], [0.6, 0]],
  }),
  /** 拉弓：右手持弓平举，左手拉到脸旁，停住，松手 */
  bow: clip(1.8, {
    rightArmX: [[0, 0, IO], [0.35, -90], [1.35, -90, OUT], [1.42, -86, IO], [1.8, 0]],
    rightArmY: [[0, 0, IO], [0.35, -6], [1.35, -6, IO], [1.8, 0]],
    leftArmX: [[0, 0, IO], [0.35, -88, IO], [0.95, -4], [1.35, -4, OUT], [1.42, 4, IO], [1.8, 0]],
    leftArmY: [[0, 0, IO], [0.35, 36, IO], [0.95, 0]],
    leftArmZ: [[0, 0, IO], [0.35, 0, IO], [0.95, -82], [1.35, -82, IO], [1.8, 0]],
    leftElbow: [[0, 0, IO], [0.35, 18, IO], [0.95, 138], [1.35, 138, OUT], [1.42, 104, IO], [1.8, 0]],
    headX: [[0, 0, IO], [0.6, 3], [1.35, 3, IO], [1.8, 0]],
    rightLegX: [[0, 0, IO], [0.35, -14], [1.35, -14, IO], [1.8, 0]],
    leftLegX: [[0, 0, IO], [0.35, 14], [1.35, 14, IO], [1.8, 0]],
  }),
  /** 挖掘：一下，首尾相接，配合重复次数用 */
  mine: clip(0.4, {
    rightArmX: [[0, -62, OUT], [0.14, -112, IN], [0.26, -48, OUT], [0.4, -62]],
    mainHandRotX: [[0, 30, OUT], [0.14, 10, IN], [0.26, 55, OUT], [0.4, 30]],
    rightArmZ: [[0, 0, OUT], [0.14, 6, IN], [0.26, -10, OUT], [0.4, 0]],
    rightElbow: [[0, 34, OUT], [0.14, 58, IN], [0.26, 12, OUT], [0.4, 34]],
    bodyY: [[0, 0, OUT], [0.14, 5, IN], [0.26, -6, OUT], [0.4, 0]],
    headX: [[0, 12, OUT], [0.14, 10, IN], [0.26, 15, OUT], [0.4, 12]],
  }),
  /** 跳：屈膝、离地约 1.1 格、落地缓冲 */
  jump: clip(1, {
    y: [[0, 0, IN], [0.09, -0.014], [0.18, -0.155, IN], [0.27, 0, OUT], [0.5, 1.1, IN], [0.73, 0, OUT], [0.82, -0.13], [0.91, -0.01, OUT], [1, 0]],
    rightLegX: [[0, 0, IO], [0.18, -48, IN], [0.27, 6, OUT], [0.5, -34, IN], [0.73, -4, OUT], [0.82, -45, IO], [1, 0]],
    rightKnee: [[0, 0, IO], [0.18, 96, IN], [0.27, 0, OUT], [0.5, 58, IN], [0.73, 4, OUT], [0.82, 90, IO], [1, 0]],
    leftLegX: [[0, 0, IO], [0.18, -48, IN], [0.27, 10, OUT], [0.5, -12, IN], [0.73, 0, OUT], [0.82, -45, IO], [1, 0]],
    leftKnee: [[0, 0, IO], [0.18, 96, IN], [0.27, 0, OUT], [0.5, 40, IN], [0.73, 0, OUT], [0.82, 90, IO], [1, 0]],
    rightArmX: [[0, 0, IO], [0.18, 38, IN], [0.34, -62, OUT], [0.55, -40, IO], [0.82, -14, IO], [1, 0]],
    leftArmX: [[0, 0, IO], [0.18, 38, IN], [0.34, -62, OUT], [0.55, -40, IO], [0.82, -14, IO], [1, 0]],
    rightArmZ: [[0, 0, IO], [0.18, 6, IO], [0.5, 24, IO], [1, 0]],
    leftArmZ: [[0, 0, IO], [0.18, -6, IO], [0.5, -24, IO], [1, 0]],
    rightElbow: [[0, 0, IO], [0.18, 20, IO], [0.4, 32, IO], [1, 0]],
    leftElbow: [[0, 0, IO], [0.18, 20, IO], [0.4, 32, IO], [1, 0]],
    headX: [[0, 0, IO], [0.18, 10, IO], [0.4, -8, IO], [0.82, 8, IO], [1, 0]],
  }),
  /** 蹲下 */
  crouch: clip(0.35, {
    y: [[0, 0, IN], [0.175, -0.045], [0.35, -0.29]],
    rightLegX: [[0, 0, IO], [0.35, -62]],
    leftLegX: [[0, 0, IO], [0.35, -62]],
    rightKnee: [[0, 0, IO], [0.35, 124]],
    leftKnee: [[0, 0, IO], [0.35, 124]],
    rightArmX: [[0, 0, IO], [0.35, -30]],
    leftArmX: [[0, 0, IO], [0.35, -30]],
    rightElbow: [[0, 0, IO], [0.35, 48]],
    leftElbow: [[0, 0, IO], [0.35, 48]],
    headX: [[0, 0, IO], [0.35, -4]],
  }, true),
  /** 坐到地上，腿往前伸 */
  sit: clip(0.6, {
    y: [[0, 0, IN], [0.125, -0.045], [0.25, -0.29], [0.3, -0.27], [0.42, -0.44, OUT], [0.6, -0.61]],
    rightLegX: [[0, 0, IO], [0.25, -62], [0.42, -110, OUT], [0.6, -90]],
    leftLegX: [[0, 0, IO], [0.25, -62], [0.42, -110, OUT], [0.6, -90]],
    rightLegY: [[0, 0], [0.25, 0, IO], [0.6, 12]],
    leftLegY: [[0, 0], [0.25, 0, IO], [0.6, -12]],
    rightKnee: [[0, 0, IO], [0.25, 124], [0.42, 70, OUT], [0.6, 0]],
    leftKnee: [[0, 0, IO], [0.25, 124], [0.42, 70, OUT], [0.6, 0]],
    rightArmX: [[0, 0, IO], [0.3, -52, IO], [0.6, -34]],
    leftArmX: [[0, 0, IO], [0.3, -52, IO], [0.6, -34]],
    rightElbow: [[0, 0, IO], [0.6, 14]],
    leftElbow: [[0, 0, IO], [0.6, 14]],
    headX: [[0, 0, IO], [0.3, 12, IO], [0.6, 0]],
  }, true),
  /** 挥手 */
  wave: clip(1.7, {
    rightArmZ: [[0, 0, IO], [0.32, 158, IO], [0.52, 128, IO], [0.72, 160, IO], [0.92, 128, IO], [1.12, 160, IO], [1.32, 134, IO], [1.7, 0]],
    rightElbow: [[0, 0, IO], [0.32, 12], [1.32, 12, IO], [1.7, 0]],
    headZ: [[0, 0, IO], [0.4, 6], [1.3, 6, IO], [1.7, 0]],
    headX: [[0, 0, IO], [0.4, -4], [1.3, -4, IO], [1.7, 0]],
  }),
  /** 受击：上身后仰，退半步再站稳 */
  hit: clip(0.6, {
    rotX: [[0, 0, OUT], [0.1, -14, IO], [0.6, 0]],
    z: [[0, 0, OUT], [0.1, -0.16, OUT], [0.24, -0.2, IO], [0.6, 0]],
    headX: [[0, 0, OUT], [0.1, -20, IO], [0.32, 10, IO], [0.6, 0]],
    rightArmX: [[0, 0, OUT], [0.1, -46, IO], [0.6, 0]],
    leftArmX: [[0, 0, OUT], [0.1, -58, IO], [0.6, 0]],
    rightArmZ: [[0, 0, OUT], [0.1, 26, IO], [0.6, 0]],
    leftArmZ: [[0, 0, OUT], [0.1, -26, IO], [0.6, 0]],
    rightElbow: [[0, 0, OUT], [0.1, 34, IO], [0.6, 0]],
    leftElbow: [[0, 0, OUT], [0.1, 42, IO], [0.6, 0]],
    rightLegX: [[0, 0, OUT], [0.1, 24, IO], [0.6, 0]],
    leftLegX: [[0, 0, OUT], [0.1, 6, IO], [0.6, 0]],
    leftKnee: [[0, 0, OUT], [0.1, 10, IO], [0.6, 0]],
  }),
  /** 往后倒下，躺平 */
  fall: clip(1, {
    rotX: [[0, 0, IN], [0.3, -22], [0.45, -46], [0.6, -72], [0.7, -90, OUT], [0.78, -86, IN], [0.86, -90]],
    y: [[0, 0, IN], [0.3, -0.073], [0.45, -0.28], [0.6, -0.64], [0.7, -0.75, OUT], [0.78, -0.72, IN], [0.86, -0.75]],
    z: [[0, 0, IN], [0.3, -0.375], [0.45, -0.719], [0.6, -0.951], [0.7, -1]],
    headX: [[0, 0, OUT], [0.2, -18, IO], [0.6, 16, IN], [0.74, 8]],
    rightArmX: [[0, 0, OUT], [0.3, -72, IO], [0.72, -8]],
    leftArmX: [[0, 0, OUT], [0.3, -84, IO], [0.72, -8]],
    rightArmZ: [[0, 0, IO], [0.3, 30, IO], [0.74, 58]],
    leftArmZ: [[0, 0, IO], [0.3, -26, IO], [0.74, -44]],
    rightElbow: [[0, 0, IO], [0.3, 30, IO], [0.74, 0]],
    leftElbow: [[0, 0, IO], [0.3, 40, IO], [0.74, 0]],
    rightLegX: [[0, 0, IO], [0.45, -26, IO], [0.8, 0]],
    leftLegX: [[0, 0, IO], [0.45, -8, IO], [0.8, 0]],
    rightKnee: [[0, 0, IO], [0.45, 34, IO], [0.8, 0]],
    rightLegZ: [[0, 0, IO], [0.8, 7]],
    leftLegZ: [[0, 0, IO], [0.8, -5]],
  }, true),
  /** 举杯：抬到胸前，往前一送，放下 */
  toast: clip(1.7, {
    rightArmX: [[0, 0, IO], [0.4, -58, IO], [0.62, -58, OUT], [0.82, -112, IO], [1.25, -108, IO], [1.7, 0]],
    rightArmY: [[0, 0, IO], [0.4, -14, IO], [0.82, -8], [1.25, -8, IO], [1.7, 0]],
    mainHandRotX: [[0, 0, IO], [0.4, 45, IO], [0.82, 40, IO], [1.25, 40, IO], [1.7, 0]],
    rightElbow: [[0, 0, IO], [0.4, 74, IO], [0.62, 74, OUT], [0.82, 14, IO], [1.25, 18, IO], [1.7, 0]],
    headX: [[0, 0, IO], [0.62, 2, IO], [0.82, -10], [1.25, -10, IO], [1.7, 0]],
    bodyY: [[0, 0, IO], [0.82, -6], [1.25, -6, IO], [1.7, 0]],
  }),
  /** 转头看：先右后左，再回正。只动头，动物也能用 */
  look: clip(2.4, {
    headY: [[0, 0, 'cubicInOut'], [0.35, 48], [0.95, 48, 'cubicInOut'], [1.4, -48], [2, -48, 'cubicInOut'], [2.4, 0]],
    headX: [[0, 0, IO], [0.18, 6, IO], [0.35, 0], [0.95, 0, IO], [1.18, 8, IO], [1.4, 0]],
  }),
} as const satisfies Record<string, ReturnType<typeof clip>>;

// 五官只在玩家上启用，不给原有的说话、点头动作附加口型。单眼动作可镜像。
const FACES = {
  blink: clip(0.38, {
    lidRight: [[0, 0, IN], [0.12, 1], [0.17, 1, OUT], [0.38, 0]],
    lidLeft: [[0, 0, IN], [0.12, 1], [0.17, 1, OUT], [0.38, 0]],
  }),
  wink: clip(0.95, {
    lidRight: [[0, 0, IN], [0.23, 1], [0.46, 1, OUT], [0.72, 0]],
    smile: [[0, 0, OUT], [0.36, 0.76, IO], [0.95, 0]],
  }),
  glance: clip(1.25, {
    eyeX: [[0, 0, OUT], [0.18, -1], [0.87, -1, IO], [1.25, 0]],
    eyeY: [[0, 0, OUT], [0.16, 0.14, IO], [0.9, -0.16, IO], [1.25, 0]],
    lidLeft: [[0, 0], [0.75, 0, IN], [0.88, 0.63, OUT], [1.13, 0]],
    lidRight: [[0, 0], [0.75, 0, IN], [0.88, 0.63, OUT], [1.13, 0]],
  }),
  grin: clip(1.6, {
    smile: [[0, 0, OUT], [0.38, 1], [1.15, 1, IO], [1.6, 0]],
    mouthWide: [[0, 0, IO], [0.52, 0.65, IO], [1.6, 0]],
    mouthOpen: [[0, 0, IO], [0.48, 0.17, IO], [1.44, 0]],
    lidRight: [[0, 0, IO], [0.5, 0.32, IO], [1.42, 0]],
    lidLeft: [[0, 0, IO], [0.5, 0.32, IO], [1.42, 0]],
  }),
  gasp: clip(1.08, {
    mouthOpen: [[0, 0, OUT], [0.24, 0.92, IO], [0.62, 0.55, IO], [1.08, 0]],
    mouthWide: [[0, 0, OUT], [0.22, -0.66, IO], [1.08, 0]],
    browLeft: [[0, 0, OUT], [0.18, 1, IO], [0.96, 0]],
    browRight: [[0, 0, OUT], [0.18, 1, IO], [0.96, 0]],
  }),
  sulk: clip(2.1, {
    eyeY: [[0, 0, IO], [0.33, -0.8], [1.65, -0.8, IO], [2.1, 0]],
    smile: [[0, 0, IO], [0.52, -0.84, IO], [1.65, -0.72, IO], [2.1, 0]],
    mouthWide: [[0, 0, IO], [0.64, -0.56, IO], [2.1, 0]],
    browTilt: [[0, 0, IO], [0.39, -0.74, IO], [2.1, 0]],
  }),
  squint: clip(1.4, {
    lidLeft: [[0, 0, OUT], [0.26, 0.55, IO], [1.1, 0.62, IO], [1.4, 0]],
    lidRight: [[0, 0, OUT], [0.26, 0.55, IO], [1.1, 0.42, IO], [1.4, 0]],
    browTilt: [[0, 0, OUT], [0.34, 0.88, IO], [1.4, 0]],
  }),
  exhale: clip(1.8, {
    lidLeft: [[0, 0, IO], [0.37, 1], [1, 1, IO], [1.54, 0]],
    lidRight: [[0, 0, IO], [0.37, 1], [1, 1, IO], [1.54, 0]],
    mouthOpen: [[0, 0, IO], [0.56, 0.55, IO], [1.48, 0]],
    mouthWide: [[0, 0, IO], [0.76, -0.65, IO], [1.8, 0]],
  }),
};

// 两人交接的两条曲线共用 0.72 秒接触点；武器、物品保持各自的挂点。
const GESTURES = {
  offer: clip(1.55, {
    rightArmX: [[0, 0, IO], [0.25, -30, OUT], [0.72, -84], [0.92, -84, IO], [1.55, 0]],
    rightElbow: [[0, 0, OUT], [0.32, 58, IO], [0.72, 8], [0.92, 8, IO], [1.55, 0]],
    mainHandRotX: [[0, 0, IO], [0.42, 28, IO], [0.72, 58], [0.92, 58, IO], [1.55, 0]],
    bodyY: [[0, 0, IO], [0.7, 12, IO], [1.55, 0]],
    headX: [[0, 0, OUT], [0.38, 12, IO], [1.55, 0]],
  }),
  receive: clip(1.55, {
    leftArmX: [[0, 0, IN], [0.32, -15, IO], [0.72, -84], [0.92, -84, IO], [1.55, 0]],
    leftElbow: [[0, 0, IO], [0.42, 30, IO], [0.72, 8], [0.92, 8, OUT], [1.2, 56, IO], [1.55, 0]],
    offHandRotX: [[0, 0, IO], [0.72, 58], [0.92, 58, IO], [1.55, 0]],
    headX: [[0, 0, IO], [0.56, 8, IO], [1.22, 18, IO], [1.55, 0]],
  }),
  beckon: clip(1.45, {
    rightArmX: [[0, 0, OUT], [0.3, -78], [1.12, -78, IO], [1.45, 0]],
    rightElbow: [[0, 0, IO], [0.32, 28, IO], [0.53, 86, IO], [0.72, 20, IO], [0.92, 88, IO], [1.13, 24, IO], [1.45, 0]],
    headZ: [[0, 0, IO], [0.42, -8, IO], [1.45, 0]],
  }),
  salute: clip(1.6, {
    rightArmX: [[0, 0, OUT], [0.32, -78], [1.12, -78, IO], [1.6, 0]],
    rightArmZ: [[0, 0, OUT], [0.32, 42], [1.12, 42, IO], [1.6, 0]],
    rightArmY: [[0, 0, IO], [0.36, -22], [1.12, -22, IO], [1.6, 0]],
    rightElbow: [[0, 0, OUT], [0.35, 113], [1.1, 113, IO], [1.6, 0]],
    headX: [[0, 0, IO], [0.38, -5, IO], [0.78, 7, IO], [1.24, -3, IO], [1.6, 0]],
  }),
};

export const BUILTIN_CLIPS = { ...BASICS, mine: { ...BASICS.mine, loop: true }, ...MOVES, ...ANIMALS, ...FACES, ...GESTURES } as const satisfies Record<string, Built>;
export type BuiltinClip = keyof typeof BUILTIN_CLIPS;
/** 面板里分成几组，也是列出来的顺序 */
export const CLIP_GROUPS = {
  move: ['walk', 'sneak', 'limp', 'tired', 'sprint', 'jump', 'crouch', 'climb', 'swim'],
  fight: ['swing', 'combo', 'bow', 'block', 'dodge', 'hit', 'launch', 'roll', 'fall', 'getup'],
  mood: ['talk', 'nod', 'headshake', 'think', 'surprise', 'scared', 'laugh', 'angry', 'clap', 'wave', 'look'],
  daily: ['sit', 'wake', 'door', 'place', 'mine', 'eat', 'pickup', 'toast'],
  animal: ['pounce', 'shake', 'animal-sit', 'animal-rise', 'paw', 'sniff'],
  face: ['blink', 'wink', 'glance', 'grin', 'gasp', 'sulk', 'squint', 'exhale'],
  gesture: ['offer', 'receive', 'beckon', 'salute'],
} as const satisfies Record<string, readonly BuiltinClip[]>;
export const BUILTIN_CLIP_IDS = Object.values(CLIP_GROUPS).flat() as readonly BuiltinClip[];
const isAnimalClip = (id: BuiltinClip) => Object.hasOwn(ANIMALS, id);

/** 这个角色能用哪些自带动作。人形的用人的；四条腿的用动物的；别的只要有头就能转头看 */
export function builtinClipsFor(layer: RoleLayer | { type: 'model' }): readonly BuiltinClip[] {
  if (layer.type !== 'entity' || isHumanoid(layer.entity)) return BUILTIN_CLIP_IDS.filter((id) => !isAnimalClip(id) && (layer.type === 'player' || !Object.hasOwn(FACES, id)));
  const joints = jointsOf(layer) as readonly string[];
  if (!joints.includes('head')) return [];
  return BUILTIN_CLIP_IDS.filter((id) => id === 'look' || (isAnimalClip(id) && ['rightArm', 'leftArm', 'rightLeg', 'leftLeg'].every((j) => joints.includes(j))));
}
export const isBuiltinClip = (id: string): id is BuiltinClip => Object.hasOwn(BUILTIN_CLIPS, id);
