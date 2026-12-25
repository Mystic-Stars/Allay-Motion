// 手脚的目标（docs/animation-editor.md 6.23）：开关、换目标、踩住、整段走路踩实。这里只写属性轨和 ik 字段，怎么弯由引擎每一刻自己解。
// 编辑器不知道引擎里的模型，所以手脚现在在哪里按人形的标准尺寸算（细手臂、幼年按比例），差一两个像素。全部是纯函数，界面和外部客户端共用。
import { insertKey } from './clips';
import { KEY_EPSILON, propValue, round, type EaseEval, type ResolvedTrack } from './edit';
import { uniqueLayerId } from './layers';
import { facingYaw } from './facing';
import { pathAt, pathShift, pathTable } from './path';
import { docDuration, resolveDoc, type ResolvedLayer } from './resolve';
import type { Creature } from './creatures';
import { GAZE_PROPS, hasGaze, IK_PARTS, LIMBS, ROLES, roleSize, type Limb } from './roles';
import { BONE_IK_PROPS, isKeyed, MAX_KEYS, MAX_LAYERS, type AnimationDoc, type AnimProp, type ClipKey, type Layer, type Track } from './schema';
import { stretchOf } from './stage-geometry';

export type LimbError = 'layer' | 'locked' | 'target' | 'linked' | 'gait' | 'still' | 'tooMany';
export type LimbResult = { doc: AnimationDoc; added: string[] } | { error: LimbError };

type Role = Extract<ResolvedLayer, { type: 'player' | 'entity' }>;
type Vec = readonly [number, number, number];
type Mat = readonly [Vec, Vec, Vec];
const RAD = Math.PI / 180;
/** 踩住、按住时过渡多少秒 */
const EASE_IN = 0.12;

/** 能指定手脚目标的角色 */
export const hasLimbs = (l: { type: string; entity?: unknown }): boolean => l.type === 'player' || (l.type === 'entity' && ROLES[l.entity as Creature]?.reach !== undefined);

/** 图层属于哪个合成：最近的整组合成上级；目标只能在同一个里选 */
export function compositionOf(doc: Pick<AnimationDoc, 'layers'>, id: string): string | null {
  const byId = new Map(doc.layers.map((l) => [l.id, l]));
  for (let l = byId.get(byId.get(id)?.parent ?? ''); l; l = byId.get(l.parent ?? '')) if (l.type === 'group' && l.composite) return l.id;
  return null;
}

// ---- 手脚现在在哪里 ----

const apply = (m: Mat, v: Vec): Vec => [0, 1, 2].map((i) => m[i]![0] * v[0] + m[i]![1] * v[1] + m[i]![2] * v[2]) as unknown as Vec;
const mul = (a: Mat, b: Mat): Mat => [0, 1, 2].map((i) => [0, 1, 2].map((j) => a[i]![0] * b[0][j]! + a[i]![1] * b[1][j]! + a[i]![2] * b[2][j]!)) as unknown as Mat;
const turn = (axis: 0 | 1 | 2, degrees: number): Mat => {
  const [c, s] = [Math.cos(degrees * RAD), Math.sin(degrees * RAD)];
  return axis === 0 ? [[1, 0, 0], [0, c, -s], [0, s, c]] : axis === 1 ? [[c, 0, s], [0, 1, 0], [-s, 0, c]] : [[c, -s, 0], [s, c, 0], [0, 0, 1]];
};

/** 模型像素（y 朝下、正面 −z）：关节在哪里，手掌或脚底离关节多远 */
const RIG: Record<Limb, { pivot: Vec; hinge: number; tip: Vec; bend: 'rightElbow' | 'leftElbow' | 'rightKnee' | 'leftKnee' }> = {
  rightHand: { pivot: [-5, 2, 0], hinge: 4, tip: [-1, 10, 0], bend: 'rightElbow' },
  leftHand: { pivot: [5, 2, 0], hinge: 4, tip: [1, 10, 0], bend: 'leftElbow' },
  rightFoot: { pivot: [-1.9, 12, 0], hinge: 6, tip: [0, 12, 0], bend: 'rightKnee' },
  leftFoot: { pivot: [1.9, 12, 0], hinge: 6, tip: [0, 12, 0], bend: 'leftKnee' },
};

