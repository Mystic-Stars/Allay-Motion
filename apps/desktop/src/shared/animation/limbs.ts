// 手脚的目标（docs/animation-editor.md 6.23）：开关、换目标、踩住、整段走路踩实。这里只写属性轨和 ik 字段，怎么弯由引擎每一刻自己解。
// 编辑器不知道引擎里的模型，所以手脚现在在哪里按人形的标准尺寸算（细手臂、幼年按比例），差一两个像素。全部是纯函数，界面和外部客户端共用。
import { insertKey } from './clips';
import { KEY_EPSILON, propValue, round, sampleTrack, type EaseEval, type ResolvedTrack } from './edit';
import { boundContactTrack, rememberContactTracks, type ContactRange } from './contact-tracks';
import { footStrength, footTiming, type Foot } from './foot-timing';
import { uniqueLayerId } from './layers';
import { facingYaw } from './facing';
import { STEP, type Ground, type GroundHit } from './ground';
import { gaitShare, playerGait, poseValue } from './overlays';
import { pathAt, pathShift, pathTable } from './path';
import { docDuration, resolveDoc, type ResolvedLayer } from './resolve';
import type { Creature } from './creatures';
import { GAZE_PROPS, hasGaze, IK_PARTS, LIMBS, ROLES, roleSize, type Limb } from './roles';
import { BONE_IK_PROPS, CONTACT_PROPS, isKeyed, MAX_KEYS, MAX_LAYERS, type AnimationDoc, type AnimProp, type ClipKey, type Layer, type Track } from './schema';
import { smoothEases } from './smooth';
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
  const v = (p: AnimProp) => poseValue(l, p, t, solve);
  const stride = moving(l) ? Math.min(1, Math.max(0, v('stride'))) * (l.action === 'run' ? 0.9 : 0.55) : 0;
  const swing = (Math.cos(t * phaseRate(l)) * stride) / RAD;
  const gait = gaitShare(l, joint, t, solve) * (joint === 'rightArm' ? -swing : joint === 'leftArm' ? swing : joint === 'rightLeg' ? swing * 1.4 : -swing * 1.4);
  const arm = joint === 'rightArm' || joint === 'leftArm';
  const bend = Math.min(150, Math.max(0, v(rig.bend))) * RAD * (arm ? -1 : 1);
  const long = rig.tip[1] - rig.hinge;
  const m = mul(mul(turn(2, v(`${joint}Z`)), turn(1, v(`${joint}Y`))), turn(0, v(`${joint}X`) + gait));
  const end = apply(m, [rig.tip[0], rig.hinge + long * Math.cos(bend), long * Math.sin(bend)]);
  return placer(l, t, solve)(blocks(l, [rig.pivot[0] + end[0], rig.pivot[1] + end[1], rig.pivot[2] + end[2]]));
}

