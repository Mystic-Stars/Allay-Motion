import { lerpKeys, refFrameAt, timeAtRef } from '../../_lib/src/ref-track';
import type { Windows } from '../../_lib/src/timing';

export const MAX_VALUE = 9_999_999;
export const MAX_CHARS = 9;
const SEG = { inStart: 1, inEnd: 18, outStart: 142, outEnd: 149 };
const clock = (win: Windows) => ({ ...win, out: { start: win.out.start, end: win.duration } });
export const refTime = (t: number, win: Windows) => refFrameAt(t, clock(win), SEG) / 60;
export const fromRef = (r: number, win: Windows) => timeAtRef(r * 60, clock(win), SEG);
export const frameTime = (t: number, fps: number) => Math.round(t * fps) / fps;
export const clampValue = (v: number) => Number.isFinite(v) ? Math.min(MAX_VALUE, Math.max(0, Math.round(v))) : 0;

export function formatValue(v: number, separators: boolean): string {
  const s = String(clampValue(v));
  if (!separators) return s;
  let out = '';
  for (let i = 0; i < s.length; i++) {
    if (i > 0 && (s.length - i) % 3 === 0) out += ',';
    out += s[i];
  }
  return out;
}

export interface CountWindow { start: number; end: number }
export function countWindow(win: Windows): CountWindow {
  return { start: fromRef(17.25 / 60, win), end: fromRef(122 / 60, win) };
}

// 匀速外推到 122.25 帧，122 帧就锁定，叠化时沿用同一条曲线，避免相邻帧取整误差。
function runningValue(t: number, win: CountWindow, from: number, to: number, ease: (p: number) => number) {
  const p = (t - win.start) / (win.end - win.start) * (104.75 / 105);
  const k = Math.min(1, Math.max(0, ease(Math.max(0, Math.min(1, p)))));
  return clampValue(from + (to - from) * k);
}

export function valueAt(t: number, win: CountWindow, from: number, to: number, ease: (p: number) => number) {
  if (t <= win.start) return clampValue(from);
  if (t >= win.end - 1e-9) return clampValue(to);
  return runningValue(t, win, clampValue(from), clampValue(to), ease);
}

export function ghostAt(t: number, count: CountWindow, fps: number) {
  return Math.round(t * fps) === Math.ceil(count.end * fps - 1e-6) ? 0.5 : 0;
}

export function ghostValue(t: number, count: CountWindow, from: number, to: number, ease: (p: number) => number, fps: number) {
  return runningValue(frameTime(t, fps), count, from, to, ease);
}

export function charReveal(t: number, win: Windows, i: number): number {
  return lerpKeys([[0, 0], [1, 0.39], [2, 0.66], [3, 0.84], [4, 0.95], [5, 1]], refTime(t, win) * 60 - 1.75 * i - 2);
}

export function liftAt(f: number) {
  // 末点精确归零，避免插值产生负的尾数。
  if (f >= 39) return 0;
  return lerpKeys([
    [1, 73], [4, 55.5], [5, 50.4], [6, 45.3], [7, 41.1], [8, 37.2], [9, 33.8],
    [10, 30.7], [11, 27.7], [12, 25], [13, 22.5], [14, 20.3], [15, 18.2], [16, 16.3],
    [17, 14.6], [18, 13.1], [19, 11.7], [20, 10.3], [22, 8.2], [24, 6.2], [26, 4.6],
    [28, 3.35], [30, 2.3], [32, 1.5], [34, 0.85], [36, 0.4], [39, 0],
  ], f);
}

export function opacityAt(t: number, win: Windows): number {
  if (t * 2 <= win.in.start || t >= win.duration - (win.duration - win.out.end) / 2) return 0;
  return lerpKeys([
    [3, 0], [4, 0.044], [6, 0.135], [8, 0.235], [10, 0.34], [12, 0.444], [14, 0.55],
    [16, 0.636], [18, 0.704], [20, 0.77], [22, 0.83], [25, 0.893], [28, 0.953],
    [31, 0.98], [35, 1], [143, 1], [144, 0.85], [145, 0.64], [146, 0.44], [147, 0.26], [148, 0.12], [149, 0],
  ], refTime(t, win) * 60);
}

// 框在整行淡入的基础上另有一段显现，先变宽再略微回弹。
export function boxAt(t: number, win: Windows): { opacity: number; width: number } {
  if (t <= win.in.start || t >= win.duration) return { opacity: 0, width: 1 };
  const frame = refTime(t, win) * 60;
  const r = Math.abs(frame - Math.round(frame)) < 1e-9 ? Math.round(frame) : frame;
  const opacity = lerpKeys([[6, 0], [7, 0.29], [8, 0.47], [10, 0.72], [12, 0.85], [16, 0.98], [18, 1]], r);
  const width = lerpKeys([[6, 0.48], [7, 0.56], [8, 0.66], [9, 0.745], [10, 0.825], [11, 0.89], [12, 0.935], [13, 0.963], [14, 0.978], [16, 0.994], [18, 1], [22, 1.006], [29, 1]], r);
  return { opacity, width };
}

export function screenLayout(width: number, digitsHeight: number) {
  return { width: width + 212, height: digitsHeight + 115.5, left: 1.2 - width / 2, top: digitsHeight / 2 + 1.5 };
}
