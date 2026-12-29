// 写自带动作用的工具（docs/animation-editor.md 6.22）：给出胯和两只脚在哪，腿的角度、整个角色的起伏自己算，脚踩在地上不滑、不陷。
// 长度单位是模型像素（16 像素一格，角色高 32、腿长 12）；z 往前、x 往角色的左边、y 往上，都从开头站着的位置算起。
import { round } from './edit';
import type { AnimEasing, ClipKey, ClipTracks } from './schema';

export type Row = readonly [t: number, v: number, ease?: AnimEasing];
/** 一条曲线：几个键，或时刻的函数 */
export type Curve = readonly Row[] | ((t: number) => number);
type Prop = keyof ClipTracks;

export const IO = 'quadInOut';
export const IN = 'quadIn';
export const OUT = 'quadOut';
export const SOFT = 'quadInOut';

const EASES: Record<string, (x: number) => number> = {
  linear: (x) => x,
  quadIn: (x) => x * x,
  quadOut: (x) => 1 - (1 - x) ** 2,
  quadInOut: (x) => (x < 0.5 ? 2 * x * x : 1 - 2 * (1 - x) ** 2),
  cubicIn: (x) => x ** 3,
  cubicOut: (x) => 1 - (1 - x) ** 3,
  cubicInOut: (x) => (x < 0.5 ? 4 * x ** 3 : 1 - 4 * (1 - x) ** 3),
  sineInOut: (x) => (1 - Math.cos(Math.PI * x)) / 2,
  hold: () => 0,
};
const DEG = 180 / Math.PI;

export function curveAt(curve: Curve | undefined, t: number): number {
  if (!curve) return 0;
  if (typeof curve === 'function') return curve(t);
  const i = curve.findLastIndex((k) => k[0] <= t);
  const a = curve[Math.max(0, i)]!;
  const b = curve[i + 1];
  if (i < 0 || !b) return a[1];
  return a[1] + (b[1] - a[1]) * EASES[(a[2] as string | undefined) ?? 'linear']!((t - a[0]) / (b[0] - a[0]));
}

/** 函数换成几个键，中间用贝塞尔接上，斜率连续 */
export function fit(f: (t: number) => number, times: readonly number[], digits = 2): ClipKey[] {
  const end = times.at(-1)!;
  const slope = (t: number, side: 1 | -1) => {
    const h = 0.004;
    const [a, b] = [Math.max(0, side > 0 ? t : t - h), Math.min(end, side > 0 ? t + h : t)];
    return b > a ? (f(b) - f(a)) / (b - a) : 0;
  };
  // 两侧的斜率差不多就取平均，免得留下折角；真的有折角（脚落地）就留着
  const tangent = (t: number, side: 1 | -1) => (t <= 0 || t >= end ? slope(t, side) : (slope(t, 1) + slope(t, -1)) / 2);
  const values = times.map((t) => round(f(t), digits));
  return times.map((t, i): ClipKey => {
    const next = times[i + 1];
    const v = values[i]! + 0;
    if (next === undefined) return { t, v };
    const dv = values[i + 1]! - values[i]!;
    const third = (next - t) / 3;
    if (Math.abs(dv) < 10 ** -digits * 4) return { t, v };
    const limit = (y: number) => round(Math.min(2, Math.max(-1, y)), 3);
    return { t, v, ease: [0.333, limit((tangent(t, 1) * third) / dv), 0.667, limit(1 - (tangent(next, -1) * third) / dv)] };
  });
}

const keysOf = (rows: readonly Row[]): ClipKey[] => rows.map(([t, v, ease]) => (ease === undefined ? { t, v } : { t, v, ease }));

/** 一只脚：往前、离地、往左挪了多少 */
export interface Foot { z?: Curve; lift?: Curve; x?: Curve }
export interface Steps {
  /** 胯比站着低多少 */
  drop?: Curve;
  /** 胯往前、往左挪了多少 */
  fwd?: Curve;
  side?: Curve;
  /** 整个人前倾、往右歪多少度 */
  lean?: Curve;
  tilt?: Curve;
  right?: Foot;
  left?: Foot;
}

const LEG = 12;
/**
 * 小腿斜 a 时，脚底靠前或靠后的那条边比脚底中心低多少。没有脚踝，按整条边算的话膝盖稍微一弯人反而会高起来，
 * 所以斜得不多时少算一点，边角最多陷进地面半个像素
 */
