// 按键提示的版式和时间公式（纯函数，T-TPL-C078 直接测）。坐标是界面像素、y 向下；依据见 docs/templates/key-hint.md。

/** 键帽：按钮贴图的高 20；单个字的键是 20 × 20 的方键，长名字（Shift、Space）按文字宽度加 12 */
export const KEY_H = 20;
export const KEY_MIN_W = 20;
export const KEY_TEXT_PAD = 12;
/** 键帽下面露出的“键身”（按下时键帽沉下去盖住它） */
export const KEY_DEPTH = 2;
/** 同一排两个键之间、两排之间的空隙 */
export const KEY_GAP = 2;
export const ROW_PITCH = KEY_H + KEY_DEPTH + KEY_GAP;
/** 键帽上的字：上边在键帽上边 + (20 − 8) / 2（游戏按钮文字的位置） */
export const KEY_TEXT_DY = (KEY_H - 8) / 2;
/** 说明文字离键盘区的距离 */
export const LABEL_GAP = 8;
/** 长按时键盘区下面的进度条：离键盘区 3，高 2 */
export const BAR_GAP = 3;
export const BAR_H = 2;
/** 最多几排、几个键，一个键名最长几个字 */
export const MAX_ROWS = 4;
export const MAX_KEYS = 10;
export const MAX_KEY_CHARS = 12;
/** 一次按下：键帽沉下去用的秒数、弹起来用的秒数 */
export const SINK_TIME = 0.04;
export const RISE_TIME = 0.07;
/** 进入时每个键弹出来用的秒数 */
export const POP_TIME = 0.22;

export type PressPattern = 'sequence' | 'together' | 'hold';

/** 键的文字：一行一排，同一排用空格分开；空行跳过，最多 MAX_ROWS 排、MAX_KEYS 个键，键名过长截断 */
export function parseKeys(text: string): string[][] {
  const rows: string[][] = [];
  let total = 0;
  for (const line of text.split('\n')) {
    if (rows.length >= MAX_ROWS || total >= MAX_KEYS) break;
    const keys = line
      .trim()
      .split(/\s+/)
      .filter((k) => k !== '')
      .map((k) => [...k].slice(0, MAX_KEY_CHARS).join(''))
      .slice(0, MAX_KEYS - total);
    if (keys.length === 0) continue;
    rows.push(keys);
    total += keys.length;
  }
  return rows;
}

/** 键帽的宽：一个字（W、E、1）是方键，长名字按文字的前进宽度加两边的空 */
export const keyWidth = (name: string, textWidth: number): number => ([...name].length <= 1 ? Math.max(KEY_MIN_W, Math.ceil(textWidth) + 8) : Math.max(KEY_MIN_W, Math.ceil(textWidth) + KEY_TEXT_PAD));

export interface KeyRect {
  /** 键帽左上角，相对键盘区的左上角 */
  x: number;
  y: number;
  w: number;
  row: number;
}

export interface KeyboardLayout {
  keys: KeyRect[];
  /** 键盘区（含键身）的宽高 */
  width: number;
  height: number;
}

/** 各排居中对齐（“W / A S D”自然排成键盘上的十字形：W 在 S 的正上方） */
export function keyboardLayout(widths: readonly (readonly number[])[]): KeyboardLayout {
  const rowW = widths.map((r) => r.reduce((s, w) => s + w, 0) + KEY_GAP * Math.max(0, r.length - 1));
  const width = Math.max(0, ...rowW);
  const keys: KeyRect[] = [];
  widths.forEach((r, row) => {
    let x = Math.round((width - rowW[row]!) / 2);
    for (const w of r) {
      keys.push({ x, y: row * ROW_PITCH, w, row });
      x += w + KEY_GAP;
    }
  });
  const height = widths.length > 0 ? widths.length * ROW_PITCH - KEY_GAP : 0;
  return { keys, width, height };
}

export interface HintLayout {
  width: number;
  height: number;
  /** 键盘区左上角 */
  keysX: number;
  keysY: number;
  /** 说明文字的左边和上边 */
  labelX: number;
  labelTop: number;
  /** 长按的进度条（hold 时才有）：左上角和宽 */
  barX: number;
  barY: number;
  barW: number;
}

