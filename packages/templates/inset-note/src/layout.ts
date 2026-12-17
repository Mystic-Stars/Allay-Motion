import { lerpKeys } from '../../_lib/src/ref-track';

export function noteBox(titleWidth: number, rows: readonly { width: number; height: number }[], inset: number) {
  const top = titleWidth > 0 ? 62 + inset : inset;
  let bottom = top;
  const centers = rows.map(({ height }) => {
    const y = bottom + height / 2;
    bottom += Math.max(14.4, height);
    return y;
  });
  return {
    width: Math.min(480, Math.max(1, titleWidth + 10, ...rows.map((row) => row.width + 43))) + inset * 2,
    height: bottom + inset + (rows.length ? 8 : 0),
    baseline: inset + 32,
    centers,
  };
}

export function detailAt(f: number, row: number, count: number) {
  const age = f - row * Math.min(4.15, 36 / Math.max(1, count - 1));
  return {
    x: lerpKeys([[0, -19], [4, -8], [8, -2], [12, 0]], age),
    alpha: lerpKeys([[0, 0], [4, 0.84], [6, 1]], age),
  };
}
