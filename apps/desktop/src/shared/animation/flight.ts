// 扔出去和坐进去（docs/animation-editor.md 12.14）：把图层沿抛物线送到目标，箭头跟着速度转；让角色坐进船和矿车。只写关键帧，不留特殊字段。
import type { Basis } from './camera-plane';
import { isObject } from './creatures';
import { propValue, round, type EaseEval } from './edit';
import { compositionPath } from './composition-time';
import { docDuration, resolveDoc, type ResolvedLayer } from './resolve';
import { roleSize, ROLES } from './roles';
import { isKeyed, isPartLayer, MAX_KEYS, type AnimationDoc, type AnimEasing, type AnimProp, type Keyframe, type Layer, type Track } from './schema';
import { cloneJson } from './share';
import { layerPlanes } from './stage-geometry';

type Vec = Basis['origin'];
/** 写进去的关键帧：值都是算出来的数 */
type Key = Omit<Keyframe, 'v'> & { v: number };
/** 图层在哪个整组合成里；最外层是 undefined */
const compositionOf = (doc: AnimationDoc, id: string) => compositionPath(doc, doc.layers.find((l) => l.id === id)?.parent ?? null).at(-1);
const DEG = 180 / Math.PI;
export type FlightError = 'attached' | 'layer' | 'locked' | 'linked' | 'target' | 'here' | 'time' | 'limit';
export interface Flight {
  t: number;
  /** 飞多少秒；不写按每秒 22 格算 */
  duration?: number | undefined;
  /** 飞到另一个图层（那一刻的位置），或者图层自己坐标里的一点 */
  to: { layer: string } | { x: number; y: number; z: number };
  /** 中途比直线高多少；不写按重力算 */
  height?: number | undefined;
}

/** 有朝向、要跟着速度转的 */
export const pointed = (l: Layer | ResolvedLayer): boolean => l.type === 'entity' && (l.entity === 'minecraft:arrow' || l.entity === 'minecraft:trident');
/** 扎住以后抖几下（度，每刻一个）：同游戏的 7 刻 */
const SHAKE = Array.from({ length: 8 }, (_, i) => -Math.sin((7 - i) * 3) * (7 - i) * 0.6);

const dot = (a: Vec, b: Vec) => a.x * b.x + a.y * b.y + a.z * b.z;
/** 世界里的一点换到父级的坐标里（父级的三条轴互相垂直，长度是缩放） */
function into(b: Basis, p: Vec): Vec {
  const d = { x: p.x - b.origin.x, y: p.y - b.origin.y, z: p.z - b.origin.z };
  return { x: dot(d, b.right) / dot(b.right, b.right), y: dot(d, b.up) / dot(b.up, b.up), z: dot(d, b.back) / dot(b.back, b.back) };
}
const out = (b: Basis, p: Vec): Vec => ({
  x: b.origin.x + b.right.x * p.x + b.up.x * p.y + b.back.x * p.z,
  y: b.origin.y + b.right.y * p.x + b.up.y * p.y + b.back.y * p.z,
  z: b.origin.z + b.right.z * p.x + b.up.z * p.y + b.back.z * p.z,
});
/** 从 from 射向图层中心，进到身体里一点的地方：箭扎在表面，不整支埋进去。身体按静止时的框算，稍微收一点（框比身体大） */
function surface(b: Basis, target: ResolvedLayer, from: Vec): Vec {
  const size = target.type === 'player' || target.type === 'entity' ? roleSize(target) : target.type === 'block' ? [1, 1, 1] : null;
  const d = { x: b.origin.x - from.x, y: b.origin.y - from.y, z: b.origin.z - from.z };
  const far = Math.hypot(d.x, d.y, d.z);
  if (!size || far < 1e-6) return b.origin;
  const reach = Math.min(...[b.right, b.up, b.back].map((axis, i) => (size[i]! / 2) * unitOf(target) * dot(axis, axis) / Math.max(1e-6, Math.abs(dot(axis, d)) / far)));
  const k = Math.min(0.9, (reach * (target.type === 'block' ? 1 : 0.7)) / far);
  return { x: b.origin.x - d.x * k, y: b.origin.y - d.y * k, z: b.origin.z - d.z * k };
}
/** 图层里一格是多少设计单位 */
const unitOf = (l: ResolvedLayer | undefined) => (l && 'size' in l && typeof l.size === 'number' ? (l.type === 'item' ? l.size * 2 : l.size) : 160);