/** 一个模型像素多少格：玩家比别的人形小一圈 */
const pixel = (l: Role) => (l.type === 'player' ? 0.9375 : ROLES[l.entity].reach! * (l.baby ? 0.5 : 1)) / 16;
/** 走路的相位（弧度），同运行时 */
const phaseRate = (l: Role) => l.speed * (l.action === 'run' ? 1.65 : 1) * Math.PI * 2;
const moving = (l: Role) => l.action === 'walk' || l.action === 'run';

/** 角色自己的左右、上下、前后，一格各有多长（含分轴缩放和挤压拉伸） */
function unitsOf(l: Role, t: number, solve: EaseEval): Vec {
  const k = propValue(l, 'scale', t, solve) * l.size;
  const [x, y, z] = stretchOf((p) => propValue(l, p, t, solve));
  return [k * x, k * y, k * z];
}
/** 角色这一层：格（y 从脚底算起，+z 朝前）→ 它父级的坐标 */
function placer(l: Role, t: number, solve: EaseEval): (p: Vec) => Vec {
  const v = (p: AnimProp) => propValue(l, p, t, solve);
  const on = l.path ? pathShift(l.path, pathAt(l.path, pathTable(l.path), v('progress'))) : null;
  const m = mul(mul(turn(1, v('rotY') + (on?.rotY ?? 0) + facingYaw(l, t, solve)), turn(0, v('rotX'))), turn(2, v('rotZ') + (on?.rotZ ?? 0)));
  const k = unitsOf(l, t, solve);
  const at: Vec = [v('x') + (on?.x ?? 0), v('y') + (on?.y ?? 0), v('z') + (on?.z ?? 0)];
  const [, height, , base = 0] = roleSize(l);
  const half = base + height / 2;
  return (p) => apply(m, [p[0] * k[0], (p[1] - half) * k[1], p[2] * k[2]]).map((n, i) => n + at[i]!) as unknown as Vec;
}
/** 受击、死亡：从 at 起写上关键帧，别处的不动。受击红半秒；死亡变红，加速倒下，落地轻轻弹一下，之后一直躺着 */
export function strike(source: AnimationDoc, id: string, kind: 'hit' | 'death', at: number, solve: EaseEval): LimbResult {
  const resolved = resolveDoc(source).layers.find((l) => l.id === id);
  if (resolved?.type !== 'player' && resolved?.type !== 'entity') return { error: 'layer' };
  if (resolved.locked) return { error: 'locked' };
  const doc = structuredClone(source);
  const layer = doc.layers.find((l) => l.id === id) as EditableRole;
  const t = (d: number) => round(at + d);
  const write = (prop: 'hurt' | 'fall', keys: ClipKey[], end: number): boolean => {
    if (layer.links?.[prop]) return false;
    // 前一刻还是原来的值：不会从上一个关键帧慢慢红过来
    const before = at > 0 ? [{ t: at, v: round(propValue(resolved, prop, Math.max(0, at - KEY_EPSILON), solve), 3), ease: 'linear' as const }] : [];
    const [first, ...rest] = keys;
    const all = [...before, { ...first!, t: before.length > 0 ? t(0.03) : first!.t }, ...rest];
    const next = splice(resolved.props[prop] ?? 0, all, at, end, solve);
    if (!next) return false;
    layer.props[prop] = next;
    return true;
  };
  const red: ClipKey[] = [{ t: t(0), v: 1, ease: kind === 'hit' ? 'hold' : 'linear' }, ...(kind === 'hit' ? [{ t: t(0.35), v: 1, ease: 'quadOut' as const }, { t: t(0.5), v: 0 }] : [])];
  if (!write('hurt', red, kind === 'hit' ? t(0.5) : Infinity)) return { error: layer.links?.hurt ? 'linked' : 'tooMany' };
  if (kind === 'death') {
    const down: ClipKey[] = [{ t: t(0), v: 0, ease: 'quadIn' }, { t: t(0.55), v: 1, ease: 'quadOut' }, { t: t(0.65), v: 0.94, ease: 'quadIn' }, { t: t(0.76), v: 1 }];
    if (!write('fall', down, Infinity)) return { error: layer.links?.fall ? 'linked' : 'tooMany' };
  }
  return { doc, added: [] };
}

