// C156 晶门接入的纯函数：遮盖圆、揭幕洞、界面各拍的时间和位置（docs/templates/crystal-lobby.md）。
// 节奏和曲线都按参考片逐帧量（60 fps，3.67 s）：0.08–0.6 s 像素圆从画面底边下方长大盖满（先快后慢）；
// 停留里依次是上下栏滑入、服务器卡片从上方滑下、光标移过去点一下、卡片缩小再弹大变绿、上下栏退场、“加入中”标题和进度条；
// 2.84–3.27 s 像素洞从中心打开（先快后慢）。停留里的各拍按参考片的绝对秒数换成停留段的比例，跟着停留时长伸缩。
import type { TransitionWindows } from '../../_lib/src/timing';

/** 参考片（60 fps，3.67 s）里三段的分界（秒）：遮盖圆 0.6 s 盖过四角，2.84 s 洞开始打开、3.27 s 开过四角 */
const REF_IN_START = 1 / 60;
const REF_IN_END = 0.6;
const REF_OUT_START = 2.84;
const REF_OUT_END = 3.27;
/** 像素圆边和洞边的台阶大小（设计单位；参考片约 12 像素 / 720） */
export const EDGE_PX = 18;
/** 遮盖圆的圆心在底边中点正下方多远（画高的倍数；参考片逐帧拟合约 0.354） */
export const COVER_DROP = 0.354;
/** 剪辑点在停留段里的位置：参考片的 1.6 s（卡片按下的那一刻） */
export const CUT_AT = (1.6 - 0.6) / (2.84 - 0.6);

const clamp01 = (x: number): number => (x <= 0 ? 0 : x >= 1 ? 1 : x);
const seg = (t: number, a: number, b: number): number => (b <= a ? (t >= b ? 1 : 0) : clamp01((t - a) / (b - a)));
export const smooth = (x: number): number => {
  const c = clamp01(x);
  return c * c * (3 - 2 * c);
};
export const easeOut = (x: number): number => 1 - (1 - clamp01(x)) ** 3;

/** 折线插值：keys 是按 x 递增的 [x, y]，两端之外取端点值 */
export function lerpKeys(keys: readonly (readonly [number, number])[], x: number): number {
  if (x <= keys[0]![0]) return keys[0]![1];
  for (let i = 1; i < keys.length; i++) {
    const [x1, y1] = keys[i]!;
    if (x <= x1) {
      const [x0, y0] = keys[i - 1]!;
      return y0 + ((y1 - y0) * (x - x0)) / (x1 - x0);
    }
  }
  return keys[keys.length - 1]![1];
}

/** 遮盖圆要盖到的半径：圆心在底边中点下方 COVER_DROP 个画高，到上面两角的距离再加两级台阶 */
export function coverRadius(W: number, H: number): number {
  return Math.hypot(W / 2, H * (1 + COVER_DROP)) + 2 * EDGE_PX;
}
/** 揭幕洞要开到的半径：圆心在中心，到四角的距离再加两级台阶 */
export function holeRadius(W: number, H: number): number {
  return Math.hypot(W / 2, H / 2) + 2 * EDGE_PX;
}

/**
 * 参考片逐帧量出的遮盖圆半径（参考片秒数，半径 / 画高；圆心在底边下方 0.354 画高）：
 * 先加速、过了画面中间就明显减速，最后慢慢盖过两个上角
 */
const COVER_KEYS: readonly (readonly [number, number])[] = [
  [4.6 / 60, COVER_DROP],
  [5 / 60, 0.386],
  [7 / 60, 0.536],
  [9 / 60, 0.71],
  [11 / 60, 0.901],
  [13 / 60, 1.058],
  [15 / 60, 1.164],
  [17 / 60, 1.258],
  [19 / 60, 1.325],
  [23.5 / 60, 1.42],
  [28 / 60, 1.49],
];
/** 参考片逐帧量出的揭幕洞半径（参考片秒数，半径 / 画高）：先快后慢 */
const HOLE_KEYS: readonly (readonly [number, number])[] = [
  [170.3 / 60, 0],
  [171 / 60, 0.08],
  [172 / 60, 0.125],
  [173 / 60, 0.17],
  [174 / 60, 0.251],
  [175 / 60, 0.333],
  [176 / 60, 0.429],
  [177 / 60, 0.5],
  [178 / 60, 0.601],
  [180 / 60, 0.674],
  [182 / 60, 0.746],
  [184 / 60, 0.815],
  [186 / 60, 0.863],
  [188 / 60, 0.905],
  [190 / 60, 0.94],
  [193 / 60, 0.98],
];

