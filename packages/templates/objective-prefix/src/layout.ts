import { lerpKeys, type Keys } from '../../_lib/src/ref-track';

export const SEG = { inStart: 1, inEnd: 50, outStart: 297, outEnd: 333 };
const POP: Keys = [[0, 0], [1, 0.48], [2, 1.16], [4, 1.59], [6, 1.48], [9, 1.18], [13, 0.98], [16, 1]];
// 退场先拉宽再向左收束，下面一行提前收完。
const TOP: Keys = [[307, 1], [314, 203 / 194], [316, 207 / 194], [318, 1.03], [320, 181 / 194], [323, 0.7], [326, 66 / 194], [329, 0]];
const BOTTOM: Keys = [[304, 1], [311, 1.035], [314, 167 / 160], [316, 134 / 160], [318, 0.51], [320, 34 / 160], [322, 25 / 160], [324, 0]];

export function heading(prefix: string, action: string, colon: boolean) {
  const label = prefix.trim().replace(/[:：]+$/u, '');
  if (!label || !action.trim()) return label;
  return colon && !/[:：]$/u.test(prefix.trim()) ? label + ':' : prefix.trim();
}

export function starts(line: string, step: number, second: boolean) {
  const chars = Array.from(new Intl.Segmenter('en', { granularity: 'grapheme' }).segment(line.trim()), (s) => s.segment);
  const count = chars.filter((c) => c.trim()).length;
  const delay = second ? 10 : 1;
  const gap = Math.min(60 * step, (SEG.inEnd - delay - 16) / Math.max(1, count - 1));
  let index = 0;
  return chars.map((text) => {
    const start = delay + index * gap;
    if (text.trim()) index++;
    return { text, start };
  });
}

export function glyphAt(f: number, start: number, second: boolean) {
  const x = lerpKeys(second ? BOTTOM : TOP, f);
  const y = lerpKeys(POP, f - start) * lerpKeys([[0, 0], [0.2, 0.45], [0.85, 1], [1, 1], [1.07, 1.05]], x);
  return { x, y, lift: (y - 1) * (second ? 2 : 3) };
}
