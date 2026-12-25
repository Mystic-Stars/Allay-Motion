// 动作片段（docs/animation-editor.md 6.22）：把角色身上的一段关键帧存下来，再烘成关键帧放到别的角色、别的时刻。
// 片段只在放的那一下起作用，画面仍由图层自己的轨道决定，所以放完以后每个键都能照常改。全部是纯函数，界面和外部客户端共用。
import { z } from 'zod';
import type { Built } from './clip-build';
import { BUILTIN_CLIPS, builtinClipsFor, isBuiltinClip } from './clip-library';
import { easeToBezier, KEY_EPSILON, loopPoint, round, sampleTrack, type EaseEval, type ResolvedTrack } from './edit';
import { facingYaw } from './facing';
import { uniqueLayerId } from './layers';
import { resolveDoc, type ResolvedLayer } from './resolve';
import { isFace, isGaze, isGrip, isHit, isHumanoid, isIk, isOverlay, isRoleProp, jointsOf, POSE_PROPS, ROLE_DEFAULTS, ROLES, roleSize } from './roles';
import { BONE_PROPS, CLIP_ROOT_PROPS, isKeyed, isParamRef, MAX_ANIMATION_DURATION, MAX_CLIPS, MAX_KEYS, PROP_DEFAULTS, type AnimationDoc, type AnimEasing, type AnimProp, type Clip, type ClipKey, type ClipTracks, type Keyframe, type KeyedTrack, type Layer, type Track } from './schema';

export interface PlaceOptions {
  /** 从图层所在时间轴的哪一刻开始 */
  at: number;
  speed?: number | undefined;
  repeat?: number | undefined;
  /** 左右对调 */
  mirror?: boolean | undefined;
  /** 用多少秒从原来的姿势过渡进来 */
  fadeIn?: number | undefined;
  /** 做完以后在最后的姿势上停多少秒 */
  hold?: number | undefined;
  /** 之后用多少秒回到原来的姿势；0 是停在最后的姿势 */
  fadeOut?: number | undefined;
  /** 首尾相接的自带动作（走、跑、攀爬、游泳）留在原地做，不往前走 */
  inPlace?: boolean | undefined;
  /** 目标是模型时，它有哪些骨骼：缺的骨骼图层按名字补上 */
  bones?: readonly string[] | undefined;
}

/** 界面命令和外部客户端共用的取值范围 */
export const PlaceOptionsShape = {
  speed: z.number().min(0.1).max(10).optional(),
  repeat: z.int().min(1).max(100).optional(),
  mirror: z.boolean().optional(),
  fadeIn: z.number().min(0).max(10).optional(),
  hold: z.number().min(0).max(MAX_ANIMATION_DURATION).optional(),
  fadeOut: z.number().min(0).max(10).optional(),
  inPlace: z.boolean().optional(),
};

export type ClipError = 'layer' | 'locked' | 'clip' | 'target' | 'linked' | 'tooMany' | 'empty';
export type PlaceResult = { doc: AnimationDoc; added: string[]; end: number } | { error: ClipError };
type RoleLayer = Extract<ResolvedLayer, { type: 'player' | 'entity' }>;

const BABY_HEIGHT = 1;
export const isRole = (l: { type: string }): l is RoleLayer => l.type === 'player' || l.type === 'entity';
export const canUseClips = (l: { type: string }) => isRole(l) || l.type === 'model';
const isRoot = (p: string) => CLIP_ROOT_PROPS.some((r) => r === p);

// ---- 关键帧的切分 ----

const [THIRD, OVER] = [1 / 3, 1.70158 / 3];
/** 这几种本身就是三次曲线，有准确的写法；其余的用通行的近似，差几个百分点以内 */
const EXACT: Partial<Record<string, [number, number, number, number]>> = {
  quadIn: [THIRD, 0, 2 * THIRD, THIRD],
  quadOut: [THIRD, 2 * THIRD, 2 * THIRD, 1],
  cubicIn: [THIRD, 0, 2 * THIRD, 0],
  cubicOut: [THIRD, 1, 2 * THIRD, 1],
  backIn: [THIRD, 0, 2 * THIRD, -OVER],
  backOut: [THIRD, 1 + OVER, 2 * THIRD, 1],
};
const toBezier = (ease: AnimEasing | undefined) => (typeof ease === 'string' && EXACT[ease]) || easeToBezier(ease);

