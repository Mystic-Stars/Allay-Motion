// 047 熔炼的版式和熔炼过程（界面像素、秒）。纯函数，验收测试直接导入。依据见 docs/templates/furnace-smelt.md。
import { anchorTopLeft, type Anchor } from '../../_lib/src/gui';
import { CONTAINER_H, CONTAINER_W } from '../../_lib/src/ui-container';

export type Kind = 'furnace' | 'blastFurnace' | 'smoker';
export const KINDS: readonly Kind[] = ['furnace', 'blastFurnace', 'smoker'];

/** 贴图目录名（面板 gui/container/<dir>、精灵 gui/sprites/container/<dir>/…）和游戏里熔炼一个物品的刻数 */
export function kindInfo(kind: Kind): { dir: string; cookTicks: number } {
  if (kind === 'blastFurnace') return { dir: 'blast_furnace', cookTicks: 100 };
  if (kind === 'smoker') return { dir: 'smoker', cookTicks: 100 };
  return { dir: 'furnace', cookTicks: 200 };
}

export const panelTexture = (kind: Kind): string => `minecraft:gui/container/${kindInfo(kind).dir}`;
export const litSprite = (kind: Kind): string => `minecraft:gui/sprites/container/${kindInfo(kind).dir}/lit_progress`;
export const burnSprite = (kind: Kind): string => `minecraft:gui/sprites/container/${kindInfo(kind).dir}/burn_progress`;

/** 物品的左上角：输入、燃料、产物（产物的大格 26 × 26 在 (112, 31)） */
export const INPUT: readonly [number, number] = [56, 17];
export const FUEL: readonly [number, number] = [56, 53];
export const OUTPUT: readonly [number, number] = [116, 35];
export const OUTPUT_BIG: readonly [number, number, number, number] = [112, 31, 26, 26];
/** 火焰 14 × 14 在 (56, 36)；箭头 24 × 16 在 (79, 34) */
export const FLAME = { x: 56, y: 36, w: 14, h: 14 } as const;
export const ARROW = { x: 79, y: 34, w: 24, h: 16 } as const;
/** 1.20.1 的旧图集（面板贴图右边）：火焰、箭头 */
export const FLAME_ATLAS: readonly number[] = [176, 0, 14, 14];
export const ARROW_ATLAS: readonly number[] = [176, 14, 24, 16];
/** 标题水平居中、y = 6；“物品栏”在 (8, 72)；容器标签 #404040、不带阴影 */
export const TITLE_Y = 6;
export const INVENTORY_LABEL_X = 8;
export const INVENTORY_LABEL_Y = 72;
export const LABEL_COLOR = '#404040';
/** 配方书按钮：左上角 (20, 34)，20 × 18 */
export const RECIPE_BUTTON = { x: 20, y: 34, w: 20, h: 18 } as const;
export const RECIPE_BUTTON_SPRITE = 'minecraft:gui/sprites/recipe_book/button';
export const RECIPE_BUTTON_ATLAS = 'minecraft:gui/recipe_button';

/** 标题的 x：(176 − 宽) / 2，向下取整 */
export const titleX = (width: number): number => Math.floor((CONTAINER_W - width) / 2);

/**
 * 一个燃料能烧多久（熔炉的刻数）。高炉、烟熏炉烧燃料快一倍、熔炼也快一倍，所以“一个燃料能熔几个物品”三种炉子一样：
 * 刻数 ÷ 200。不认识的物品按煤（1600 刻，8 个）
 */
const FUEL_TICKS: Readonly<Record<string, number>> = {
  coal: 1600,
  charcoal: 1600,
  coal_block: 16000,
  lava_bucket: 20000,
  blaze_rod: 2400,
  dried_kelp_block: 4001,
  oak_planks: 300,
  oak_log: 300,
  stick: 100,
  bamboo: 50,
};
export function fuelItems(id: string): number {
  return (FUEL_TICKS[id.replace(/^minecraft:/, '')] ?? 1600) / 200;
}
/** 烧完后留在燃料格里的东西（岩浆桶留下空桶）；没有时是 null */
export const fuelRemainder = (id: string): string | null => (id.replace(/^minecraft:/, '') === 'lava_bucket' ? 'minecraft:bucket' : null);

