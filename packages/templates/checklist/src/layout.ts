// 任务清单的版式和时间公式（纯函数，T-TPL-C077 直接测）。坐标是界面像素、y 向下；依据见 docs/templates/checklist.md。

/** 复选框的边长（20 × 20 的贴图）；文字在复选框右边 24、上边 + (20 − 8) / 2 */
export const BOX = 20;
export const LABEL_X = 24;
export const LABEL_DY = (BOX - 8) / 2;
/** 两条之间空 2；标题一行高 9，下面再空 3 */
export const ROW_GAP = 2;
export const ROW_PITCH = BOX + ROW_GAP;
export const TITLE_H = 9;
export const TITLE_GAP = 3;
/** 删除线：文字上边往下 3.5 到 4.5（1 个字体像素粗），左边比文字多出 1 */
export const STRIKE_Y = 3.5;
export const STRIKE_H = 1;
/** 最多几条 */
export const MAX_ITEMS = 10;

/** 面板：提示框的旧样式（1.21.1 及更早由代码画的那种）。底色和不透明度，边框上下两端的颜色和不透明度 */
export const PANEL_BACKGROUND = '#100010';
export const PANEL_BACKGROUND_ALPHA = 0xf0 / 255;
export const PANEL_BORDER_TOP = '#5000FF';
export const PANEL_BORDER_BOTTOM = '#28007F';
export const PANEL_BORDER_ALPHA = 0x50 / 255;

/** 动作的时长（秒）：面板出现、一条出现、打勾时复选框弹一下、删除线划过去、文字变灰 */
export const PANEL_TIME = 0.25;
export const ROW_TIME = 0.2;
export const ROW_SLIDE = 8;
export const CHECK_POP_TIME = 0.2;
export const CHECK_POP = 0.25;
export const STRIKE_TIME = 0.3;
export const STRIKE_DELAY = 0.05;
export const DIM_TIME = 0.25;
/** 停留阶段开始后多久打第一个勾；最后一个勾离退出至少留多久（让删除线划完） */
export const FIRST_CHECK = 0.35;
export const CHECK_TAIL = STRIKE_DELAY + STRIKE_TIME;

/** 一个矩形：左上角和宽高，相对文字区的左上角 */
export type Rect = readonly [x: number, y: number, w: number, h: number];

/**
 * “哪几条打勾”：逗号、空格、顿号分开的序号（从 1 数），可以写范围“2-4”；“全部”“all”“*”是每一条。
 * 超出条数的序号忽略。返回从小到大、不重复的序号（从 0 数）。
 */
export function parseChecked(text: string, count: number): number[] {
  const s = text.trim().toLowerCase();
  if (s === '') return [];
  if (s === '*' || s === 'all' || s === '全部') return Array.from({ length: count }, (_, i) => i);
  const out = new Set<number>();
  for (const token of s.split(/[\s,，、;；]+/)) {
    const range = /^(\d+)\s*[-~–—]\s*(\d+)$/.exec(token);
    const lo = range ? Number(range[1]) : /^\d+$/.test(token) ? Number(token) : Number.NaN;
    const hi = range ? Number(range[2]) : lo;
    if (!Number.isFinite(lo)) continue;
    for (let i = Math.min(lo, hi); i <= Math.max(lo, hi) && i <= count; i++) if (i >= 1) out.add(i - 1);
  }
  return [...out].sort((a, b) => a - b);
}

/** 第 index 条的上边（有标题时在标题下面） */
export const rowTop = (index: number, hasTitle: boolean): number => (hasTitle ? TITLE_H + TITLE_GAP : 0) + index * ROW_PITCH;

/** 文字区（不含面板的边）的宽高：标题和每条（复选框 + 文字）里最宽的那个；条目的高度是最后一条复选框的下边 */
export function contentSize(titleWidth: number, labelWidths: readonly number[], hasTitle: boolean): { width: number; height: number } {
  const rows = labelWidths.length;
  const width = Math.ceil(Math.max(hasTitle ? titleWidth : 0, ...labelWidths.map((w) => LABEL_X + w), rows > 0 ? BOX : 0));
  const height = rows > 0 ? rowTop(rows - 1, hasTitle) + BOX : hasTitle ? TITLE_H - 1 : 0;
  return { width, height };
}