/** 一段缓动从 x 处切成两半，拼起来还是原来的样子；切不开的（弹性、弹跳）返回 null */
function splitEase(ease: AnimEasing | undefined, x: number, solve: EaseEval): [AnimEasing | undefined, AnimEasing | undefined] | null {
  if (ease === undefined || ease === 'linear' || ease === 'hold') return [ease, ease];
  const b = toBezier(ease);
  if (!b) return null;
  const [x1, y1, x2, y2] = b;
  // 纵坐标设成线性，就能用同一个求值器反查曲线参数
  const u = solve([x1, 1 / 3, x2, 2 / 3])(x);
  const mix = (p: number, q: number) => p + (q - p) * u;
  const cut = (p1: number, p2: number) => {
    const [a, m, c] = [mix(0, p1), mix(p1, p2), mix(p2, 1)];
    const [l, r] = [mix(a, m), mix(m, c)];
    return { a, l, s: mix(l, r), r, c };
  };
  const [h, v] = [cut(x1, x2), cut(y1, y2)];
  const out = [h.a / h.s, v.a / v.s, h.l / h.s, v.l / v.s, (h.r - h.s) / (1 - h.s), (v.r - v.s) / (1 - v.s), (h.c - h.s) / (1 - h.s), (v.c - v.s) / (1 - v.s)].map((n) => round(n));
  if (!out.every(Number.isFinite)) return null;
  return [out.slice(0, 4) as [number, number, number, number], out.slice(4) as [number, number, number, number]];
}

export const key = (t: number, v: number, ease?: AnimEasing): ClipKey => (ease === undefined || ease === 'linear' ? { t, v } : { t, v, ease });
const valueAt = (keys: readonly ClipKey[], t: number, solve: EaseEval) => sampleTrack({ keys }, 0, t, solve);

/** 在 t 处加一个键，曲线的样子不变；首尾之外、已经有键的地方不加 */
export function insertKey(keys: readonly ClipKey[], t: number, solve: EaseEval): ClipKey[] {
  const i = keys.findLastIndex((k) => k.t <= t);
  const a = keys[i];
  const b = keys[i + 1];
  if (!a || !b || t - a.t < KEY_EPSILON || b.t - t < KEY_EPSILON) return [...keys];
  const x = (t - a.t) / (b.t - a.t);
  const eases = a.v === b.v ? ([undefined, undefined] as const) : splitEase(a.ease, x, solve);
  if (eases) return [...keys.slice(0, i), key(a.t, a.v, eases[0]), key(t, valueAt(keys, t, solve), eases[1]), ...keys.slice(i + 1)];
  // 弹性、弹跳：换成一串直线，t 是其中一个点
  const n = Math.max(4, Math.min(24, Math.ceil((b.t - a.t) * 30)));
  const times = [...Array.from({ length: n - 1 }, (_, j) => a.t + ((b.t - a.t) * (j + 1)) / n).filter((s) => Math.abs(s - t) >= KEY_EPSILON), t].sort((p, q) => p - q);
  return [...keys.slice(0, i), key(a.t, a.v), ...times.map((s) => key(s, valueAt(keys, s, solve))), ...keys.slice(i + 1)];
}

/** 截出 [from, to]，两头都有键，时刻从 0 起 */
function slice(keys: readonly ClipKey[], from: number, to: number, solve: EaseEval): ClipKey[] {
  const all = insertKey(insertKey(keys, from, solve), to, solve);
  const inner = all.filter((k) => k.t > from + KEY_EPSILON && k.t < to - KEY_EPSILON);
  const start = all.findLast((k) => k.t <= from + KEY_EPSILON);
  // 整段在一侧之外、或前后值相同：一个键就够
  const out = [key(0, valueAt(keys, from, solve), start?.ease), ...inner.map((k) => ({ ...k, t: round(k.t - from) })), key(round(to - from), valueAt(keys, to, solve))];
  return out.every((k) => k.v === out[0]!.v) ? [key(0, out[0]!.v)] : out;
}

/** 一段关键帧倒过来走 */
function reversed(source: readonly ClipKey[], solve: EaseEval): ClipKey[] {
  // 弹性、弹跳没有倒过来的写法，先换成一串直线
  let keys = [...source];
  for (const [i, k] of source.entries()) {
    const b = source[i + 1];
    if (b && k.ease !== 'hold' && !easeToBezier(k.ease)) keys = insertKey(keys, (k.t + b.t) / 2, solve);
  }
  const [t0, t1] = [keys[0]!.t, keys.at(-1)!.t];
  return keys.flatMap((k, i) => {
    const t = t0 + t1 - k.t;
    const prev = keys[i - 1];
    // 保持的一段倒过来：一离开这个键就是前一个键的值
    if (prev?.ease === 'hold' && prev.v !== k.v) return [key(t + KEY_EPSILON * 1.2, prev.v), key(t, k.v)];
    const e = prev?.ease === undefined || prev.ease === 'hold' ? null : toBezier(prev.ease);
    return [key(t, k.v, e ? [round(1 - e[2]), round(1 - e[3]), round(1 - e[0]), round(1 - e[1])] : undefined)];
  }).reverse();
}