/** 质量检查用的玩家握点（父级坐标）。沿用玩家模型的持物抬臂、待机摆动和握点微调，不推测不同资源包里的刀尖位置。 */
export function gripAt(l: Extract<Role, { type: 'player' }>, hand: 'mainHand' | 'offHand', t: number, solve: EaseEval): Vec {
  const right = hand === 'mainHand';
  const joint = right ? 'rightArm' : 'leftArm';
  const rig = RIG[right ? 'rightHand' : 'leftHand'];
  const v = (p: AnimProp) => poseValue(l, p, t, solve);
  const idle = l.action === 'still' ? 0 : (right ? 1 : -1) / RAD;
  const age = t * l.speed * 20;
  const x = v(`${joint}X`) + playerGait(l, joint, t, solve) * gaitShare(l, joint, t, solve) - 18 + idle * Math.sin(age * 0.067) * 0.05;
  const z = v(`${joint}Z`) + idle * (Math.cos(age * 0.09) + 1) * 0.05;
  const arm = mul(mul(turn(2, z), turn(1, v(`${joint}Y`))), turn(0, x));
  const lower = apply(turn(0, -Math.min(150, Math.max(0, v(rig.bend)))), [
    rig.tip[0] + v(`${hand}X`), rig.tip[1] - rig.hinge - v(`${hand}Y`), -2 - v(`${hand}Z`),
  ]);
  const end = apply(arm, [lower[0], lower[1] + rig.hinge, lower[2]]);
  const slim = l.skin.model === 'slim' ? (right ? 0.5 : -0.5) : 0;
  return placer(l, t, solve)(blocks(l, [rig.pivot[0] + end[0] + slim, rig.pivot[1] + end[1], rig.pivot[2] + end[2]]));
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
    if (layer.contacts) {
      for (const p of CONTACT_PROPS) if (p.startsWith(limb)) delete layer.contacts.tracks[p];
      if (!layer.ik?.rightFoot && !layer.ik?.leftFoot) layer.contacts.spans = layer.contacts.spans.filter((s) => s.kind !== 'feet');
    }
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

/** 一步：身体正好在脚上方的时刻，前后各着地多久，落在哪里，迈到下一步要越过多高（没有时 −Infinity），往下迈时走到几成脚跟才离开自己这一级的边 */
interface FootStep { t: number; before: number; after: number; at: Vec; peak: number; edge: number; moving: boolean }
export interface Footfall { t: number; foot: Foot; block: string | null }
export type FootSolveResult = { doc: AnimationDoc; range: ContactRange; steps: Footfall[] } | { error: LimbError };
/** 脚底前后各多长（像素） */
const SOLE = 2;

/**
 * 高低不平的路：把每一步的落脚点换到下面的面上，返回身体 y 的关键帧——身体经过哪只脚就和那只脚一样高，中间平滑过渡。
 * 从起点的高度起一步一步找，每一步最多上下一格，再远的当成走到了边上，沿用上一步的高度。全程一样高时返回 null
 */
function climb(l: Role, walk: readonly FootStep[][], from: number, ground: Ground, solve: EaseEval): ClipKey[] | null {
  const [, rise, unit] = unitsOf(l, from, solve).map((n) => Math.max(1e-6, Math.abs(n))) as unknown as Vec;
  const start = placer(l, from, solve)([0, 0, 0]);
  const most = STEP * rise;
  const reach = (p: Vec, t: number, level: number) => {
    const y = ground([p[0], level, p[2]], t, most);
    return y === null || y < level - most ? null : y;
  };
  let level = reach(start, from, start[1]) ?? start[1];
  const base = level;
  const y = sampleTrack(l.props.y, 0, from, solve);
  const all = walk.flat().sort((a, b) => a.t - b.t);
  const keys: ClipKey[] = [];
  const toe = SOLE * pixel(l) * unit;
  for (const s of all) {
    const front = placer(l, s.t, solve);
    const [o, f] = [front([0, 0, 0]), front([0, 0, 1])];
    const long = Math.hypot(f[0] - o[0], f[2] - o[2]) || 1;
    const [dx, dz] = [(f[0] - o[0]) / long, (f[2] - o[2]) / long];
    const spot = (shift: number): Vec => [s.at[0] + dx * shift, s.at[1], s.at[2] + dz * shift];
    // 正好踩在台阶的边上时往前或往后挪一点，让整只脚落在同一级上
    let put: { at: Vec; y: number } | null = null;
    let edge: { at: Vec; y: number } | null = null;
    for (const shift of [0, 0.06, -0.06, 0.12, -0.12, 0.18, -0.18]) {
      const at = spot(shift * unit);
      const under = [0, toe, -toe].map((d) => reach([at[0] + dx * d, at[1], at[2] + dz * d], s.t, level));
      const mid = under[0];
      if (mid === null || mid === undefined) continue;
      const tops = under.filter((v): v is number => v !== null);
      // 差得少的是坡，照脚心的高度
      const step = Math.max(...tops) - Math.min(...tops) > 0.2 * rise;
      edge ??= { at, y: step ? Math.max(...tops) : mid };
      if (!step && tops.length === 3) { put = { at, y: mid }; break; }
    }
    const found = put ?? edge;
    if (found) level = found.y;
    if (keys.length && round(keys.at(-1)!.t) === round(s.t)) keys.pop();
    keys.push({ t: s.t, v: y + level - s.at[1] });
    s.at = [found?.at[0] ?? s.at[0], level, found?.at[2] ?? s.at[2]];
  }
  if (all.every((s) => Math.abs(s.at[1] - base) < 0.02 * rise)) {
    let single = false;
    ground(start, from, most, (hit) => { single = hit.single; });
    if (!single || Math.abs(base - start[1]) < 0.02 * rise) return null;
  }
  // 抬脚时要越过的东西
  for (const steps of walk) for (const [i, s] of steps.entries()) {
    const next = steps[i + 1];
    if (!next) continue;
    const high = Math.max(s.at[1], next.at[1]);
    const far = Math.hypot(next.at[0] - s.at[0], next.at[2] - s.at[2]) || 1;
    for (let k = 1; k < 16; k++) {
      const top = (back: number) => {
        const part = k / 16 - back / far;
        return ground([s.at[0] + (next.at[0] - s.at[0]) * part, high, s.at[2] + (next.at[2] - s.at[2]) * part], (s.t + next.t) / 2, most);
      };
      s.peak = Math.max(s.peak, top(0) ?? -Infinity);
      if ((top(toe) ?? -Infinity) > s.at[1] - 0.1 * rise) s.edge = k / 16;
    }
  }
  const eases = smoothEases(keys, undefined, () => true, 'keep', solve);
  return keys.map((k, i) => ({ ...k, ...(eases[i] && eases[i] !== 'linear' && { ease: eases[i] }) }));
}

/** 上下台阶时身体升降得快，腿够不着就早点离地、晚点落地 */
function shorten(l: Role, limb: 'rightFoot' | 'leftFoot', steps: readonly FootStep[], solve: EaseEval): void {
  const long = 12 * pixel(l);
  const fits = (s: FootStep, t: number) => {
    const [, rise, unit] = unitsOf(l, t, solve).map((n) => Math.max(1e-6, Math.abs(n))) as unknown as Vec;
    const hip = placer(l, t, solve)(blocks(l, RIG[limb].pivot));
    const away = Math.hypot(hip[0] - s.at[0], hip[2] - s.at[2]) / unit;
    const high = (hip[1] - s.at[1]) / rise;
    // 身体最多往下沉两成格；脚也别抬到贴着胯
    return away < long && high - Math.sqrt(long * long - away * away) < 0.2 && high > 0.15;
  };
  for (const s of steps) for (const [side, sign] of [['before', -1], ['after', 1]] as const) {
    let most = 0.25;
    while (most < 1 && fits(s, s.t + sign * s[side] * (most + 0.05))) most += 0.05;
    s[side] *= Math.min(1, most);
  }
}

/**
 * 走路、跑步时脚踩实：按步态算出每只脚哪一段着地，着地时目标固定在地上，抬脚时划一道弧到下一步。
 * 脚跟着角色的位移走，所以位移的快慢、转弯都对得上；踩不到的太远处由身体下沉和提前离地补。
 * 给了 ground 且一路有高有低时，每只脚踩在自己那一步下面的面上，身体的 y 跟着换成平滑上下的关键帧
 */
export function plantFeet(source: AnimationDoc, id: string, range: { from?: number | undefined; to?: number | undefined }, solve: EaseEval, ground: Ground | null = null): LimbResult {
  const result = solveFootfalls(source, id, range, solve, ground);
  return 'error' in result ? result : { doc: result.doc, added: [] };
}

/** 踩实、脚步声和时间标记共用落脚时刻。只做声音或标记时不写 IK。 */
export function solveFootfalls(source: AnimationDoc, id: string, range: { from?: number | undefined; to?: number | undefined }, solve: EaseEval, ground: Ground | null = null, write = true, keep = true): FootSolveResult {
  const got = open(source, id);
  if ('error' in got) return got;
  const { doc, layer } = got;
  const before = source.layers.find((l) => l.id === id) as EditableRole;
  const baseY = layer.contacts?.baseY;
  const resolved = baseY === undefined ? got.resolved : { ...got.resolved, props: { ...got.resolved.props, y: baseY } };
  let l = resolved;
  const feet = ['rightFoot', 'leftFoot'] as const;
  if (write && feet.some((limb) => props(limb).some((p) => layer.links?.[p] || boundContactTrack(layer.props[p])))) return { error: 'linked' };
  const { start, end } = span(source, l);
  const [from, to] = [Math.max(start, range.from ?? start), Math.min(end, range.to ?? end)];
  if (!(to - from > 0.05)) return { error: 'still' };
  if (write && (keep || from > start || to < end) && feet.some((limb) => layer.ik?.[limb]?.target)) return { error: 'target' };
  const timing = moving(l) && l.speed > 0 ? null : footTiming(l, { from, to }, solve);
  if (!timing && (!moving(l) || !(l.speed > 0))) return { error: 'gait' };
  if (timing && timing.steps.length > MAX_KEYS + 4) return { error: 'tooMany' };
  const rate = phaseRate(l);
  const half = Math.PI / rate / 2; // 着地最多占半个周期，前后各四分之一
  if (!timing && !Number.isFinite(4 * half)) return { error: 'gait' };
  if (!timing && (to - from) / (2 * half) > MAX_KEYS + 4) return { error: 'tooMany' };
  // 步幅按前后方向的一格算，抬脚按上下方向的
  const [, rise, unit] = unitsOf(l, from, solve).map((n) => Math.max(1e-6, Math.abs(n))) as unknown as Vec;
  const under = (limb: Limb, t: number) => placer(l, t, solve)(blocks(l, [RIG[limb].pivot[0], 24, 0]));
  let moved = 0;
  const stepsOf = (limb: (typeof feet)[number], padding = 0): FootStep[] => {
    const steps: FootStep[] = [];
    if (timing) {
      for (const stance of timing.steps) {
        if (stance.foot !== limb) continue;
        const t = (stance.from + stance.to) / 2;
        const last = steps.at(-1);
        if (last && stance.from <= last.t + KEY_EPSILON) continue;
        if (last) last.after = Math.min(last.after, stance.from - last.t);
        const [x, , z] = limbAt(l, limb, t, solve);
        // 以角色直立时的脚底为平地。动作本身的上下起伏已叠加到胯部，不能再加一次。
        const y = sampleTrack(l.props.y, 0, t, solve) + under(limb, t)[1] - propValue(l, 'y', t, solve);
        steps.push({ t, before: t - stance.from, after: stance.to - t, at: [x, y, z], peak: -Infinity, edge: 0, moving: true });
      }
      moved = 1;
      return steps;
    }
    // 右脚的转角是 cos(相位)：往后摆的一半是相位 π 到 2π。倒着走时反过来
    const first = Math.floor((from * rate) / Math.PI / 2) - 1;
    for (let n = first; n <= first + MAX_KEYS + 6; n++) {
      const mid = (right: boolean) => ((n + (right ? 0.75 : 0.25)) * 2 * Math.PI) / rate;
      const a = mid(limb === 'rightFoot');
      const [p, q] = [under(limb, a - 0.02), under(limb, a + 0.02)];
      const front = placer(l, a, solve);
      const [o, f] = [front([0, 0, 0]), front([0, 0, 1])];
      const back = (q[0] - p[0]) * (f[0] - o[0]) + (q[1] - p[1]) * (f[1] - o[1]) + (q[2] - p[2]) * (f[2] - o[2]) < -1e-9;
      const t = back ? a + Math.PI / rate : a;
      if (t - half > to + padding) break;
      if (t + half < from - padding) continue;
      const speed = Math.hypot(...([0, 1, 2] as const).map((i) => q[i]! - p[i]!)) / 0.04 / unit;
      if (!padding) moved = Math.max(moved, speed);
      // 离胯最多半格：再远腿就够不着了，提前离地
      const last = steps.at(-1);
      if (last && t - last.t < half) continue;
      const h = Math.min(half, 0.45 / Math.max(speed, 1e-6));
      steps.push({ t, before: h, after: h, at: under(limb, t), peak: -Infinity, edge: 0, moving: speed >= 0.05 });
    }
    // 很短的工作区可能只覆盖这只脚的腾空段。用相邻两个落点插值，不能让整次重算失败。
    return !steps.length && !padding ? stepsOf(limb, 2 * half) : steps;
  };
  // 有高有低时先当成在平地上走，算出每一步在哪里落脚，再逐步往上、往下找面。走平地时和没有地面一样算
  const flat: Role = { ...resolved, props: { ...resolved.props, y: sampleTrack(resolved.props.y, 0, from, solve) } };
  if (ground) l = flat;
  let walk = feet.map((foot) => stepsOf(foot));
  const body = ground && walk.every((s) => s.length > 0) ? climb(flat, walk, from, ground, solve) : null;
  if (body) {
    if (write && (layer.links?.y || boundContactTrack(layer.props.y))) return { error: 'linked' };
    l = { ...flat, props: { ...flat.props, y: { keys: body } } };
    walk.forEach((steps, i) => shorten(l, feet[i]!, steps, solve));
    const set = splice(resolved.props.y, insertKey(insertKey(body, from, solve), to, solve).filter((k) => k.t >= from - KEY_EPSILON && k.t <= to + KEY_EPSILON).map((k) => ({ ...k, t: Math.max(0, k.t), v: round(k.v, 2) })), from, to, solve);
    if (write && !set) return { error: 'tooMany' };
    if (write && set) layer.props.y = set;
  } else if (ground) {
    l = resolved;
    moved = 0;
    walk = feet.map((foot) => stepsOf(foot));
  }
  if (moved < 0.05) return { error: 'still' };
  if (write && !body && baseY !== undefined) {
    if (layer.links?.y || boundContactTrack(layer.props.y)) return { error: 'linked' };
    layer.props.y = structuredClone(baseY);
  }
  if (write) {
    const error = writeFootGoals(layer, l, walk, timing?.windows, { from, to }, start, end, rise, unit, !body, solve);
    if (error) return { error };
    layer.ik = { ...layer.ik, rightFoot: {}, leftFoot: {}, settle: keep ? layer.ik?.settle ?? true : true };
    if (!rememberContactTracks(doc, before, layer, { from, to }, keep)) return { error: 'tooMany' };
  }
  const steps: Footfall[] = [];
  // 手调过目标时，从最终落脚点读取材质。已有目标指向别的图层或脚部权重很低时，仍用步态估计。
  const final = write ? resolveDoc({ ...doc, layers: [layer] }).layers[0] as Role : got.resolved;
  for (const [side, foot] of feet.entries()) for (const step of walk[side]!) {
    const t = round(step.t - step.before);
    if (t < from || t >= to || !step.moving || propValue(l, 'fall', t, solve) >= 0.2) continue;
    if (!timing && propValue(l, 'stride', t, solve) <= 0) continue;
    const aim = final.ik?.[foot];
    const point = aim && !aim.target && propValue(final, `${foot}Ik`, t, solve) > 0.5 && goals(foot).every((p) => final.props[p] !== undefined)
      ? goals(foot).map((p) => propValue(final, p, t, solve)) as unknown as Vec : step.at;
    let block: string | null = null;
    const report = (hit: GroundHit) => { if (Math.abs(hit.y - point[1]) <= STEP * rise) block = hit.block; };
    ground?.(point, t, 0.1 * rise, report);
    steps.push({ t, foot, block });
  }
  return { doc, range: { from, to }, steps: steps.sort((a, b) => a.t - b.t) };
}

/** 把每只脚的支撑段和腾空弧写成普通目标键。 */
function writeFootGoals(layer: EditableRole, l: Role, walk: FootStep[][], windows: ContactRange[] | undefined,
  { from, to }: ContactRange, start: number, end: number, rise: number, unit: number, flat: boolean, solve: EaseEval): LimbError | null {
  const feet = ['rightFoot', 'leftFoot'] as const;
  for (const [side, limb] of feet.entries()) {
    const steps = walk[side]!;
    if (steps.length === 0) return 'still';
    const lift = (i: number) => {
      const [a, b] = [steps[i]!, steps[i + 1]!];
      return Math.min(0.16, Math.hypot(b.at[0] - a.at[0], b.at[2] - a.at[2]) / unit * 0.25) * rise;
    };
    for (const [axis, p] of goals(limb).entries()) {
      let keys: ClipKey[] = [];
      for (const [i, s] of steps.entries()) {
        const v = s.at[axis]!;
        const next = steps[i + 1];
        const off = s.t + s.after;
        keys.push({ t: s.t - s.before, v });
        if (axis !== 1 || !next) keys.push({ t: off, v, ease: 'quadInOut' });
        else {
          const land = next.t - next.before;
          const top = Math.max(v, next.at[1], s.peak);
          if (v - next.at[1] > 0.1 * rise && top - v < 0.1 * rise) {
            // 往下迈：贴着自己这一级过了边再放下去。水平方向是 quadInOut，倒过来求走到边上的时刻
            const part = Math.min(0.75, Math.max(0.2, s.edge < 0.5 ? Math.sqrt(s.edge / 2) : 1 - Math.sqrt((1 - s.edge) / 2)));
            keys.push({ t: off, v, ease: 'quadOut' }, { t: off + (land - off) * part, v: top + lift(i) * 0.3, ease: 'quadInOut' });
          } else keys.push({ t: off, v, ease: 'quadOut' }, { t: (off + land) / 2, v: top + lift(i), ease: 'quadIn' });
        }
      }
      // 半个周期着地、半个周期离地时首尾相接，去掉重合的键
      keys = keys.filter((k, i) => i === 0 || k.t - keys[i - 1]!.t > KEY_EPSILON);
      const edge = sampleTrack({ keys }, 0, from, solve);
      keys = insertKey(insertKey(keys, from, solve), to, solve).filter((k) => k.t >= from - KEY_EPSILON && k.t <= to + KEY_EPSILON);
      if (!keys.length) keys = [{ t: from, v: edge }];
      const set = splice(layer.ik?.[limb] && !layer.ik[limb].target ? l.props[p] : undefined, keys.map((k) => ({ ...k, t: Math.max(0, k.t), v: round(k.v, 2) })), from, to, solve);
      if (!set) return 'tooMany';
      layer.props[p] = set;
    }
    const existing = layer.ik?.[limb] && !layer.ik[limb].target ? (l.props[`${limb}Ik`] ?? 1) : undefined;
    const stances = windows && flat ? steps.map((s) => ({ from: s.t - s.before, to: s.t + s.after })) : undefined;
    const window = windows && footStrength(windows, { from, to }, start, end, stances);
    if (windows && !window) return 'tooMany';
    // 已经全程踩实的角色只重算中间几步时，不能让区间后面的脚部权重掉到零。
    const k = window ? splice(existing, window, from, to, solve) : existing === 1 ? 1
      : strength(existing, existing === undefined ? 0 : round(propValue(l, `${limb}Ik`, Math.max(0, from - EASE_IN), solve)), from, to, start, end, solve);
    if (!k) return 'tooMany';
    layer.props[`${limb}Ik`] = k;
  }
  return null;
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
