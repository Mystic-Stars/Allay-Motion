// 旗帜的版式、贴图区域和分段时间（纯函数，T-TPL-C100 直接测）。依据见 docs/templates/banner-unfurl.md。
// 单位：“旗帜像素”是旗帜贴图（64 × 64）里的一个像素；舞台坐标是设计单位，原点在中心、+y 向上。

/** 旗面 20 × 40 个旗帜像素；横杆 20 × 2，在旗面上面 */
export const FLAG_W = 20;
export const FLAG_H = 40;
export const BAR_H = 2;
export const TEXTURE = 64;

/** 旗面在贴图里的区域 [x, y, w, h]（旗帜像素，y 向下）：长方体 20 × 40 × 1 展开后的正面 */
export const FACE_REGION = [1, 1, FLAG_W, FLAG_H] as const;
/** 横杆的正面：长方体 20 × 2 × 2 从 (0, 42) 展开 */
export const BAR_REGION = [2, 44, FLAG_W, BAR_H] as const;

/** 区域 → 贴图坐标 [u0, v0, u1, v1]（0–1，v 从上往下） */
export function regionUv(region: readonly number[], size = TEXTURE): [number, number, number, number] {
  const [x = 0, y = 0, w = 0, h = 0] = region;
  return [x / size, y / size, (x + w) / size, (y + h) / size];
}

/** 26.1.2 起杆和横杆在 entity/banner/banner_base；更早在 entity/banner_base */
export const BANNER_BASE_IDS = ['minecraft:entity/banner/banner_base', 'minecraft:entity/banner_base'];
export const CLOTH_ID = 'minecraft:entity/banner/base';
export const patternId = (name: string): string => `minecraft:entity/banner/${name}`;

/** 图案的名字（manifest 的选项，除了 none）；不含 mojang（游戏公司的标志） */
export const PATTERNS = [
  'stripe_bottom', 'stripe_top', 'stripe_left', 'stripe_right', 'stripe_center', 'stripe_middle', 'stripe_downright', 'stripe_downleft',
  'small_stripes', 'cross', 'straight_cross', 'diagonal_left', 'diagonal_right', 'diagonal_up_left', 'diagonal_up_right', 'half_vertical',
  'half_vertical_right', 'half_horizontal', 'half_horizontal_bottom', 'square_bottom_left', 'square_bottom_right', 'square_top_left',
  'square_top_right', 'triangle_bottom', 'triangle_top', 'triangles_bottom', 'triangles_top', 'circle', 'rhombus', 'border', 'curly_border',
  'gradient', 'gradient_up', 'bricks', 'creeper', 'skull', 'flower', 'globe', 'piglin', 'flow', 'guster',
] as const;
export const toPattern = (v: unknown): string | null => PATTERNS.find((p) => p === v) ?? null;

/** 横杆没有贴图时的颜色（木头的褐色，近似） */
export const BAR_PLAIN = '#7A5A33';

export type Position = 'left' | 'center' | 'right';
export const POSITIONS: readonly Position[] = ['left', 'center', 'right'];
export const toPosition = (v: unknown): Position => POSITIONS.find((p) => p === v) ?? 'center';

/** 文字的字号（一个字体像素的设计单位）= 旗帜像素 × 这个比例；文字和旗面之间空 GAP 个旗帜像素 */
export const TEXT_SCALE = 0.9;
export const GAP = 3;
/** 一行字的高（字体像素，含阴影） */
export const TEXT_LINE = 9;

export interface BannerLayout {
  /** 一个旗帜像素的设计单位 */
  px: number;
  /** 旗面中线的 x、顶边（横杆下沿）的 y */
  cx: number;
  top: number;
  /** 文字的中线 y */
  textY: number;
  /** 文字的字号 */
  textSize: number;
}

/**
 * 版式：旗面高 = 画面高 × size；横杆、旗面、文字作为一整块在画面里竖直居中，四周至少空短边的 margin（比例）。
 * 放不下时整体缩小（旗面摆动时下沿最多往外荡 6%，也算进去）。
 */
