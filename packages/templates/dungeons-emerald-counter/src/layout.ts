// D010 绿宝石计数的纯函数：版式（参考像素，docs/template-catalog-dungeons.md P-D3）、数字、宝石的轨迹和到达时刻。不依赖 ctx，测试直接导入。
// 版式在一代单人关卡的截图上量（steam-20.jpg，1920 × 1080 JPEG）：绿宝石方块在状态栏右头外面，1374–1414 列、1006–1045 行（41 × 40），
// 方块里是绿宝石图标（约 1383–1407 列、1010–1039 行），白色数字在方块右边的画面上（“1,637”带千位逗号）：
// 粗的像素风数字带深色投影，从 1417 列起，数字高约 14 像素（1020–1034 行）。
import { refBlock, type RefBlock } from '../../_lib/src/dungeons/layout';

type StageSize = { width: number; height: number };

/** 方块的参考尺寸 */
export const TILE_W = 41;
export const TILE_H = 40;
/** 方块里图标的中心和边长（参考像素，块内坐标） */
export const ICON_CX = 21;
export const ICON_CY = 19;
export const ICON_SIZE = 26;
/** 数字左沿离方块右沿、数字的竖直中线、字号（字体像素：数字 7 个字体像素高，14 像素高就是 2） */
export const NUM_GAP = 3;
export const NUM_Y = 21;
export const NUM_SIZE = 2;
/** 给数字留的宽度（七位数带逗号） */
export const NUM_W = 150;
export const BLOCK_W = TILE_W + NUM_GAP + NUM_W;
export const BLOCK_H = TILE_H;
/** 游戏里方块左沿在 16:9 舞台上的 x（1374 − 960）、下沿离屏幕底（1080 − 1046） */
export const GAME_LEFT = 414;
export const GAME_BOTTOM = 34;
/** 贴角时离屏幕边 */
export const CORNER_MARGIN = 40;
/** 飞来的宝石边长（参考像素） */
export const GEM_SIZE = 30;

export type Position = 'game' | 'topLeft' | 'topRight' | 'bottomLeft' | 'bottomRight';

/** 计数块在舞台上的位置：game 照游戏放在状态栏右头（窄画幅放不下时往左挪到贴右边），其余贴角 */
export function counterBlock(stage: StageSize, position: string, scale = 1): RefBlock {
  if (position !== 'game') {
    const anchor = (['topLeft', 'topRight', 'bottomLeft', 'bottomRight'] as const).find((a) => a === position) ?? 'bottomRight';
    return refBlock(stage, BLOCK_W, BLOCK_H, { anchor, margin: CORNER_MARGIN, scale });
  }
  const base = refBlock(stage, BLOCK_W, BLOCK_H, { anchor: 'bottom', margin: GAME_BOTTOM, scale });
  const k = base.k;
  // 状态栏随界面缩放以屏幕底边中点为中心缩放，所以方块左沿在 GAME_LEFT × k；右沿不出画（留 8 参考像素）
  const want = GAME_LEFT * k;
  const maxLeft = stage.width / 2 - (BLOCK_W + 8) * k;
  const left = Math.min(want, maxLeft);
  return refBlock(stage, BLOCK_W, BLOCK_H, { anchor: 'bottom', margin: GAME_BOTTOM, scale, offset: [(left + (BLOCK_W * k) / 2) / k, 0] });
}

/** 千位加逗号（游戏里是“1,637”）；负数按 0 */
export function formatCount(n: number): string {
  const v = Math.max(0, Math.round(Number.isFinite(n) ? n : 0));
  return String(v).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

/** 到了 arrived 颗（共 gems 颗）时显示的数：from 到 to 按颗数均分、取整，最后一颗正好是 to */
export function countAt(arrived: number, gems: number, from: number, to: number): number {
  const n = Math.max(1, Math.round(gems));
  const k = Math.max(0, Math.min(n, Math.floor(arrived)));
  return Math.round(from + ((to - from) * k) / n);
}

/** 弹出、飞向计数的时长（秒） */
export const POP = 0.42;
export const FLY = 0.38;

/**
 * 每颗宝石冒出来的时刻：从 start 起每隔 interval 一颗；最后一颗必须在 end 之前到达，排不下时把间隔压短。
 * 返回冒出时刻（到达 = 冒出 + POP + FLY）
 */
export function spawnTimes(gems: number, start: number, interval: number, end: number): number[] {
  const n = Math.max(1, Math.round(gems));
  const room = Math.max(0, end - start - POP - FLY);
  const step = n > 1 ? Math.min(Math.max(0, interval), room / (n - 1)) : 0;
  return Array.from({ length: n }, (_, i) => start + i * step);
}

export interface GemPath {
  /** 起点（块内参考像素） */
  ox: number;
  oy: number;
  /** 弹出的落点相对起点 */
  dx: number;
  dy: number;
  /** 弹起的高度 */
  hop: number;
}

const clamp01 = (x: number) => (x < 0 ? 0 : x > 1 ? 1 : Number.isFinite(x) ? x : 0);

/**
 * 一颗宝石在冒出后 τ 秒的位置（块内参考像素，y 向下）和大小倍数；τ < 0 或已到达返回 null。
 * 弹出：沿抛物线跳到落点（落地时小弹一下）；然后加速飞向图标中心，边飞边缩到 0.7
 */
export function gemAt(path: GemPath, tau: number): { x: number; y: number; s: number } | null {
  if (!(tau >= 0) || tau >= POP + FLY) return null;
  if (tau < POP) {
    const p = tau / POP;
    // 前 75% 一个大跳，后 25% 落地后的小弹
    const hop = p < 0.75 ? path.hop * 4 * (p / 0.75) * (1 - p / 0.75) : path.hop * 0.18 * 4 * ((p - 0.75) / 0.25) * (1 - (p - 0.75) / 0.25);
    const e = 1 - (1 - p) * (1 - p);
    return { x: path.ox + path.dx * e, y: path.oy + path.dy * e - hop, s: Math.min(1, 0.4 + p * 2) };
  }
  const q = clamp01((tau - POP) / FLY);
  const e = q * q * q;
  const sx = path.ox + path.dx;
  const sy = path.oy + path.dy;
  return { x: sx + (ICON_CX - sx) * e, y: sy + (ICON_CY - sy) * e, s: 1 - 0.3 * e };
}

/** 图标在最近一次到达后 dt 秒的放大倍数：一下弹大再回落（0.22 秒） */
export function bounceAt(dt: number): number {
  if (!(dt >= 0) || dt >= 0.22) return 1;
  const p = dt / 0.22;
  return 1 + 0.28 * Math.sin(Math.PI * p) * (1 - p * 0.5);
}

/** 起点（舞台的哪里冒出宝石）→ 16:9 参考画面坐标（左上角原点）的比例位置 */
export const ORIGINS: Record<string, readonly [number, number]> = {
  center: [0.5, 0.55],
  left: [0.25, 0.55],
  right: [0.75, 0.55],
  top: [0.5, 0.25],
};