/** 接上下一轮：接缝两边的值不同时，跳变落在一帧以内 */
function append(out: ClipKey[], next: readonly ClipKey[]): void {
  const last = out.at(-1);
  const [first, ...rest] = next;
  if (!first) return;
  if (last && first.t - last.t < KEY_EPSILON) {
    if (Math.abs(last.v - first.v) < 1e-9) out[out.length - 1] = key(last.t, last.v, first.ease);
    else if (!rest[0] || rest[0].t - last.t > KEY_EPSILON * 2.5) out.push({ ...first, t: last.t + KEY_EPSILON * 1.2 });
  } else out.push(first);
  out.push(...rest);
}

/** 循环的轨道摊成普通的键，直到 end：往里放片段以后，一轮不再是原来那一轮 */
export function unrollTrack(track: { keys: readonly ClipKey[]; loop?: KeyedTrack['loop'] }, end: number, solve: EaseEval): ClipKey[] | null {
  const keys = track.keys;
  const first = keys[0]!.t;
  const span = keys.at(-1)!.t - first;
  if (!track.loop || !(span > 0)) return [...keys];
  const rise = keys.at(-1)!.v - keys[0]!.v;
  const out: ClipKey[] = [];
  const from = track.loop.before ? Math.floor(-first / span) : 0;
  const to = track.loop.after ? Math.max(0, Math.ceil((end - first) / span) - 1) : 0;
  if ((to - from + 1) * keys.length > MAX_KEYS * 2) return null;
  for (let n = from; n <= to; n++) {
    const mode = n === 0 ? undefined : loopPoint(track, first + (n + 0.5) * span)?.mode;
    const back = mode === 'pingpong' && n % 2 !== 0;
    const turn = back ? reversed(keys, solve) : keys;
    append(out, turn.map((k) => ({ ...k, t: k.t + n * span, v: k.v + (mode === 'accumulate' ? n * rise : 0) })));
  }
  return insertKey(out, 0, solve).filter((k) => k.t >= 0);
}

// ---- 片段本身的变换 ----

const SWAP: Record<string, string> = { right: 'left', left: 'right', Right: 'Left', Left: 'Right', RIGHT: 'LEFT', LEFT: 'RIGHT' };
/** 左右对调的名字：rightArmX ↔ leftArmX、mainHandX ↔ offHandX、骨骼名里的 left / right */
const mirrorName = (name: string) => (/^(mainHand|offHand)/.test(name)
  ? name.replace(/^(mainHand|offHand)/, (m) => (m === 'mainHand' ? 'offHand' : 'mainHand'))
  : name.replace(/right|left/gi, (m) => SWAP[m] ?? m));
/** 沿左右方向的位移、绕前后和上下方向的转角要变号 */
const mirrorSign = (prop: string) => (isRoleProp(prop) && !isGrip(prop) ? (/(Y|Z)$/.test(prop) ? -1 : 1) : /^(x|rotY|rotZ|(mainHand|offHand)(X|RotY|RotZ))$/.test(prop) ? -1 : 1);

export function mirrorTracks<T extends Partial<Record<string, readonly ClipKey[]>>>(tracks: T): T {
  return Object.fromEntries(Object.entries(tracks).map(([p, keys]) => [mirrorName(p), keys!.map((k) => ({ ...k, v: k.v * mirrorSign(p) }))])) as unknown as T;
}

/** 改速度、重复。重复时整个角色的位移接着上一轮走，关节每轮从头来 */
export function stretchKeys(keys: readonly ClipKey[], length: number, speed: number, repeat: number, carry: boolean): ClipKey[] {
  const rise = carry ? keys.at(-1)!.v - keys[0]!.v : 0;
  const out: ClipKey[] = [];
  if (keys.length === 1) return [{ ...keys[0]!, t: 0 }];
  for (let n = 0; n < repeat; n++) append(out, keys.map((k) => ({ ...k, t: (k.t + n * length) / speed, v: k.v + n * rise })));
  return out;
}

// ---- 放到轨道上 ----

interface Window {
  at: number;
  end: number;
  fadeIn: number;
  fadeOut: number;
}

const smooth = (x: number) => x * x * (3 - 2 * x);

