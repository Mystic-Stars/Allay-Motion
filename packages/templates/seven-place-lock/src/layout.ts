// C138 七位锁存屏的纯函数：读数、千位分隔、打字进场、计数窗（docs/templates/seven-place-lock.md）。
// 节奏按参考片逐帧量（60 fps，2.5 s，150 帧）：第 3–16 帧字符在终点位置上逐个冒出来（约 1.75 帧一个，先小后大），
// 文字和框一起淡入，框从约 0.78 倍宽长到原宽；第 17.25–122 帧匀速计数（每帧约 3,150）；到达终值那一帧，照原速再数一帧的读数半透明地叠在上面；
// 第 142–149 帧淡出。进入、停留、退出三段各自按比例换算成参考片的秒数。
import type { Windows } from '../../_lib/src/timing';

export const MAX_VALUE = 9_999_999;
/** 最多几个字符：七位数字 + 两个分隔符 */
export const MAX_CHARS = 9;
/** 参考片三段的分界（秒）：第 18 帧进入结束、第 142 帧开始淡出、第 149 帧淡完 */
const REF_IN_START = 1 / 60;
const REF_IN_END = 18 / 60;
const REF_OUT_START = 142 / 60;
const REF_OUT_END = 149 / 60;
/** 计数的起止（参考片秒数） */
const REF_COUNT_START = 17.25 / 60;
const REF_COUNT_END = 122 / 60;

export const clampValue = (v: number): number => (Number.isFinite(v) ? Math.min(MAX_VALUE, Math.max(0, Math.round(v))) : 0);

/** 读数的文字：不补前导零；separators 时每三位一个逗号 */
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

/** 这一刻对应参考片的秒数（三段各自线性换算） */
export function refTime(t: number, win: Windows): number {
  if (t <= win.in.end) return REF_IN_START + ((t - win.in.start) / (win.in.end - win.in.start)) * (REF_IN_END - REF_IN_START);
  if (t <= win.out.start) {
    const hl = win.out.start - win.in.end;
    return hl > 0 ? REF_IN_END + ((t - win.in.end) / hl) * (REF_OUT_START - REF_IN_END) : REF_IN_END;
  }
  return REF_OUT_START + ((t - win.out.start) / (win.out.end - win.out.start)) * (REF_OUT_END - REF_OUT_START);
}

/** 参考片的秒数换成这一次的时刻（refTime 的反函数） */
export function fromRef(r: number, win: Windows): number {
  if (r <= REF_IN_END) return win.in.start + ((r - REF_IN_START) / (REF_IN_END - REF_IN_START)) * (win.in.end - win.in.start);
  if (r <= REF_OUT_START) return win.in.end + ((r - REF_IN_END) / (REF_OUT_START - REF_IN_END)) * (win.out.start - win.in.end);
  return win.out.start + ((r - REF_OUT_START) / (REF_OUT_END - REF_OUT_START)) * (win.out.end - win.out.start);
}

export interface CountWindow {
  start: number;
  end: number;
}

/** 计数窗：参考片第 17.25 帧到第 122 帧 */
export function countWindow(win: Windows): CountWindow {
  const start = fromRef(REF_COUNT_START, win);
  return { start, end: Math.max(start + 1e-3, fromRef(REF_COUNT_END, win)) };
}

/** t 吸附到最近的帧时刻：同一帧的子帧（最多偏半帧）都落到同一个帧时刻 */
export const frameTime = (t: number, fps: number): number => Math.round(t * fps) / fps;

/** t 时刻的读数（整数）。两端精确是初值、终值；ease 默认线性（参考片匀速） */
export function valueAt(t: number, win: CountWindow, from: number, to: number, ease: (x: number) => number): number {
  const a = clampValue(from);
  const b = clampValue(to);
  if (t <= win.start) return a;
  if (t >= win.end) return b;
  const e = Math.min(1, Math.max(0, ease((t - win.start) / (win.end - win.start))));
  return a + Math.round((b - a) * e);
}

/**
 * 打字进场：第 i 个字符在参考片第 3 + 1.75·i 帧冒出来，先是约 0.4 倍大，2 帧后长到原大。
 * 返回第 i 个字符的大小（0 表示还没出现）
 */
export function charReveal(t: number, win: Windows, i: number): number {
  const r = refTime(t, win) * 60;
  const a = 3 + 1.75 * i;
  if (r < a) return 0;
  const p = Math.min(1, (r - a) / 2);
  return 0.4 + 0.6 * p;
}

/** 文字的不透明度：第 3–17 帧线性淡入，第 142–149 帧线性淡出 */
export function opacityAt(t: number, win: Windows): number {
  if (t <= win.in.start || t >= win.out.end) return 0;
  const r = refTime(t, win) * 60;
  const fadeIn = Math.min(1, Math.max(0, (r - 3) / 14));
  const fadeOut = r <= 142 ? 1 : Math.max(0, 1 - (r - 142) / 7);
  return fadeIn * fadeOut;
}

/** 框的不透明度和宽度倍数：第 7–17 帧淡入，第 8–14 帧从 0.78 倍宽长到原宽（以框的中心为准） */
export function boxAt(t: number, win: Windows): { opacity: number; width: number } {
  if (t <= win.in.start || t >= win.out.end) return { opacity: 0, width: 1 };
  const r = refTime(t, win) * 60;
  const fadeIn = Math.min(1, Math.max(0, (r - 7) / 10));
  const fadeOut = r <= 142 ? 1 : Math.max(0, 1 - (r - 142) / 7);
  const g = Math.min(1, Math.max(0, (r - 8) / 6));
  return { opacity: fadeIn * fadeOut, width: 0.78 + 0.22 * (1 - (1 - g) ** 2) };
}

/** 到达终值的那一帧（参考片第 122 帧），照原速再数一帧的读数半透明地叠在新读数上（左边对齐）：返回它的不透明度倍数（0 表示不画） */
export function ghostAt(t: number, count: CountWindow, fps: number): number {
  const f = Math.round(t * fps);
  const arrive = Math.ceil(count.end * fps - 1e-6);
  return f === arrive ? 0.5 : 0;
}

/** 到达终值那一帧叠的读数：前一帧的读数再按前两帧的差往前数一帧（不夹到终值） */
export function ghostValue(t: number, count: CountWindow, from: number, to: number, ease: (x: number) => number, fps: number): number {
  const a = valueAt(t - 1 / fps, count, from, to, ease);
  const b = valueAt(t - 2 / fps, count, from, to, ease);
  return clampValue(a + (a - b));
}