/** 键盘区在左，说明在右、和键盘区竖直居中；长按时键盘区下面多一条进度条 */
export function hintLayout(kb: Pick<KeyboardLayout, 'width' | 'height'>, labelW: number, labelH: number, withBar: boolean): HintLayout {
  const keysH = kb.height + (withBar ? BAR_GAP + BAR_H : 0);
  const height = Math.max(keysH, labelH);
  const keysY = Math.round((height - keysH) / 2);
  const hasLabel = labelW > 0;
  const labelX = kb.width > 0 && hasLabel ? kb.width + LABEL_GAP : 0;
  return {
    width: hasLabel ? labelX + labelW : kb.width,
    height,
    keysX: 0,
    keysY,
    labelX,
    labelTop: keysY + kb.height / 2 - labelH / 2,
    barX: 0,
    barY: keysY + kb.height + BAR_GAP,
    barW: kb.width,
  };
}

export interface Press {
  /** 按的是哪个键（序号）；−1 是所有键一起 */
  key: number;
  down: number;
  up: number;
}

/**
 * 停留阶段 [start, end] 里的按键：
 * - sequence（依次）：每隔 period 按下一个键，按住 0.45 period，按完最后一个再从第一个开始；
 * - together（同时）：每隔 period 所有键一起按一下；
 * - hold（长按）：开头 0.15 秒所有键一起按下，按到结尾前 0.15 秒才松开。
 * 一次按键弹起来要在 end − 0.1 之前（hold 除外）；至少按一次（停留很短时压缩到停留里）。
 */
export function pressSchedule(pattern: PressPattern, keyCount: number, start: number, end: number, period: number): Press[] {
  if (keyCount <= 0) return [];
  const lead = Math.min(0.15, (end - start) / 4);
  if (pattern === 'hold') return [{ key: -1, down: start + lead, up: Math.max(start + lead, end - lead) }];
  const p = Math.max(0.05, period);
  const press = p * 0.45;
  const out: Press[] = [];
  for (let j = 0; ; j++) {
    const down = start + lead + j * p;
    if (down + press > end - 0.1 && j > 0) break;
    out.push({ key: pattern === 'together' ? -1 : j % keyCount, down, up: Math.min(down + press, Math.max(down, end - 0.05)) });
    if (j >= 400) break;
  }
  return out;
}

/** 某个键 t 时刻沉下去多少（0 弹起、1 按到底）：按下用 SINK_TIME 沉到底，松开用 RISE_TIME 弹回 */
export function sinkAt(t: number, key: number, presses: readonly Press[]): number {
  let s = 0;
  for (const pr of presses) {
    if (pr.key !== -1 && pr.key !== key) continue;
    if (t < pr.down) continue;
    const held = Math.min(t, pr.up) - pr.down;
    const down = Math.min(1, held / SINK_TIME);
    const up = t <= pr.up ? 0 : Math.min(1, (t - pr.up) / RISE_TIME);
    s = Math.max(s, down * (1 - up));
  }
  return s;
}

/** 长按进度条：按下到松开之间从 0 涨到 1，松开后满着 */
export function holdFill(t: number, presses: readonly Press[]): number {
  const pr = presses[0];
  if (!pr || t <= pr.down) return 0;
  if (t >= pr.up) return 1;
  return (t - pr.down) / (pr.up - pr.down);
}

/** 进入时第 i 个键开始弹出的时刻：在 [start, end − POP_TIME] 里等间隔排开 */
export function popStart(i: number, count: number, start: number, end: number): number {
  const span = Math.max(0, end - start - POP_TIME);
  return count > 1 ? start + (span * i) / (count - 1) : start;
}

/** backOut（回弹的放大）：0 → 1，中途略超过 1 */
export function backOut(p: number): number {
  if (p <= 0) return 0;
  if (p >= 1) return 1;
  const c1 = 1.70158;
  const c3 = c1 + 1;
  return 1 + c3 * (p - 1) ** 3 + c1 * (p - 1) ** 2;
}
