// 蛋糕庆祝的几何、版式和分段时间（纯函数，T-TPL-C097 直接测）。依据见 docs/templates/cake-celebrate.md。
// 单位：“方块像素”是一格的 1/16；方块坐标原点在方块中心、+x 东、+y 上、+z 南（朝向默认相机），同 _lib/block-box。

/** 蛋糕：x、z 从 1 到 15，y 从 0 到 8（方块像素）；每吃一口西边（−x）少 2 像素，一共 7 口 */
export const CAKE_MIN = 1;
export const CAKE_MAX = 15;
export const CAKE_H = 8;
export const BITE = 2;
export const BITES = 7;

/** 吃了 bites 口之后蛋糕的 x 范围（方块像素，0–16）；吃完 7 口时是 null */
export function cakeSpan(bites: number): [number, number] | null {
  const b = Math.max(0, Math.floor(bites));
  if (b >= BITES) return null;
  return [CAKE_MIN + BITE * b, CAKE_MAX];
}

/**
 * 一格放 1–4 根蜡烛时各根的柱子（from、to，方块像素），照游戏的 template_candle、template_two_candles……
 * 摆在蛋糕顶上时整体抬高 8 像素（同 template_cake_with_candle 的那一根）。
 */
export const CANDLE_LAYOUTS: readonly (readonly (readonly [readonly [number, number, number], readonly [number, number, number]])[])[] = [
  [[[7, 0, 7], [9, 6, 9]]],
  [[[5, 0, 7], [7, 5, 9]], [[9, 0, 6], [11, 6, 8]]],
  [[[7, 0, 9], [9, 3, 11]], [[5, 0, 7], [7, 5, 9]], [[8, 0, 6], [10, 6, 8]]],
  [[[6, 0, 8], [8, 3, 10]], [[9, 0, 8], [11, 5, 10]], [[5, 0, 5], [7, 5, 7]], [[8, 0, 5], [10, 6, 7]]],
];

export interface Candle {
  /** 柱子中心（方块像素，相对方块中心；y 从蛋糕底面算） */
  x: number;
  z: number;
  /** 柱子的高（像素）和顶面的 y */
  height: number;
  top: number;
}

export function candles(count: number): Candle[] {
  const n = Math.min(4, Math.max(1, Math.round(count)));
  return CANDLE_LAYOUTS[n - 1]!.map(([from, to]) => ({
    x: (from[0] + to[0]) / 2 - 8,
    z: (from[2] + to[2]) / 2 - 8,
    height: to[1] - from[1],
    top: CAKE_H + to[1],
  }));
}

/** 方块模型的默认贴图坐标（像素，[u0, v0, u1, v1]，v 从上往下）：照游戏按面的朝向从 from、to 推出 */
export function faceUv(face: 'up' | 'down' | 'north' | 'south' | 'east' | 'west', from: readonly number[], to: readonly number[]): [number, number, number, number] {
  const [x0 = 0, y0 = 0, z0 = 0] = from;
  const [x1 = 16, y1 = 16, z1 = 16] = to;
  switch (face) {
    case 'up':
      return [x0, z0, x1, z1];
    case 'down':
      return [x0, 16 - z1, x1, 16 - z0];
    case 'north':
      return [16 - x1, 16 - y1, 16 - x0, 16 - y0];
    case 'south':
      return [x0, 16 - y1, x1, 16 - y0];
    case 'east':
      return [16 - z1, 16 - y1, 16 - z0, 16 - y0];
    default:
      return [z0, 16 - y1, z1, 16 - y0];
  }
}

/** 俯视角和默认的侧转角（弧度）：看得见顶面、南面和西面（吃掉的那一边） */
export const PITCH = 0.5;
export const YAW = 0.6;

/** 方块里的一点 p（像素）经侧转 yaw、俯视 pitch、缩放 k、平移到 origin 后的舞台坐标（px 是一个像素的设计单位） */
export function worldPoint(p: readonly number[], px: number, yaw: number, pitch: number, k: number, origin: readonly number[]): [number, number, number] {
  const [x = 0, y = 0, z = 0] = p;
  const cy = Math.cos(yaw);
  const sy = Math.sin(yaw);
  const x1 = x * cy + z * sy;
  const z1 = -x * sy + z * cy;
  const cp = Math.cos(pitch);
  const sp = Math.sin(pitch);
  const y2 = y * cp - z1 * sp;
  const z2 = y * sp + z1 * cp;
  const [ox = 0, oy = 0, oz = 0] = origin;
  return [ox + x1 * px * k, oy + y2 * px * k, oz + z2 * px * k];
}

/** 一行字的高（字体像素，含阴影）；字号 = 方块像素 × TEXT_SCALE */
export const TEXT_LINE = 9;
export const TEXT_SCALE = 0.55;
/** 蛋糕画面上占的范围（方块像素，相对蛋糕底面中心）：上到火苗（约 18），下到俯视后前角（约 −5），左右约 ±11 */
export const ABOVE = 19;
export const BELOW = 6;
export const HALF_W = 11;
export const GAP = 2;

export interface CakeLayout {
  /** 一个方块像素的设计单位 */
  px: number;
  /** 蛋糕底面中心的舞台 y */
  baseY: number;
  textY: number;
  textSize: number;
}