/** 关节：从原来的值过渡到片段的值；fadeOut 不为 0 时再回到原来的值 */
function crossfade(old: ClipKey[], clip: readonly ClipKey[], w: Window, solve: EaseEval): ClipKey[] {
  const was = (t: number) => valueAt(old, t, solve);
  const fade = Math.min(w.fadeIn, w.end - w.at);
  let mine = clip.length === 1 ? [clip[0]!, key(w.end - w.at, clip[0]!.v)] : [...clip];
  if (w.end - w.at - mine.at(-1)!.t > KEY_EPSILON) mine.push(key(w.end - w.at, mine.at(-1)!.v));
  mine = insertKey(mine, fade, solve);
  const out = insertKey(old, w.at, solve).filter((k) => k.t < w.at - KEY_EPSILON);
  const before = was(w.at);
  if (fade < KEY_EPSILON && out.length > 0 && Math.abs(before - mine[0]!.v) > 1e-9) out.push(key(w.at - KEY_EPSILON * 1.2, before));
  for (const k of mine) out.push({ ...k, t: w.at + k.t, v: k.t < fade - KEY_EPSILON ? was(w.at + k.t) + (k.v - was(w.at + k.t)) * smooth(k.t / fade) : k.v });
  const last = out.at(-1)!;
  if (w.fadeOut > KEY_EPSILON) {
    const back = w.end + w.fadeOut;
    const rest = insertKey(old, back, solve);
    last.ease = 'cubicInOut';
    out.push(key(back, was(back), rest.findLast((k) => k.t <= back + KEY_EPSILON)?.ease), ...rest.filter((k) => k.t > back + KEY_EPSILON));
  } else {
    delete last.ease;
    const rest = old.filter((k) => k.t > w.end + KEY_EPSILON);
    // 停在最后的姿势，临到下一个键才动过去
    if (rest[0] && rest[0].t - w.end > 0.3 && Math.abs(rest[0].v - last.v) > 1e-9) out.push(key(rest[0].t - 0.25, last.v, 'cubicInOut'));
    out.push(...rest);
  }
  return out;
}

/** 整个角色的位移和转向：加在原来的运动上，之后的键跟着挪；fadeOut 不为 0 时挪回来，走出去的那段（keep）不挪回来 */
function offsetBy(old: ClipKey[], clip: readonly ClipKey[], w: Window, solve: EaseEval, keep: boolean): ClipKey[] {
  const length = w.end - w.at;
  const shift = [...clip];
  if (length - shift.at(-1)!.t > KEY_EPSILON) shift.push(key(length, shift.at(-1)!.v));
  if (w.fadeOut > KEY_EPSILON) shift.splice(-1, 1, { ...shift.at(-1)!, ease: 'cubicInOut' }, key(length + w.fadeOut, keep ? shift.at(-1)!.v - shift[0]!.v : 0));
  // 开头就不在原来的姿势上（走路时一直前倾、躺着醒来）：在过渡里渐渐加上去，没有过渡就从这一刻起
  const ramp = Math.abs(shift[0]!.v) > 1e-9;
  const fade = Math.min(w.fadeIn, length);
  if (ramp && fade > KEY_EPSILON) shift.splice(0, shift.length, ...insertKey(shift, fade, solve).map((k) => (k.t < fade - KEY_EPSILON ? { ...k, v: k.v * smooth(k.t / fade) } : k)));
  const stop = w.at + shift.at(-1)!.t;
  const base = insertKey(insertKey(old, w.at, solve), stop, solve);
  const times = [...new Set([...shift.map((k) => round(w.at + k.t)), ...base.filter((k) => k.t > w.at && k.t < stop).map((k) => round(k.t))])].sort((a, b) => a - b);
  const mine = times.map((t) => {
    const own = shift.find((k) => Math.abs(w.at + k.t - t) < 1e-3);
    const was = base.findLast((k) => k.t <= t + 1e-3);
    return key(t, valueAt(old, t, solve) + (own ? own.v : valueAt(shift, t - w.at, solve)), t >= stop - 1e-3 ? was?.ease : own?.ease ?? was?.ease);
  });
  const rest = shift.at(-1)!.v;
  const before = base.filter((k) => k.t < w.at - KEY_EPSILON);
  if (ramp && fade <= KEY_EPSILON && before.length > 0) before.push(key(w.at - KEY_EPSILON * 1.2, valueAt(old, w.at, solve)));
  return [...before, ...mine, ...base.filter((k) => k.t > stop + KEY_EPSILON).map((k) => ({ ...k, v: k.v + rest }))];
}

