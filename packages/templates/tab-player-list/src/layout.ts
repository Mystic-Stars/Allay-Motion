// 050 玩家列表（按住 Tab）的版式和节拍（界面像素、秒）。纯函数，验收测试直接导入。依据见 docs/templates/tab-player-list.md。
//
// 局部坐标：x 以界面的水平中线为 0（游戏里的 w/2），y 和游戏一样从界面顶边算起（列表从 y = 10 开始）。

/** 一行 9 高：8 高的行底加 1 的间隔 */
export const ROW_H = 9;
export const ROW_FILL_H = 8;
/** 每列最多 20 人；列间距 5；列宽里头像 9（8 + 1）、名字后面留 13（信号格 10 加空隙） */
export const MAX_ROWS = 20;
export const COL_GAP = 5;
export const HEAD = 8;
export const HEAD_ADVANCE = 9;
export const TAIL = 13;
/** 信号格 10 × 8，在行尾往左 11 */
export const PING_W = 10;
export const PING_H = 8;
export const PING_FROM_RIGHT = 11;
/** 列表的上边：y = 10；整块底比内容向外扩 1 */
export const TOP = 10;
/** 列宽的上限是界面宽减 50 */
export const SIDE_LIMIT = 50;
/** 这个模板最多多少人（绘制调用的预算：每个名字一个文字对象；游戏里最多 80） */
export const MAX_PLAYERS = 30;

/** 整块的底 0x80000000，每行的底 0x20FFFFFF */
export const BACKGROUND = { color: '#000000', alpha: 0x80 / 255 } as const;
export const ROW_FILL = { color: '#FFFFFF', alpha: 0x20 / 255 } as const;

export interface PlayerLine {
  name: string;
  /** 毫秒；−1 是未知 */
  ping: number;
}

/** 多行的玩家：每行“名字”或“名字 延迟”（延迟写 ? 是未知）；没写延迟时 defaultPing。空行忽略，最多 MAX_PLAYERS 人 */
export function parsePlayers(text: string, defaultPing = 50): PlayerLine[] {
  const out: PlayerLine[] = [];
  for (const raw of text.split('\n')) {
    const line = raw.trim();
    if (line === '') continue;
    const m = /^(.*\S)\s+(\d{1,5}|\?)$/.exec(line);
    if (m) out.push({ name: m[1]!, ping: m[2] === '?' ? -1 : Number(m[2]) });
    else out.push({ name: line, ping: defaultPing });
    if (out.length >= MAX_PLAYERS) break;
  }
  return out;
}

/** 信号格：未知是 0（ping_unknown），否则 5 格（< 150 毫秒）到 1 格（≥ 1000） */
export function pingLevel(ping: number): number {
  if (ping < 0) return 0;
  if (ping < 150) return 5;
  if (ping < 300) return 4;
  if (ping < 600) return 3;
  if (ping < 1000) return 2;
  return 1;
}

/** n 个人分几列、每列几行：从 1 列起加，直到每列不超过 20 人；forced > 0 时按指定的列数 */
export function columnsFor(n: number, forced = 0): { cols: number; rows: number } {
  if (n <= 0) return { cols: 1, rows: 0 };
  if (forced > 0) {
    const cols = Math.min(forced, n);
    return { cols, rows: Math.ceil(n / cols) };
  }
  let cols = 1;
  let rows = n;
  while (rows > MAX_ROWS) {
    cols++;
    rows = Math.ceil(n / cols);
  }
  return { cols, rows };
}

/** 排序：游戏按名字（不分大小写）排；sort 为 false 时按写的顺序。返回排好后的序号 */
export function displayOrder(names: readonly string[], present: readonly number[], sort: boolean): number[] {
  const idx = [...present];
  if (!sort) return idx.sort((a, b) => a - b);
  return idx.sort((a, b) => {
    const x = names[a]!.toLowerCase();
    const y = names[b]!.toLowerCase();
    return x < y ? -1 : x > y ? 1 : a - b;
  });
}

export type Rect = [x: number, y: number, w: number, h: number];

export interface TabLayout {
  /** 列宽、每列几行 */
  colW: number;
  rows: number;
  /** 页眉、列表、页脚各自的底（没有的是 null） */
  headerBg: Rect | null;
  listBg: Rect;
  footerBg: Rect | null;
  /** 页眉、页脚每一行的上边 */
  headerY: number[];
  footerY: number[];
  /** 第 i 个显示位置（排好序后的第 i 个）的行：左上角 */
  slots: [number, number][];
  /** 整块的外框 */
  box: { x: number; y: number; w: number; h: number };
}

const half = (v: number) => Math.trunc(v / 2);

/**
 * 游戏的排法。nameW 是排好序的各行名字宽（界面像素）；headerW、footerW 是页眉、页脚每一行的宽（没有时是空数组）。
 * guiW 是界面宽（列宽不超过 guiW − 50）。整数除法照游戏
 */
