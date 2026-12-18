// 逐字标题的时间公式和每个字的动作（纯函数，T-TPL-C074 直接测）。依据见 docs/templates/kinetic-title.md。
import type { PhaseWindow } from '../../_lib/src/timing';

export type CharMode = 'drop' | 'flip' | 'zoom' | 'type';
export const CHAR_MODES: readonly CharMode[] = ['drop', 'flip', 'zoom', 'type'];

/** 一个字在某一刻的样子：相对它静止时的位移（单位：这一行的字高）、缩放、转角（弧度）、不透明度 */
export interface CharPose {
  dx: number;
  dy: number;
  sx: number;
  sy: number;
  rot: number;
  alpha: number;
}

export const REST: Readonly<CharPose> = { dx: 0, dy: 0, sx: 1, sy: 1, rot: 0, alpha: 1 };
const HIDDEN: Readonly<CharPose> = { dx: 0, dy: 0, sx: 1, sy: 1, rot: 0, alpha: 0 };

/** 回弹（过冲约 10%），端点精确 */
export function backOut(p: number): number {
  if (p <= 0) return 0;
  if (p >= 1) return 1;
  const c = 1.70158;
  const q = p - 1;
  return 1 + (c + 1) * q * q * q + c * q * q;
}

/** 落地弹两下（Penner 的 bounceOut），端点精确 */
export function bounceOut(p: number): number {
  if (p <= 0) return 0;
  if (p >= 1) return 1;
  const n = 7.5625;
  const d = 2.75;
  if (p < 1 / d) return n * p * p;
  if (p < 2 / d) return n * (p - 1.5 / d) ** 2 + 0.75;
  if (p < 2.5 / d) return n * (p - 2.25 / d) ** 2 + 0.9375;
  return n * (p - 2.625 / d) ** 2 + 0.984375;
}

/** 落下的字从多高处开始（字高的倍数） */
export const DROP_HEIGHT = 2.5;
/** 掉出去的字一共下落多少字高 */
export const FALL_DEPTH = 6;
/** 每种进入方式“落定”（放音效）的位置：落下是第一次着地，翻转、放大是过冲的顶点，打字是一出现 */
export const LAND_AT: Readonly<Record<CharMode, number>> = { drop: 1 / 2.75, flip: 0.55, zoom: 0.55, type: 0 };

/**
 * 进入：p 是这个字自己的进度（0–1）。p ≤ 0 时看不见，p ≥ 1 时精确是静止的样子。
 * 落下：从上方 DROP_HEIGHT 字高处掉下、弹两下；翻转：绕水平轴从 90° 翻正（回弹）；放大：从 0 放大到 1（回弹）；打字：一下出现。
 */
export function charIn(mode: CharMode, p: number): CharPose {
  if (p <= 0) return HIDDEN;
  if (p >= 1) return REST;
  const appear = Math.min(1, p * 4);
  switch (mode) {
    case 'drop':
      return { dx: 0, dy: (1 - bounceOut(p)) * DROP_HEIGHT, sx: 1, sy: 1, rot: 0, alpha: appear };
    case 'flip': {
      const a = (1 - backOut(p)) * (Math.PI / 2);
      return { dx: 0, dy: 0, sx: 1, sy: Math.cos(a), rot: 0, alpha: appear };
    }
    case 'zoom': {
      const s = backOut(p);
      return { dx: 0, dy: 0, sx: s, sy: s, rot: 0, alpha: appear };
    }
    case 'type':
      return REST;
  }
}

/**
 * 退出：q 是这个字自己的进度（0–1）。q ≤ 0 时精确是静止的样子，q ≥ 1 时看不见。spin 是这个字掉落时转的方向和大小（−1–1，setup 里随机好）。
 * 落下：按重力加速掉出去、边掉边转，最后 40% 淡出；翻转：绕水平轴翻到 90°；放大：先略涨再缩到 0；打字：一下消失（像退格）。
 */
