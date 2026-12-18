// 计数器的版式和时间公式（纯函数，T-TPL-C075 直接测）。坐标是界面像素、y 向下；依据见 docs/templates/counter.md。

/** 物品图标的边长（物品格子里的 16 × 16） */
export const ITEM_SIZE = 16;
/** 物品栏里的物品数量：右边对齐到图标左边 + 17（游戏里是 x + 19 − 2 − 宽度），上边在图标上边 + 9（y + 6 + 3） */
export const COUNT_RIGHT = 17;
export const COUNT_TOP = 9;
/** “图标旁边”版式：数字放大 2 倍（和图标一样高），离图标 4 个界面像素 */
export const BESIDE_SCALE = 2;
export const BESIDE_GAP = 4;
/** 参数的取值范围（manifest 里 from、to 的 min / max） */
export const MIN_VALUE = -999_999;
export const MAX_VALUE = 9_999_999;
/** 每一段里数字滚动占的比例：先停一下，再滚到下一个停点（滚动在段末到达） */
export const ROLL_SHARE = 0.65;
/** 图标弹一下：普通的停点和最后一次的时长（秒）与幅度（相对图标大小） */
export const TICK_POP = { duration: 0.22, amplitude: 0.2 } as const;
export const DONE_POP = { duration: 0.4, amplitude: 0.38 } as const;
/** 弹一下时数字往上跳的界面像素（按字号的倍数再放大） */
export const HOP = 1.5;

export type CounterLayout = 'slot' | 'beside';

/** 整数夹在参数范围里（不合法时取 fallback） */
export function clampValue(v: number, fallback: number): number {
  if (!Number.isFinite(v)) return fallback;
  return Math.min(MAX_VALUE, Math.max(MIN_VALUE, Math.round(v)));
}

/** 数字 → 文字：负号加数字，grouping 时每三位加一个逗号 */
export function formatCount(v: number, grouping: boolean): string {
  const digits = String(Math.abs(Math.trunc(v)));
  const body = grouping ? digits.replace(/\B(?=(\d{3})+(?!\d))/g, ',') : digits;
  return (v < 0 ? '-' : '') + body;
}

/** from 到 to 之间 steps 个中途停点，连同两端共 steps + 2 个值；停点在线性等分处取整 */
export function stopValues(from: number, to: number, steps: number): number[] {
  const legs = Math.max(0, Math.floor(steps)) + 1;
  const out = [from];
  for (let k = 1; k < legs; k++) out.push(Math.round(from + ((to - from) * k) / legs));
  out.push(to);
  return out;
}

export interface Leg {
  /** 这一段滚动的起止时刻 */
  rollStart: number;
  rollEnd: number;
  from: number;
  to: number;
}

export interface Beat {
  /** 到达停点的时刻（图标弹一下、tick 音） */
  at: number;
  value: number;
  /** 最后一次（到达 to：done 音、大一点的弹跳、换完成色） */
  final: boolean;
}

export interface CounterPlan {
  legs: Leg[];
  beats: Beat[];
}

/**
 * [start, end]（计数阶段）平分成 steps + 1 段；每段先停 (1 − ROLL_SHARE)，再用 ROLL_SHARE 滚到下一个停点，
 * 正好在段末到达。最后一次到达在 end。
 */
export function counterPlan(start: number, end: number, from: number, to: number, steps: number): CounterPlan {
  const values = stopValues(from, to, steps);
  const legsN = values.length - 1;
  const span = Math.max(0, end - start) / legsN;
  const legs: Leg[] = [];
  const beats: Beat[] = [];
  for (let k = 0; k < legsN; k++) {
    const rollEnd = k === legsN - 1 ? end : start + span * (k + 1);
    legs.push({ rollStart: rollEnd - span * ROLL_SHARE, rollEnd, from: values[k]!, to: values[k + 1]! });
    beats.push({ at: rollEnd, value: values[k + 1]!, final: k === legsN - 1 });
  }
  return { legs, beats };
}