/** 进入段里的时刻换成参考片的秒数 */
const refIn = (t: number, win: TransitionWindows): number =>
  REF_IN_START + ((t - win.in.start) / (win.in.end - win.in.start)) * (REF_IN_END - REF_IN_START);
/** 参考片的秒数换成进入段里的时刻 */
export function inTime(win: TransitionWindows, refT: number): number {
  return win.in.start + ((refT - REF_IN_START) / (REF_IN_END - REF_IN_START)) * (win.in.end - win.in.start);
}

/** 遮盖圆的半径：进入段按参考片的曲线，最后一个关键帧之后匀速补到 R；进入段末正好是 R */
export function coverAt(t: number, win: TransitionWindows, R: number, H: number): number {
  if (t <= win.in.start) return 0;
  if (t >= win.in.end) return R;
  const rt = refIn(t, win);
  const last = COVER_KEYS[COVER_KEYS.length - 1]!;
  if (rt <= COVER_KEYS[0]![0]) return 0;
  if (rt <= last[0]) return Math.min(R, lerpKeys(COVER_KEYS, rt) * H);
  const r0 = Math.min(R, last[1] * H);
  return r0 + ((R - r0) * (rt - last[0])) / (REF_IN_END - last[0]);
}

/** 揭幕洞的半径：退出段按参考片的曲线，最后一个关键帧之后匀速补到 R；退出段末正好是 R，之前为 0 */
export function holeAt(t: number, win: TransitionWindows, R: number, H: number): number {
  if (t <= win.out.start) return 0;
  if (t >= win.out.end) return R;
  const rt = REF_OUT_START + ((t - win.out.start) / (win.out.end - win.out.start)) * (REF_OUT_END - REF_OUT_START);
  const last = HOLE_KEYS[HOLE_KEYS.length - 1]!;
  if (rt <= HOLE_KEYS[0]![0]) return 0;
  if (rt <= last[0]) return Math.min(R, lerpKeys(HOLE_KEYS, rt) * H);
  const r0 = Math.min(R, last[1] * H);
  return r0 + ((R - r0) * (rt - last[0])) / (REF_OUT_END - last[0]);
}

/** 参考片停留段里的某个绝对时刻在这一次的停留段里对应的时刻 */
export function holdTime(win: TransitionWindows, refT: number): number {
  const hs = win.in.end;
  const hl = Math.max(0, win.out.start - hs);
  return hs + ((refT - REF_IN_END) / (REF_OUT_START - REF_IN_END)) * hl;
}

export interface Beats {
  barsIn: [number, number];
  cardIn: [number, number];
  typeName: [number, number];
  addrIn: [number, number];
  cursorIn: [number, number];
  press: [number, number];
  /** 松手后弹大到 1.48 */
  grow: [number, number];
  /** 回落到 1.10 */
  settle: [number, number];
  /** 再推到 1.24 */
  zoom: [number, number];
  selected: number;
  cursorOut: [number, number];
  cursorFade: [number, number];
  barsOut: [number, number];
  joinTitle: [number, number];
  progress: [number, number];
  uiOut: [number, number];
}

/** 各拍的时刻（秒），都是参考片逐帧量出的；上下栏在遮盖圆还没盖满时就滑进来 */
export function beats(win: TransitionWindows): Beats {
  const h = (a: number, b: number): [number, number] => [holdTime(win, a), holdTime(win, b)];
  return {
    barsIn: [inTime(win, 0.35), inTime(win, 0.47)],
    cardIn: h(46 / 60, 68 / 60),
    typeName: h(53 / 60, 67 / 60),
    addrIn: h(44 / 60, 60 / 60),
    cursorIn: h(73 / 60, 94 / 60),
    press: h(1.6, 1.7),
    grow: h(1.7, 1.833),
    settle: h(1.833, 2.0),
    zoom: h(2.0, 2.15),
    selected: holdTime(win, 1.62),
    cursorOut: h(112 / 60, 122 / 60),
    cursorFade: h(116 / 60, 124 / 60),
    barsOut: h(133 / 60, 141 / 60),
    joinTitle: h(2.02, 2.25),
    progress: h(131 / 60, 2.84),
    // 洞一开，卡片和进度条在约 3 帧里横向压扁、消失（参考片第 171–173 帧）；“加入中”标题留到被洞吞掉
    uiOut: [win.out.start, win.out.start + (win.out.end - win.out.start) * (2.7 / 60 / (REF_OUT_END - REF_OUT_START))],
  };
}

