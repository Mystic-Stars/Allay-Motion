// D003 关卡开场标题的纯函数：版式（参考像素，docs/template-catalog-dungeons.md P-D3）和各段动作。不依赖 ctx，测试直接导入。
//
// 字的样子在一代的关卡完成截图上量（refs/dungeons/steam-12.jpg，3840 × 2160，量出的数 ÷ 2 换成 1080p）：
// - 大标题（任务名）：白色粗像素风大写字，水平居中，字高 95–138 行（43 像素；字的“像素”约 4.3 像素），
//   右下方一层几乎全黑的硬投影（#150C0D 左右），往右、往下各偏约 6 像素。
// - 小标题：金色（#F3CD4E）粗像素字，字高约 20 像素，带 1 像素的深色投影。
// 开场标题本身（进入关卡时那一下）没有找到截图：位置、动作、装饰线都凭记忆，照结算画面的字排在上方居中。
import { refBlock, refBlockScale, type RefBlock } from '../../_lib/src/dungeons/layout';

type StageSize = { width: number; height: number };

/** 块的参考尺寸：标题在块里水平居中 */
export const BLOCK_W = 1600;
export const BLOCK_H = 230;
export const CENTER_X = BLOCK_W / 2;
/** 标题顶（块的顶就是屏幕顶，照结算画面 95 行）、字号（游戏字体大写 7 个字体像素高，43 像素高约 6.15） */
export const TITLE_Y = 95;
export const TITLE_SIZE = 6.15;
/** 标题的投影：往右下偏多少参考像素、什么颜色（截图取色） */
export const SHADOW_OFFSET = 6;
export const SHADOW_COLOR = '#150C0D';
/** 标题最宽（超过时换行） */
export const TITLE_MAX_W = 1500;
/** 副标题：顶离标题底的距离、字号（20 像素高约 2.85） */
export const SUB_GAP = 22;
export const SUB_SIZE = 2.85;
/** 装饰线：离文字两边的空、长度、粗细；两头的菱形边长 */
export const ORN_GAP = 26;
export const ORN_LEN = 150;
export const ORN_THICK = 3;
export const ORN_DIAMOND = 12;

export type Position = 'top' | 'center';

/** 块在舞台上的位置：top 照结算画面贴上方，center 竖直居中 */
export function titleBlock(stage: StageSize, position: string, scale = 1): RefBlock {
  const k = refBlockScale(stage, BLOCK_W, BLOCK_H, scale);
  if (position === 'center') return refBlock(stage, BLOCK_W, BLOCK_H, { anchor: 'center', scale: k, offset: [0, -TITLE_Y / 2] });
  return refBlock(stage, BLOCK_W, BLOCK_H, { anchor: 'top', scale: k });
}

const clamp01 = (x: number) => Math.min(1, Math.max(0, x));
const easeOutCubic = (x: number) => 1 - Math.pow(1 - clamp01(x), 3);
const easeInQuad = (x: number) => clamp01(x) * clamp01(x);

export interface TitleState {
  alpha: number;
  /** 标题的缩放（进来时从 grow 落到 1） */
  scale: number;
  /** 往上挪了多少参考像素（退出时） */
  rise: number;
}

/**
 * 标题某个时刻的样子。进入段 [inStart, inEnd]：淡入，缩放从 grow 缓出落到 1；
 * 退出段 [outStart, outEnd]：往上浮 riseDistance、淡出。delay 让副标题晚一点进来。
 */
export function titleAt(t: number, win: { inStart: number; inEnd: number; outStart: number; outEnd: number }, grow: number, riseDistance: number, delay = 0): TitleState {
  const inDur = Math.max(1e-6, win.inEnd - win.inStart);
  const p = (t - win.inStart - delay) / inDur;
  const q = (t - win.outStart) / Math.max(1e-6, win.outEnd - win.outStart);
  const alpha = clamp01(p * 1.4) * (1 - clamp01(q));
  const scale = 1 + (grow - 1) * (1 - easeOutCubic(p));
  return { alpha, scale, rise: riseDistance * easeInQuad(q) };
}

/** 装饰线从中间往两边长出来的比例（进入段的后 60%） */
export function ornamentAt(t: number, inStart: number, inEnd: number): number {
  const d = Math.max(1e-6, inEnd - inStart);
  return easeOutCubic((t - inStart - 0.4 * d) / (0.6 * d));
}

/** 菱形（正方形转 45°）的覆盖率：size × size 的框里，像素中心 (x, y)，边缘 1 像素抗锯齿 */
export function diamondCoverage(x: number, y: number, size: number): number {
  const c = size / 2;
  const d = (Math.abs(x - c) + Math.abs(y - c)) / Math.SQRT2 - c / Math.SQRT2;
  return clamp01(0.5 - d);
}