const cubicOut = (p: number): number => 1 - (1 - p) ** 3;

/** 一段里的数字：按缓出的进度一格一格数，到段末正好是 to（朝 from 的方向取整，数字不会提前到） */
export function rollValue(from: number, to: number, p: number): number {
  if (p <= 0) return from;
  if (p >= 1) return to;
  const d = to - from;
  return from + Math.sign(d) * Math.floor(Math.abs(d) * cubicOut(p));
}

/** t 时刻显示的数：第一段开始前是 from，之后按所在的段滚，最后一段之后是 to */
export function valueAt(t: number, plan: CounterPlan, from: number): number {
  let v = from;
  for (const leg of plan.legs) {
    if (t < leg.rollStart) return v;
    if (t < leg.rollEnd) return rollValue(leg.from, leg.to, (t - leg.rollStart) / (leg.rollEnd - leg.rollStart));
    v = leg.to;
  }
  return v;
}

/** 弹一下的形状：p 从 0 到 1，两端是 0，峰值约 1（在 p ≈ 0.35） */
export function popCurve(p: number): number {
  if (p <= 0 || p >= 1) return 0;
  return (Math.sin(Math.PI * p) * (1 - p)) / 0.58;
}

/** t 时刻各次弹跳叠加的量（相对图标大小）；数字的跳动也按它算 */
export function popAt(t: number, beats: readonly Beat[]): number {
  let s = 0;
  for (const b of beats) {
    const pop = b.final ? DONE_POP : TICK_POP;
    const u = t - b.at;
    if (u > 0 && u < pop.duration) s += pop.amplitude * popCurve(u / pop.duration);
  }
  return s;
}

/** 一串字的前进宽度之和（adv 里没有的字按 fallback） */
export function stringAdvance(s: string, adv: Readonly<Record<string, number>>, fallback = 0): number {
  let w = 0;
  for (const ch of s) w += adv[ch] ?? fallback;
  return w;
}

export interface CounterBox {
  /** 整组（图标加数字）的宽高 */
  width: number;
  height: number;
  /** 图标左上角相对这一组左上角的坐标 */
  iconX: number;
  iconY: number;
  /** 文字：slot 版式是右边对齐的 x（textAnchor = 'right'），beside 是左边的 x；top 是文字上边 */
  textX: number;
  textTop: number;
  textAnchor: 'left' | 'right';
}

/**
 * 图标和数字合在一起的外接框。textWidth 是最宽时文字的前进宽度、lineH 是一行字的高度（都按界面像素，已乘字号）。
 * slot：数字右边对齐到图标的 x + 17、上边在 y + 9，宽了往左伸（游戏里就是这样盖住图标的）；
 * beside：数字在图标右边 4 个界面像素，和图标竖直居中。阴影向右下多 1 个字体像素。
 */
export function counterBox(layout: CounterLayout, textWidth: number, lineH: number, shadow: number): CounterBox {
  if (layout === 'beside') {
    const h = Math.max(ITEM_SIZE, lineH + shadow);
    const iconY = (h - ITEM_SIZE) / 2;
    return {
      width: ITEM_SIZE + BESIDE_GAP + textWidth + shadow,
      height: h,
      iconX: 0,
      iconY,
      textX: ITEM_SIZE + BESIDE_GAP,
      textTop: iconY + ITEM_SIZE / 2 - lineH / 2,
      textAnchor: 'left',
    };
  }
  const left = Math.min(0, COUNT_RIGHT - textWidth);
  const right = Math.max(ITEM_SIZE, COUNT_RIGHT + shadow);
  const bottom = Math.max(ITEM_SIZE, COUNT_TOP + lineH + shadow);
  return { width: right - left, height: bottom, iconX: 0 - left, iconY: 0, textX: COUNT_RIGHT - left, textTop: COUNT_TOP, textAnchor: 'right' };
}