/** 写回轨道：没动过的键保留原样（可能绑定着参数） */
export function finishKeys(keys: ClipKey[], raw: readonly (Keyframe & { shown: number })[]): Track | null {
  const out: Keyframe[] = [];
  for (const k of keys) {
    const t = round(k.t);
    if (t > MAX_ANIMATION_DURATION) break;
    const v = round(k.v);
    if (out.length > 0 && t - out.at(-1)!.t < 1e-4) out.pop();
    out.push({ ...key(t, v, k.ease), v: raw.find((r) => r.t === t && isParamRef(r.v) && r.shown === k.v)?.v ?? v });
  }
  if (out.length > MAX_KEYS) return null;
  return { keys: out };
}

function writeTrack(layer: Layer, shown: ResolvedLayer, prop: AnimProp, clip: readonly ClipKey[], w: Window, until: number, solve: EaseEval, additive: boolean, keep: boolean): ClipError | null {
  const resolved = shown.props[prop] as ResolvedTrack | undefined;
  const fallback = PROP_DEFAULTS[prop];
  const old = typeof resolved === 'object'
    ? unrollTrack({ keys: resolved.keys.map((k) => key(k.t, k.v, k.ease)), loop: resolved.loop }, Math.max(until, w.end + w.fadeOut), solve)
    : [key(0, resolved ?? fallback)];
  if (!old) return 'tooMany';
  const constant = typeof resolved !== 'object';
  if (constant && clip.every((k) => k.v === (additive ? 0 : old[0]!.v))) return null;
  const next = additive ? offsetBy(old, clip, w, solve, keep) : crossfade(old, clip, w, solve);
  // 常量没有键：开头那个占位的键和下一个一样时不留
  if (constant && w.at > KEY_EPSILON && next.length > 1 && next[0]!.v === next[1]!.v) next.shift();
  const raw = layer.props[prop];
  const bound = isKeyed(raw) && typeof resolved === 'object' ? raw.keys.map((k, i) => ({ ...k, shown: resolved.keys[i]!.v })) : [];
  const track = finishKeys(next, bound);
  if (!track) return 'tooMany';
  layer.props[prop] = track;
  return null;
}

/** 往角色正面的方向转：片段里的 z 是往前，x 是往角色的左边 */
function face(tracks: ClipTracks, yaw: number, solve: EaseEval): ClipTracks {
  const { x, z, ...rest } = tracks;
  if ((!x && !z) || Math.abs(yaw % 360) < 1e-6) return tracks;
  const [sin, cos] = [Math.sin((yaw * Math.PI) / 180), Math.cos((yaw * Math.PI) / 180)];
  const times = [...new Set([...(x ?? []), ...(z ?? [])].map((k) => k.t))].sort((a, b) => a - b);
  const at = (keys: readonly ClipKey[] | undefined, t: number) => (keys ? valueAt(keys, t, solve) : 0);
  const mix = (f: (a: number, b: number) => number) => times.map((t) => key(t, round(f(at(x, t), at(z, t)), 6), (z ?? x)!.find((k) => k.t === t)?.ease ?? x?.find((k) => k.t === t)?.ease));
  return { ...rest, x: mix((a, b) => a * cos + b * sin), z: mix((a, b) => b * cos - a * sin) };
}

// 角色片段放到模型上：骨骼按名字对应，忽略大小写和分隔符
const plain = (name: string) => name.toLowerCase().replace(/[^a-z0-9]/g, '');
const JOINT_BONES: Record<string, readonly string[]> = {
  head: ['head'], body: ['body', 'torso', 'chest'],
  rightArm: ['rightarm', 'armright', 'rarm'], leftArm: ['leftarm', 'armleft', 'larm'], rightLeg: ['rightleg', 'legright', 'rleg'], leftLeg: ['leftleg', 'legleft', 'lleg'],
  rightElbow: ['rightforearm', 'rightelbow', 'rightlowerarm'], leftElbow: ['leftforearm', 'leftelbow', 'leftlowerarm'], rightKnee: ['rightshin', 'rightknee', 'rightlowerleg'], leftKnee: ['leftshin', 'leftknee', 'leftlowerleg'],
};