/** 面板的底：中间一块，加上下左右各 1 像素宽的边（四个角各缺 1 像素），同提示框 */
export function panelBackground(tw: number, th: number): Rect[] {
  return [
    [-3, -4, tw + 6, 1],
    [-3, th + 3, tw + 6, 1],
    [-3, -3, tw + 6, th + 6],
    [-4, -3, 1, th + 6],
    [tw + 3, -3, 1, th + 6],
  ];
}

/** 面板的边框（底的里面一圈，1 像素宽）：上边、下边纯色，左右两条竖线从上到下渐变 */
export function panelBorder(tw: number, th: number): { top: Rect; bottom: Rect; left: Rect; right: Rect } {
  return {
    top: [-3, -3, tw + 6, 1],
    bottom: [-3, th + 2, tw + 6, 1],
    left: [-3, -2, 1, th + 4],
    right: [tw + 2, -2, 1, th + 4],
  };
}

/** 面板看得见的外框：文字区四周各 4 */
export const PANEL_PAD = 4;

const channel = (hex: string, i: number): number => Number.parseInt(hex.slice(1 + i * 2, 3 + i * 2), 16);

/** 两个 #RRGGBB 按 0–255 的数值线性混合，返回 #RRGGBB */
export function mixHex(a: string, b: string, p: number): string {
  const q = Math.min(1, Math.max(0, p));
  return `#${[0, 1, 2].map((i) => Math.round(channel(a, i) + (channel(b, i) - channel(a, i)) * q).toString(16).padStart(2, '0')).join('')}`.toUpperCase();
}

/** 竖线渐变切成 1 个界面像素高的小条，第 index 条（共 count 条）取它中点处的颜色 */
export const gradientSlice = (index: number, count: number): string => mixHex(PANEL_BORDER_TOP, PANEL_BORDER_BOTTOM, (index + 0.5) / Math.max(1, count));

export interface ChecklistTimes {
  /** 面板出现的起止 */
  panelStart: number;
  panelEnd: number;
  /** 每一条开始出现的时刻 */
  rows: number[];
  /** 每个要打勾的条目打勾的时刻（和 checked 一一对应） */
  checks: number[];
}

/**
 * 时间安排。进入阶段 [inStart, inEnd]：面板先用 PANEL_TIME（不超过进入的 40%）出现，各条在剩下的时间里依次出现，
 * 最后一条正好在 inEnd 出现完。停留阶段 [holdStart, holdEnd]：FIRST_CHECK 后打第一个勾，之后每隔 interval 打一个；
 * 停留太短放不下时把间隔压短，最后一个勾离 holdEnd 至少留 CHECK_TAIL（停留本身更短时就从停留开始一起打）。
 */
export function checklistTimes(inStart: number, inEnd: number, holdStart: number, holdEnd: number, rows: number, checks: number, interval: number): ChecklistTimes {
  const span = Math.max(0, inEnd - inStart);
  const panelTime = Math.min(PANEL_TIME, span * 0.4);
  const panelEnd = inStart + panelTime;
  const rowTime = Math.min(ROW_TIME, Math.max(0, inEnd - panelEnd));
  const rowSpan = Math.max(0, inEnd - panelEnd - rowTime);
  const rowStarts = Array.from({ length: rows }, (_, i) => panelEnd + (rows > 1 ? (rowSpan * i) / (rows - 1) : rowSpan));
  const first = Math.min(holdStart + FIRST_CHECK, Math.max(holdStart, holdEnd - CHECK_TAIL));
  const room = Math.max(0, holdEnd - CHECK_TAIL - first);
  const step = checks > 1 ? Math.min(Math.max(0, interval), room / (checks - 1)) : 0;
  return { panelStart: inStart, panelEnd, rows: rowStarts, checks: Array.from({ length: checks }, (_, i) => first + step * i) };
}

/** 一段动作的进度：start 之前 0，start + duration 之后 1（duration 为 0 时是阶跃） */
export function stepProgress(t: number, start: number, duration: number): number {
  if (duration <= 0) return t >= start ? 1 : 0;
  if (t <= start) return 0;
  if (t >= start + duration) return 1;
  return (t - start) / duration;
}

/** 打勾时复选框的大小：1 → 1 + CHECK_POP → 1，正弦的半个周期 */
export function checkPop(t: number, at: number): number {
  const u = t - at;
  if (u <= 0 || u >= CHECK_POP_TIME) return 1;
  return 1 + CHECK_POP * Math.sin((Math.PI * u) / CHECK_POP_TIME);
}
