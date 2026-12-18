// 投票条的版式、Boss 栏贴图和比赛曲线（纯函数，T-TPL-C088 直接测）。坐标是界面像素、y 向下。
// Boss 栏的数值和 boss-bar（039）相同，依据见 docs/templates/vote-bars.md。

/** 一条栏 182 × 5；名字的上边在栏的上边之上 9；两条栏上边相距 19（同游戏里叠着的 Boss 栏） */
export const BAR_W = 182;
export const BAR_H = 5;
export const NAME_ABOVE = 9;
export const BAR_PITCH = 19;
/** 栏在顶上时第一条的上边（同游戏） */
export const FIRST_BAR_TOP = 12;

/** 七种颜色，顺序就是旧图集 gui/bars 里从上到下的顺序 */
export const BAR_COLORS = ['pink', 'blue', 'red', 'green', 'yellow', 'purple', 'white'] as const;
export type BarColor = (typeof BAR_COLORS)[number];
export const toBarColor = (v: unknown, fallback: BarColor): BarColor => BAR_COLORS.find((c) => c === v) ?? fallback;

/** 1.20.2 起的精灵 */
export const sprite = (color: BarColor, part: 'background' | 'progress'): string => `minecraft:gui/sprites/boss_bar/${color}_${part}`;
/** 旧图集 gui/bars（256 × 256）里某种颜色的底和进度：[x, y, w, h] */
export function atlasRegion(color: BarColor, part: 'background' | 'progress', width = BAR_W): [number, number, number, number] {
  const i = BAR_COLORS.indexOf(color);
  return [0, i * 10 + (part === 'progress' ? BAR_H : 0), width, BAR_H];
}
/** 没有贴图时的纯色（看着接近的近似值，同 boss-bar） */
export const PLAIN_COLORS: Readonly<Record<BarColor, { fill: string; track: string }>> = {
  pink: { fill: '#EC00B8', track: '#4A0039' },
  blue: { fill: '#00B7EC', track: '#00394A' },
  red: { fill: '#EC3500', track: '#4A1100' },
  green: { fill: '#1DEC00', track: '#094A00' },
  yellow: { fill: '#E9EC00', track: '#494A00' },
  purple: { fill: '#7B00EC', track: '#27004A' },
  white: { fill: '#ECECEC', track: '#4A4A4A' },
};

export interface VoteLayout {
  width: number;
  height: number;
  /** 两条栏各自的上边、名字的上边（相对整块的上边） */
  barTops: [number, number];
  nameTops: [number, number];
}

/** 整块的版式：上边是第一条的名字 */
export function voteLayout(): VoteLayout {
  return { width: BAR_W, height: NAME_ABOVE + BAR_PITCH + BAR_H, barTops: [NAME_ABOVE, NAME_ABOVE + BAR_PITCH], nameTops: [0, BAR_PITCH] };
}

/** 进度 → 露出的像素数：0 不画，大于 0 至少 1 像素，满了正好 182（同 Boss 栏） */
export function filledWidth(p: number): number {
  if (!(p > 0)) return 0;
  if (p >= 1) return BAR_W;
  return Math.max(1, Math.min(BAR_W, Math.floor(p * BAR_W)));
}

/** 比赛在停留阶段的前 raceShare 里跑完；之后停在最终的百分比上 */
export const RACE_SHARE = 0.65;

/**
 * 比赛中一条栏的进度（0–1）：大势是 cubicOut 地涨到 target，叠上一段两头为 0 的起伏（race 越大起伏越大）。
 * 两条栏的相位差半个周期，所以中途会你追我赶、互相超过。p = 0 时 0，p = 1 时正好 target。
 */
export function raceValue(p: number, target: number, race: number, phase: number): number {
  if (p <= 0) return 0;
  if (p >= 1) return target;
  const base = target * (1 - (1 - p) ** 3);
  const wobble = 0.18 * race * Math.sin(2 * Math.PI * 1.25 * p + phase) * Math.sin(Math.PI * p);
  return Math.min(1, Math.max(0, base + wobble));
}

/** 百分比的显示：四舍五入到整数 */
export const percentText = (v: number): string => `${Math.round(Math.min(1, Math.max(0, v)) * 100)}%`;
/** 一个百分数拆成个、十、百位（从右往左），没有的高位是 null */
export function digitsOf(v: number): (number | null)[] {
  const n = Math.round(Math.min(1, Math.max(0, v)) * 100);
  return [n % 10, n >= 10 ? Math.floor(n / 10) % 10 : null, n >= 100 ? Math.floor(n / 100) : null];
}

/** 赢的那条闪：比赛结束后每 0.1 秒亮灭一次，闪 4 下 */
export const FLASH_PERIOD = 0.2;
export const FLASHES = 4;
export function flashOn(t: number, end: number): boolean {
  const u = t - end;
  if (u < 0 || u >= FLASH_PERIOD * FLASHES) return false;
  return u % FLASH_PERIOD < FLASH_PERIOD / 2;
}

/** 哪条赢：0 是 A，1 是 B，一样多时 null */
export const winner = (a: number, b: number): 0 | 1 | null => (a > b ? 0 : b > a ? 1 : null);
