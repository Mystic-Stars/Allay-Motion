import { lerpKeys, type Keys } from '../../_lib/src/ref-track';

export const SEG = { inStart: 1, inEnd: 67, outStart: 297, outEnd: 333 };

// 原片每拍保持 4 或 5 帧。波峰每拍前进约 2.4 个字位，空格也计入相位。
const HEADING = [3, 8, 12, 16, 20, 25, 29, 33, 38, 42, 46, 50, 55, 59, 63, 67];
const ACTION = [11, 16, 20, 24, 28, 33, 37, 41, 46, 50, 54, 58, 63, 67];
const POP: Keys = [
  [-1.4, 0], [-1.2, 0.28], [-1, 0.48], [-0.8, 0.60], [-0.4, 0.85], [-0.2, 1],
  [0, 1.12], [0.4, 1.32], [1, 1.48], [1.4, 1.55], [1.9, 1.57], [2.4, 1.55],
  [3, 1.5], [3.4, 1.44], [4.2, 1.24], [4.8, 1.13], [5.6, 0.98], [6.4, 0.88],
  [7.2, 0.85], [8.1, 0.85], [9.6, 0.92], [11, 1], [13, 1.05], [14.4, 1.035],
  [16, 1], [18, 0.99], [20, 1],
];
// 原片的字底也随拉伸下沉。以下距离都按短边 1080 的舞台单位记录。
const BASELINE: Keys = [[0, -2], [0.6, -2], [0.85, -1], [1, 0], [1.2, 2.5], [1.5, 8], [1.6, 8.5]];
const ACTION_BASELINE: Keys = [[0, -2], [0.6, -2], [0.85, -1], [1, 0], [1.2, 3], [1.5, 9], [1.62, 11]];

// 收回仍是逐拍替换。模糊半径随离左锚点的距离增长，用字行宽度的比例表示。
type Exit = readonly [frame: number, width: number, height: number, left: number, top: number, blur: number];
const TOP: readonly Exit[] = [
  [0, 582, 59, 102, 62, 0],
  [307, 589, 59, 102, 62, 0],
  [312, 610, 62, 102, 60, 0],
  [316, 622, 63, 102, 59, 0],
  [320, 545, 59, 102, 62, 0.021],
  [325, 213, 37, 100, 78, 0.16],
  [329, 0, 0, 100, 78, 0],
];
const BOTTOM: readonly Exit[] = [
  [0, 482, 47, 101, 152, 0],
  [298, 486, 47, 101, 152, 0],
  [303, 499, 49, 102, 151, 0],
  [307, 512, 50, 102, 150, 0],
  [311, 501, 50, 102, 150, 0],
  [315, 406, 44, 101, 154, 0.04],
  [320, 115, 23, 99, 168, 0.27],
  [324, 0, 0, 99, 168, 0],
];

export function heading(prefix: string, action: string, colon: boolean) {
  const label = prefix.trim().replace(/[:：]+$/u, '');
  if (!label || !action.trim()) return label;
  return colon && !/[:：]$/u.test(prefix.trim()) ? label + ':' : prefix.trim();
}

export function starts(line: string, step: number, second: boolean) {
  const chars = Array.from(new Intl.Segmenter('en', { granularity: 'grapheme' }).segment(line.trim()), (s) => s.segment);
  const lastPhase = ((second ? ACTION : HEADING).length - 1) * 2.4;
  const gap = Math.min(step / 0.03, (lastPhase - 18) / Math.max(1, chars.length - 1));
  return chars.map((text, i) => ({ text, start: i * gap }));
}

export function rowAt(frame: number, second: boolean) {
  const keys = second ? BOTTOM : TOP;
  const beats = second ? ACTION : HEADING;
  let beat = beats.length - 1;
  while (beat >= 0 && frame + 1e-6 < beats[beat]!) beat--;
  let key = keys.length - 1;
  while (key > 0 && frame + 1e-6 < keys[key]![0]) key--;
  const [, width, height, left, top, blur] = keys[key]!;
  const [, fullWidth, capHeight, origin, y] = keys[0]!;
  return {
    second, phase: beat * 2.4, settled: beat === beats.length - 1, blur,
    scaleX: width / fullWidth,
    scaleY: height / capHeight,
    shift: left - origin,
    lift: y + capHeight / 2 - top - height / 2,
  };
}

export function glyphAt(row: ReturnType<typeof rowAt>, start: number) {
  const height = row.second ? 47 : 59;
  const wave = row.settled ? 1 : lerpKeys(POP, row.phase - start);
  const drop = lerpKeys(row.second ? ACTION_BASELINE : BASELINE, wave);
  return { scaleY: row.scaleY * wave, lift: row.lift + (wave - 1) * height / 2 - drop };
}

// 参考标题是宽窄混排的大写字，正文等宽。仅校准默认粗体的拉丁大写。
// 纵向弹跳、任意字体及非拉丁字形仍按运行时墨迹和字宽布局。
export function capitalSpacing(text: string, second: boolean) {
  if (text === ' ') return { advance: second ? 4.2 : 5.2, ink: 0 };
  if (!/^[A-Z]$/u.test(text)) return null;
  if (second) return { advance: 12.84, ink: 10.9 };
  const advance = text === 'I' ? 8 : text === 'W' ? 22.1 : text === 'N' ? 18.1 : text === 'C' ? 14 : 16.08;
  return { advance, ink: advance - 2.2 };
}

export function exitStretch(scale: number, blur: number, subframe: number) {
  return scale * (1 - 4 * subframe * blur);
}
