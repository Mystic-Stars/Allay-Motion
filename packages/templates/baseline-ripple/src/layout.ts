import { lerpKeys } from '../../_lib/src/ref-track';

export const SEG = { inStart: 1, inEnd: 56, outStart: 811, outEnd: 865 };

export function splitLine(line: string) {
  const segments = new Intl.Segmenter('en', { granularity: 'grapheme' });
  return Array.from(segments.segment(line), ({ segment }) => segment);
}

// 参考片 44 的末字增长比首字慢。进出场都按字素在整行中的相对位置求缩放。
export function letterAt(frame: number, index: number, count: number, amplitude: number, wavelength: number) {
  const position = index / Math.max(1, count - 1);
  const onset = lerpKeys([[0, 6], [0.5, 12], [0.7, 15], [1, 19]], position);
  const elapsed = Math.min(frame, 867 - frame) - onset;
  const first = lerpKeys([[6, 0], [8, 7], [10, 17], [12, 32], [14, 48], [16, 53], [18, 57], [22, 58], [30, 57]], elapsed + 6);
  const middle = lerpKeys([[12, 0], [14, 5], [16, 16], [18, 27], [20, 37], [24, 46], [28, 49], [35, 50]], elapsed + 12);
  const next = lerpKeys([[15, 0], [16, 4], [18, 11], [20, 19], [24, 35], [28, 44], [35, 49], [40, 50]], elapsed + 15);
  const last = lerpKeys([[19, 0], [20, 2], [24, 11], [28, 24], [30, 30], [35, 41], [45, 52], [55, 55], [60, 57]], elapsed + 19);
  const scale = lerpKeys([[0, first / 57], [0.5, middle / 50], [0.7, next / 50], [1, last / 57]], position);
  const phase = 2 * Math.PI * (frame / 302 - index / wavelength);
  const angle = amplitude * 0.0055 * Math.sin(phase);
  return { scale, angle, y: amplitude * (Math.sin(phase + 0.6) * 0.165 * scale - (1 - scale)) };
}