/** 角色的关节轨换成骨骼的轨道：角色模型 y 朝下，绕上下、前后方向的转角变号 */
function toBones(tracks: ClipTracks, names: readonly string[]): Record<string, Partial<Record<(typeof BONE_PROPS)[number], ClipKey[]>>> {
  const out: Record<string, Partial<Record<(typeof BONE_PROPS)[number], ClipKey[]>>> = {};
  for (const [joint, aliases] of Object.entries(JOINT_BONES)) {
    const bone = names.find((n) => aliases.includes(plain(n)));
    if (!bone) continue;
    const scaled = (keys: readonly ClipKey[] | undefined, k: number) => keys?.map((q) => ({ ...q, v: q.v === 0 ? 0 : q.v * k }));
    const all = tracks as Partial<Record<string, ClipKey[]>>;
    const x = all[joint] ? scaled(all[joint], joint.endsWith('Elbow') ? -1 : 1) : all[`${joint}X`];
    const entry = { ...(x && { rotX: x }), ...(all[`${joint}Y`] && { rotY: scaled(all[`${joint}Y`], -1)! }), ...(all[`${joint}Z`] && { rotZ: scaled(all[`${joint}Z`], -1)! }) };
    if (Object.keys(entry).length > 0) out[bone] = entry;
  }
  return out;
}

/** 自带动作的倒下写的是角色中心的位移；模型的原点在脚下，绕脚转就够了 */
function aroundFeet(tracks: ClipTracks, solve: EaseEval): ClipTracks {
  const turn = tracks.rotX;
  if (!turn) return tracks;
  const fix = (keys: readonly ClipKey[] | undefined, f: (a: number) => number) => keys?.map((k) => ({ ...k, v: round(k.v - f((valueAt(turn, k.t, solve) * Math.PI) / 180), 6) }));
  const y = fix(tracks.y, (a) => Math.cos(a) - 1);
  const z = fix(tracks.z, Math.sin);
  return { ...tracks, ...(y && { y }), ...(z && { z }) };
}

export function clipOf(doc: { clips?: readonly Clip[] | undefined }, id: string): Clip | null {
  return doc.clips?.find((c) => c.id === id) ?? (isBuiltinClip(id) ? { id, name: id, length: BUILTIN_CLIPS[id].length, tracks: BUILTIN_CLIPS[id].tracks } : null);
}

const builtinOf = (doc: { clips?: readonly Clip[] | undefined }, id: string): Built | null => (isBuiltinClip(id) && !doc.clips?.some((c) => c.id === id) ? BUILTIN_CLIPS[id] : null);
/** 往前走的自带动作（走、跑、攀爬、游泳）：可以留在原地做 */
export const travels = (id: string) => isBuiltinClip(id) && BUILTIN_CLIPS[id].loop && BUILTIN_CLIPS[id].keep.length > 0;

/** 没给的过渡用多少：自带动作里坐下、蹲下、倒下停在最后的姿势，其余的做完回到原来的姿势。走和跑一次走四轮 */
export function clipDefaults(id: string): { fadeIn: number; fadeOut: number; repeat: number } {
  const own = isBuiltinClip(id) ? BUILTIN_CLIPS[id] : null;
  return { fadeIn: id === 'wake' ? 0 : own?.loop && id !== 'mine' ? 0.25 : 0.15, fadeOut: own?.stay ? 0 : own?.loop && id !== 'mine' ? 0.25 : 0.2, repeat: travels(id) ? 4 : 1 };
}

/** 去掉一轮里往前走的那部分，只留起伏 */
function detrend(keys: readonly ClipKey[]): ClipKey[] {
  const [a, b] = [keys[0]!, keys.at(-1)!];
  return keys.map((k) => ({ ...k, v: round(k.v - ((b.v - a.v) * (k.t - a.t)) / (b.t - a.t), 6) }));
}

/** 不在文档里的片段：个人动作库里的 */
export type ClipContent = Pick<Clip, 'length' | 'tracks' | 'bones'>;

