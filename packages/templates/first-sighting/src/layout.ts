// C159，参考 145。以下位置按 640 × 360 的左上角量，f0–327 包括透明端点。
import { lerpKeys, type Keys } from '../../_lib/src/ref-track';

export const SEG = { inStart: 1, inEnd: 95, outStart: 285, outEnd: 326 };
export const CUES = [7, 48, 68] as const;
const span: Keys = [
  [.5, 0], [.75, 27], [1, 31], [2, 39.5], [3, 49.5], [4, 63.5], [5, 83.5], [6, 106.5],
  [7, 124.5], [8, 136.5], [9, 146.5], [10, 153.5], [11, 160.5], [12, 165.5], [15, 177.5],
  [18, 185.5], [20, 190], [22, 193.5], [25, 198.5], [30, 203], [35, 206], [42, 208.5],
];
const heading: Keys = [
  [29, 0], [30, 5], [31, 18], [32, 36], [33, 46], [34, 58], [35, 78], [36, 98],
  [37, 116], [38, 144], [39, 170], [40, 198], [41, 231], [42, 252], [43, 278],
  [44, 294], [45, 314], [46, 340], [47, 366], [48, 390], [49, 406], [50, 417],
  [51, 424], [52, 430], [54, 434], [56, 432], [58, 428], [60, 424], [62, 420], [65, 417],
];
const origin: Keys = [
  [29, 296], [31, 298], [32, 300], [34, 295], [37, 294], [39, 299], [40, 301], [41, 307],
  [44, 307], [46, 310], [48, 317], [50, 319.5], [52, 321], [58, 322], [65, 321.5],
];
const growth: Keys = [
  [0, 0], [1, .2], [2, .41], [3, .6], [4, .79], [5, .92], [6, 1.04], [8, 1.18],
  [10, 1.21], [13, 1.16], [17, 1.085], [20, 1.035], [23, 1],
];
const lower: Keys = [
  [50, 0], [51, 17], [52, 44], [53, 83], [54, 129], [55, 166], [56, 192], [57, 211],
  [58, 226], [59, 238], [60, 249], [62, 266], [65, 285], [67, 294], [70, 306],
  [75, 319], [80, 327], [85, 332], [90, 334], [95, 335],
];

export function pose(f: number, rank = 0) {
  const age = f - 29 - rank * 16.3;
  return {
    top: lerpKeys(span, f),
    label: lerpKeys([[.5, 0], [1, .25], [3, .47], [5, .70], [7, .86], [10, 1], [15, 1.06], [25, 1.02], [32, 1]], f),
    spread: lerpKeys(heading, f) / 417,
    center: lerpKeys(origin, f),
    pop: lerpKeys(growth, age),
    baseline: lerpKeys([[1, 195], [7, 194.7], [11, 194], [17, 192], [24, 191.9]], age),
    labelAlpha: lerpKeys([[42, 0], [47, .127], [55, .35], [60, .509], [65, .64], [70, .76], [75, .85], [80, .93], [90, 1]], f),
    bottom: lerpKeys(lower, f) / 335,
    alpha: lerpKeys([[285, 1], [288, .94], [290, .89], [294, .75], [296, .70], [300, .6], [306, .43], [310, .3], [316, .15], [317, .11], [320, .03], [321, 0]], f),
  };
}

// 先加总当帧已长出的墨迹和空格，再按整行宽度展开，避免入场时首词叠成一块。
export function titleRow(f: number, widths: readonly number[]) {
  const length = widths.length;
  const glyphs = widths.map((width, i) => {
    const { pop, baseline } = pose(f, i / Math.max(1, length - 1));
    return { width, pop, baseline };
  });
  const p = pose(f);
  const gap = 3.9;
  const natural = widths.reduce((a, w) => a + w + gap, 0) - gap;
  const fit = Math.min(1, 417 / Math.max(1, natural));
  const target = Math.max(0, natural) * fit * p.spread;
  const starts: number[] = [];
  let x = 0;
  for (let i = 0; i < length; i++) {
    const glyph = glyphs[i]!;
    if (i) x += gap * Math.min(glyph.pop, glyphs[i - 1]!.pop);
    starts.push(x);
    x += glyph.width * glyph.pop;
  }
  const sx = x ? target / x : 0;
  const center = 321.5 + (p.center - 321.5) * Math.min(1, natural / 417);
  return glyphs.map(({ width, pop, baseline }, i) => ({
    x: center - target / 2 + (starts[i]! + width * pop / 2) * sx,
    baseline, sx: pop * sx, sy: pop * fit,
  }));
}
