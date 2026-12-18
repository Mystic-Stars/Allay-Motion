// 打字机字幕的版式和时间公式（纯函数，T-TPL-C070 直接测）。坐标是界面像素、y 向下；依据见 docs/templates/typewriter-caption.md。
import type { Segment } from '../../_lib/src/gui-kit';

/** 一刻的秒数 */
export const TICK = 1 / 20;
/** 光标每 6 刻亮灭一次（聊天输入栏的光标） */
export const CURSOR_BLINK_TICKS = 6;
/** 最多几句、每句最多几个字（按 Unicode 码位数：中文一个字、英文一个字母各算一个） */
export const MAX_SENTENCES = 6;
export const MAX_CHARS = 40;
/** 打字最多占停留时间的几成：字多、速度慢时自动加快，留出至少两成给读 */
export const TYPE_FIT = 0.8;
/** 底板比文字左右各宽 4、上下各高 2 个界面像素；多行之间空 1 */
export const PAD_X = 4;
export const PAD_Y = 2;
export const LINE_GAP = 1;
/** 换句时底板宽度过渡的时长（秒） */
export const PLATE_TWEEN = 0.15;
/** 两侧至少留的界面像素：放不下的句子整句缩小 */
export const SIDE_MARGIN = 8;

/** 光标亮不亮：age 是光标出现了多久（秒）；第 0–5 刻亮，6–11 刻灭 */
export function cursorOn(age: number): boolean {
  return Math.floor(Math.max(0, age) / TICK / CURSOR_BLINK_TICKS + 1e-6) % 2 === 0;
}

/** 一句话的字：按码位拆（中文按字、英文按字母），最多 MAX_CHARS 个 */
export function charsOf(plain: string): string[] {
  return Array.from(plain).slice(0, MAX_CHARS);
}

/** 带格式的一句的前 n 个字（按码位，跨段截断）；n ≥ 总字数时原样返回 */
export function prefixSegments(segments: readonly Segment[], n: number): Segment[] {
  const out: Segment[] = [];
  let left = Math.max(0, Math.floor(n));
  for (const s of segments) {
    if (left <= 0) break;
    const cps = Array.from(s.text);
    if (cps.length <= left) {
      out.push(s);
      left -= cps.length;
    } else {
      out.push({ ...s, text: cps.slice(0, left).join('') });
      left = 0;
    }
  }
  return out;
}

export interface TypePlan {
  /** 实际的打字速度（字 / 秒）：不小于参数给的速度 */
  speed: number;
  /** 每句开始打字、打完、被下一句替换（最后一句是停留结束）的时刻 */
  start: number[];
  typeEnd: number[];
  end: number[];
}

/**
 * 各句的时间：从 startAt 开始，按 speed 依次打；打字合计超过停留的 TYPE_FIT 时整体加快到正好 TYPE_FIT。
 * 剩下的时间平均分给每句打完后的停顿（最后一句停到停留结束）。
 */
export function typePlan(chars: readonly number[], startAt: number, hold: number, cps: number): TypePlan {
  const total = chars.reduce((a, b) => a + b, 0);
  const n = chars.length;
  const base = Math.max(0.1, cps);
  const speed = total === 0 || hold <= 0 ? base : Math.max(base, total / (hold * TYPE_FIT));
  const pause = n === 0 ? 0 : Math.max(0, hold - total / speed) / n;
  const start: number[] = [];
  const typeEnd: number[] = [];
  const end: number[] = [];
  let at = startAt;
  for (let k = 0; k < n; k++) {
    start.push(at);
    at += chars[k]! / speed;
    typeEnd.push(at);
    at += pause;
    end.push(k === n - 1 ? startAt + hold : at);
  }
  return { speed, start, typeEnd, end };
}

/** 第几句在打（或刚打完、还没被替换）：最后一个已开始的；还没开始时是 0 */
export function currentSentence(t: number, plan: Pick<TypePlan, 'start'>): number {
  let k = 0;
  for (let i = 0; i < plan.start.length; i++) if (t >= plan.start[i]!) k = i;
  return k;
}

/** t 时刻第 k 句打出了几个字：第 i 个字（从 0 数）在 start + (i + 1) / speed 出现 */
export function typedCount(t: number, start: number, chars: number, speed: number): number {
  if (t <= start) return 0;
  return Math.min(chars, Math.floor((t - start) * speed + 1e-6));
}

/** 每个字出现的时刻（跳过空格：敲空格不配声音），按时刻排好 */
export function keyTimes(sentences: readonly (readonly string[])[], plan: TypePlan): number[] {
  const out: number[] = [];
  sentences.forEach((chars, k) => {
    chars.forEach((ch, i) => {
      if (ch.trim() !== '') out.push(plan.start[k]! + (i + 1) / plan.speed);
    });
  });
  return out;
}

/** 换句时底板宽度的过渡：从上一句的宽度到这一句的宽度，PLATE_TWEEN 秒、三次缓出 */
export function plateWidth(t: number, start: number, from: number, to: number): number {
  const p = Math.min(1, Math.max(0, (t - start) / PLATE_TWEEN));
  const e = 1 - (1 - p) ** 3;
  return from + (to - from) * e;
}

/** 进入时底板从中间向两边展开（三次缓出），退出时收回（三次缓入）：返回横向比例 0–1 */
export function plateOpen(pIn: number, pOut: number): number {
  const a = 1 - (1 - pIn) ** 3;
  const b = 1 - pOut ** 3;
  return Math.min(a, b);
}

export type Anchor = 'bottom' | 'center' | 'top';

/** 整块字幕（含底板）的上边：bottom、top 按边距，center 居中；边距太大时夹在画面里。单位界面像素 */
export function blockTop(anchor: Anchor, guiHeight: number, blockHeight: number, margin: number): number {
  const top = anchor === 'top' ? margin : anchor === 'center' ? (guiHeight - blockHeight) / 2 : guiHeight - margin - blockHeight;
  return Math.max(0, Math.min(guiHeight - blockHeight, top));
}

/** 整句缩小的比例：句子（加两侧的底板内边距）放不下界面宽减两侧留白时缩小 */
export function fitScale(textWidth: number, guiWidth: number): number {
  const room = guiWidth - 2 * SIDE_MARGIN - 2 * PAD_X;
  return Math.min(1, Math.max(0.05, room / Math.max(1e-6, textWidth)));
}