/** 模型像素 → 格 */
const blocks = (l: Role, p: Vec): Vec => [p[0] * pixel(l), (24 - p[1]) * pixel(l), -p[2] * pixel(l)];

/** 手打的姿势和步态下，这只手或脚在角色父级坐标里的位置（不算目标） */
export function limbAt(layer: ResolvedLayer, limb: Limb, t: number, solve: EaseEval): Vec {
  const l = layer as Role;
  const rig = RIG[limb];
  const joint = LIMBS[limb];
  const v = (p: AnimProp) => propValue(l, p, t, solve);
  const stride = moving(l) ? Math.min(1, Math.max(0, v('stride'))) * (l.action === 'run' ? 0.9 : 0.55) : 0;
  const swing = (Math.cos(t * phaseRate(l)) * stride) / RAD;
  const gait = joint === 'rightArm' ? -swing : joint === 'leftArm' ? swing : joint === 'rightLeg' ? swing * 1.4 : -swing * 1.4;
  const arm = joint === 'rightArm' || joint === 'leftArm';
  const bend = Math.min(150, Math.max(0, v(rig.bend))) * RAD * (arm ? -1 : 1);
  const long = rig.tip[1] - rig.hinge;
  const m = mul(mul(turn(2, v(`${joint}Z`)), turn(1, v(`${joint}Y`))), turn(0, v(`${joint}X`) + gait));
  const end = apply(m, [rig.tip[0], rig.hinge + long * Math.cos(bend), long * Math.sin(bend)]);
  return placer(l, t, solve)(blocks(l, [rig.pivot[0] + end[0], rig.pivot[1] + end[1], rig.pivot[2] + end[2]]));
}

// ---- 改文档 ----

type EditableRole = Extract<Layer, { type: 'player' | 'entity' }>;

function open(source: AnimationDoc, id: string): { doc: AnimationDoc; layer: EditableRole; resolved: Role } | { error: LimbError } {
  const resolved = resolveDoc(source).layers.find((l) => l.id === id);
  if (!resolved || !hasLimbs(resolved)) return { error: 'layer' };
  if (resolved.locked) return { error: 'locked' };
  const doc = structuredClone(source);
  return { doc, layer: doc.layers.find((l) => l.id === id) as EditableRole, resolved: resolved as Role };
}
const props = (limb: Limb) => IK_PARTS.map((part) => `${limb}${part}` as const);
const goals = (limb: Limb) => [`${limb}GoalX`, `${limb}GoalY`, `${limb}GoalZ`] as const;
const setGoal = (layer: Layer, names: readonly AnimProp[], at: Vec) => names.forEach((p, i) => (layer.props[p] = round(at[i]!, 2)));
function drop(layer: Layer, names: readonly AnimProp[]): void {
  for (const p of names) {
    delete layer.props[p];
    if (layer.links) delete layer.links[p];
  }
  if (layer.links && Object.keys(layer.links).length === 0) delete layer.links;
}

export interface LimbSettings {
  /** 开、关；关掉会去掉这只手脚的目标和它的关键帧 */
  on?: boolean | undefined;
  /** 目标图层；null 是固定的点 */
  target?: string | null | undefined;
  /** 骨骼图层：末端现在的位置，用模型图层父级的坐标。只有引擎知道，没有画面时不给 */
  point?: Vec | undefined;
  /** 在手脚现在的位置新建一个空对象当目标 */
  create?: string | undefined;
}