/** 把 [from, to] 里的关键帧换成这一段，前面的保留；前面没有时停在 rest */
function write(track: Track | undefined, keys: readonly Key[], rest: number): Track {
  const from = keys[0]!.t;
  const old = isKeyed(track) ? track.keys : [];
  // 绑着参数的值不会走到这里（调用方拦下）
  const before = old.filter((k) => k.t < from - 1e-6).map((k) => ({ ...k }));
  if (before.length === 0 && from > 1e-6) before.push({ t: 0, v: round(rest), ease: 'hold' });
  const last = before.at(-1);
  if (last && typeof last.v === 'number' && Math.abs(last.v - keys[0]!.v) < 1e-6) last.ease = 'hold';
  const after = old.filter((k) => k.t > keys.at(-1)!.t + 1e-6);
  const fresh = keys.map((k) => ({ ...k, t: round(k.t), v: round(k.v, 3) }));
  if (after.length > 0) fresh.at(-1)!.ease = 'hold';
  return { keys: [...before, ...fresh, ...after] };
}

/** 从 from 到 to、中点比直线高 height 的抛物线：竖直方向的关键帧，用贝塞尔缓动精确表示 */
export function arcKeys(from: number, to: number, height: number, t: number, duration: number): Key[] {
  const y = (u: number) => from + (to - from) * u + 4 * height * u * (1 - u);
  const slope = (u: number) => to - from + 4 * height * (1 - 2 * u);
  const peak = height > 0 ? 0.5 + (to - from) / (8 * height) : -1;
  const cuts = peak > 0.02 && peak < 0.98 ? [0, peak, 1] : [0, 1];
  return cuts.map((u, i): Key => {
    const next = cuts[i + 1];
    const key = { t: t + u * duration, v: y(u) };
    if (next === undefined) return key;
    const rise = y(next) - y(u);
    if (Math.abs(rise) < 1e-6) return { ...key, ease: 'linear' };
    const third = (next - u) / 3;
    const ease: AnimEasing = [0.333333, round((slope(u) * third) / rise, 6), 0.666667, round(1 - (slope(next) * third) / rise, 6)];
    return { ...key, ease };
  });
}

export function throwLayer(source: AnimationDoc, id: string, { t, duration, to, height }: Flight, ease: EaseEval): { doc: AnimationDoc; duration: number } | { error: FlightError } {
  const index = source.layers.findIndex((l) => l.id === id);
  const layer = source.layers[index];
  if (!layer || isPartLayer(layer.type) || layer.type === 'adjust' || (layer.type === 'group' && layer.composite) || layer.path) return { error: 'layer' };
  if (layer.locked) return { error: 'locked' };
  // 挂在手上时跟着手走，写不出它自己的弧线：先在脱手的那一刻取下来
  for (let l: Layer | undefined = layer; l; l = source.layers.find((x) => x.id === l!.parent)) if (l.attach !== undefined) return { error: 'attached' };
  const aims = pointed(layer);
  const props: readonly AnimProp[] = aims ? ['x', 'y', 'z', 'rotX', 'rotY'] : ['x', 'y', 'z'];
  if (props.some((p) => layer.links?.[p] || JSON.stringify(layer.props[p] ?? 0).includes('$param'))) return { error: 'linked' };
  const doc = resolveDoc(source);
  const own = doc.layers[index]!;
  const at = (p: AnimProp) => propValue(own, p, t, ease);
  const start = { x: at('x'), y: at('y'), z: at('z') };
  const unit = unitOf(own);
  let end: Vec;
  if ('layer' in to) {
    const j = doc.layers.findIndex((l) => l.id === to.layer);
    if (j < 0 || j === index || compositionOf(source, to.layer)?.id !== compositionOf(source, id)?.id) return { error: 'target' };
    // 目标在动时瞄准落下那一刻的位置：先按现在的距离估时间，再算一次
    let span = duration ?? 0.5;
    end = start;
    for (let i = 0; i < (duration === undefined ? 3 : 1); i++) {
      const { planes, parents } = layerPlanes(doc, t + span, ease);
      const home = parents[index]!;
      end = into(home, aims ? surface(planes[j]!, doc.layers[j]!, out(home, start)) : planes[j]!.origin);
      if (duration === undefined) span = flightTime(start, end, unit);
    }
  } else end = to;
  const far = Math.hypot(end.x - start.x, end.y - start.y, end.z - start.z);
  if (far < 1e-3) return { error: 'here' };
  const span = round(duration ?? flightTime(start, end, unit), 3);
  // 重力约每秒每秒 20 格；飞得慢时弧度不超过距离的一半
  const lift = height ?? Math.min(far / 2, (20 * unit * span * span) / 8);
  const next = cloneJson(source);
  const { props: written } = next.layers[index]!;
  // 没有动过方向的，扔出去之前就瞄着
  const put = (p: AnimProp, keys: readonly Key[], rest = at(p)) => (written[p] = write(layer.props[p], keys, rest));
  put('x', [{ t, v: start.x, ease: 'linear' }, { t: t + span, v: end.x }]);
  put('z', [{ t, v: start.z, ease: 'linear' }, { t: t + span, v: end.z }]);
  put('y', arcKeys(start.y, end.y, lift, t, span));
  if (aims) {
    const [dx, dy, dz] = [end.x - start.x, end.y - start.y, end.z - start.z];
    const across = Math.hypot(dx, dz);
    const pitch = (u: number) => -Math.atan2(dy + 4 * lift * (1 - 2 * u), across) * DEG;
    const steps = Math.min(24, Math.max(6, Math.ceil(span * 24)));
    const keys: Key[] = Array.from({ length: steps + 1 }, (_, i) => ({ t: t + (span * i) / steps, v: pitch(i / steps), ease: 'linear' }));
    SHAKE.forEach((v, i) => i > 0 && keys.push({ t: t + span + i / 20, v: pitch(1) + v, ease: 'linear' }));
    put('rotX', keys, pitch(0));
    const yaw = Math.atan2(dx, dz) * DEG;
    if (across > 1e-6) put('rotY', [{ t, v: yaw, ease: 'hold' }], yaw);
  }
  if (props.some((p) => ((k) => isKeyed(k) && k.keys.length > MAX_KEYS)(written[p]))) return { error: 'limit' };
  const inside = compositionOf(source, id);
  const over = inside ? inside.length : docDuration(source);
  if (typeof over === 'number' && t + span > over + 1e-6) return { error: 'time' };
  return { doc: next, duration: span };
}
const flightTime = (a: Vec, b: Vec, unit: number) => Math.min(3, Math.max(0.2, Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z) / (22 * unit)));