/** 两个时刻之间的进度（两端精确 0、1） */
export const between = (t: number, r: [number, number]): number => seg(t, r[0], r[1]);

/**
 * 卡片的缩放（参考片逐帧量的卡片宽度）：按下时 0.1 s 缩到 0.53；松手后 0.13 s 弹大到 1.48，
 * 0.17 s 回落到 1.10，再 0.15 s 推到 1.24 停住
 */
export function cardScale(t: number, b: Beats): number {
  if (t < b.press[0]) return 1;
  if (t < b.grow[0]) return 1 - 0.47 * smooth(between(t, b.press));
  if (t < b.settle[0]) return 0.53 + (1.48 - 0.53) * easeOut(between(t, b.grow));
  if (t < b.zoom[0]) return 1.48 - (1.48 - 1.1) * smooth(between(t, b.settle));
  return 1.1 + (1.24 - 1.1) * smooth(between(t, b.zoom));
}

/** 卡片是否已变成“选中”的绿色：按下的一半之后 */
export const cardSelected = (t: number, b: Beats): boolean => t >= b.selected;

/** 参考片逐帧读出的百分比（参考片秒数，百分比）：先慢、中间停一下、最后很快 */
const PERCENT_KEYS: readonly (readonly [number, number])[] = [
  [131 / 60, 0],
  [135 / 60, 1],
  [138 / 60, 3],
  [141 / 60, 7],
  [144 / 60, 11],
  [147 / 60, 15],
  [150 / 60, 19],
  [153 / 60, 22],
  [156 / 60, 24],
  [159 / 60, 25],
  [162 / 60, 35],
  [165 / 60, 54],
  [168 / 60, 74],
  [169 / 60, 80],
  [170 / 60, 85],
  [171 / 60, 90],
  [172 / 60, 95],
];

/** 进度条的百分比（整数，0–100） */
export function percentAt(t: number, b: Beats): number {
  if (t <= b.progress[0]) return 0;
  const refT = 131 / 60 + between(t, b.progress) * (2.84 - 131 / 60);
  return Math.min(100, Math.floor(lerpKeys(PERCENT_KEYS, refT)));
}

/**
 * 卡片滑下来的剩余距离（0–1）：参考片第 46 帧出现在终点上方约 159 设计单位，之后每帧剩约 0.87（指数衰减，
 * 时间常数约 0.12 s），第 68 帧到位。归一化到这一拍的末尾正好为 0
 */
export function cardDrop(t: number, b: Beats): number {
  const [a, e] = b.cardIn;
  if (t <= a) return 1;
  if (t >= e) return 0;
  const tau = 0.12 * ((e - a) / (22 / 60));
  const end = Math.exp(-(e - a) / tau);
  return (Math.exp(-(t - a) / tau) - end) / (1 - end);
}

/** 光标进场：参考片逐帧量出的剩余距离（这一拍里的比例，剩余比例）：先慢、中间快、最后拖一点尾巴 */
const CURSOR_IN_KEYS: readonly (readonly [number, number])[] = [
  [0, 1],
  [3 / 21, 0.92],
  [6 / 21, 0.7],
  [9 / 21, 0.415],
  [12 / 21, 0.2],
  [15 / 21, 0.107],
  [18 / 21, 0.044],
  [1, 0],
];
/** 光标离场：卡片弹大之后往左下滑走、越来越快（这一拍里的比例，相对停点的偏移，设计单位） */
const CURSOR_OUT_KEYS: readonly (readonly [number, number, number])[] = [
  [0, 0, 0],
  [0.2, -125, -70],
  [0.4, -185, -100],
  [0.6, -250, -140],
  [0.8, -360, -190],
  [1, -535, -280],
];
/** 光标停点（光标尖，相对画面中心）和进场起点相对停点的偏移：从画面右下角外面进来 */
export const CURSOR_REST: readonly [number, number] = [-15, 0];
const CURSOR_FROM: readonly [number, number] = [963, -330];

