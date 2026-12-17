import { lerpKeys } from '../../_lib/src/ref-track';

export const SEG = { inStart: 1, inEnd: 48, outStart: 180, outEnd: 236 };
const ARRIVALS = [53, 56, 59, 62, 66, 70, 74, 78, 81];

export function events(filled: number) {
  const inputs = ARRIVALS.slice(0, filled);
  return { inputs, result: inputs[inputs.length - 1]! + 7 };
}

export function scaleAt(f: number, frame: number, start: number, result: boolean) {
  if (frame + 1e-6 < start) return 0;
  return result
    ? lerpKeys([[0, 0.1], [1, 0.22], [2, 0.32], [3, 0.51], [5, 0.86], [7, 0.99], [9, 1.025], [13, 1]], f - start)
    : lerpKeys([[0, 0.42], [1, 0.715], [2, 0.825], [3, 0.9], [4, 0.95], [6, 0.99], [8, 1]], f - start);
}