export function charOut(mode: CharMode, q: number, spin = 0): CharPose {
  if (q <= 0) return REST;
  if (q >= 1) return HIDDEN;
  switch (mode) {
    case 'drop':
      return { dx: spin * 0.4 * q, dy: -FALL_DEPTH * q * q, sx: 1, sy: 1, rot: spin * 0.9 * q * q, alpha: q < 0.6 ? 1 : (1 - q) / 0.4 };
    case 'flip': {
      const a = q * (Math.PI / 2);
      return { dx: 0, dy: 0, sx: 1, sy: Math.cos(a), rot: 0, alpha: 1 - q * q };
    }
    case 'zoom': {
      // backIn：先涨约 10% 再缩到 0
      const c = 1.70158;
      const s = Math.max(0, 1 - ((c + 1) * q * q * q - c * q * q));
      return { dx: 0, dy: 0, sx: s, sy: s, rot: 0, alpha: 1 - q * q * q };
    }
    case 'type':
      return HIDDEN;
  }
}

export interface Stagger {
  /** 第 i 个字开始动的时刻 */
  starts: number[];
  /** 每个字动多久（打字模式下也照这个算，只是动作是一下完成） */
  length: number;
}

/**
 * 时间窗里 n 个字依次开始：相邻两个字相隔 stagger 秒，但最多占时间窗的 70%，
 * 剩下的给每个字自己的动作，最后一个字正好在时间窗结束时落定（进入）或消失（退出）。
 */
export function stagger(n: number, win: PhaseWindow, step: number): Stagger {
  const span = Math.max(1e-4, win.end - win.start);
  const s = n > 1 ? Math.min(Math.max(0, step), (span * 0.7) / (n - 1)) : 0;
  const length = Math.max(1e-4, span - (n - 1) * s);
  return { starts: Array.from({ length: n }, (_, i) => win.start + i * s), length };
}

/** 第 i 个字在 t 时刻的进度（0–1） */
export function charProgress(t: number, st: Stagger, i: number): number {
  const s = st.starts[i] ?? 0;
  if (t <= s) return 0;
  // 容差：start + length 的浮点和可能比时间窗的终点小一点点，终点那一刻要精确是 1
  if (t >= s + st.length - 1e-9) return 1;
  return (t - s) / st.length;
}

/** 退出的顺序：打字模式从最后一个字往前退格，其余从第一个字开始 */
export function outOrder(mode: CharMode, n: number): number[] {
  const order = Array.from({ length: n }, (_, i) => i);
  return mode === 'type' ? order.reverse() : order;
}

export interface Block {
  /** 两行的字体像素大小（设计单位） */
  titleSize: number;
  subtitleSize: number;
  /** 整块的缩放（放不下时缩小） */
  fit: number;
  /** 两行之间的空隙（设计单位，缩放前） */
  gap: number;
  /** 整块缩放前的宽高（设计单位） */
  width: number;
  height: number;
}

/**
 * 两行的版式：标题在上、副标题在下居中，中间空 3 个标题字体像素；宽高超出舞台减去边距时整体缩小。
 * 宽度单位都是设计单位（字体像素 × size）。
 */
export function titleBlock(
  stage: { width: number; height: number },
  titleSize: number,
  subtitleRatio: number,
  title: { width: number; height: number } | null,
  subtitle: { width: number; height: number } | null,
  margin: number,
): Block {
  const subtitleSize = titleSize * subtitleRatio;
  const gap = title && subtitle ? 3 * titleSize : 0;
  const width = Math.max(title?.width ?? 0, subtitle?.width ?? 0);
  const height = (title?.height ?? 0) + (subtitle?.height ?? 0) + gap;
  const fit = Math.max(0.05, Math.min(1, (stage.width - 2 * margin) / Math.max(1, width), (stage.height - 2 * margin) / Math.max(1, height)));
  return { titleSize, subtitleSize, fit, gap, width, height };
}