/** 光标尖的位置（相对画面中心，设计单位，y 向上）和不透明度 */
export function cursorAt(t: number, b: Beats): { x: number; y: number; opacity: number; visible: boolean } {
  const visible = t >= b.cursorIn[0] && t < b.cursorFade[1];
  const rem = lerpKeys(CURSOR_IN_KEYS, between(t, b.cursorIn));
  const po = between(t, b.cursorOut);
  let ox = 0;
  let oy = 0;
  for (let i = 1; i < CURSOR_OUT_KEYS.length; i++) {
    const [p1, x1, y1] = CURSOR_OUT_KEYS[i]!;
    if (po <= p1) {
      const [p0, x0, y0] = CURSOR_OUT_KEYS[i - 1]!;
      const f = (po - p0) / (p1 - p0);
      ox = x0 + (x1 - x0) * f;
      oy = y0 + (y1 - y0) * f;
      break;
    }
  }
  return {
    x: CURSOR_REST[0] + rem * CURSOR_FROM[0] + ox,
    y: CURSOR_REST[1] + rem * CURSOR_FROM[1] + oy,
    opacity: 1 - between(t, b.cursorFade),
    visible,
  };
}

/** 名字逐字出现的顺序：按种子打乱（参考片的字是乱序冒出来的），返回每个字出现的名次 */
export function revealOrder(n: number, seed: number): number[] {
  const idx = Array.from({ length: n }, (_, i) => i);
  let x = (seed * 2654435761) >>> 0 || 1;
  for (let i = n - 1; i > 0; i--) {
    x ^= x << 13;
    x >>>= 0;
    x ^= x >>> 17;
    x ^= x << 5;
    x >>>= 0;
    const j = x % (i + 1);
    [idx[i], idx[j]] = [idx[j]!, idx[i]!];
  }
  const rank = new Array<number>(n);
  idx.forEach((ch, r) => (rank[ch] = r));
  return rank;
}

/** 一个字冒出来的大小（0–1）：从一个点长到原大，用这一拍里的一小段（参考片约 0.1 s） */
export function popScale(t: number, r: [number, number], rank: number, n: number): number {
  if (n <= 0) return 1;
  const len = r[1] - r[0];
  const grow = Math.min(len, 0.1 * (len / 0.28));
  const start = r[0] + (n > 1 ? (rank / (n - 1)) * (len - grow) : 0);
  if (t < start) return 0;
  return easeOut(seg(t, start, start + grow));
}

/** 这一刻对应参考片的秒数（进入段、停留段、退出段各自线性换算） */
export function refTime(t: number, win: TransitionWindows): number {
  if (t <= win.in.end) return refIn(t, win);
  if (t <= win.out.start) {
    const hl = win.out.start - win.in.end;
    return hl > 0 ? REF_IN_END + ((t - win.in.end) / hl) * (REF_OUT_START - REF_IN_END) : REF_IN_END;
  }
  return REF_OUT_START + ((t - win.out.start) / (win.out.end - win.out.start)) * (REF_OUT_END - REF_OUT_START);
}

/** 闪光整体的大小倍数（参考片逐帧量的闪光宽度，0.6 s 为 1）：越往后越小 */
const SPARK_SIZE_KEYS: readonly (readonly [number, number])[] = [
  [0.6, 1],
  [0.8, 0.97],
  [1.0, 0.71],
  [1.2, 0.66],
  [1.6, 0.66],
  [1.8, 0.48],
  [2.0, 0.48],
  [2.2, 0.34],
  [2.6, 0.35],
  [2.7, 0.45],
  [2.8, 0.62],
];

/** 闪光的大小倍数和整片网格的放大倍数（参考片 2.25 s 起网格从中心放大，2.8 s 时约 1.15 倍，越来越快） */
export function sparkAt(t: number, win: TransitionWindows): { size: number; zoom: number } {
  const rt = refTime(t, win);
  const p = Math.max(0, (rt - 2.25) / 0.55);
  return { size: lerpKeys(SPARK_SIZE_KEYS, rt), zoom: 1 + 0.15 * p ** 2.5 };
}
