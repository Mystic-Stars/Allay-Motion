// 把脚本的结果转成普通关键帧（docs/animation-editor.md 15.8）。纯函数：取样由引擎做，这里只管合成和写回。
// 每条曲线先在转折处和跳变处断开，每段从断点起找尽量长的一段三次曲线，误差超过上限就在那里落一个关键帧。
import type { ScriptSamples } from '@allay/template-sdk';
import { cameraPoseAt } from './camera-math';
import { round } from './edit';
import { groupLayers, uniqueLayerId } from './layers';
import { ANIM_PROPS, MAX_ANIMATION_DURATION, MAX_KEYS, MAX_LAYERS, type AnimationDoc, type AnimEasing, type AnimProp, type CameraMotion, type Layer } from './schema';
import { cloneJson } from './share';

interface Key {
  t: number;
  v: number;
  ease?: AnimEasing;
}

/** 误差上限按位置给（设计单位）；角度、比例按这个系数换算 */
export const DEFAULT_BAKE_TOLERANCE = 0.5;
const ANGLE = /(^rot|Rot|^(head|body|jaw|tail)[XYZ]$|(Arm|Leg|Wing)[XYZ]$|Elbow$|Knee$|^pole$|Pole$|^hue$)/;
/** 手里东西的位置、手脚和看向的目标：数值本来就小 */
const SMALL = /(Hand|Foot|goal|Goal|^gaze[XYZ])/;
export const toleranceOf = (prop: string, tolerance: number): number => tolerance * (/^[xyz]$/.test(prop) ? 1 : ANGLE.test(prop) ? 0.5 : SMALL.test(prop) ? 0.02 : 0.004);

const X1 = 0.3333;
const X2 = 0.6667;

/** 一条逐帧的曲线 → 关键帧；一直不变时是一个数。相邻两帧之间突然跳的地方用“保持” */
export function fitCurve(times: ArrayLike<number>, values: ArrayLike<number>, tolerance: number): number | Key[] {
  const n = values.length;
  const v = (i: number) => values[i]!;
  let low = Infinity;
  let high = -Infinity;
  for (let i = 0; i < n; i++) {
    low = Math.min(low, v(i));
    high = Math.max(high, v(i));
  }
  if (n === 1 || high - low <= Math.min(tolerance * 0.02, 1e-3)) return round(v(0));

  // 跳变：这一步比前后都大得多，不是动得快
  const step = (i: number) => (i < 0 || i >= n - 1 ? 0 : Math.abs(v(i + 1) - v(i)));
  const jump = Array.from({ length: n - 1 }, (_, i) => step(i) > tolerance * 4 && step(i) > 6 * Math.max(step(i - 1), step(i + 1)));
  /** 第 i 帧朝一侧的速度：那一侧够两帧时用三点差分，折角的两边各算各的 */
  const speed = (i: number, dir: 1 | -1, limit: number) => {
    const h = Math.abs(times[i + dir]! - times[i]!) * dir;
    if ((limit - i) * dir < 2) return (v(i + dir) - v(i)) / h;
    return (-3 * v(i) + 4 * v(i + dir) - v(i + 2 * dir)) / (2 * h);
  };
  /** s…e 能不能用一段三次曲线代替；能就给出缓动 */
  const segment = (s: number, e: number): AnimEasing | 'linear' | null => {
    const span = times[e]! - times[s]!;
    const rise = round(v(e)) - round(v(s));
    if (rise === 0) {
      for (let i = s + 1; i < e; i++) if (Math.abs(v(i) - v(s)) > tolerance) return null;
      return 'linear';
    }
    const y1 = round(((speed(s, 1, e) * span) / rise) * X1);
    const y2 = round(1 - ((speed(e, -1, s) * span) / rise) * (1 - X2));
    // 来回冲出去很远的缓动没法手调：断开
    const fits = (a: number, b: number) => {
      if (Math.abs(a) > 3 || Math.abs(b) > 3) return false;
      for (let i = s + 1; i < e; i++) {
        const u = (times[i]! - times[s]!) / span;
        const p = 3 * (1 - u) ** 2 * u * a + 3 * (1 - u) * u * u * b + u ** 3;
        if (Math.abs(v(s) + rise * p - v(i)) > tolerance) return false;
      }
      return true;
    };
    if (fits(X1, X2)) return 'linear';
    return fits(y1, y2) ? [X1, y1, X2, y2] : null;
  };

  const keys: Key[] = [];
  const add = (i: number, ease?: AnimEasing) => keys.push({ t: round(times[i]!), v: round(v(i)), ...(ease !== undefined && ease !== 'linear' && { ease }) });
  // 转折处断开：缓动只管从一头到另一头，手调时关键帧正好在最高、最低点
  const turns = (i: number) => {
    let a = i - 1;
    while (a >= 0 && v(a) === v(i)) a--;
    return a >= 0 && (v(i) - v(a)) * (v(i + 1) - v(i)) < 0;
  };
  let s = 0;
  while (s < n - 1) {
    if (jump[s]) {
      add(s, 'hold');
      s++;
      continue;
    }
    let stop = s + 1;
    while (stop < n - 1 && !jump[stop] && !(turns(stop) && Math.max(step(stop), Math.abs(v(stop) - v(s))) > tolerance)) stop++;
    // 先成倍往前试，再折半收
    let good = s + 1;
    let ease: AnimEasing | 'linear' = 'linear';
    let bad = stop + 1;
    for (let len = 2; good < bad - 1; ) {
      const e = bad > stop ? Math.min(stop, s + len) : (good + bad) >> 1;
      const fit = segment(s, e);
      if (fit === null) bad = e;
      else {
        good = e;
        ease = fit;
        if (e === stop) break;
      }
      len *= 2;
    }
    add(s, ease);
    s = good;
  }
  add(n - 1);
  return keys;
}