/** 开关一只手或脚的目标、换目标。打开时目标点就在它现在的位置，画面不跳；换到一个图层时对准那个图层的原点 */
export function setLimb(source: AnimationDoc, id: string, limb: Limb, set: LimbSettings, t: number, solve: EaseEval): LimbResult {
  const at = open(source, id);
  if ('error' in at) return at;
  const { doc, layer, resolved } = at;
  const added: string[] = [];
  if (set.on === false) {
    if (layer.ik) {
      delete layer.ik[limb];
      if (!LIMBS_LEFT(layer.ik)) delete layer.ik;
    }
    drop(layer, props(limb));
    return { doc, added };
  }
  const here = limbAt(resolved, limb, t, solve);
  const fresh = !layer.ik?.[limb];
  let target = set.target === undefined ? layer.ik?.[limb]?.target : (set.target ?? undefined);
  if (set.create !== undefined) {
    if (doc.layers.length >= MAX_LAYERS) return { error: 'tooMany' };
    target = uniqueLayerId(doc, 'target');
    const [x, y, z] = here.map((n) => round(n, 2));
    doc.layers.push({ id: target, name: set.create, type: 'null', ...(layer.parent !== undefined && { parent: layer.parent }), props: { x: x!, y: y!, z: z! } } as Layer);
    added.push(target);
  }
  if (target !== undefined && (target === id || !doc.layers.some((l) => l.id === target))) return { error: 'target' };
  if (fresh || target !== layer.ik?.[limb]?.target) {
    drop(layer, goals(limb));
    if (target === undefined) setGoal(layer, goals(limb), here);
  }
  layer.ik = { ...layer.ik, [limb]: target === undefined ? {} : { target } };
  return { doc, added };
}
const LIMBS_LEFT = (ik: object) => (Object.keys(LIMBS) as Limb[]).some((limb) => limb in ik);

/** 把 [from, to] 里的键换成 keys，外面的不动 */
function splice(track: ResolvedTrack | undefined, keys: readonly ClipKey[], from: number, to: number, solve: EaseEval): Track | null {
  // 断开的地方补一个键，外面的曲线不变形
  const now: ClipKey[] = isKeyed(track) ? track.keys.map((k) => ({ t: k.t, v: k.v, ...(k.ease !== undefined && { ease: k.ease }) })) : typeof track === 'number' && from > 0 ? [{ t: 0, v: track, ease: 'hold' as const }] : [];
  const old = insertKey(insertKey(now, from, solve), to, solve).filter((k) => k.t < from - KEY_EPSILON || k.t > to + KEY_EPSILON);
  const all = [...old, ...keys].sort((a, b) => a.t - b.t);
  return all.length > MAX_KEYS ? null : { keys: all.map((k) => ({ ...k, t: round(k.t) })) };
}

/** 强度：[from, to] 里是 1，从 before 过渡上来，完了过渡到 0；头尾是整段的边上时不过渡 */
function strength(track: ResolvedTrack | undefined, before: number, from: number, to: number, start: number, end: number, solve: EaseEval): Track | null {
  const [head, tail] = [from > start + EASE_IN, to < end - EASE_IN];
  if (!tail && (!head || (before === 1 && !isKeyed(track)))) return 1;
  const keys: ClipKey[] = [
    ...(head ? [{ t: from - EASE_IN, v: before, ease: 'quadInOut' as const }] : []),
    { t: Math.max(from, 0), v: 1 },
    ...(tail ? [{ t: to, v: 1, ease: 'quadInOut' as const }, { t: to + EASE_IN, v: 0 }] : []),
  ];
  return splice(track, keys, Math.max(0, from - EASE_IN), tail ? to + EASE_IN : Math.max(to, end), solve);
}

const span = (doc: AnimationDoc, l: Role) => ({ start: l.from ?? 0, end: l.to ?? docDuration(doc) });

