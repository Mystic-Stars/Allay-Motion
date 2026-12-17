// D012 升级的纯函数：版式（参考像素，docs/template-catalog-dungeons.md P-D3）和时间公式。不依赖 ctx，测试直接导入。
// 版式在一代单人关卡截图上量（steam-20.jpg，1920 × 1080 JPEG）：心形右下角是“LV 28”，右边是紫色的经验条。
// “LV”是灰色小字，976–987 列、约 1051–1058 行；“28”是粗的像素风白字，991–1014 列、1046–1060 行（15 像素高）；
// 经验条 1023–1246 列（224 像素）、1056–1059 行（4 行），填充 #b284e7 / #b97afd / #bc7bfb / #b381e2（从上往下），空的部分 #454545。
import { refBlock, type RefBlock } from '../../_lib/src/dungeons/layout';

type StageSize = { width: number; height: number };

/** 块：左上角在（976, 1046） */
export const BLOCK_W = 271;
export const BLOCK_H = 15;
export const LABEL_X = 0;
export const LABEL_Y = 8.5;
export const LABEL_SIZE = 1.1;
export const NUM_X = 15;
export const NUM_Y = 7.5;
export const NUM_SIZE = 2.1;
export const BAR_X = 47;
export const BAR_Y = 10;
export const BAR_W = 224;
export const BAR_ROWS: readonly string[] = ['#b284e7', '#b97afd', '#bc7bfb', '#b381e2'];
export const TRACK = '#454545';
/** 游戏里块左沿在 16:9 舞台上的 x（976 − 960）、下沿离屏幕底（1080 − 1061） */
export const GAME_LEFT = 16;
export const GAME_BOTTOM = 19;
export const CORNER_MARGIN = 40;

/** 位置：game 照游戏（状态栏心形右下；窄画幅放不下时往里挪）、center 屏幕中间、四个角 */
export function levelBlock(stage: StageSize, position: string, scale = 1): RefBlock {
  if (position !== 'game') {
    const anchor = (['center', 'bottom', 'bottomLeft', 'bottomRight', 'topLeft', 'topRight'] as const).find((a) => a === position) ?? 'center';
    return refBlock(stage, BLOCK_W, BLOCK_H, { anchor, margin: anchor === 'center' ? 0 : CORNER_MARGIN, scale });
  }
  const base = refBlock(stage, BLOCK_W, BLOCK_H, { anchor: 'bottom', margin: GAME_BOTTOM, scale });
  const k = base.k;
  const pad = 8 * k;
  const w = BLOCK_W * k;
  const left = Math.min(Math.max(GAME_LEFT * k, -stage.width / 2 + pad), stage.width / 2 - pad - w);
  return refBlock(stage, BLOCK_W, BLOCK_H, { anchor: 'bottom', margin: GAME_BOTTOM, scale, offset: [(left + w / 2) / k, 0] });
}

const clamp01 = (x: number) => (x < 0 ? 0 : x > 1 ? 1 : Number.isFinite(x) ? x : 0);
const easeInOut = (x: number) => {
  const c = clamp01(x);
  return c < 0.5 ? 2 * c * c : 1 - 2 * (1 - c) * (1 - c);
};

/** 一次升级：经验条涨满用的时长、升级后到下一次开始涨的停顿、最后涨到剩余经验用的时长（秒） */
export const FILL = 0.6;
export const PAUSE = 0.45;
export const TAIL = 0.4;

export interface LevelPlan {
  start: number;
  levels: number;
  /** 开始时经验条的比例、最后剩下的比例 */
  xpFrom: number;
  xpTo: number;
}

/** 第 i 次升级（0 起）的时刻：经验条涨满的那一刻 */
export function levelUpTimes(plan: LevelPlan): number[] {
  const n = Math.max(0, Math.round(plan.levels));
  return Array.from({ length: n }, (_, i) => plan.start + FILL + i * (FILL + PAUSE));
}

/** 整段（最后一次升级之后涨到剩余经验）结束的时刻 */
export function planEnd(plan: LevelPlan): number {
  const ups = levelUpTimes(plan);
  return (ups.length ? ups[ups.length - 1]! : plan.start) + PAUSE + TAIL;
}

/** t 时升了几级 */
export function levelsAt(plan: LevelPlan, t: number): number {
  return levelUpTimes(plan).filter((u) => t >= u).length;
}

/** t 时经验条的比例：每级从当前涨到满，升级后清零停一下，最后涨到 xpTo */
export function xpAt(plan: LevelPlan, t: number): number {
  const ups = levelUpTimes(plan);
  if (ups.length === 0) return clamp01(plan.xpFrom + (plan.xpTo - plan.xpFrom) * easeInOut((t - plan.start) / TAIL));
  const done = ups.filter((u) => t >= u).length;
  if (done < ups.length) {
    const end = ups[done]!;
    const begin = done === 0 ? clamp01(plan.xpFrom) : 0;
    const startAt = end - FILL;
    // 上一级升完后先停 PAUSE 秒（这时是 0）
    return begin + (1 - begin) * easeInOut((t - startAt) / FILL);
  }
  const last = ups[ups.length - 1]!;
  return clamp01(plan.xpTo) * easeInOut((t - last - PAUSE) / TAIL);
}

/** 升级时数字的放大回弹：0.35 秒，先放大到 1.55 再落回 1（带一点过冲） */
export const POP = 0.35;
export function popScale(dt: number): number {
  if (!(dt >= 0) || dt >= POP) return 1;
  const p = dt / POP;
  return 1 + 0.55 * Math.sin(Math.PI * p) * (1 - p) * 1.6 - 0.06 * Math.sin(2 * Math.PI * p) * p;
}

/** 光环：半径（参考像素）和不透明度，0.6 秒从 10 扩到 90、淡掉 */
export const RING = 0.6;
export function ringAt(dt: number): { r: number; a: number } | null {
  if (!(dt >= 0) || dt >= RING) return null;
  const p = dt / RING;
  return { r: 10 + 80 * (1 - (1 - p) * (1 - p)), a: (1 - p) * (1 - p) };
}

/** 附魔点图标“+N”飘起：1.1 秒，上升 36 参考像素，先弹出、最后 0.4 秒淡掉 */
export const FLOAT = 1.1;
export function floatAt(dt: number): { dy: number; a: number; s: number } | null {
  if (!(dt >= 0) || dt >= FLOAT) return null;
  const p = dt / FLOAT;
  const s = dt < 0.15 ? 0.4 + 0.6 * (dt / 0.15) + 0.2 * Math.sin((Math.PI * dt) / 0.15) : 1;
  return { dy: -36 * (1 - (1 - p) * (1 - p)), a: dt > FLOAT - 0.4 ? (FLOAT - dt) / 0.4 : 1, s };
}