const edgeDrop = (a: number) => (2 * Math.sin(a) ** 2) / (Math.abs(Math.sin(a)) + 0.5);
/** 一条腿：脚底最低处离胯往前 z、离地 lift，胯高 h（都在世界里）。返回大腿相对竖直往前多少度、屈膝多少度 */
export function solveLeg(z: number, lift: number, h: number): [thigh: number, knee: number] {
  let [thigh, knee] = [0, 0];
  let shin = 0;
  for (let i = 0; i < 14; i++) {
    // 小腿斜着时，脚底靠前或靠后的那条边先着地，脚底中心就高一点
    const y = h - lift - edgeDrop(shin);
    const d = Math.min(LEG, Math.max(2, Math.hypot(z, y)));
    knee = 2 * Math.acos(d / LEG);
    thigh = Math.atan2(z, y) + knee / 2;
    shin = (shin + thigh - knee) / 2;
  }
  return [thigh * DEG, knee * DEG];
}

const even = (length: number, step: number) => {
  const n = Math.max(4, Math.round(length / step));
  return Array.from({ length: n + 1 }, (_, i) => round((length * i) / n, 4));
};

export interface Built {
  length: number;
  tracks: ClipTracks;
  /** 步态片段的着地时长和右脚相位，按单轮的比例记。和下面生成姿势的参数共用。 */
  contacts?: { left: number; right: number; offset: number };
  /** 停在最后的姿势 */
  stay: boolean;
  /** 首尾相接，可以一直重复 */
  loop: boolean;
  /** 做完以后不挪回来的位移、转向 */
  keep: readonly Prop[];
}
export interface Extra { stay?: boolean; loop?: boolean; keep?: readonly Prop[]; step?: number }

/** 手和头直接写关节的键；胯和脚写位置，腿的角度由这里算 */
export function act(length: number, steps: Steps, rows: Partial<Record<Prop, Curve>>, extra: Extra = {}): Built {
  const times = even(length, extra.step ?? 0.07);
  const at = (c: Curve | undefined) => (t: number) => curveAt(c, t);
  const [drop, fwd, side, lean, tilt] = [at(steps.drop), at(steps.fwd), at(steps.side), at(steps.lean), at(steps.tilt)];
  const leg = (foot: Foot | undefined, i: 0 | 1) => (t: number) => solveLeg(curveAt(foot?.z, t) - fwd(t), curveAt(foot?.lift, t), LEG - drop(t))[i];
  const wide = (foot: Foot | undefined) => (t: number) => Math.atan2(side(t) - curveAt(foot?.x, t), LEG - drop(t) - curveAt(foot?.lift, t)) * DEG + tilt(t);
  /** 腿伸直了也够不着、或者脚往前后伸得太开时，脚底会比该在的地方低一点：整个人抬起来补上，脚不陷进地里 */
  const sunk = (t: number) => {
    const h = LEG - drop(t);
    return [steps.right, steps.left].reduce((most, foot) => {
      const [thigh, knee] = [leg(foot, 0)(t) / DEG, leg(foot, 1)(t) / DEG];
      const sole = h - ((LEG / 2) * (Math.cos(thigh) + Math.cos(thigh - knee)) + edgeDrop(thigh - knee)) * Math.cos((wide(foot)(t) - tilt(t)) / DEG) - edgeDrop((wide(foot)(t) - tilt(t)) / DEG);
      return Math.max(most, -sole);
    }, 0);
  };
  const solved: Partial<Record<Prop, (t: number) => number>> = {
    // 绕角色的中心（胯上面 4 像素）转，所以前倾时中心比胯靠前
    y: (t) => (4 * Math.cos(lean(t) / DEG) * Math.cos(tilt(t) / DEG) - 4 - drop(t) + sunk(t)) / 16,
    z: (t) => (fwd(t) + 4 * Math.sin(lean(t) / DEG)) / 16,
    x: (t) => (side(t) - 4 * Math.sin(tilt(t) / DEG)) / 16,
    rotX: lean,
    rotZ: tilt,
  };
  for (const [s, foot] of [['right', steps.right], ['left', steps.left]] as const) {
    solved[`${s}LegX`] = (t) => -(leg(foot, 0)(t) + lean(t));
    solved[`${s}Knee`] = leg(foot, 1);
    solved[`${s}LegZ`] = wide(foot);
  }
  const tracks: Partial<Record<Prop, ClipKey[]>> = {};
  for (const [p, f] of Object.entries(solved) as [Prop, (t: number) => number][]) {
    const keys = fit(f, times, p === 'x' || p === 'y' || p === 'z' ? 4 : 1);
    if (keys.some((k) => Math.abs(k.v) > 1e-3)) tracks[p] = keys;
  }
  for (const [p, curve] of Object.entries(rows) as [Prop, Curve][]) tracks[p] = typeof curve === 'function' ? fit(curve, times, 1) : keysOf(curve);
  return { length, tracks: tidy(tracks), stay: extra.stay ?? false, loop: extra.loop ?? false, keep: extra.keep ?? [] };
}

