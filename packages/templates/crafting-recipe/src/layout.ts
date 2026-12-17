// 046 合成的版式和节拍（界面像素、秒）。纯函数，验收测试直接导入。依据见 docs/templates/crafting-recipe.md。
import { anchorTopLeft, type Anchor } from '../../_lib/src/gui';
import { CONTAINER_H, CONTAINER_W } from '../../_lib/src/ui-container';

export const PANEL_TEXTURE = 'minecraft:gui/container/crafting_table';
/** 九宫格第一格物品的左上角，格距 18 */
export const GRID_X = 30;
export const GRID_Y = 17;
export const SLOT_STEP = 18;
/** 结果格：物品左上角 (124, 35)，26 × 26 的大格在 (120, 31) */
export const RESULT_X = 124;
export const RESULT_Y = 35;
export const RESULT_BIG: readonly [number, number, number, number] = [120, 31, 26, 26];
/** 标题“合成”的左上角（工作台界面的标题往右挪，让开配方书按钮）、“物品栏”的左上角 */
export const TITLE_X = 29;
export const TITLE_Y = 6;
export const INVENTORY_LABEL_X = 8;
export const INVENTORY_LABEL_Y = 72;
/** 容器标签的颜色（不带阴影） */
export const LABEL_COLOR = '#404040';
/** 配方书按钮：左上角 (5, 34)，20 × 18；1.20.2 起是单张精灵，之前是 gui/recipe_button 的 (0, 0) */
export const RECIPE_BUTTON = { x: 5, y: 34, w: 20, h: 18 } as const;
export const RECIPE_BUTTON_SPRITE = 'minecraft:gui/sprites/recipe_book/button';
export const RECIPE_BUTTON_ATLAS = 'minecraft:gui/recipe_button';

/** 第 i 格（0–8，按行）物品的左上角 */
export function gridSlot(i: number): [number, number] {
  return [GRID_X + (i % 3) * SLOT_STEP, GRID_Y + Math.floor(i / 3) * SLOT_STEP];
}

export const KEYS = ['A', 'B', 'C', 'D'] as const;
export type Key = (typeof KEYS)[number];

/**
 * 配方的写法（和游戏的有序配方 JSON 一样）：最多 3 行、每行最多 3 个字，A–D（不分大小写）是材料，
 * 空格、“.” 和别的字是空格子。返回 9 格，每格是材料字母或 null。
 */
export function parsePattern(text: string): (Key | null)[] {
  const rows = text.replace(/\r/g, '').split('\n').slice(0, 3);
  const out: (Key | null)[] = Array.from({ length: 9 }, () => null);
  rows.forEach((row, r) => {
    [...row].slice(0, 3).forEach((ch, c) => {
      const k = ch.toUpperCase();
      out[r * 3 + c] = (KEYS as readonly string[]).includes(k) ? (k as Key) : null;
    });
  });
  return out;
}

/**
 * 放材料的先后（格子序号）。bySlot：按格子从左到右、从上到下；byMaterial：同一种材料一起放
 * （按材料第一次出现的先后，同种里按格子顺序，像游戏里按住鼠标拖着分放）
 */
export function placementOrder(grid: readonly (Key | null)[], order: 'bySlot' | 'byMaterial'): number[] {
  const filled = grid.flatMap((k, i) => (k ? [i] : []));
  if (order === 'bySlot') return filled;
  const firstSeen: Key[] = [];
  for (const i of filled) if (!firstSeen.includes(grid[i]!)) firstSeen.push(grid[i]!);
  return firstSeen.flatMap((k) => filled.filter((i) => grid[i] === k));
}

/**
 * 合成后留在格子里的容器（游戏里桶装的材料合成后剩下空桶、瓶装的剩下玻璃瓶）；没有剩余时是 null
 */