/** 蛋糕宽 = 短边 × size；蛋糕、火苗、文字作为一整块竖直居中，四周空短边的 margin；放不下时缩小 */
export function cakeLayout(stageW: number, stageH: number, size: number, hasText: boolean, margin = 0.06): CakeLayout {
  const short = Math.min(stageW, stageH);
  const m = short * margin;
  const textPx = hasText ? GAP + TEXT_LINE * TEXT_SCALE : 0;
  const want = (short * size) / (CAKE_MAX - CAKE_MIN);
  const px = Math.max(0.1, Math.min(want, (stageH - 2 * m) / (ABOVE + BELOW + textPx), (stageW - 2 * m) / (2 * HALF_W)));
  const blockH = (ABOVE + BELOW + textPx) * px;
  const top = blockH / 2;
  const baseY = top - ABOVE * px;
  const textSize = px * TEXT_SCALE;
  return { px, baseY, textSize, textY: baseY - BELOW * px - GAP * px - (TEXT_LINE * textSize) / 2 };
}

export type Mode = 'candles' | 'eat';
export const MODES: readonly Mode[] = ['candles', 'eat'];
export const toMode = (v: unknown): Mode => MODES.find((m) => m === v) ?? 'candles';

export const CANDLE_COLORS = [
  'plain', 'white', 'orange', 'magenta', 'light_blue', 'yellow', 'lime', 'pink', 'gray', 'light_gray', 'cyan', 'purple', 'blue', 'brown', 'green', 'red', 'black',
] as const;
export const candleTexture = (color: string, lit: boolean): string => `minecraft:block/${color === 'plain' ? '' : `${color}_`}candle${lit ? '_lit' : ''}`;
export const toCandleColor = (v: unknown): string => CANDLE_COLORS.find((c) => c === v) ?? 'pink';
/** 没有贴图时蜡烛的颜色（染料色，plain 是原色蜡烛的米黄） */
export const CANDLE_PLAIN: Readonly<Record<string, string>> = {
  plain: '#E3C99A', white: '#E9ECEC', orange: '#F07613', magenta: '#BD44B3', light_blue: '#3AAFD9', yellow: '#F8C527', lime: '#70B919', pink: '#ED8DAC',
  gray: '#3E4447', light_gray: '#8E8E86', cyan: '#158991', purple: '#792AAC', blue: '#35399D', brown: '#724728', green: '#546D1B', red: '#A12722', black: '#141519',
};
/** 没有贴图时蛋糕各面的颜色（看着接近的近似值） */
export const CAKE_PLAIN = { top: '#F3EEE8', side: '#E8D7C0', bottom: '#9C6339', inner: '#D9A066' } as const;

/** p 在 [a, b] 里的进度，两端精确 */
export function sub(p: number, range: readonly [number, number]): number {
  const [a, b] = range;
  if (p <= a) return 0;
  if (p >= b) return 1;
  return (p - a) / (b - a);
}
export const cubicOut = (p: number): number => (p <= 0 ? 0 : p >= 1 ? 1 : 1 - (1 - p) ** 3);
export function backIn(p: number): number {
  if (p <= 0) return 0;
  if (p >= 1) return 1;
  const c = 1.70158;
  return (c + 1) * p * p * p - c * p * p;
}
/** 落地弹两下（标准的 bounceOut），两端精确 */
export function bounceOut(p: number): number {
  if (p <= 0) return 0;
  if (p >= 1) return 1;
  const n = 7.5625;
  const d = 2.75;
  if (p < 1 / d) return n * p * p;
  if (p < 2 / d) return n * (p -= 1.5 / d) * p + 0.75;
  if (p < 2.5 / d) return n * (p -= 2.25 / d) * p + 0.9375;
  return n * (p -= 2.625 / d) * p + 0.984375;
}

/** 进入阶段：蛋糕落下（0–0.35）；点蜡烛时接着一根根插上（0.35–0.65）、一根根点亮（0.65–1）。吃掉时整段都是落下 */
export const FALL = [0, 0.35] as const;
export const PLACE = [0.35, 0.65] as const;
export const LIGHT = [0.65, 1] as const;
/** 吃掉：停留阶段的前 85% 里均匀地吃 7 口 */
export const EAT_SHARE = 0.85;

/** n 件事在 [a, b] 里依次发生的时刻（第 i 件在 a + (i + 0.5) / n × (b − a)） */
export function evenTimes(n: number, a: number, b: number): number[] {
  return Array.from({ length: n }, (_, i) => a + ((i + 0.5) / n) * (b - a));
}

/** 落下的进度（0–1）在“吃掉”模式里占进入阶段的整段 */
export function fallRange(mode: Mode): readonly [number, number] {
  return mode === 'eat' ? [0, 1] : FALL;
}

/** 第 i 根蜡烛插上的进度（0–1）：从 4 像素高处落下来 */
export function candleDrop(pin: number, i: number, n: number): number {
  const slot = (PLACE[1] - PLACE[0]) / n;
  const a = PLACE[0] + slot * i;
  return cubicOut(sub(pin, [a, a + slot * 0.9]));
}

/** 第 i 根蜡烛点亮的时刻（进入阶段的进度） */
export function lightAt(i: number, n: number): number {
  return LIGHT[0] + ((i + 0.5) / n) * (LIGHT[1] - LIGHT[0]);
}

/** 退出：火苗先灭（0–0.2），蛋糕整体缩没（0.15–1）；文字和蛋糕一起走 */
export const OUT_FLAME = [0, 0.2] as const;
export const OUT_CAKE = [0.15, 1] as const;
export function exitScale(pout: number): number {
  return 1 - backIn(sub(pout, OUT_CAKE));
}

/** 火苗的闪动：大小在 0.85–1.15 之间，每根的相位不同 */
export function flicker(t: number, phase: number): number {
  return 1 + 0.1 * Math.sin(t * 17 + phase) + 0.05 * Math.sin(t * 29 + phase * 2.3);
}
