// 整条轨道自动平滑（docs/animation-editor.md 6.6）：匀速的段换成贝塞尔缓动，曲线经过每个关键帧、速度连续。
// 每段按三次 Hermite 算两端速度，速度取保形的三次插值（Fritsch–Carlson / PCHIP）：不会超出两端的值，停留段不动。
// 控制点的横坐标固定在 1/3、2/3，时间就是均匀的，纵坐标直接对应两端速度；存的是现有的 ease，不改文件格式。
import type { EaseEval, KeyRef } from './edit';
import { KEY_EPSILON } from './edit';
import { cloneJson } from './share';
import { resolveDoc } from './resolve';
import { isKeyed, type AnimEasing, type AnimationDoc, type TrackLoop } from './schema';

/** stop：曲线从静止起、到静止止；keep：首尾两端保持那一段本来的速度（镜头切进来时东西已经在动） */
export const SMOOTH_ENDS = ['stop', 'keep'] as const;
export type SmoothEnds = (typeof SMOOTH_ENDS)[number];

const X1 = 0.3333;
const X2 = 0.6667;
/** 上一次平滑写的段：关键帧改过之后再平滑一次时重新算 */
const isOwn = (ease: AnimEasing | undefined) => Array.isArray(ease) && ease[0] === X1 && ease[2] === X2;
const isLinear = (ease: AnimEasing | undefined) => ease === undefined || ease === 'linear' || isOwn(ease);

interface Key { t: number; v: number; ease?: AnimEasing | undefined }

/** 每一段的新缓动；不用改的段是 null。pick(i) 说第 i 段要不要平滑 */
export function smoothEases(keys: readonly Key[], loop: TrackLoop | undefined, pick: (segment: number) => boolean, ends: SmoothEnds, evaluate: EaseEval): (AnimEasing | null)[] {
  const n = keys.length - 1;
  const h = Array.from({ length: Math.max(0, n) }, (_, i) => keys[i + 1]!.t - keys[i]!.t);
  const d = h.map((span, i) => (keys[i + 1]!.v - keys[i]!.v) / span);
  const smooth = h.map((_, i) => pick(i) && d[i] !== 0 && isLinear(keys[i]!.ease));
  // 首尾接得上的循环：接缝当成中间的关键帧。来回的在接缝处掉头，速度是 0
  const modes = [loop?.before, loop?.after];
  const seam = modes.includes('accumulate') || (modes.includes('repeat') && keys[0]!.v === keys[n]!.v);
  const turn = modes.includes('pingpong');

  /** 不平滑的那一段在一端的速度 */
  const fixed = (i: number, atEnd: boolean): number => {
    const ease = keys[i]!.ease;
    if (d[i] === 0 || ease === 'hold') return 0;
    if (isLinear(ease) && !isOwn(ease)) return d[i]!;
    const f = evaluate(ease);
    return d[i]! * (atEnd ? (1 - f(1 - 1e-4)) / 1e-4 : f(1e-4) / 1e-4);
  };
  /** 不冲过头的上限：和这一段同向，不超过平均速度的三倍 */
  const limit = (m: number, i: number) => (m * d[i]! <= 0 ? 0 : Math.sign(m) * Math.min(Math.abs(m), 3 * Math.abs(d[i]!)));

  /** 第 i 段在一端的速度；key 是这一端的关键帧 */
  const speed = (i: number, atEnd: boolean): number => {
    const key = atEnd ? i + 1 : i;
    const edge = key === 0 || key === n;
    if (edge && !seam) {
      if (turn || ends === 'stop') return 0;
      // 单侧三点差分；只有一段时就是匀速
      const j = atEnd ? i - 1 : i + 1;
      return n === 1 ? d[i]! : limit(((2 * h[i]! + h[j]!) * d[i]! - h[i]! * d[j]!) / (h[i]! + h[j]!), i);
    }
    const j = (atEnd ? i + 1 : i - 1 + n) % n;
    if (!smooth[j]) return limit(fixed(j, !atEnd), i);
    if (d[i]! * d[j]! <= 0) return 0;
    const own = 2 * h[j]! + h[i]!;
    const other = h[j]! + 2 * h[i]!;
    return (own + other) / (own / d[i]! + other / d[j]!);
  };
  // + 0：不留 −0
  const round = (x: number) => Math.round(x * 10000) / 10000 + 0;
  return smooth.map((on, i) => {
    if (!on) return null;
    const ease: AnimEasing = [X1, round((speed(i, false) / d[i]!) * X1), X2, round(1 - (speed(i, true) / d[i]!) * (1 - X2))];
    const same = ease[1] === X1 && ease[3] === X2 ? undefined : ease;
    return JSON.stringify(same) === JSON.stringify(keys[i]!.ease === 'linear' ? undefined : keys[i]!.ease) ? null : (same ?? 'linear');
  });
}

/**
 * 平滑这些关键帧所在的轨道：两端都在 refs 里的段才动，曲线照整条轨道算。
 * 绑定到参数的关键帧按参数的默认值算；锁定的、链接着的跳过。没有一段要改时返回 null
 */
export function smoothTracks(doc: AnimationDoc, refs: readonly KeyRef[], ends: SmoothEnds, evaluate: EaseEval): AnimationDoc | null {
  const next = cloneJson(doc);
  const values = new Map(resolveDoc(doc).layers.map((l) => [l.id, l.props]));
  const groups = new Map<string, KeyRef[]>();
  for (const r of refs) {
    const id = `${r.layer}\u0000${r.prop}`;
    groups.set(id, [...(groups.get(id) ?? []), r]);
  }
  let changed = false;
  for (const list of groups.values()) {
    const { layer: id, prop } = list[0]!;
    const layer = next.layers.find((l) => l.id === id);
    const track = layer?.props[prop];
    const resolved = values.get(id)?.[prop];
    if (!layer || layer.locked || layer.links?.[prop] || !isKeyed(track) || typeof resolved !== 'object' || track.keys.length < 2) continue;
    const picked = track.keys.map((k) => list.some((r) => Math.abs(r.t - k.t) < KEY_EPSILON));
    const eases = smoothEases(track.keys.map((k, i) => ({ t: k.t, v: resolved.keys[i]!.v, ease: k.ease })), track.loop, (i) => picked[i]! && picked[i + 1]!, ends, evaluate);
    for (const [i, ease] of eases.entries()) {
      if (ease === null) continue;
      if (ease === 'linear') delete track.keys[i]!.ease;
      else track.keys[i]!.ease = ease;
      changed = true;
    }
  }
  return changed ? next : null;
}