export function bannerLayout(stageW: number, stageH: number, size: number, position: Position, hasText: boolean, margin = 0.06): BannerLayout {
  const m = Math.min(stageW, stageH) * margin;
  const blockPx = BAR_H + FLAG_H * 1.06 + (hasText ? GAP + TEXT_LINE * TEXT_SCALE : 0);
  const want = (stageH * size) / FLAG_H;
  const px = Math.max(0.1, Math.min(want, (stageH - 2 * m) / blockPx, (stageW - 2 * m) / (FLAG_W * 1.15)));
  const blockH = blockPx * px;
  const blockTop = blockH / 2;
  const top = blockTop - BAR_H * px;
  const halfW = (FLAG_W * px) / 2;
  const cx = position === 'left' ? -stageW / 2 + m + halfW * 1.1 : position === 'right' ? stageW / 2 - m - halfW * 1.1 : 0;
  const textSize = px * TEXT_SCALE;
  const textY = top - FLAG_H * 1.06 * px - GAP * px - (TEXT_LINE * textSize) / 2;
  return { px, cx, top, textY, textSize };
}

/** 游戏里旗帜绕顶边的摆角（弧度）：(−0.0125 + 0.01 × cos(2π × 刻 / 100)) × π，100 刻（5 秒）一个来回 */
export function gameSwing(t: number): number {
  return (-0.0125 + 0.01 * Math.cos((2 * Math.PI * t) / 5)) * Math.PI;
}

/** p 在 [a, b] 里的进度，两端精确 */
export function sub(p: number, range: readonly [number, number]): number {
  const [a, b] = range;
  if (p <= a) return 0;
  if (p >= b) return 1;
  return (p - a) / (b - a);
}
export const cubicOut = (p: number): number => (p <= 0 ? 0 : p >= 1 ? 1 : 1 - (1 - p) ** 3);
export const cubicIn = (p: number): number => (p <= 0 ? 0 : p >= 1 ? 1 : p ** 3);
/** 落到底时轻轻弹一下（过冲约 4%） */
export function softBack(p: number): number {
  if (p <= 0) return 0;
  if (p >= 1) return 1;
  const c = 0.6;
  const q = p - 1;
  return 1 + (c + 1) * q * q * q + c * q * q;
}

/** 进入：横杆从中间往两头伸出来，旗面从顶边往下垂开，最后文字进来 */
export const IN_BAR = [0, 0.25] as const;
export const IN_CLOTH = [0.15, 0.85] as const;
export const IN_TEXT = [0.65, 1] as const;
/** 退出：文字先走，旗面往上卷回横杆，横杆缩没 */
export const OUT_TEXT = [0, 0.3] as const;
export const OUT_CLOTH = [0.1, 0.75] as const;
export const OUT_BAR = [0.7, 1] as const;

export interface BannerState {
  /** 横杆的宽度比例 */
  bar: number;
  /** 旗面垂下来的比例（0 卷在横杆上，1 全展开） */
  cloth: number;
  /** 文字的不透明度和往上的偏移（旗帜像素） */
  text: number;
  textRise: number;
}

/** pin、pout 是进入、退出阶段的进度（0–1）。pin = 0 或 pout = 1 时什么都没有 */
export function bannerState(pin: number, pout: number): BannerState {
  const tin = sub(pin, IN_TEXT);
  const tout = sub(pout, OUT_TEXT);
  return {
    bar: cubicOut(sub(pin, IN_BAR)) * (1 - cubicIn(sub(pout, OUT_BAR))),
    cloth: softBack(sub(pin, IN_CLOTH)) * (1 - cubicOut(sub(pout, OUT_CLOTH))),
    text: tin * (1 - tout),
    // + 0：把 −0 变成 0
    textRise: -2 * (1 - cubicOut(tin)) + 2 * cubicIn(tout) + 0,
  };
}

/** 进入阶段里旗面开始垂下的比例（声音在这时响） */
export const CLOTH_START = IN_CLOTH[0];