// ---- 坐进船和矿车 ----

export type RideError = 'layer' | 'locked' | 'linked' | 'seat' | 'full' | 'loop';
/** 坐着的样子（度）：腿往前平伸、微微分开，手搭在前面（HumanoidModel 的 isPassenger） */
const SIT: Partial<Record<AnimProp, number>> = { rightLegX: -81, rightLegY: 18, rightLegZ: 4.5, leftLegX: -81, leftLegY: -18, leftLegZ: -4.5, rightArmX: -36, leftArmX: -36 };
/** 髋部在身高的几分之几（玩家、僵尸这些同一套比例） */
const HIP = 0.375;

/** 能坐进去的图层 */
export const hasSeat = (l: Layer | ResolvedLayer): boolean => l.type === 'entity' && ROLES[l.entity].seat !== undefined;

/** 让角色坐进船或矿车：以后跟着它走。人形的摆成坐姿，别的动物站在里面。船里坐得下两个 */
export function seatLayer(source: AnimationDoc, id: string, on: string): { doc: AnimationDoc } | { error: RideError } {
  const rider = source.layers.find((l) => l.id === id);
  const vehicle = source.layers.find((l) => l.id === on);
  if (!rider || (rider.type !== 'player' && rider.type !== 'entity') || (rider.type === 'entity' && isObject(rider.entity))) return { error: 'layer' };
  if (!vehicle || vehicle.type !== 'entity') return { error: 'seat' };
  const { seat } = ROLES[vehicle.entity];
  if (!seat) return { error: 'seat' };
  if (rider.locked) return { error: 'locked' };
  if (rider.path || (['x', 'y', 'z', 'rotX', 'rotY', 'rotZ'] as const).some((p) => rider.links?.[p])) return { error: 'linked' };
  if (compositionOf(source, id)?.id !== compositionOf(source, on)?.id) return { error: 'seat' };
  for (let p: string | undefined = on; p !== undefined; p = source.layers.find((l) => l.id === p)?.parent) if (p === id) return { error: 'loop' };
  const others = source.layers.filter((l) => l.id !== id && l.parent === on && (l.type === 'player' || l.type === 'entity')).length;
  const room = vehicle.entity === 'minecraft:boat' && !vehicle.variant?.endsWith('/chest') ? 2 : 1;
  if (others >= room) return { error: 'full' };
  const sizeOf = (l: typeof rider | typeof vehicle) => { const r = resolveDoc(source).layers.find((x) => x.id === l.id); return r && 'size' in r ? (r.size as number) : 160; };
  const [mine, its] = [sizeOf(rider), sizeOf(vehicle)];
  const human = rider.type === 'player' || (ROLES[rider.entity].human === true && !rider.baby);
  const tall = roleSize(rider.type === 'player' ? { type: 'player' } : rider)[1];
  const next = cloneJson(source);
  const out = next.layers.find((l) => l.id === id)!;
  out.parent = on;
  delete out.attach;
  const front = others > 0 ? -0.6 : vehicle.variant?.endsWith('/chest') ? 0.15 : 0;
  // 人形的髋部落在座位上，别的脚踩在底板上
  const y = human ? seat.hip * its + (0.5 - HIP) * tall * mine : seat.floor * its + (tall / 2) * mine;
  Object.assign(out.props, { x: 0, y: round(y, 2), z: round(front * its, 2), rotX: 0, rotY: 0, rotZ: 0 });
  delete (out as { face?: unknown }).face;
  if (human) {
    for (const [p, v] of Object.entries(SIT)) if (!out.links?.[p as AnimProp]) out.props[p as AnimProp] = v;
    if ('action' in out && out.action !== 'still') out.action = 'idle';
  }
  return { doc: next };
}