/** 把片段放到一个角色或模型图层上。from 是自带动作或文档里片段的编号，或者直接给内容。原来的键在这段时间里被换掉，片段没有写的属性不动 */
export function placeClip(source: AnimationDoc, layerId: string, from: string | ClipContent, options: PlaceOptions, solve: EaseEval): PlaceResult {
  const clip = typeof from === 'string' ? clipOf(source, from) : from;
  if (!clip) return { error: 'clip' };
  const doc = structuredClone(source);
  const layer = doc.layers.find((l) => l.id === layerId);
  if (!layer || !canUseClips(layer)) return { error: 'layer' };
  if (layer.locked) return { error: 'locked' };
  const resolved = resolveDoc(source);
  const shown = resolved.layers.find((l) => l.id === layerId)!;
  const human = isRole(shown) && (shown.type === 'player' || isHumanoid(shown.entity));
  // 动物只写它有的部件：尾巴、翅膀不是都能转
  const joints = isRole(shown) ? jointsOf(shown) : [];
  const clipId = typeof from === 'string' ? from : '';
  const builtin = builtinOf(source, clipId);
  if (builtin && !builtinClipsFor(isRole(shown) ? shown : { type: 'model' }).some((id) => id === clipId)) return { error: 'target' };

  const defaults = builtin ? clipDefaults(clipId) : { fadeIn: 0.15, fadeOut: 0.2, repeat: 1 };
  const { at, speed = 1, repeat = defaults.repeat, mirror = false, hold = 0 } = options;
  const length = (clip.length * repeat) / speed;
  const w: Window = { at, end: at + length + hold, fadeIn: options.fadeIn ?? defaults.fadeIn, fadeOut: options.fadeOut ?? defaults.fadeOut };
  const sample = (prop: AnimProp) => sampleTrack(shown.props[prop] as ResolvedTrack | undefined, PROP_DEFAULTS[prop], at, solve);

  const own = options.inPlace && travels(clipId) && builtin ? Object.fromEntries(Object.entries(clip.tracks).map(([p, keys]) => [p, builtin.keep.some((q) => q === p) ? detrend(keys) : keys])) as ClipTracks : clip.tracks;
  let tracks: ClipTracks = mirror ? mirrorTracks(own) : own;
  let bones = Object.entries(clip.bones ?? {}).map(([name, t]) => [mirror ? mirrorName(name) : name, mirror ? mirrorTracks(t) : t] as const);
  const size = 'size' in shown && typeof shown.size === 'number' ? shown.size : 1;
  let unit = size * sample('scale');
  if (isRole(shown)) {
    if (bones.length > 0 && Object.keys(tracks).every(isRoot)) return { error: 'target' };
    bones = [];
    if (human) unit *= ((shown.type === 'entity' && shown.baby ? BABY_HEIGHT : ROLES.player.size[1])) / 2;
    // 动物的动作按身高写
    else if (builtin) unit *= roleSize(shown)[1];
  } else {
    const mine = doc.layers.flatMap((l) => (l.type === 'bone' && l.parent === layerId ? [l.bone] : []));
    const names = [...new Set([...mine, ...(options.bones ?? [])])];
    if (builtin) tracks = aroundFeet(tracks, solve);
    if (bones.length === 0) bones = Object.entries(toBones(tracks, names));
    if (bones.length === 0) return { error: 'target' };
  }
  tracks = face(tracks, sample('rotY') + facingYaw(shown, at, solve, resolved), solve);

  let linked = 0;
  let written = 0;
  const added: string[] = [];
  const put = (l: Layer, view: ResolvedLayer, prop: AnimProp, keys: readonly ClipKey[], additive: boolean): ClipError | null => {
    if (l.links?.[prop]) {
      linked++;
      return null;
    }
    written++;
    return writeTrack(l, view, prop, stretchKeys(keys, clip.length, speed, repeat, additive), w, resolved.duration, solve, additive, builtin?.keep.some((p) => p === prop) ?? false);
  };
  for (const [prop, keys] of Object.entries(tracks) as [keyof ClipTracks, ClipKey[]][]) {
    const root = isRoot(prop);
    if (!root && (!isRole(shown) || (!human && prop !== 'stride' && !joints.some((j) => prop.slice(0, -1) === j)))) continue;
    const own = prop === 'x' || prop === 'y' || prop === 'z' ? keys.map((k) => ({ ...k, v: k.v * unit })) : keys;
    const error = put(layer, shown, prop, own, root);
    if (error) return { error };
  }
  for (const [name, set] of bones) {
    let l = doc.layers.find((x) => x.type === 'bone' && x.parent === layerId && x.bone === name);
    if (l?.locked) return { error: 'locked' };
    if (!l) {
      // 只给模型里真有的骨骼补图层；不知道有哪些时按片段里的名字补
      if (options.bones && !options.bones.includes(name)) continue;
      l = { type: 'bone', id: uniqueLayerId(doc, 'bone'), name: name.slice(0, 60) || 'bone', bone: name, parent: layerId, props: {} } as Layer;
      doc.layers.splice(doc.layers.indexOf(layer) + 1 + added.length, 0, l);
      added.push(l.id);
    }
    const view = resolved.layers.find((x) => x.id === l.id) ?? (l as ResolvedLayer);
    for (const [prop, keys] of Object.entries(set) as [(typeof BONE_PROPS)[number], ClipKey[]][]) {
      const error = put(l, view, prop, keys, false);
      if (error) return { error };
    }
  }
  if (written === 0) return { error: linked > 0 ? 'linked' : 'target' };
  return { doc, added, end: round(w.end + w.fadeOut) };
}

// ---- 存成片段 ----

export interface SaveOptions {
  from: number;
  to: number;
  name: string;
  /** 只存这些轨道（“图层.属性”）；不给是全部 */
  only?: ReadonlySet<string> | undefined;
}