/** 从 at 起把手或脚固定在它那时的位置，到 to 为止（不给就一直到最后） */
export function holdLimb(source: AnimationDoc, id: string, limb: Limb, at: number, to: number | undefined, solve: EaseEval): LimbResult {
  const got = open(source, id);
  if ('error' in got) return got;
  const { doc, layer, resolved } = got;
  if (props(limb).some((p) => layer.links?.[p])) return { error: 'linked' };
  const { start, end } = span(source, resolved);
  const until = Math.min(Math.max(to ?? end, at + 0.05), Math.max(end, at + 0.05));
  const aim = layer.ik?.[limb];
  // 正按着一个固定点时，接着按在那里；否则取姿势里的位置
  const on = aim && !aim.target && propValue(resolved, `${limb}Ik`, at, solve) > 0.99;
  const here = on ? (goals(limb).map((p) => propValue(resolved, p, at, solve)) as unknown as Vec) : limbAt(resolved, limb, at, solve);
  if (aim?.target) drop(layer, props(limb));
  const begin = Math.max(0, at - EASE_IN);
  for (const [i, p] of goals(limb).entries()) {
    // 过渡的那一小段里目标已经在新的位置，所以只有强度在变
    const next = splice(aim && !aim.target ? resolved.props[p] : undefined, [{ t: begin, v: round(here[i]!, 2), ease: 'hold' }], begin, until, solve);
    if (!next) return { error: 'tooMany' };
    layer.props[p] = next;
  }
  const k = strength(aim && !aim.target ? (resolved.props[`${limb}Ik`] ?? 1) : undefined, aim && !aim.target ? round(propValue(resolved, `${limb}Ik`, begin, solve)) : 0, at, until, start, end, solve);
  if (!k) return { error: 'tooMany' };
  layer.props[`${limb}Ik`] = k;
  layer.ik = { ...layer.ik, [limb]: {} };
  return { doc, added: [] };
}

/** 从 at 起放开，回到姿势里的位置；at 之后的强度键都去掉 */
export function releaseLimb(source: AnimationDoc, id: string, limb: Limb, at: number, solve: EaseEval): LimbResult {
  const got = open(source, id);
  if ('error' in got) return got;
  const { doc, layer, resolved } = got;
  if (!layer.ik?.[limb]) return { error: 'layer' };
  const p = `${limb}Ik` as const;
  if (layer.links?.[p]) return { error: 'linked' };
  const next = splice(resolved.props[p] ?? 1, [{ t: at, v: round(propValue(resolved, p, at, solve)), ease: 'quadInOut' }, { t: at + EASE_IN, v: 0 }], at, Infinity, solve);
  if (!next) return { error: 'tooMany' };
  layer.props[p] = next;
  return { doc, added: [] };
}

/**
 * 走路、跑步时脚踩实：按步态算出每只脚哪一段着地，着地时目标固定在地上，抬脚时划一道弧到下一步。
 * 脚跟着角色的位移走，所以位移的快慢、转弯都对得上；踩不到的太远处由身体下沉和提前离地补
 */
