// 时间重映射的输入是父轴秒数，输出是局部秒数。速度写进相邻键，预览和导出仍走同一条映射曲线。
import { KEY_EPSILON, keyIndexAt, sampleTrack, type EaseEval } from './edit';
import { MAX_ANIMATION_DURATION, MAX_KEYS, type Layer } from './schema';

type Remap = NonNullable<Extract<Layer, { type: 'group' }>['remap']>;

/** 点中一个键时编辑其右侧段，末键编辑左侧段。 */
export function segmentAt(track: Remap, time: number): number {
  const i = keyIndexAt(track, time);
  if (i >= 0) return Math.min(i, track.keys.length - 2);
  return Math.max(-1, track.keys.findIndex((k) => k.t > time) - 1);
}

export function retimeSegment(track: Remap, i: number, speed: number): Remap | null {
  const a = track.keys[i];
  const b = track.keys[i + 1];
  if (!a || !b || !Number.isFinite(speed) || b.t <= a.t) return null;
  const value = a.v + speed * (b.t - a.t);
  if (value < -1e-9 || value > MAX_ANIMATION_DURATION + 1e-9) return null;
  const keys = [...track.keys];
  keys[i] = { t: a.t, v: a.v };
  keys[i + 1] = { ...b, v: Math.min(MAX_ANIMATION_DURATION, Math.max(0, value)) };
  return { keys };
}

/** 拖动或修改段长只改变父轴时刻，不改变采样值，不越过邻键。 */
export function moveRemapKey(track: Remap, i: number, t: number, start: number, end: number): Remap | null {
  const k = track.keys[i];
  if (!k || !Number.isFinite(t)) return null;
  const prev = track.keys[i - 1];
  const next = track.keys[i + 1];
  const min = Math.max(start, prev ? prev.t + KEY_EPSILON : start);
  const max = Math.min(end, next ? next.t - KEY_EPSILON : end);
  if (min > max) return null;
  const keys = [...track.keys];
  keys[i] = { ...k, t: Math.min(max, Math.max(min, t)) };
  return { keys };
}

/** 在播放头采样并只定格到下一个键。末键右侧没有可定格的区间。 */
export function freezeAt(track: Remap, t: number, ease: EaseEval): Remap | null {
  const i = segmentAt(track, t);
  const a = track.keys[i];
  const b = track.keys[i + 1];
  if (!a || !b || !Number.isFinite(t) || t >= b.t - KEY_EPSILON) return null;
  if (Math.abs(t - a.t) < KEY_EPSILON) return retimeSegment(track, i, 0);
  if (t < a.t || track.keys.length >= MAX_KEYS) return null;
  const v = Math.min(MAX_ANIMATION_DURATION, Math.max(0, sampleTrack(track, 0, t, ease)));
  if (!Number.isFinite(v)) return null;
  const keys = [...track.keys];
  // 三次曲线用 de Casteljau 细分，重新归一化左半段，避免改变已经播放的运动。
  if (Array.isArray(a.ease) && b.v !== a.v && v !== a.v) {
    const [x1, y1, x2, y2] = a.ease;
    const x = (t - a.t) / (b.t - a.t);
    const y = (v - a.v) / (b.v - a.v);
    // 纵坐标设成线性即可用同一个求值器反查曲线参数 u。
    const u = ease([x1, 1 / 3, x2, 2 / 3])(x);
    const left = (p: number, q: number) => u * (2 * (1 - u) * p + u * q);
    const controls: [number, number, number, number] = [u * x1 / x, u * y1 / y, left(x1, x2) / x, left(y1, y2) / y];
    if (!controls.every(Number.isFinite)) return null;
    keys[i] = { ...a, ease: controls };
  }
  keys.splice(i + 1, 1, { t, v }, { ...b, v });
  return { keys };
}
