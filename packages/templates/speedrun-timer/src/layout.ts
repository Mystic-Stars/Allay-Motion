// 速通计时的时间公式和数字排版（纯函数，T-TPL-C089 直接测）。坐标是界面像素、y 向下；依据见 docs/templates/speedrun-timer.md。

/** 计时器能显示的最大值：99:59:59.999 */
export const MAX_TIME = 100 * 3600 - 0.001;
/** 整数部分、小数部分的字相对界面像素的放大倍数（小数小一号，底边对齐） */
export const BIG = 3;
export const SMALL = 2;
/** 面板内边距、计时数字和分段名之间的间距（界面像素） */
export const PAD = 4;
export const SPLIT_GAP = 2;
/** 停住时整个计时数字弹一下的时长（秒）和最大放大量 */
export const POP_TIME = 0.3;
export const POP_SCALE = 0.12;
/** 停住时面板闪一下强调色的时长（秒） */
export const FLASH_TIME = 0.5;

export const FORMATS = ['m:ss', 'm:ss.cc', 'm:ss.mmm', 'h:mm:ss', 'h:mm:ss.cc', 'h:mm:ss.mmm'] as const;
export type Format = (typeof FORMATS)[number];

export function formatOf(v: unknown): Format {
  return (FORMATS as readonly unknown[]).includes(v) ? (v as Format) : 'm:ss.mmm';
}

/**
 * 解析“时:分:秒.小数”：1:23:45.678、12:34.5、75.25、0 都行；各段只能是数字。不合法时返回 null。
 * 结果夹到 [0, MAX_TIME]。
 */
export function parseTime(text: string): number | null {
  const parts = text.trim().split(':');
  if (parts.length === 0 || parts.length > 3) return null;
  const last = parts[parts.length - 1]!;
  if (!/^\d+(\.\d+)?$/.test(last)) return null;
  const head = parts.slice(0, -1);
  if (head.some((p) => !/^\d+$/.test(p))) return null;
  const nums = head.map(Number);
  const sec = Number(last);
  const total = nums.length === 2 ? nums[0]! * 3600 + nums[1]! * 60 + sec : nums.length === 1 ? nums[0]! * 60 + sec : sec;
  return Number.isFinite(total) ? Math.min(MAX_TIME, Math.max(0, total)) : null;
}

/** 小数位数 */
export function fractionDigits(format: Format): number {
  return format.endsWith('.mmm') ? 3 : format.endsWith('.cc') ? 2 : 0;
}

/**
 * 按格式写出一个时间：最高的一段不补零（m:ss 的分钟可以超过 59），其余补零；小数截断不四舍五入（同计时器）。
 */
export function formatTime(seconds: number, format: Format): string {
  const fd = fractionDigits(format);
  const den = 10 ** fd;
  const units = Math.floor(Math.min(MAX_TIME, Math.max(0, seconds)) * den + 1e-6);
  const frac = units % den;
  const whole = Math.floor(units / den);
  const s = whole % 60;
  const pad2 = (n: number) => String(n).padStart(2, '0');
  const tail = fd > 0 ? `.${String(frac).padStart(fd, '0')}` : '';
  if (format.startsWith('h:')) {
    const h = Math.floor(whole / 3600);
    const m = Math.floor(whole / 60) % 60;
    return `${h}:${pad2(m)}:${pad2(s)}${tail}`;
  }
  return `${Math.floor(whole / 60)}:${pad2(s)}${tail}`;
}

export type SlotKind = 'digit' | 'colon' | 'dot';
export interface Slot {
  kind: SlotKind;
  /** 小数点和小数部分用小一号的字 */
  small: boolean;
}

/** 数字的格子：按整段动画里最大的那个值写出来，每个字一格。格子固定，较小的值右对齐、前面空着 */
export function slotsFor(maxValue: number, format: Format): Slot[] {
  const text = formatTime(maxValue, format);
  const dot = text.indexOf('.');
  return Array.from(text).map((ch, i) => ({
    kind: ch === ':' ? 'colon' : ch === '.' ? 'dot' : 'digit',
    small: dot >= 0 && i >= dot,
  }));
}

/** 每个格子里写什么字：值写出来后右对齐到格子上；左边多出来的格子是 ''（不画） */
export function slotChars(value: number, format: Format, slotCount: number): string[] {
  const chars = Array.from(formatTime(value, format)).slice(-slotCount);
  return [...Array.from({ length: slotCount - chars.length }, () => ''), ...chars];
}

/**
 * 计时器的值。finish：在 doneAt 时刻正好走到 stopAt 并停住；之前按真实时间倒推，最早停在 startAt 等着开始
 * （停留比 stopAt − startAt 长时，计时器先显示 startAt，到点才开始走）。running：从 runFrom 起从 startAt 一直走，不停。
 */
export function timerValue(t: number, mode: 'finish' | 'running', startAt: number, stopAt: number, doneAt: number, runFrom: number): number {
  if (mode === 'running') return Math.min(MAX_TIME, startAt + Math.max(0, t - runFrom));
  const stop = Math.max(startAt, stopAt);
  return Math.min(stop, Math.max(startAt, stop - (doneAt - t)));
}

/** 停住的时刻：停留结束前留 doneHold 秒给停住后的画面；停留比它短时一开始就停住 */
export function doneTime(holdStart: number, hold: number, doneHold: number): number {
  return holdStart + Math.max(0, hold - Math.max(0, doneHold));
}

/** 停住时弹一下：0 → 峰值 → 0 的正弦半周，返回额外的放大量 */
export function donePop(sinceDone: number): number {
  if (sinceDone < 0 || sinceDone >= POP_TIME) return 0;
  return POP_SCALE * Math.sin((Math.PI * sinceDone) / POP_TIME);
}

/** 停住时面板闪一下：强调色的不透明度，线性衰减 */
export function doneFlash(sinceDone: number): number {
  if (sinceDone < 0 || sinceDone >= FLASH_TIME) return 0;
  return 0.45 * (1 - sinceDone / FLASH_TIME);
}

/**
 * 面板放不下时：先把边距收到放得下为止，再整体缩小。返回缩小比例 k（≤ 1）和实际边距（缩小前的界面像素）。
 * 例如 9:16、缩放 8 时界面宽只有 135，带小时和毫秒的面板放不下。
 */
export function fitPanel(guiWidth: number, guiHeight: number, panelW: number, panelH: number, margin: number): { k: number; margin: number } {
  const m = Math.max(0, Math.min(margin, (guiWidth - panelW) / 2, (guiHeight - panelH) / 2));
  const k = Math.max(0.05, Math.min(1, guiWidth / (panelW + 2 * m), guiHeight / (panelH + 2 * m)));
  return { k, margin: m };
}

/** 进入时从靠着的那一侧滑进来（三次缓出），退出时滑回去（三次缓入）：返回在画面外的比例 */
export function slideOut(pIn: number, pOut: number): number {
  return Math.max((1 - Math.min(1, Math.max(0, pIn))) ** 3, Math.min(1, Math.max(0, pOut)) ** 3);
}
