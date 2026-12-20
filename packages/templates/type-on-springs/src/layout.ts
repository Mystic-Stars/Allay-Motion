import { lerpKeys, type Keys } from '../../_lib/src/ref-track';

// 参考 388 的 f0 和 f127–128 已空。引擎把时长终点也作为一帧。
export const SEG = { inStart: 1, inEnd: 49, outStart: 108, outEnd: 127 };
export const HEIGHT = 57.5;
export const DEPTH = 13.25;
export const RIM = 1.8;
export const foot = HEIGHT / 2 + DEPTH + RIM;
export const BASELINE = 210;
export const EXIT_Y = 173;

const EXIT: Keys = [
  [108, 1], [110, .995], [112, .982], [114, .96], [116, .928], [117, .904],
  [118, .878], [119, .844], [120, .793], [121, .73], [122, .661],
  [123, .568], [124, .431], [125, .247], [126, .112], [127, 0],
];
export const exitScale = (f: number) => lerpKeys(EXIT, f);

// 按起跳次序分配错拍，开头两拍更紧。空格占用节拍，超长句把末字限制在 f26。
export function launch(index: number, count: number, stagger: number) {
  const beat = Math.min(26 / Math.max(1, count - 1), stagger * 60);
  const offset = [0, .56, 1.62, 2.8, 3.86][index] ?? index + .1;
  return Math.min(26, beat * offset);
}

const RISE: Keys = [[0, 0], [.5, .3], [1, .46], [2, .565], [3, .69], [4, .8], [5, .91], [6, 1]];
const REBOUND: Keys = [
  [5, 0], [6, .04], [7, .26], [8, .52], [9, .76], [10, .92], [11, 1], [12, 1.035],
  [13, 1], [15, .84], [17, .61], [19, .36], [21, .145], [23, 0], [26, -.13], [29, -.115],
  [32, -.05], [35, .025], [39, .016], [43, 0],
];

export function pose(f: number, index: number, count: number, stagger: number, bounce: number) {
  const age = f - launch(index, count, stagger);
  const spring = lerpKeys(RISE, age) + bounce / 89 * lerpKeys(REBOUND, age);
  // 起跳时两端的字向内收，随后随放大略微外扩。后壁底沿始终固定。
  const breadth = spring * lerpKeys([[0, .48], [1, .68], [3, .88], [6, 1], [12, 1 + .045 * bounce / 28], [21, 1]], age);
  return { spring, breadth, y: foot * (spring - 1) };
}

// 含快门偏移的首尾半帧保持透明，f1 本身完整取样。
export function titleFrame(t: number, duration: number, fps: number, frame: number) {
  return Math.min(t, duration - t) * fps > .5 && frame < SEG.outEnd - .5;
}