/** 走过 ±180° 时接上，不绕一整圈 */
function unwrap(values: Float64Array): Float64Array {
  const out = values.slice();
  for (let i = 1; i < out.length; i++) out[i]! += 360 * Math.round((out[i - 1]! - out[i]!) / 360);
  return out;
}

const AXES = ['x', 'y', 'z', 'pitch', 'yaw', 'roll', 'fov'] as const;
type Axis = (typeof AXES)[number];
const CAMERA_WEIGHT: Record<Axis, number> = { x: 1, y: 1, z: 1, pitch: 0.05, yaw: 0.05, roll: 0.1, fov: 0.05 };

/** 镜头的关键帧一个管全部通道：哪一段不够准就从中间分开 */
export function fitCamera(times: ArrayLike<number>, axes: Record<Axis, Float64Array>, tolerance: number): CameraMotion | null {
  const n = times.length;
  const seen = { ...axes, pitch: unwrap(axes.pitch), yaw: unwrap(axes.yaw), roll: unwrap(axes.roll) };
  const fov = seen.fov.map((v) => Math.min(120, Math.max(5, v)));
  const target = { ...seen, fov };
  const key = (i: number) => ({ t: round(times[i]!), orbit: 0, ...(Object.fromEntries(AXES.map((a) => [a, round(target[a][i]!)])) as Record<Axis, number>) });
  const motionOf = (order: readonly number[]): CameraMotion => ({ curve: 'hermite', shake: 0, keys: order.map(key) });
  /** 第 k 段够不够准 */
  const good = (m: CameraMotion, order: readonly number[], k: number) => {
    for (let i = order[k]! + 1; i < order[k + 1]!; i++) {
      const pose = cameraPoseAt(m, times[i]!, {});
      if (AXES.some((a) => Math.abs(pose[a] - target[a][i]!) > tolerance * CAMERA_WEIGHT[a])) return false;
    }
    return true;
  };
  const from = (step: number) => {
    let order = [0];
    const parts = Math.max(1, Math.round((n - 1) / step));
    for (let k = 1; k <= parts; k++) order.push(Math.round((k * (n - 1)) / parts));
    for (;;) {
      const m = motionOf(order);
      const extra = order.slice(1).flatMap((e, k) => (good(m, order, k) ? [] : [(order[k]! + e) >> 1]));
      if (extra.length === 0) break;
      order = [...order, ...extra].sort((a, b) => a - b);
    }
    // 对半分会多分：去掉之后仍然够准的就去掉。一个键只影响两边各两段
    for (let k = 1; k < order.length - 1; ) {
      const less = order.toSpliced(k, 1);
      const near = [k - 2, k - 1, k].filter((i) => i >= 0 && i + 1 < less.length);
      const lo = Math.max(0, k - 4);
      const part = less.slice(lo, k + 4);
      const m = motionOf(part);
      if (near.every((i) => good(m, part, i - lo))) order = less;
      else k++;
    }
    return order;
  };
  // 速度由前后的键估出来，间隔越匀越准：几种间隔都试，留最少的
  let order = from(n - 1);
  for (let step = 4; step < n - 1 && order.length > 2; step = Math.ceil(step * 1.3)) {
    const other = from(step);
    if (other.length < order.length) order = other;
  }
  if (order.length > MAX_KEYS) return null;
  const m = motionOf(order);
  return m.keys.every((k) => AXES.every((a) => k[a] === m.keys[0]![a])) ? { ...m, keys: [m.keys[0]!] } : m;
}