/** 图层（和它的骨骼）的关键帧从哪一刻到哪一刻；没有关键帧时为 null */
export function clipRange(doc: AnimationDoc, layerId: string): { from: number; to: number } | null {
  const times = doc.layers.filter((l) => l.id === layerId || (l.type === 'bone' && l.parent === layerId))
    .flatMap((l) => Object.entries(l.props).flatMap(([p, tr]) => (((isRoleProp(p) && !isIk(p) && !isGaze(p) && !isFace(p) && !isHit(p) && !isOverlay(p)) || isRoot(p) || l.type === 'bone') && isKeyed(tr) ? tr.keys.map((k) => k.t) : [])));
  return times.length > 0 ? { from: Math.min(...times), to: Math.max(...times) } : null;
}

/** 截下 [from, to] 存进文档的 clips。整个角色的位移、转向存成相对开头的变化，按格算，所以换大小、换朝向都能用 */
export function saveClip(source: AnimationDoc, layerId: string, { name, ...range }: SaveOptions, solve: EaseEval): { doc: AnimationDoc; id: string } | { error: ClipError } {
  if ((source.clips?.length ?? 0) >= MAX_CLIPS) return { error: 'tooMany' };
  const clip = cutClip(source, layerId, range, solve);
  if ('error' in clip) return clip;
  const id = uniqueClipId(source);
  return { doc: { ...structuredClone(source), clips: [...(source.clips ?? []), { id, name, ...clip }] }, id };
}

/** 只取出这一段的内容，文档不动：存进个人动作库用 */
export function cutClip(source: AnimationDoc, layerId: string, { from, to, only }: Omit<SaveOptions, 'name'>, solve: EaseEval): ClipContent | { error: ClipError } {
  const resolved = resolveDoc(source);
  const layer = resolved.layers.find((l) => l.id === layerId);
  if (!layer || !canUseClips(layer)) return { error: 'layer' };
  if (!(to - from >= KEY_EPSILON)) return { error: 'empty' };
  const cut = (l: ResolvedLayer, prop: AnimProp, fallback: number): ClipKey[] | null => {
    const track = l.props[prop] as ResolvedTrack | undefined;
    if (track === undefined || l.links?.[prop] || (only && !only.has(`${l.id}.${prop}`))) return null;
    if (typeof track === 'number') return track === fallback ? null : [key(0, track)];
    const flat = unrollTrack({ keys: track.keys.map((k) => key(k.t, k.v, k.ease)), loop: track.loop }, to, solve);
    return flat && slice(flat, from, to, solve).map((k) => ({ ...k, v: round(k.v) }));
  };
  const tracks: ClipTracks = {};
  if (isRole(layer)) for (const p of POSE_PROPS) {
    const keys = cut(layer, p, ROLE_DEFAULTS[p]);
    if (keys) tracks[p] = keys;
  }
  const at = (p: AnimProp) => sampleTrack(layer.props[p] as ResolvedTrack | undefined, PROP_DEFAULTS[p], from, solve);
  const height = layer.type === 'entity' && layer.baby && isHumanoid(layer.entity) ? BABY_HEIGHT / 2 : 1;
  const unit = ('size' in layer && typeof layer.size === 'number' ? layer.size : 1) * at('scale') * height || 1;
  for (const p of CLIP_ROOT_PROPS) {
    const keys = cut(layer, p, Number.NaN);
    if (!keys || keys.length < 2) continue;
    const place = p === 'x' || p === 'y' || p === 'z';
    tracks[p] = keys.map((k) => ({ ...k, v: round((k.v - keys[0]!.v) / (place ? unit : 1), 6) }));
  }
  const bones: NonNullable<Clip['bones']> = {};
  if (layer.type === 'model') for (const l of resolved.layers) {
    if (l.type !== 'bone' || l.parent !== layerId || !l.bone) continue;
    const set = Object.fromEntries(BONE_PROPS.flatMap((p) => {
      const keys = cut(l, p, PROP_DEFAULTS[p]);
      return keys ? [[p, keys]] : [];
    }));
    if (Object.keys(set).length > 0) bones[l.bone] = set;
  }
  if (Object.keys(tracks).length === 0 && Object.keys(bones).length === 0) return { error: 'empty' };
  return { length: round(to - from), tracks: face(tracks, -(at('rotY') + facingYaw(layer, from, solve, resolved)), solve), ...(Object.keys(bones).length > 0 && { bones }) };
}

function uniqueClipId(doc: AnimationDoc): string {
  for (let i = 1; ; i++) if (!doc.clips?.some((c) => c.id === `clip-${i}`)) return `clip-${i}`;
}
