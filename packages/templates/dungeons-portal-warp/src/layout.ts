// D006 传送的纯函数：各段的进度（蓄力、光柱、旋涡铺满、散开）和几何（地上的光圈、旋涡的半径）。不依赖 ctx，测试直接导入。
//
// 没有找到传送那一下的截图或录像，画面全凭记忆：角色脚下（画面下方中央）的光圈亮起，一道光柱升起，
// 旋涡从光圈处卷起来、一边收紧一边铺满画面（剪辑点时全不透明），退出时旋涡从中间散开、露出下一段画面。
// 光圈按俯视角（_lib/dungeons/camera.ts 的一代视角，俯角 50°，凭记忆）压扁成椭圆。
// 柔光只能用普通混合近似（直通 alpha 导出，template-catalog.md 3.3），盖在亮的画面上会发灰。
import { DUNGEONS_VIEW } from '../../_lib/src/dungeons/camera';

type StageSize = { width: number; height: number };

/** 光圈中心在舞台上的位置（舞台高的比例，原点在中心、+y 向上）、半径（舞台高的比例） */
export const RING_Y = -0.22;
export const RING_R = 0.13;
/** 光圈的扁度：俯角的正弦 */
export const RING_FLAT = Math.sin((DUNGEONS_VIEW[1].pitch * Math.PI) / 180);
/** 进入段里蓄力占的比例（剩下的是旋涡卷起、铺满） */
export const CHARGE_SHARE = 0.58;
/** 旋涡边缘的软边（舞台高的比例） */
export const FEATHER = 0.06;

const clamp01 = (x: number) => Math.min(1, Math.max(0, x));
const smooth = (x: number) => {
  const c = clamp01(x);
  return c * c * (3 - 2 * c);
};
const easeInCubic = (x: number) => Math.pow(clamp01(x), 3);
const easeOutCubic = (x: number) => 1 - Math.pow(1 - clamp01(x), 3);

export interface Phases {
  inStart: number;
  inEnd: number;
  outStart: number;
  outEnd: number;
}

export interface WarpState {
  /** 光圈、光柱的亮度 0–1 */
  charge: number;
  /** 光柱的高度（舞台高的比例） */
  pillar: number;
  /** 旋涡铺开的程度 0–1（1 时盖满整个画面） */
  fill: number;
  /** 退出时中间散开的程度 0–1（1 时全透明） */
  open: number;
  /** 旋涡中心从光圈往画面中心挪的比例 0–1 */
  rise: number;
}

/** 某个时刻各段的进度 */
export function warpAt(t: number, p: Phases): WarpState {
  const inDur = Math.max(1e-6, p.inEnd - p.inStart);
  const u = (t - p.inStart) / inDur;
  const c = u / CHARGE_SHARE;
  const f = (u - CHARGE_SHARE) / (1 - CHARGE_SHARE);
  const o = (t - p.outStart) / Math.max(1e-6, p.outEnd - p.outStart);
  const open = t >= p.outEnd ? 1 : easeInCubic(o);
  return {
    charge: smooth(c) * (1 - smooth(o * 2)),
    pillar: easeOutCubic(c * 1.2),
    // 进入段一结束（剪辑点之前）就铺满
    fill: t >= p.inEnd ? 1 : easeInCubic(f),
    open,
    rise: smooth(f),
  };
}

/**
 * 旋涡的半径（舞台坐标）：fill = 1 时要盖过整个画面（离中心最远的角再加一段软边），从光圈的大小长上去。
 * 中心在 center 时，最远的角离它 maxDist
 */
export function swirlRadius(fill: number, stage: StageSize, center: { x: number; y: number }): number {
  const maxDist = Math.max(
    ...[
      [-1, -1],
      [-1, 1],
      [1, -1],
      [1, 1],
    ].map(([sx, sy]) => Math.hypot((sx! * stage.width) / 2 - center.x, (sy! * stage.height) / 2 - center.y)),
  );
  const r0 = RING_R * stage.height * 0.4;
  const full = maxDist + FEATHER * stage.height * 2;
  return r0 + (full - r0) * clamp01(fill);
}

/** 散开时中间的洞的半径：open = 0 时小于 0（没有洞），1 时盖过整个画面 */
export function holeRadius(open: number, stage: StageSize): number {
  const full = Math.hypot(stage.width, stage.height) / 2 + FEATHER * stage.height * 2;
  return -FEATHER * stage.height + (full + FEATHER * stage.height) * clamp01(open);
}

/** 旋涡中心：从光圈中心挪到画面中心 */
export function swirlCenter(rise: number, stage: StageSize): { x: number; y: number } {
  return { x: 0, y: RING_Y * stage.height * (1 - clamp01(rise)) };
}