export function plantFeet(source: AnimationDoc, id: string, range: { from?: number | undefined; to?: number | undefined }, solve: EaseEval): LimbResult {
  const got = open(source, id);
  if ('error' in got) return got;
  const { doc, layer, resolved: l } = got;
  if (!moving(l) || !(l.speed > 0)) return { error: 'gait' };
  const feet = ['rightFoot', 'leftFoot'] as const;
  if (feet.some((limb) => props(limb).some((p) => layer.links?.[p]))) return { error: 'linked' };
  const { start, end } = span(source, l);
  const [from, to] = [Math.max(start, range.from ?? start), Math.min(end, range.to ?? end)];
  if (!(to - from > 0.05)) return { error: 'still' };
  const rate = phaseRate(l);
  const half = Math.PI / rate / 2; // 着地最多占半个周期，前后各四分之一
  // 步幅按前后方向的一格算，抬脚按上下方向的
  const [, rise, unit] = unitsOf(l, from, solve).map((n) => Math.max(1e-6, Math.abs(n))) as unknown as Vec;
  const ground = (limb: Limb, t: number) => placer(l, t, solve)(blocks(l, [RIG[limb].pivot[0], 24, 0]));
  let moved = 0;
  for (const limb of feet) {
    const steps: { t: number; h: number; at: Vec }[] = [];
    // 右脚的转角是 cos(相位)：往后摆的一半是相位 π 到 2π。倒着走时反过来
    for (let n = Math.floor((from * rate) / Math.PI / 2) - 1; ; n++) {
      const mid = (right: boolean) => ((n + (right ? 0.75 : 0.25)) * 2 * Math.PI) / rate;
      const a = mid(limb === 'rightFoot');
      const [p, q] = [ground(limb, a - 0.02), ground(limb, a + 0.02)];
      const front = placer(l, a, solve);
      const [o, f] = [front([0, 0, 0]), front([0, 0, 1])];
      const back = (q[0] - p[0]) * (f[0] - o[0]) + (q[1] - p[1]) * (f[1] - o[1]) + (q[2] - p[2]) * (f[2] - o[2]) < -1e-9;
      const t = back ? a + Math.PI / rate : a;
      if (t - half > to) break;
      if (t + half < from) continue;
      const speed = Math.hypot(...([0, 1, 2] as const).map((i) => q[i]! - p[i]!)) / 0.04 / unit;
      moved = Math.max(moved, speed);
      // 离胯最多半格：再远腿就够不着了，提前离地
      const last = steps.at(-1);
      if (last && t - last.t < half) continue;
      steps.push({ t, h: Math.min(half, 0.45 / Math.max(speed, 1e-6)), at: ground(limb, t) });
    }
    if (steps.length === 0) return { error: 'still' };
    const lift = (i: number) => {
      const [a, b] = [steps[i]!, steps[i + 1]!];
      return Math.min(0.16, Math.hypot(b.at[0] - a.at[0], b.at[2] - a.at[2]) / unit * 0.25) * rise;
    };
    for (const [axis, p] of goals(limb).entries()) {
      let keys: ClipKey[] = [];
      for (const [i, s] of steps.entries()) {
        const v = s.at[axis]!;
        const next = steps[i + 1];
        const off = s.t + s.h;
        keys.push({ t: s.t - s.h, v });
        if (axis !== 1 || !next) keys.push({ t: off, v, ease: 'quadInOut' });
        else {
          const land = next.t - next.h;
          keys.push({ t: off, v, ease: 'quadOut' }, { t: (off + land) / 2, v: Math.max(v, next.at[1]) + lift(i), ease: 'quadIn' });
        }
      }
      // 半个周期着地、半个周期离地时首尾相接，去掉重合的键
      keys = keys.filter((k, i) => i === 0 || k.t - keys[i - 1]!.t > KEY_EPSILON);
      keys = insertKey(insertKey(keys, from, solve), to, solve).filter((k) => k.t >= from - KEY_EPSILON && k.t <= to + KEY_EPSILON);
      const set = splice(layer.ik?.[limb] && !layer.ik[limb].target ? l.props[p] : undefined, keys.map((k) => ({ ...k, t: Math.max(0, k.t), v: round(k.v, 2) })), from, to, solve);
      if (!set) return { error: 'tooMany' };
      layer.props[p] = set;
    }
    const k = strength(layer.ik?.[limb] && !layer.ik[limb].target ? (l.props[`${limb}Ik`] ?? 1) : undefined, layer.ik?.[limb] && !layer.ik[limb].target ? round(propValue(l, `${limb}Ik`, Math.max(0, from - EASE_IN), solve)) : 0, from, to, start, end, solve);
    if (!k) return { error: 'tooMany' };
    layer.props[`${limb}Ik`] = k;
  }
  if (moved < 0.05) return { error: 'still' };
  layer.ik = { ...layer.ik, rightFoot: {}, leftFoot: {}, settle: true };
  return { doc, added: [] };
}

/** 骨骼图层：开关、换目标。打开时目标点放在末端现在的位置，画面不跳；不知道末端在哪里时放在模型图层的位置 */
export interface GazeSettings extends Omit<LimbSettings, 'point'> {
  limit?: number | undefined;
  body?: number | undefined;
  delay?: number | undefined;
}