export function craftingRemainder(id: string): string | null {
  const bare = id.replace(/^minecraft:/, '');
  if (bare === 'milk_bucket' || bare === 'water_bucket' || bare === 'lava_bucket' || bare === 'powder_snow_bucket') return 'minecraft:bucket';
  if (bare === 'honey_bottle' || bare === 'dragon_breath') return 'minecraft:glass_bottle';
  return null;
}

export interface Beats {
  /** 每次放材料的时刻（按 placementOrder 的先后） */
  place: number[];
  /** 结果格出现成品的时刻（最后一个材料落下的那一刻；没有材料时是开始放的时刻） */
  resultAt: number;
  /** 拿走成品的时刻；不拿时是 null */
  takeAt: number | null;
  /** 光标移到结果格上的时刻（拿之前）；不拿时是 null */
  hoverResultAt: number | null;
}

/**
 * 停留阶段里的节拍。进入完成后 0.3 秒（停留短时取 15%）开始放材料，间隔 placeInterval；
 * 放不下时缩短间隔，让成品在拿走（或退出）之前至少留 0.8 秒（停留短时取 30%）。
 * 拿走在退出前 0.45 秒（停留短时取 20%），光标提前 0.25 秒（不超过停留的 10%）移到结果格上
 */
export function beats(inEnd: number, outStart: number, count: number, placeInterval: number, take: boolean): Beats {
  const hold = Math.max(0, outStart - inEnd);
  const start = inEnd + Math.min(0.3, hold * 0.15);
  const takeAt = take ? outStart - Math.min(0.45, hold * 0.2) : null;
  const lastLimit = (takeAt ?? outStart) - Math.min(0.8, hold * 0.3);
  const interval = count > 1 ? Math.max(0, Math.min(Math.max(0, placeInterval), (lastLimit - start) / (count - 1))) : 0;
  const place = Array.from({ length: count }, (_, i) => start + i * interval);
  const resultAt = place.at(-1) ?? start;
  const hoverResultAt = takeAt === null ? null : Math.max(resultAt, takeAt - Math.min(0.25, hold * 0.1));
  return { place, resultAt, takeAt, hoverResultAt };
}

/** 物品落进格子：0.1 秒里从 1.25 倍缩回 1 倍；落下之前是 0（不画） */
export const LAND_TIME = 0.1;
export function landScale(t: number, at: number): number {
  if (t < at) return 0;
  const p = Math.min(1, (t - at) / LAND_TIME);
  return 1 + 0.25 * (1 - p) * (1 - p);
}

/** 被拿走的成品：0.12 秒里缩到没有 */
export const TAKE_TIME = 0.12;
export function takeScale(t: number, at: number | null): number {
  if (at === null || t < at) return 1;
  const p = Math.min(1, (t - at) / TAKE_TIME);
  return 1 - p;
}

export interface Placement {
  /** 一个界面像素多少设计单位（放不下时比 guiScale 小） */
  unit: number;
  /** 面板左上角的界面坐标（界面原点在舞台左上角），取整 */
  x: number;
  y: number;
}

/** 放不下时整体缩小（面板四周至少留 margin，居中时留 4），再按停靠位置摆 */
export function placePanel(stage: { width: number; height: number }, guiScale: number, anchor: Anchor, margin: number): Placement {
  const m = anchor === 'center' ? 4 : Math.max(0, margin);
  const unit = Math.max(0.1, Math.min(guiScale, stage.width / (CONTAINER_W + 2 * m), stage.height / (CONTAINER_H + 2 * m)));
  const p = anchorTopLeft({ width: stage.width / unit, height: stage.height / unit }, anchor, CONTAINER_W, CONTAINER_H, m);
  return { unit, x: Math.round(p.x), y: Math.round(p.y) };
}

/** 进入（p 从 0 到 1）和退出（q 从 0 到 1）时面板的缩放：从 0.92 倍放大到 1 倍，退出反过来 */
export function panelScale(p: number, q: number): number {
  const ease = (x: number) => 1 - (1 - x) ** 3;
  return 0.92 + 0.08 * ease(p) - 0.08 * q * q * q;
}
