// 042 快捷栏的版式和节拍（界面像素、秒）。纯函数，验收测试直接导入。依据见 docs/templates/hotbar-switch.md。
//
// 局部坐标：原点在快捷栏左边、选中框的上边，也就是游戏里的 (界面宽/2 − 91, 界面高 − 23)。
// 这样快捷栏是 (0, 1, 182, 22)，选中框、副手栏的上边都在 0。

/** 快捷栏 182 × 22，选中框 24 × 23，副手栏 29 × 24，相邻两格相距 20 */
export const BAR_W = 182;
export const BAR_H = 22;
export const SEL_W = 24;
export const SEL_H = 23;
export const OFF_W = 29;
export const OFF_H = 24;
export const SLOT_STEP = 20;
export const ITEM = 16;
export const SLOTS = 9;

export type Rect = [x: number, y: number, w: number, h: number];

/** 快捷栏：游戏里在 (w/2 − 91, h − 22) */
export const barRect = (): Rect => [0, 1, BAR_W, BAR_H];
/** 第 slot 格（0–8）的选中框：游戏里在 (w/2 − 91 − 1 + 20·slot, h − 22 − 1) */
export const selectionRect = (slot: number): Rect => [-1 + SLOT_STEP * slot, 0, SEL_W, SEL_H];
/** 第 slot 格（0–8）物品的左上角：游戏里在 (w/2 − 90 + 20·slot + 2, h − 16 − 3) */
export const itemPos = (slot: number): [number, number] => [3 + SLOT_STEP * slot, 4];

export type OffhandSide = 'left' | 'right';
/** 副手栏：主手是右手（默认）时副手栏在左边 (w/2 − 91 − 29, h − 23)，左撇子时在右边 (w/2 + 91, h − 23) */
export const offhandRect = (side: OffhandSide): Rect => (side === 'left' ? [-OFF_W, 0, OFF_W, OFF_H] : [BAR_W, 0, OFF_W, OFF_H]);
/** 副手物品：左边 (w/2 − 91 − 26, h − 19)，右边 (w/2 + 91 + 10, h − 19) */
export const offhandItemPos = (side: OffhandSide): [number, number] => (side === 'left' ? [-26, 4] : [BAR_W + 10, 4]);

/** 物品名的上边：生存、冒险在 h − 59（上面让出生命值、饥饿值），创造、旁观不扣血，低 14 */
export const NAME_Y = { survival: -36, creative: -22 } as const;
export type NameRow = keyof typeof NAME_Y;
/** 物品名水平居中在快捷栏中线 */
export const NAME_CX = BAR_W / 2;

/** 一刻 1/20 秒；物品名显示 40 刻，最后 10 刻淡出 */
export const TICK = 1 / 20;
export const NAME_TICKS = 40;
export const NAME_FADE_TICKS = 10;

/** 物品名在换格后 ticks 刻的不透明度（0–1）：剩余刻数 × 256 / 10，封顶 255（游戏按整刻算，不插值） */
export function nameAlpha(ticks: number): number {
  const remaining = NAME_TICKS - Math.floor(Math.max(0, ticks));
  if (remaining <= 0) return 0;
  return Math.min(255, Math.floor((remaining * 256) / NAME_FADE_TICKS)) / 255;
}

/** 文本里的格子编号（1–9，空白或逗号隔开）→ 0–8；不合法的忽略 */
export function parseSlots(text: string): number[] {
  return text
    .split(/[\s,，、]+/)
    .filter((s) => /^[1-9]$/.test(s))
    .map((s) => Number(s) - 1);
}

/** “格:数量”的列表（例如 “3:64 6:32”）→ 每格的数量（0–8 → 1–99），没写的是 1 */
export function parseCounts(text: string): number[] {
  const out = Array.from({ length: SLOTS }, () => 1);
  for (const m of text.matchAll(/([1-9])\s*[:：×xX*]\s*(\d{1,3})/g)) out[Number(m[1]) - 1] = Math.min(99, Math.max(1, Number(m[2])));
  return out;
}

/** 选中框依次停在哪几格：起点、经过的格、终点，去掉相邻重复 */
export function slotPath(from: number, steps: readonly number[], to: number): number[] {
  const out: number[] = [];
  for (const s of [from, ...steps, to]) if (out.at(-1) !== s) out.push(s);
  return out;
}

