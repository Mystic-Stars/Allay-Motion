// 049 游戏模式切换（F3 + F4）的版式和节拍（界面像素、秒）。纯函数，验收测试直接导入。依据见 docs/templates/game-mode-switcher.md。
//
// 局部坐标：原点在底板的左上角，也就是游戏里的 (⌊界面宽/2⌋ − 62, ⌊界面高/2⌋ − 31 − 27)。

/** 四种模式，按游戏里的排列（也是按 F4 切换的顺序）：创造 → 生存 → 冒险 → 旁观 → 创造 */
export const MODES = ['creative', 'survival', 'adventure', 'spectator'] as const;
export type Mode = (typeof MODES)[number];

/** 每种模式格子里的图标（物品 ID，都在 packages/assets 的物品或方块目录里） */
export const ICONS: Readonly<Record<Mode, string>> = {
  creative: 'minecraft:grass_block',
  survival: 'minecraft:iron_sword',
  adventure: 'minecraft:map',
  spectator: 'minecraft:ender_eye',
};

/** 底板：gui/container/gamemode_switcher（128 × 128 图集）左上角的 125 × 75 */
export const PANEL_W = 125;
export const PANEL_H = 75;
export const ATLAS = 128;
/** 格子 26 × 26，相邻格子间隔 5（一格占 31），四格总宽 4·31 − 5 = 119 */
export const SLOT = 26;
export const SLOT_STEP = 31;
export const ALL_SLOTS_W = MODES.length * SLOT_STEP - 5;
/** 图标在格子里 (5, 5)，16 × 16 */
export const ICON_OFFSET = 5;
export const ICON = 16;

/** 游戏里的 x：底板 w/2 − 62，格子 w/2 − ⌊119/2⌋ + 31i = w/2 − 59 + 31i（整数除法），所以格子在底板里从 3 起 */
export const PANEL_X_FROM_CENTER = 62;
export const SLOTS_X_FROM_CENTER = Math.floor(ALL_SLOTS_W / 2);
/** 游戏里的 y：格子 h/2 − 31，底板 h/2 − 31 − 27，模式名 h/2 − 31 − 20，按键提示 h/2 + 5 */
export const SLOT_Y = 27;
export const NAME_Y = 7;
export const HINT_Y = 31 + 27 + 5;
/** 文字水平居中在 w/2，也就是底板里的 62 */
export const TEXT_CX = PANEL_X_FROM_CENTER;

/** 第 i 格（0–3）的左上角，底板坐标 */
export function slotPos(i: number): [number, number] {
  return [PANEL_X_FROM_CENTER - SLOTS_X_FROM_CENTER + SLOT_STEP * i, SLOT_Y];
}

/** 第 i 格图标的左上角 */
export function iconPos(i: number): [number, number] {
  const [x, y] = slotPos(i);
  return [x + ICON_OFFSET, y + ICON_OFFSET];
}

export const modeIndex = (m: string, fallback: Mode): number => {
  const i = (MODES as readonly string[]).indexOf(m);
  return i >= 0 ? i : MODES.indexOf(fallback);
};

/** 从 from 按 F4 走到 to 要按几次：F4 只会往下一个走，所以是 (to − from) mod 4，再加 laps 整圈 */
export function pressCount(from: number, to: number, laps: number): number {
  return (((to - from) % MODES.length) + MODES.length) % MODES.length + MODES.length * Math.max(0, Math.round(laps));
}

/**
 * 每次按 F4 的时刻：进入完成后 delay 秒按第一次，之后每 interval 秒一次。停留放不下时 delay 不超过停留的 30%、
 * 间隔按比例压缩，最后一次不晚于退出前 0.5 秒（停留很短时取停留的 30%），让最后的模式名看得清
 */
export function pressTimes(presses: number, inEnd: number, outStart: number, delay: number, interval: number): number[] {
  if (presses <= 0) return [];
  const hold = Math.max(0, outStart - inEnd);
  const d = Math.min(Math.max(0, delay), hold * 0.3);
  const room = Math.max(0, hold - d - Math.min(0.5, hold * 0.3));
  const step = presses > 1 ? Math.min(Math.max(0, interval), room / (presses - 1)) : 0;
  return Array.from({ length: presses }, (_, i) => inEnd + d + i * step);
}

/** t 时刻选中第几格：从 from 起，t 之前按了几次就往后走几格 */
export function selectedAt(t: number, from: number, times: readonly number[]): number {
  let n = 0;
  while (n < times.length && t >= times[n]!) n++;
  return (from + n) % MODES.length;
}

/** 多行的模式名 → 四个名字（按创造、生存、冒险、旁观），不够的用 fallback 补 */
export function parseLabels(text: string, fallback: readonly string[]): string[] {
  const lines = text.split('\n').map((l) => l.trim());
  return MODES.map((_, i) => (lines[i] && lines[i] !== '' ? lines[i]! : (fallback[i] ?? '')));
}

export type Rect = [x: number, y: number, w: number, h: number];

/** 没有贴图时选中框画成 2 像素宽的白框（四条）。参数分开写：打包后的 JS 里数组推不成四元组（docs/templates/batch-1.md） */
export function frameRects(x: number, y: number, w: number, h: number, t = 2): Rect[] {
  return [
    [x, y, w, t],
    [x, y + h - t, w, t],
    [x, y + t, t, h - 2 * t],
    [x + w - t, y + t, t, h - 2 * t],
  ];
}

/** 进入时底板从 POP_FROM 倍放大到 1；图标依次弹出，每格晚 STAGGER（占整段进度的比例） */
export const POP_FROM = 0.85;
export const STAGGER = 0.12;
export function staggered(p: number, i: number, count: number): number {
  const span = Math.max(0.2, 1 - STAGGER * Math.max(0, count - 1));
  const q = (p - STAGGER * i) / span;
  return q <= 0 ? 0 : q >= 1 ? 1 : q;
}
