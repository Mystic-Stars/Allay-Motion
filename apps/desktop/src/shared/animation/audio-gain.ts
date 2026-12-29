// 片段的音量关键帧。所有时刻都是相对声音入点的播放秒数，绝不通过上一帧的状态累积。
import { MAX_AUDIO_GAIN_KEYS, type AudioGainKey } from '@allay/template-sdk';

type Keys = readonly AudioGainKey[];
const EPS = 1e-7;
/** 和其他时间轴编辑命令一样，给相邻点留出至少万分之一秒。已有更密的手写数据不强制移位。 */
const GAP = 1e-4;

/** 找严格晚于 t 的第一个键，保持两端值。 */
function after(keys: Keys, t: number): number {
  let lo = 0;
  let hi = keys.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (keys[mid]!.t <= t) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

export function gainAt(keys: Keys | undefined, t: number): number {
  if (!keys?.length) return 1;
  const i = after(keys, t);
  if (!i) return keys[0]!.v;
  const a = keys[i - 1]!;
  const b = keys[i];
  return b ? a.v + (b.v - a.v) * ((t - a.t) / (b.t - a.t)) : a.v;
}

/** 中途开始、提前结束以及时间轴缩放都要在边界补插值，不能把曲线拉回第一键。 */
export function gainWindow(keys: Keys | undefined, from: number, to: number): AudioGainKey[] {
  if (!(to > from)) return [];
  const points = [{ t: from, v: gainAt(keys, from) }];
  for (const key of keys ?? []) if (key.t > from && key.t < to) points.push(key);
  points.push({ t: to, v: gainAt(keys, to) });
  return points;
}

export function gainKeyIndex(keys: Keys, t: number): number {
  const i = after(keys, t);
  if (i && Math.abs(keys[i - 1]!.t - t) < EPS) return i - 1;
  if (i < keys.length && Math.abs(keys[i]!.t - t) < EPS) return i;
  return -1;
}

/** 写一个键。给定序号时只移动这个键，不允许越过相邻键，也不能覆盖另一键。 */
export function setGainKey(keys: Keys, t: number, v: number, index = gainKeyIndex(keys, t)): AudioGainKey[] | null {
  if (!Number.isFinite(t) || !Number.isFinite(v) || !Number.isInteger(index) || index < -1 || index >= keys.length) return null;
  const next = [...keys];
  const value = Math.max(0, Math.min(2, v));
  if (index < 0) {
    if (next.length >= MAX_AUDIO_GAIN_KEYS) return null;
    next.splice(after(next, t), 0, { t, v: value });
  } else {
    const min = index > 0 ? Math.min(keys[index]!.t, keys[index - 1]!.t + GAP) : -Infinity;
    const max = index + 1 < keys.length ? Math.max(keys[index]!.t, keys[index + 1]!.t - GAP) : Infinity;
    next[index] = { t: Math.max(min, Math.min(max, t)), v: value };
  }
  return next;
}

/** 在斜线中间拆开，两段各拿到切点处的倍率。整条在切点一侧时，另一侧保持端值。 */
export function splitGainKeys(keys: Keys, at: number): [AudioGainKey[], AudioGainKey[]] {
  const left = keys.filter((k) => k.t <= at);
  const right = keys.filter((k) => k.t >= at).map((k) => ({ ...k, t: k.t - at }));
  const v = gainAt(keys, at);
  if (!left.length) left.push({ t: 0, v });
  else if (right.length && left.at(-1)!.t !== at) left.push({ t: at, v });
  if (!right.length || (keys[0]!.t < at && right[0]!.t > 0)) right.unshift({ t: 0, v });
  return [left, right];
}