export type BakeProblem =
  /** 在变速的合成里：同一刻会放两遍，没法落在一条轨道上 */
  | { kind: 'remap'; layer: string }
  /** 用的是现成的复制器，每一份各有各的转角或大小 */
  | { kind: 'arranged'; layer: string }
  | { kind: 'layers'; count: number }
  | { kind: 'keys'; layer: string; prop: string };
export interface BakeResult {
  doc: AnimationDoc;
  keys: number;
  /** 动过的图层，副本各算一个 */
  layers: number;
}

const clip = (name: string, tail: string) => `${name.slice(0, 60 - tail.length)}${tail}`;

/** samples 的 times 是整段动画的时刻；tolerance 是位置的误差上限（设计单位） */
export function bakeScript(doc: AnimationDoc, times: readonly number[], samples: ScriptSamples, tolerance = DEFAULT_BAKE_TOLERANCE): BakeResult | BakeProblem {
  let next = cloneJson(doc);
  delete next.script;
  const byId = new Map(doc.layers.map((l) => [l.id, l]));
  let keys = 0;
  let layers = 0;

  /** 图层自己的时钟比整段动画晚多少；变速的合成里是 null */
  const offsetOf = (layer: Layer): number | null => {
    let sum = 0;
    for (let p = layer.parent === undefined ? undefined : byId.get(layer.parent); p; p = p.parent === undefined ? undefined : byId.get(p.parent)) {
      if (p.type !== 'group' || !p.composite) continue;
      if (p.remap) return null;
      sum += p.offset ?? 0;
    }
    return sum;
  };
  const local = (layer: Layer): { from: number; times: number[] } | null => {
    const offset = offsetOf(layer);
    if (offset === null) return null;
    const all = times.map((t) => t - offset);
    const from = Math.max(0, all.findIndex((t) => t >= -1e-9));
    return { from, times: all.slice(from).map((t) => Math.min(MAX_ANIMATION_DURATION, Math.max(0, t))) };
  };

  const copies = new Map<string, ScriptSamples['copies']>();
  for (const c of samples.copies) copies.set(c.layer, [...(copies.get(c.layer) ?? []), c]);
  const total = doc.layers.length + [...copies.values()].reduce((sum, list) => sum + list.length, 0);
  if (total > MAX_LAYERS) return { kind: 'layers', count: total };

  const cameras = new Map<string, Record<string, Float64Array>>();
  const tracks = new Map<string, { prop: AnimProp; values: Float64Array }[]>();
  for (const { layer, copy, prop, values } of samples.tracks) {
    if (layer === '$camera' || layer.endsWith('.camera')) cameras.set(layer, { ...cameras.get(layer), [prop]: values });
    else if ((ANIM_PROPS as readonly string[]).includes(prop)) {
      const key = `${layer}~${copy}`;
      tracks.set(key, [...(tracks.get(key) ?? []), { prop: prop as AnimProp, values }]);
    }
  }

  /** 把取到的值写进 layer；move 是这一份自己的偏移 */
  const put = (layer: Layer, key: string, move: readonly number[]): BakeProblem | null => {
    const mine = tracks.get(key);
    if (!mine) return null;
    const clock = local(byId.get(key.slice(0, key.lastIndexOf('~')))!);
    if (!clock) return { kind: 'remap', layer: layer.id };
    for (const { prop, values } of mine) {
      const by = prop === 'x' ? move[0]! : prop === 'y' ? move[1]! : prop === 'z' ? move[2]! : 0;
      const own = values.slice(clock.from);
      if (by !== 0) for (let i = 0; i < own.length; i++) own[i]! += by;
      const fit = fitCurve(clock.times, own, toleranceOf(prop, tolerance));
      if (typeof fit !== 'number' && fit.length > MAX_KEYS) return { kind: 'keys', layer: layer.id, prop };
      const props = layer.props as Record<string, unknown>;
      props[prop] = typeof fit === 'number' ? fit : { keys: fit };
      if (typeof fit !== 'number') keys += fit.length;
      if (layer.links) {
        delete layer.links[prop];
        if (Object.keys(layer.links).length === 0) delete layer.links;
      }
    }
    return null;
  };

  const groups: { ids: string[]; name: string }[] = [];
  for (const layer of next.layers.slice()) {
    const list = copies.get(layer.id);
    if (!list) {
      if (!tracks.has(`${layer.id}~-1`)) continue;
      const problem = put(layer, `${layer.id}~-1`, [0, 0, 0]);
      if (problem) return problem;
      layers++;
      continue;
    }
    if (list.some((c) => !c.plain)) return { kind: 'arranged', layer: layer.id };
    const { name } = layer;
    delete layer.repeat;
    const made: Layer[] = [];
    const taken = new Set<string>();
    for (const c of list) {
      const own = c.copy === 0 ? layer : cloneJson(byId.get(layer.id)!);
      if (c.copy !== 0) {
        delete own.repeat;
        own.id = uniqueLayerId(next, layer.id.replace(/-\d+$/, ''), taken);
        taken.add(own.id);
      }
      if (list.length > 1) own.name = clip(name, ` ${c.copy + 1}`);
      if (c.block !== undefined && own.type === 'block' && own.block !== c.block) {
        own.block = c.block;
        delete own.state;
      }
      if (c.delay > 0) {
        own.from = round((own.from ?? 0) + c.delay);
        if (own.to !== undefined) own.to = round(own.to + c.delay);
      }
      made.push(own);
      const problem = put(own, `${layer.id}~${c.copy}`, c.offset);
      if (problem) return problem;
    }
    layers += made.length;
    next.layers.splice(next.layers.indexOf(layer) + 1, 0, ...made.slice(1));
    if (made.length > 1) groups.push({ ids: made.map((l) => l.id), name });
  }
  // 一批副本收进一个组，图层表里不会一下子多出一百行
  for (const g of groups) next = groupLayers(next, g.ids, g.name)?.doc ?? next;

  for (const [key, axes] of cameras) {
    const owner = key === '$camera' ? null : next.layers.find((l) => `${l.id}.camera` === key);
    const camera = owner === null ? next.camera : owner?.type === 'group' ? owner.camera : undefined;
    if (camera?.type !== 'perspective') continue;
    const clock = owner ? local(byId.get(owner.id)!) : { from: 0, times: [...times] };
    if (!clock) return { kind: 'remap', layer: owner!.id };
    const motion = fitCamera(clock.times, Object.fromEntries(AXES.map((a) => [a, axes[a]!.slice(clock.from)])) as Record<Axis, Float64Array>, tolerance);
    if (!motion) return { kind: 'keys', layer: key, prop: 'camera' };
    camera.motion = motion;
    keys += motion.keys.length;
  }
  return { doc: next, keys, layers };
}

/** 引擎取样的时刻：每一帧，加上结尾 */
export function bakeTimes(duration: number, fps: number): number[] {
  const n = Math.max(1, Math.round(duration * fps));
  return Array.from({ length: n + 1 }, (_, i) => Math.min(duration, i / fps));
}
