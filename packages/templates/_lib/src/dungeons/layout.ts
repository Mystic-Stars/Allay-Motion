// 地下城模板的布局（docs/template-catalog-dungeons.md P-D3）：地下城的界面不是像素界面，尺寸按 1920 × 1080 的参考画面量，
// 一个参考像素（rpx）在 16:9 下就是一个设计单位（舞台短边恒为 1080，02-engine.md 2.5）。
// 一块界面（状态栏、Boss 血条……）按自己的参考尺寸停靠在舞台的九个位置之一；9:16、1:1 放不下时整块等比缩小，不出画。
// 块内坐标原点在块的左上角、y 向下（和截图上量的一样）；舞台原点在中心、y 向上。纯函数。
import type { StageInfo } from '@allay/template-sdk';
import type { Anchor, GuiRect } from '../gui';

/** 参考画面（在游戏里截图量尺寸的分辨率） */
export const REF_WIDTH = 1920;
export const REF_HEIGHT = 1080;

type StageSize = Pick<StageInfo, 'width' | 'height'>;

export interface RefBlockOptions {
  anchor: Anchor;
  /** 块离舞台边的距离，参考像素（跟着缩放） */
  margin?: number;
  /** 用户的缩放（参数 scale），1 = 和游戏里 1080p 时一样大 */
  scale?: number;
  /** 停靠之后再挪一点，参考像素（+x 右、+y 下） */
  offset?: readonly [number, number];
}

export interface RefBlock {
  /** 一个参考像素是多少设计单位（已经算上放不下时的缩小） */
  k: number;
  /** 块的参考尺寸 */
  width: number;
  height: number;
  /** 块内坐标（参考像素，左上角原点、y 向下）→ 舞台坐标 */
  x(rx: number): number;
  y(ry: number): number;
  /** 块内左上角 (rx, ry)、宽高 (rw, rh) 的矩形 → 舞台里的中心和大小 */
  rect(rx: number, ry: number, rw: number, rh: number): GuiRect;
  /** 块内的一点 → 舞台坐标 */
  point(rx: number, ry: number): { x: number; y: number };
}

/** 块的缩放：用户的缩放，放不下（连同两边的边距）时等比缩小，最小 0.05 */
export function refBlockScale(stage: StageSize, width: number, height: number, scale = 1, margin = 0): number {
  const s = Number.isFinite(scale) && scale > 0 ? scale : 1;
  const fitW = stage.width / Math.max(1e-6, width + 2 * margin);
  const fitH = stage.height / Math.max(1e-6, height + 2 * margin);
  return Math.max(0.05, Math.min(s, fitW, fitH));
}

/** 一块参考尺寸 width × height 的界面停靠在舞台上 */
export function refBlock(stage: StageSize, width: number, height: number, opts: RefBlockOptions): RefBlock {
  const margin = Math.max(0, opts.margin ?? 0);
  const k = refBlockScale(stage, width, height, opts.scale ?? 1, margin);
  const a = opts.anchor;
  const left = a === 'topLeft' || a === 'left' || a === 'bottomLeft';
  const right = a === 'topRight' || a === 'right' || a === 'bottomRight';
  const top = a === 'topLeft' || a === 'top' || a === 'topRight';
  const bottom = a === 'bottomLeft' || a === 'bottom' || a === 'bottomRight';
  const w = width * k;
  const h = height * k;
  const m = margin * k;
  const [ox, oy] = opts.offset ?? [0, 0];
  // 块左上角的舞台坐标
  const x0 = (left ? -stage.width / 2 + m : right ? stage.width / 2 - m - w : -w / 2) + ox * k;
  const y0 = (top ? stage.height / 2 - m : bottom ? -stage.height / 2 + m + h : h / 2) - oy * k;
  const x = (rx: number) => x0 + rx * k;
  const y = (ry: number) => y0 - ry * k;
  return {
    k,
    width,
    height,
    x,
    y,
    rect: (rx, ry, rw, rh) => ({ x: x(rx + rw / 2), y: y(ry + rh / 2), width: rw * k, height: rh * k }),
    point: (rx, ry) => ({ x: x(rx), y: y(ry) }),
  };
}

/**
 * 截图上整屏的一点（参考画面坐标，左上角原点、y 向下）→ 16:9 舞台坐标。只给“整屏量位置”的元素用（例如画面中央的复活圈）；
 * 贴边的界面用 refBlock 停靠，别的画幅下才不会出画
 */
export function refScreenPoint(stage: StageSize, rx: number, ry: number): { x: number; y: number } {
  const k = Math.min(stage.width / REF_WIDTH, stage.height / REF_HEIGHT);
  return { x: (rx - REF_WIDTH / 2) * k, y: (REF_HEIGHT / 2 - ry) * k };
}