/** 连着三个一样的键去掉中间的 */
function tidy(tracks: Partial<Record<Prop, ClipKey[]>>): ClipTracks {
  return Object.fromEntries(Object.entries(tracks).map(([p, keys]) => [p, keys.filter((k, i) => i === 0 || i === keys.length - 1 || k.v !== keys[i - 1]!.v || k.v !== keys[i + 1]!.v)])) as ClipTracks;
}

// ---- 走和跑 ----

export interface GaitFoot {
  /** 一轮里有多少是踩在地上的 */
  stance?: number;
  /** 抬脚多高 */
  lift?: number;
  /** 落脚比胯靠前多少（占踩地时划过距离的几分之几，0.5 是前后对称） */
  ahead?: number;
}
export interface Gait extends GaitFoot {
  length: number;
  /** 一轮（两步）往前走多少 */
  stride: number;
  drop: number;
  /** 起伏；走路时踩直的那一刻最高，跑步时（负）腾空时最高 */
  bob: number;
  lean?: Curve;
  /** 重心往踩着的那只脚挪多少 */
  sway?: number;
  right?: GaitFoot;
  left?: GaitFoot;
  /** 右脚落地比左脚晚多少轮，匀称是 0.5 */
  offset?: number;
  tilt?: Curve;
  dip?: Curve;
}
export const TAU = Math.PI * 2;

/** 一轮里的第 p（0–1）处，脚离胯往前多少、离地多高：踩着时匀速往后，抬起来时往前荡 */
function footAt(p: number, stride: number, f: Required<GaitFoot>): [z: number, lift: number] {
  const reach = stride * f.stance;
  const front = reach * f.ahead;
  if (p < f.stance) return [front - stride * p, 0];
  const w = 1 - f.stance;
  const u = (p - f.stance) / w;
  // 两头的速度和踩着时接得上，中间甩过去
  const m = -stride * w;
  const h = (a: number) => a * a * (3 - 2 * a);
  const z = front - reach + reach * h(u) + m * (u * (1 - u) ** 2 - u * u * (1 - u));
  return [z, f.lift * Math.sin(Math.PI * u ** 0.8) ** 1.5];
}

export function gait(g: Gait, rows: Partial<Record<Prop, Curve>>, extra: Extra = {}): Built {
  const T = g.length;
  const cycle = (t: number) => ((t / T) % 1 + 1) % 1;
  const off = g.offset ?? 0.5;
  const fwd = (t: number) => (g.stride * t) / T;
  const foot = (own: GaitFoot | undefined, shift: number): Foot => {
    const f = { stance: own?.stance ?? g.stance ?? 0.6, lift: own?.lift ?? g.lift ?? 1.6, ahead: own?.ahead ?? g.ahead ?? 0.5 };
    const p = (t: number) => (((t / T) - shift) % 1 + 1) % 1;
    return { z: (t) => fwd(t) + footAt(p(t), g.stride, f)[0], lift: (t) => footAt(p(t), g.stride, f)[1] };
  };
  // 左脚在 0 处落地，踩到一半时胯在它的正上方
  const mid = (g.stance ?? 0.6) / 2;
  const clip = act(T, {
    fwd,
    drop: (t) => g.drop - g.bob * Math.cos(2 * TAU * (cycle(t) - mid)) + curveAt(g.dip, t),
    side: (t) => (g.sway ?? 0) * Math.cos(TAU * (cycle(t) - mid)),
    ...(g.lean !== undefined && { lean: g.lean }),
    ...(g.tilt !== undefined && { tilt: g.tilt }),
    left: foot(g.left, 0),
    right: foot(g.right, off),
  }, rows, { loop: true, keep: ['x', 'z'], step: T / 14, ...extra });
  return { ...clip, contacts: { left: g.left?.stance ?? g.stance ?? 0.6, right: g.right?.stance ?? g.stance ?? 0.6, offset: off } };
}

