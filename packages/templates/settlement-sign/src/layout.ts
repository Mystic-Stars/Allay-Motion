import { lerpKeys } from '../../_lib/src/ref-track';

// f0 与 f121 为空底，f1、f120 两张在首尾余量内沿仍有文字。
export const SEG = { inStart: 1, inEnd: 41, outStart: 102, outEnd: 120 };
export const CLEAR = SEG.outEnd + 1;

export function titleVisible(t: number, fps: number, duration: number) {
  return Math.min(t, duration - t) * fps > .5;
}

// 快门内连续求值。参考片最后一拍向 (320,155) 收拢。
const EXIT = [
  [102, 1], [105, .997], [106, .991], [107, .983], [108, .976], [109, .964],
  [110, .95], [111, .932], [112, .91], [113, .884], [114, .85], [115, .809],
  [116, .757], [117, .691], [118, .602], [119, .48], [120, .302], [121, 0],
] as const;
export function exitScale(f: number) { return lerpKeys(EXIT, f); }
export function exitLift(scale: number) { return 25 * (1 - scale); }

const SPREAD = [
  [0, 0], [1, .22], [2, .293], [3, .359], [4, .433], [5, .522], [6, .6], [8, .748],
  [10, .836], [12, .95], [14, 1.033], [16, 1.08], [18, 1.099], [20, 1.07], [22, 1.03],
  [26, 1.017], [31, 1], [34, .997], [42, 1],
] as const;
const SIZE = [[0, 0], [1, .066], [2, .423], [3, .76], [4, .925], [5, 1.01], [7, 1.08],
  [10, 1.117], [14, 1.08], [18, 1.04], [24, 1.01], [31, 1]] as const;
const ROLL = [[0, .72], [1, .61], [3, .44], [5, .24], [7, .032], [10, -.1], [15, -.055], [22, 0]] as const;
const LOWER = [
  [14, 0], [15, .045], [16, .28], [17, .525], [18, .7], [19, .88], [20, 1.01],
  [21, 1.11], [22, 1.185], [24, 1.26], [25, 1.27], [27, 1.224], [30, 1.11], [34, 1], [38, .951],
  [41, .96], [47, .99], [52, 1],
] as const;

export function pose(f: number, i: number, count: number) {
  const lane = i / Math.max(count - 1, 1);
  // 前半行在同一拍显形，后半行从右侧旋入，六字时分别落在 f6、f9、f12。
  const delay = lane <= .4 ? 0 : 2 + (lane - .4) * 15;
  const age = f - delay;
  const size = delay ? lerpKeys([[.5, 0], [.8, .92], [1, 1.04], [3, 1.09], [9, 1.035], [18, 1]], age)
    : lerpKeys(SIZE, age);
  const tilt = delay ? lerpKeys(ROLL, age) : -.055 * Math.sin(Math.PI * lane * 2) * lerpKeys([[2, 0], [9, 1], [22, 0]], f);
  return {
    width: lerpKeys(SPREAD, f), tilt: tilt === 0 ? 0 : tilt, size,
    lower: lerpKeys(LOWER, f - 5 * lane),
    // 入场亮光先照亮整行，随后从中间向外退去。
    flare: lerpKeys([[0, 1], [6, .92], [11, .6], [16, 0]], age + (1 - Math.abs(lane * 2 - 1)) * 5),
  };
}

// 量第一枚金字的底边：f16 到 y215，f25 到 y265，读帧回落到 y255。
export function mottoPose(f: number, i: number, count: number) {
  const lane = i / Math.max(1, count - 1);
  const age = f - 5 * lane;
  const { lower } = pose(f, i, count);
  const scale = lerpKeys([[14.5, 0], [15, .5], [16, .72], [18, .96], [21, 1.035], [27, 1.008], [37, 1]], age);
  return {
    scale,
    y: -55 + (lower < 1 ? 48 : 38) * (1 - lower),
    x: lerpKeys([[14, .46], [16, .73], [18, .91], [21, .98], [25, 1.035], [35, .99], [48, 1]], age),
  };
}

export function letterPosition(f: number, center: number, spread: number) {
  // 前三字在 f1 共用起点，f5 前拉开字距，避免零尺寸字形在两旁闪现。
  const unfold = lerpKeys([[1, .15], [2, .57], [3, .92], [4, 1.18], [5, 1.36], [8, 1]], f);
  return center * spread + Math.min(116, center + 139) * (unfold - 1) * .255;
}

export function signRows(name: string) {
  const chars = Array.from(new Intl.Segmenter('en', { granularity: 'grapheme' }).segment(name), g => g.segment);
  const mid = Math.ceil(chars.length / 2);
  return chars.length > 16 ? [chars.slice(0, mid).join(''), chars.slice(mid).join('')] : [name];
}

// 零宽隐藏门框。细柱预设和已有工程仍可分别调宽。
export function lintel(width: number) {
  const inner = 107;
  return { inner, outer: inner + width, cap: inner + width + 4 };
}