export interface Process {
  /** 开始烧（第一个燃料放进去、点着）的时刻 */
  start: number;
  /** 熔炼一个物品的秒数 */
  cook: number;
  /** 一共熔几个（不超过输入数量，燃料不够时更少） */
  loops: number;
  /** 一个燃料能熔几个物品 */
  perFuel: number;
  /** 一共要用几个燃料 */
  fuelsUsed: number;
}

/**
 * 熔炼的安排。进入完成后 0.25 秒（停留短时取 10%）点火；一个物品熔 cookTime 秒，
 * 熔不完时加快，让最后一个在退出前 0.5 秒（停留短时取 15%）熔完。燃料不够时少熔几个（游戏里火灭了就停）
 */
export function planProcess(inEnd: number, outStart: number, cookTime: number, loops: number, inputCount: number, fuelCount: number, perFuel: number): Process {
  const hold = Math.max(0, outStart - inEnd);
  const start = inEnd + Math.min(0.25, hold * 0.1);
  const end = outStart - Math.min(0.5, hold * 0.15);
  const byFuel = Math.floor(Math.max(1, fuelCount) * perFuel + 1e-9);
  const n = Math.max(0, Math.min(Math.round(loops), Math.round(inputCount), byFuel));
  const cook = Math.max(1e-3, n > 0 ? Math.min(cookTime, (end - start) / n) : cookTime);
  const fuelsUsed = n > 0 ? Math.min(Math.max(1, fuelCount), Math.ceil(n / perFuel - 1e-9)) : 1;
  return { start, cook, loops: n, perFuel, fuelsUsed };
}

export interface FurnaceState {
  /** 已经熔好几个（产物 +k、输入 −k） */
  done: number;
  /** 当前这一个的进度 0–1（箭头）；没在熔时是 0 */
  cookProgress: number;
  /** 着火吗；剩余燃烧时间的比例 0–1（火焰） */
  lit: boolean;
  litProgress: number;
  /** 已经放进去烧的燃料个数（燃料格 −k） */
  fuelsTaken: number;
}

/**
 * t 时刻的状态（闭式）。以“物品”为时间单位：e = (t − start) / cook。第 k 个燃料（k 从 0 起）在 e = k × perFuel 时放进去，
 * 只在还有东西要熔时才放；火一直烧到最后一个燃料烧完（熔完了火也不马上灭，同游戏）
 */
export function furnaceState(t: number, p: Process): FurnaceState {
  if (t < p.start) return { done: 0, cookProgress: 0, lit: false, litProgress: 0, fuelsTaken: 0 };
  const e = (t - p.start) / p.cook;
  const burnEnd = p.fuelsUsed * p.perFuel;
  const lit = e < burnEnd;
  const fuelsTaken = Math.min(p.fuelsUsed, Math.floor(e / p.perFuel) + 1);
  const litProgress = lit ? 1 - (e - Math.floor(e / p.perFuel) * p.perFuel) / p.perFuel : 0;
  const x = Math.min(e, burnEnd);
  const done = Math.min(p.loops, Math.floor(x + 1e-9));
  const cookProgress = done < p.loops && lit ? x - Math.floor(x) : 0;
  return { done, cookProgress, lit, litProgress, fuelsTaken };
}

/** 火焰露出的行数：ceil(比例 × 13) + 1，从贴图底部往上取（着火时至少 1 行） */
export const flameRows = (litProgress: number): number => Math.ceil(Math.min(1, Math.max(0, litProgress)) * 13) + 1;
/** 箭头的宽：ceil(进度 × 24) */
export const arrowWidth = (cookProgress: number): number => Math.ceil(Math.min(1, Math.max(0, cookProgress)) * ARROW.w);

export interface Placement {
  unit: number;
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

/** 进入（p）和退出（q）时面板往下的偏移（界面像素）：从下面 12 升上来，退出时沉下去 */
export function panelDrop(p: number, q: number): number {
  return 12 * (1 - p) ** 3 + 12 * q * q;
}

/** 物品出现、熔好的那一刻的小弹跳：0.12 秒里从 1.2 倍缩回 1 倍 */
export function popScale(t: number, at: number): number {
  if (t < at) return 1;
  const k = Math.min(1, (t - at) / 0.12);
  return 1 + 0.2 * (1 - k) * (1 - k);
}

/** 拿走产物的时刻：退出前 0.35 秒（停留短时取 10%），不早于最后一个熔好 */
export function takeTime(outStart: number, hold: number, lastDone: number): number {
  return Math.max(lastDone, outStart - Math.min(0.35, hold * 0.1));
}