// ---- 翻滚、倒下：整个身体谁最低谁着地 ----

type V3 = [number, number, number];
const rotX = ([x, y, z]: V3, a: number): V3 => [x, y * Math.cos(a) - z * Math.sin(a), y * Math.sin(a) + z * Math.cos(a)];
const rotZ = ([x, y, z]: V3, a: number): V3 => [x * Math.cos(a) - y * Math.sin(a), x * Math.sin(a) + y * Math.cos(a), z];
const rotY = ([x, y, z]: V3, a: number): V3 => [x * Math.cos(a) + z * Math.sin(a), y, -x * Math.sin(a) + z * Math.cos(a)];
/** 部件：转动点（离地多高、往左多少）、上下前后左右的范围、关节在哪、往哪边弯 */
const BODY = [
  { name: 'head', at: [0, 24], x: [-4, 4], y: [0, 8], z: 4 },
  { name: 'body', at: [0, 24], x: [-4, 4], y: [-12, 0], z: 2 },
  { name: 'rightArm', at: [-5, 22], x: [-3, 1], y: [-10, 2], z: 2, joint: 'rightElbow', bend: 1 },
  { name: 'leftArm', at: [5, 22], x: [-1, 3], y: [-10, 2], z: 2, joint: 'leftElbow', bend: 1 },
  { name: 'rightLeg', at: [-1.9, 12], x: [-2, 2], y: [-12, 0], z: 2, joint: 'rightKnee', bend: -1 },
  { name: 'leftLeg', at: [1.9, 12], x: [-2, 2], y: [-12, 0], z: 2, joint: 'leftKnee', bend: -1 },
] as const;

/** 摆成这样时，最低的一点比站着时的地面低多少（像素，y 没有抬） */
export function lowestPoint(tracks: Partial<Record<string, Curve>>, t: number): number {
  const v = (p: string) => curveAt(tracks[p], t) / DEG;
  let low = Infinity;
  for (const b of BODY) {
    // 头发、衣服鼓出来的一圈不算
    const mid = (b.y[0] + b.y[1]) / 2;
    for (const x of b.x) for (const z of [-b.z, b.z]) for (const y of [b.y[0], b.y[1]]) {
      let p: V3 = [x, y, z];
      if ('joint' in b && y < mid) {
        const [, py, pz] = rotX([0, y - mid, z], -v(b.joint) * b.bend);
        p = [x, py + mid, pz];
      }
      // 部件：X 负是往前抬，Y 正是往右转，Z 正是往右张
      p = rotZ(rotY(rotX(p, v(`${b.name}X`)), -v(`${b.name}Y`)), -v(`${b.name}Z`));
      p = [p[0] + b.at[0], p[1] + b.at[1] - 16, p[2]];
      p = rotY(rotX(rotZ(p, v('rotZ')), v('rotX')), v('rotY'));
      low = Math.min(low, p[1] + 16);
    }
  }
  return low;
}

/** 关节和转向都写好，角色的高低由最低点贴着地面算出来；air 是离地多少 */
export function tumble(length: number, rows: Partial<Record<Prop, Curve>>, air: Curve | undefined, extra: Extra = {}): Built {
  const times = [...new Set([...even(length, extra.step ?? 0.06), ...Object.values(rows).flatMap((c) => (typeof c === 'function' ? [] : c.map((r) => r[0])))])].sort((a, b) => a - b);
  const grid = times.filter((t, i) => i === 0 || t - times[i - 1]! > 0.02 || t === length);
  const y = fit((t) => (curveAt(air, t) - lowestPoint(rows, t)) / 16, grid, 4);
  const out: Partial<Record<Prop, ClipKey[]>> = { y };
  for (const [p, curve] of Object.entries(rows) as [Prop, Curve][]) out[p] = typeof curve === 'function' ? fit(curve, times, p === 'z' || p === 'x' ? 4 : 1) : keysOf(curve);
  return { length, tracks: tidy(out), stay: extra.stay ?? false, loop: extra.loop ?? false, keep: extra.keep ?? [] };
}