/** 开关“头看向目标”、换目标、改限制。打开时目标点在脸正前方，头不动；换到一个图层时看它的原点 */
export function setGaze(source: AnimationDoc, id: string, set: GazeSettings, t: number, solve: EaseEval): LimbResult {
  const resolved = resolveDoc(source).layers.find((l) => l.id === id);
  if ((resolved?.type !== 'player' && resolved?.type !== 'entity') || !hasGaze(resolved)) return { error: 'layer' };
  if (resolved.locked) return { error: 'locked' };
  const doc = structuredClone(source);
  const layer = doc.layers.find((l) => l.id === id) as EditableRole;
  if (set.on === false) {
    delete layer.gaze;
    drop(layer, GAZE_PROPS);
    return { doc, added: [] };
  }
  const [, height, , base = 0] = roleSize(resolved);
  // 眼睛的高度，往前三格
  const front = placer(resolved, t, solve)([0, base + height * 0.85, 3]);
  const added: string[] = [];
  let target = set.target === undefined ? layer.gaze?.target : (set.target ?? undefined);
  if (set.create !== undefined) {
    if (doc.layers.length >= MAX_LAYERS) return { error: 'tooMany' };
    target = uniqueLayerId(doc, 'target');
    const [x, y, z] = front.map((n) => round(n, 2));
    doc.layers.push({ id: target, name: set.create, type: 'null', ...(layer.parent !== undefined && { parent: layer.parent }), props: { x: x!, y: y!, z: z! } } as Layer);
    added.push(target);
  }
  if (target !== undefined && (target === id || !doc.layers.some((l) => l.id === target))) return { error: 'target' };
  if (!layer.gaze || target !== layer.gaze.target) {
    drop(layer, ['gazeX', 'gazeY', 'gazeZ']);
    if (target === undefined) setGoal(layer, ['gazeX', 'gazeY', 'gazeZ'], front);
  }
  const { target: _old, ...rest } = layer.gaze ?? { limit: 75, body: 0.2, delay: 0.15 };
  layer.gaze = { ...rest, ...(target !== undefined && { target }), ...Object.fromEntries((['limit', 'body', 'delay'] as const).flatMap((k) => (set[k] === undefined ? [] : [[k, set[k]]]))) };
  return { doc, added };
}

export function setBoneAim(source: AnimationDoc, id: string, set: LimbSettings): LimbResult {
  const doc = structuredClone(source);
  const layer = doc.layers.find((l) => l.id === id);
  if (layer?.type !== 'bone') return { error: 'layer' };
  if (layer.locked) return { error: 'locked' };
  if (set.on === false) {
    delete layer.ik;
    drop(layer, BONE_IK_PROPS);
    return { doc, added: [] };
  }
  const model = resolveDoc(source).layers.find((l) => l.id === layer.parent);
  const home = (set.point?.map((n) => round(n, 2)) ?? (['x', 'y', 'z'] as const).map((p) => propValue(model ?? { props: {} }, p, 0, () => (x) => x))) as unknown as Vec;
  const added: string[] = [];
  let target = set.target === undefined ? layer.ik?.target : (set.target ?? undefined);
  if (set.create !== undefined) {
    if (doc.layers.length >= MAX_LAYERS) return { error: 'tooMany' };
    target = uniqueLayerId(doc, 'target');
    const parent = model?.parent;
    doc.layers.push({ id: target, name: set.create, type: 'null', ...(parent !== undefined && { parent }), props: { x: home[0], y: home[1], z: home[2] } } as Layer);
    added.push(target);
  }
  if (target !== undefined && (target === layer.parent || !doc.layers.some((l) => l.id === target))) return { error: 'target' };
  const fresh = !layer.ik;
  if (fresh || target !== layer.ik?.target) {
    drop(layer, ['goalX', 'goalY', 'goalZ']);
    if (target === undefined) setGoal(layer, ['goalX', 'goalY', 'goalZ'], home);
  }
  const { target: _old, ...rest } = layer.ik ?? {};
  layer.ik = { ...rest, ...(target !== undefined && { target }) };
  return { doc, added };
}
