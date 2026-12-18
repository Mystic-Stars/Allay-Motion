// 订阅按钮的版式、指针和分段时间（纯函数，T-TPL-C080 直接测）。单位是界面像素（一个界面像素 = guiScale 个设计单位），y 向下。
// 依据见 docs/templates/subscribe-button.md。

/** 按钮高 20（游戏里的按钮都是 20 高）；文字两边至少各空 12，最窄 64 */
export const BUTTON_H = 20;
export const LABEL_PAD = 12;
export const MIN_BUTTON_W = 64;
/** 钟：物品图标 16 × 16，在按钮右边空 4，竖直居中 */
export const BELL = 16;
export const BELL_GAP = 4;

export interface PanelLayout {
  width: number;
  height: number;
  buttonW: number;
  bellX: number;
  bellY: number;
}

/** 按钮宽 = 前后两段文字里宽的那段 + 两边空白（取偶数，文字才居中在整像素上） */
export function panelLayout(labelW: number, afterW: number, showBell: boolean): PanelLayout {
  const raw = Math.max(MIN_BUTTON_W, Math.ceil(Math.max(labelW, afterW)) + 2 * LABEL_PAD);
  const buttonW = raw + (raw % 2);
  return {
    width: buttonW + (showBell ? BELL_GAP + BELL : 0),
    height: BUTTON_H,
    buttonW,
    bellX: buttonW + BELL_GAP,
    bellY: (BUTTON_H - BELL) / 2,
  };
}

/**
 * 指针：自己画的箭头（游戏用的是系统指针，没有贴图），16 行 × 10 列，X 是黑边、W 是白芯。
 * 尖端在 (0, 0)。
 */
export const CURSOR_ROWS = [
  'X.........',
  'XX........',
  'XWX.......',
  'XWWX......',
  'XWWWX.....',
  'XWWWWX....',
  'XWWWWWX...',
  'XWWWWWWX..',
  'XWWWWWWWX.',
  'XWWWWWXXXX',
  'XWWXWWX...',
  'XWX.XWWX..',
  'XX..XWWX..',
  'X....XWWX.',
  '.....XWWX.',
  '......XX..',
] as const;
/** 指针一格是几个界面像素 */
export const CURSOR_CELL = 0.75;

/** 一行里同一种字符连成的一段：[列, 行, 长度, 'X' | 'W'] */
export function cursorRuns(rows: readonly string[] = CURSOR_ROWS): [number, number, number, string][] {
  const out: [number, number, number, string][] = [];
  rows.forEach((row, r) => {
    let c = 0;
    while (c < row.length) {
      const ch = row[c]!;
      let e = c;
      while (e < row.length && row[e] === ch) e++;
      if (ch !== '.') out.push([c, r, e - c, ch]);
      c = e;
    }
  });
  return out;
}

export interface Timeline {
  /** 按下的时刻（秒） */
  press: number;
  /** 指针开始进场、到达按钮中心的时刻 */
  cursorStart: number;
  cursorArrive: number;
  /** 钟开始摇的时刻（按下之后一点） */
  bell: number;
}

/** 指针走 0.6 秒到按钮上，按下前停 0.2 秒；按下在停留阶段的 pressAt（0–1）处，但至少在指针到达之后 */
export const CURSOR_TRAVEL = 0.6;
export const CURSOR_SETTLE = 0.2;
export const BELL_DELAY = 0.1;

export function timeline(holdStart: number, hold: number, pressAt: number, cursor: boolean): Timeline {
  const p = Math.min(1, Math.max(0, pressAt));
  const earliest = cursor ? holdStart + Math.min(hold * 0.5, CURSOR_TRAVEL + CURSOR_SETTLE) : holdStart;
  const press = Math.max(earliest, holdStart + hold * p);
  const cursorArrive = Math.max(holdStart, press - CURSOR_SETTLE);
  const cursorStart = Math.max(holdStart, cursorArrive - CURSOR_TRAVEL);
  return { press, cursorStart, cursorArrive, bell: press + BELL_DELAY };
}

export const cubicOut = (p: number): number => (p <= 0 ? 0 : p >= 1 ? 1 : 1 - (1 - p) ** 3);
export const cubicIn = (p: number): number => (p <= 0 ? 0 : p >= 1 ? 1 : p ** 3);
export const cubicInOut = (p: number): number => (p <= 0 ? 0 : p >= 1 ? 1 : p < 0.5 ? 4 * p ** 3 : 1 - (-2 * p + 2) ** 3 / 2);

/**
 * 指针尖端的位置（相对按钮中心，界面像素）：从右下方 (dx, dy) 沿一条略弯的路走到按钮中心偏右下一点（像手点在字上），
 * 按下之后往右下退开一点。
 */
export function cursorOffset(t: number, tl: Timeline, from: readonly [number, number]): [number, number] {
  const target: [number, number] = [6, 3];
  const travel = Math.max(1e-6, tl.cursorArrive - tl.cursorStart);
  const p = cubicInOut(Math.min(1, Math.max(0, (t - tl.cursorStart) / travel)));
  // 弯路：中途往下鼓一点
  const bulge = Math.sin(Math.PI * p) * 6;
  let x = from[0] + (target[0] - from[0]) * p;
  let y = from[1] + (target[1] - from[1]) * p + bulge;
  const back = cubicOut(Math.min(1, Math.max(0, (t - tl.press - 0.25) / 0.5)));
  x += back * 14;
  y += back * 10;
  return [x, y];
}

/** 点在按钮里（按钮左上角在原点，宽 w、高 20） */
export const inButton = (x: number, y: number, w: number): boolean => x >= 0 && x < w && y >= 0 && y < BUTTON_H;

/**
 * 钟摇的角度（弧度）：游戏的钟被敲响后摇 50 刻，角度 = sin(f / π) / (4 + f / 3)，f 是敲响后的刻数（含帧间的小数）。
 * f 不在 [0, 50) 时不摇。
 */
export const BELL_TICKS = 50;
export function bellAngle(f: number): number {
  if (f <= 0 || f >= BELL_TICKS) return 0;
  return Math.sin(f / Math.PI) / (4 + f / 3);
}

/** 按下时整体缩一下：0.12 秒里从 1 到 0.94 再回到 1 */
export const PRESS_PULSE = 0.12;
export function pressScale(t: number, press: number): number {
  const u = (t - press) / PRESS_PULSE;
  if (u <= 0 || u >= 1) return 1;
  return 1 - 0.06 * Math.sin(Math.PI * u);
}

/** 进入：从下面滑上来 + 淡入；退出：往下滑走 + 淡出。pin、pout 是进入、退出阶段的进度 */
export function slideState(pin: number, pout: number): { dy: number; opacity: number } {
  return { dy: 12 * (1 - cubicOut(pin)) + 12 * cubicIn(pout), opacity: Math.min(1, pin * 1.6) * (1 - pout) };
}
