// D009 灵魂条的纯函数：版式（参考像素，docs/template-catalog-dungeons.md P-D3）、灵魂数随时间的变化、光点的轨迹。不依赖 ctx，测试直接导入。
// 一代的灵魂是状态栏上的一条细条（batch-D0.md“灵魂条”），在单人关卡截图（steam-20.jpg，1920 × 1080 JPEG）上量：
// 灵魂图标 658–666 列、1052–1063 行（有灵魂时白色；JPEG 糊宽一列，形状按 4 人截图的 8 × 11）；
// 条从 675 列到 897 列（223 像素），填充 5 行从 1055 行起，空槽 4 行同一上沿。
import { refBlock, type RefBlock } from '../../_lib/src/dungeons/layout';

type StageSize = { width: number; height: number };

/** 块：左上角是图标的左上角（658, 1052） */
export const BLOCK_W = 240;
export const BLOCK_H = 12;
export const ICON_W = 8;
export const ICON_H = 11;
export const BAR_X = 17;
export const BAR_Y = 3;
export const BAR_W = 223;
export const FILL_H = 5;
export const TRACK_H = 4;
/** 游戏里块左沿在 16:9 舞台上的 x（658 − 960）、下沿离屏幕底（1080 − 1064） */
export const GAME_LEFT = -302;
export const GAME_BOTTOM = 16;
export const CORNER_MARGIN = 40;

export type Position = 'game' | 'topLeft' | 'topRight' | 'bottomLeft' | 'bottomRight';

/** 灵魂条在舞台上的位置：game 照游戏（状态栏随界面缩放以屏幕底边中点为中心缩放；窄画幅放不下时往里挪），其余贴角 */
export function gaugeBlock(stage: StageSize, position: string, scale = 1): RefBlock {
  if (position !== 'game') {
    const anchor = (['topLeft', 'topRight', 'bottomLeft', 'bottomRight'] as const).find((a) => a === position) ?? 'bottomLeft';
    return refBlock(stage, BLOCK_W, BLOCK_H, { anchor, margin: CORNER_MARGIN, scale });
  }
  const base = refBlock(stage, BLOCK_W, BLOCK_H, { anchor: 'bottom', margin: GAME_BOTTOM, scale });
  const k = base.k;
  const pad = 8 * k;
  const w = BLOCK_W * k;
  const left = Math.min(Math.max(GAME_LEFT * k, -stage.width / 2 + pad), stage.width / 2 - pad - w);
  return refBlock(stage, BLOCK_W, BLOCK_H, { anchor: 'bottom', margin: GAME_BOTTOM, scale, offset: [(left + w / 2) / k, 0] });
}

const clamp01 = (x: number) => (x < 0 ? 0 : x > 1 ? 1 : Number.isFinite(x) ? x : 0);
const smooth = (x: number) => {
  const c = clamp01(x);
  return c * c * (3 - 2 * c);
};

/** 光点飞行的时长、条涨一格用的时长、消耗时掉空用的时长（秒） */
export const FLY = 0.62;
export const RISE = 0.16;
export const DRAIN = 0.3;

/** 每个光点飞出的时刻：从 start 起每隔 interval 一个；最后一个必须在 end 之前到达，排不下时压短间隔 */
export function launchTimes(orbs: number, start: number, interval: number, end: number): number[] {
  const n = Math.max(0, Math.round(orbs));
  if (n === 0) return [];
  const room = Math.max(0, end - start - FLY);
  const step = n > 1 ? Math.min(Math.max(0, interval), room / (n - 1)) : 0;
  return Array.from({ length: n }, (_, i) => start + i * step);
}

export interface SoulPlan {
  from: number;
  to: number;
  max: number;
  /** 光点到达的时刻（已排好序） */
  arrivals: readonly number[];
  /** 消耗（掉空）的时刻；null 是不消耗 */
  consumeAt: number | null;
}

/** 第 i 个光点到达后的灵魂数：from 到 to 按光点数均分 */
export function soulsAfter(plan: SoulPlan, i: number): number {
  const n = plan.arrivals.length;
  if (n === 0) return plan.to;
  return plan.from + ((plan.to - plan.from) * Math.min(n, Math.max(0, i))) / n;
}

/** t 时条的填充比例（0–1）：每到一个光点平滑涨一段（RISE 秒）；消耗时 DRAIN 秒掉空 */
export function fillAt(plan: SoulPlan, t: number): number {
  const max = Math.max(1e-6, plan.max);
  let v = plan.from;
  plan.arrivals.forEach((at, i) => {
    v += (soulsAfter(plan, i + 1) - soulsAfter(plan, i)) * smooth((t - at) / RISE);
  });
  if (plan.consumeAt !== null) v *= 1 - smooth((t - plan.consumeAt) / DRAIN);
  return clamp01(v / max);
}

/** 灵魂数第一次到满（≥ max）的时刻：最后到达的那个光点涨完；不会满时 null */
export function fullAt(plan: SoulPlan): number | null {
  if (plan.from >= plan.max) return null;
  for (let i = 0; i < plan.arrivals.length; i++) if (soulsAfter(plan, i + 1) >= plan.max - 1e-9) return plan.arrivals[i]! + RISE;
  return null;
}

/** 满了以后的一下亮光（0–1）：0.08 秒亮起，0.7 秒落下 */
export function flashAt(dt: number): number {
  if (!(dt >= 0)) return 0;
  if (dt < 0.08) return dt / 0.08;
  return Math.max(0, 1 - (dt - 0.08) / 0.7) ** 2;
}

/** 到达时条头的一下闪（0–1，0.25 秒落下） */
export function pulseAt(dt: number): number {
  if (!(dt >= 0) || dt >= 0.25) return 0;
  return 1 - dt / 0.25;
}

export interface OrbPath {
  /** 起点、控制点、终点（块内参考像素，y 向下） */
  x0: number;
  y0: number;
  cx: number;
  cy: number;
  x1: number;
  y1: number;
}

/** 光点飞出 τ 秒时的位置（二次贝塞尔，先慢后快）和亮度；飞出前、到达后为 null */
export function orbAt(path: OrbPath, tau: number): { x: number; y: number; a: number } | null {
  if (!(tau >= 0) || tau >= FLY) return null;
  const p = tau / FLY;
  const e = p * p * (1.6 - 0.6 * p);
  const u = 1 - e;
  return {
    x: u * u * path.x0 + 2 * u * e * path.cx + e * e * path.x1,
    y: u * u * path.y0 + 2 * u * e * path.cy + e * e * path.y1,
    a: Math.min(1, p * 6),
  };
}

/** 起点（光点从画面哪里飞出）→ 16:9 参考画面的比例位置 */
export const ORIGINS: Record<string, readonly [number, number]> = {
  center: [0.5, 0.5],
  left: [0.25, 0.5],
  right: [0.75, 0.5],
  top: [0.5, 0.2],
};