export function tabLayout(nameW: readonly number[], headerW: readonly number[], footerW: readonly number[], guiW: number, forcedCols = 0): TabLayout {
  const n = nameW.length;
  const { cols, rows } = columnsFor(n, forcedCols);
  const maxName = nameW.reduce((m, w) => Math.max(m, w), 0);
  const colW = Math.max(HEAD_ADVANCE + TAIL, Math.trunc(Math.min(cols * (HEAD_ADVANCE + maxName + TAIL), Math.max(cols * (HEAD_ADVANCE + TAIL), guiW - SIDE_LIMIT)) / cols));
  const listW = colW * cols + (cols - 1) * COL_GAP;
  const x0 = -half(listW);
  let l1 = listW;
  for (const w of [...headerW, ...footerW]) l1 = Math.max(l1, Math.ceil(w));
  const bgX = -half(l1) - 1;
  const bgW = 2 * half(l1) + 2;
  let y = TOP;
  let headerBg: Rect | null = null;
  const headerY: number[] = [];
  if (headerW.length > 0) {
    headerBg = [bgX, y - 1, bgW, headerW.length * ROW_H + 1];
    for (let i = 0; i < headerW.length; i++) headerY.push(y + i * ROW_H);
    y += headerW.length * ROW_H + 1;
  }
  const listBg: Rect = [bgX, y - 1, bgW, rows * ROW_H + 1];
  const slots: [number, number][] = [];
  for (let i = 0; i < n; i++) {
    const c = Math.floor(i / Math.max(1, rows));
    const r = i % Math.max(1, rows);
    slots.push([x0 + c * (colW + COL_GAP), y + r * ROW_H]);
  }
  let footerBg: Rect | null = null;
  const footerY: number[] = [];
  let bottom = y + rows * ROW_H;
  if (footerW.length > 0) {
    const fy = y + rows * ROW_H + 1;
    footerBg = [bgX, fy - 1, bgW, footerW.length * ROW_H + 1];
    for (let i = 0; i < footerW.length; i++) footerY.push(fy + i * ROW_H);
    bottom = fy + footerW.length * ROW_H;
  }
  return { colW, rows, headerBg, listBg, footerBg, headerY, footerY, slots, box: { x: bgX, y: TOP - 1, w: bgW, h: bottom - (TOP - 1) } };
}

/** 页眉、页脚的一行水平居中：左边在 −⌊宽/2⌋ */
export const centeredX = (w: number): number => -half(Math.ceil(w));

/** 默认皮肤（1.19.3 起的九个，entity/player/wide/<名字>） */
export const DEFAULT_SKINS = ['steve', 'alex', 'ari', 'efe', 'kai', 'makena', 'noor', 'sunny', 'zuri'] as const;

/** 没有自己的皮肤时用哪个默认皮肤：名字就是默认皮肤的名字时用它，否则按名字的哈希轮换（游戏里按 UUID 定） */
export function defaultSkinIndex(name: string): number {
  const lower = name.toLowerCase();
  const exact = (DEFAULT_SKINS as readonly string[]).indexOf(lower);
  if (exact >= 0) return exact;
  let h = 0x811c9dc5;
  for (let i = 0; i < lower.length; i++) {
    h ^= lower.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h % DEFAULT_SKINS.length;
}

/** 皮肤贴图都缺时头像的纯色（按默认皮肤给一个接近的颜色） */
export const HEAD_PLAIN = ['#9C6E4E', '#E6B07A', '#C48A5C', '#6B4630', '#4E3524', '#8A5A3C', '#7A4E34', '#D29A6A', '#5C3A28'] as const;

/** 皮肤上的脸 [8, 8, 8, 8] 和帽子层 [40, 8, 8, 8]（64 × 64） */
export const FACE: readonly number[] = [8, 8, 8, 8];
export const HAT: readonly number[] = [40, 8, 8, 8];
export const SKIN_SIZE = 64;

/**
 * 逐个加入的时刻：第 1 个人（写在第一行的，一般是自己）一开始就在；其余的人在进入完成 delay 秒后起，每 interval 秒加入一个。
 * 停留放不下时间隔按比例压缩，最后一个不晚于退出前 0.6 秒（停留很短时取停留的 30%）
 */
export function joinTimes(count: number, inEnd: number, outStart: number, delay: number, interval: number): number[] {
  if (count <= 1) return [];
  const joins = count - 1;
  const hold = Math.max(0, outStart - inEnd);
  const d = Math.min(Math.max(0, delay), hold * 0.3);
  const room = Math.max(0, hold - d - Math.min(0.6, hold * 0.3));
  const step = joins > 1 ? Math.min(Math.max(0, interval), room / (joins - 1)) : 0;
  return Array.from({ length: joins }, (_, i) => inEnd + d + i * step);
}

/** t 时刻在列表里的人数 */
export function presentAt(t: number, total: number, times: readonly number[] | null): number {
  if (!times) return total;
  let n = 1;
  while (n - 1 < times.length && t >= times[n - 1]!) n++;
  return Math.min(total, n);
}

/** 进入时各行从上往下依次出现：第 r 行在进入进度 p 时的不透明度 */
export function rowReveal(p: number, r: number, rows: number): number {
  if (rows <= 1) return p;
  const step = 0.6 / (rows - 1);
  const q = (p - step * r) / 0.4;
  return q <= 0 ? 0 : q >= 1 ? 1 : q;
}