/**
 * 每次换格的时刻（path 的第 i + 1 格在 times[i] 选中）：进入完成后 delay 秒换第一次，之后每 interval 秒一次。
 * 停留放不下时：delay 不超过停留的 30%，间隔按比例压缩，最后一次换格不晚于退出前 0.6 秒（给物品名留出显示时间），
 * 也不早于进入完成
 */
export function switchTimes(switches: number, inEnd: number, outStart: number, delay: number, interval: number): number[] {
  if (switches <= 0) return [];
  const hold = Math.max(0, outStart - inEnd);
  const d = Math.min(Math.max(0, delay), hold * 0.3);
  const room = Math.max(0, hold - d - Math.min(0.6, hold * 0.3));
  const step = switches > 1 ? Math.min(Math.max(0, interval), room / (switches - 1)) : 0;
  return Array.from({ length: switches }, (_, i) => inEnd + d + i * step);
}

/** t 时刻选中的是 path 的第几项 */
export function pathIndexAt(t: number, times: readonly number[]): number {
  let i = 0;
  while (i < times.length && t >= times[i]!) i++;
  return i;
}

/**
 * t 时刻显示哪一格的物品名、不透明度多少。游戏的规则：选中的格子是空的，物品名立刻消失；换到的物品和上一格不同
 * （物品或名字不同），计时从 40 刻重新开始；相同就接着倒数。开头的格子当作已经选了很久（不显示名字）。
 * keys[slot] 是这一格物品的“物品 + 名字”，空格子是 null
 */
export function nameState(t: number, path: readonly number[], times: readonly number[], keys: readonly (string | null)[]): { slot: number; alpha: number } | null {
  let since: number | null = null;
  let last = keys[path[0] ?? 0] ?? null;
  const n = pathIndexAt(t, times);
  for (let i = 1; i <= n; i++) {
    const key = keys[path[i]!] ?? null;
    if (key === null) since = null;
    else if (key !== last) since = times[i - 1]!;
    last = key;
  }
  const slot = path[n]!;
  if (since === null || keys[slot] == null) return null;
  const alpha = nameAlpha((t - since) / TICK);
  return alpha > 0 ? { slot, alpha } : null;
}

/** 整组的外框（局部坐标）：快捷栏，加副手栏时两边各让出 29（快捷栏仍在正中，同游戏），显示物品名时加上名字那一行 */
export function groupBox(opts: { offhand: boolean; showName: boolean; nameRow: NameRow; nameWidth: number }): { x: number; y: number; w: number; h: number } {
  let x0 = opts.offhand ? -OFF_W : 0;
  let x1 = opts.offhand ? BAR_W + OFF_W : BAR_W;
  if (opts.showName && opts.nameWidth > 0) {
    x0 = Math.min(x0, Math.floor(NAME_CX - opts.nameWidth / 2) - 1);
    x1 = Math.max(x1, Math.ceil(NAME_CX + opts.nameWidth / 2) + 1);
  }
  const y0 = opts.showName ? NAME_Y[opts.nameRow] : 0;
  const y1 = opts.offhand ? OFF_H : SEL_H;
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}

/** 没有贴图时选中框画成 2 像素宽的白框（四条）。参数分开写：打包后的 JS 里数组推不成四元组（docs/templates/batch-1.md） */
export function frameRects(x: number, y: number, w: number, h: number, t = 2): Rect[] {
  return [
    [x, y, w, t],
    [x, y + h - t, w, t],
    [x, y + t, t, h - 2 * t],
    [x + w - t, y + t, t, h - 2 * t],
  ];
}

/** 进入、退出时物品依次弹出 / 收起：第 i 格比前一格晚 STAGGER（占整段进度的比例） */
export const STAGGER = 0.05;
/** 第 i 个物品在整段进度 p（0–1）时的进度（0–1） */
export function staggered(p: number, i: number, count: number): number {
  const span = Math.max(0.2, 1 - STAGGER * Math.max(0, count - 1));
  const q = (p - STAGGER * i) / span;
  return q <= 0 ? 0 : q >= 1 ? 1 : q;
}
