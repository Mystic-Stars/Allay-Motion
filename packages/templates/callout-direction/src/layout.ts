import { lerpKeys } from '../../_lib/src/ref-track';

export type Point = { x: number; y: number };
const clamp = (value: number, max: number) => Math.max(0, Math.min(max, value));

// 原片的箭头画在标题下方的空白里。改指其他位置时先让牌子避开目标，再从最近的框边出发。
export function route(width: number, height: number, w: number, h: number, tx: number, ty: number, elbow: number) {
  const end = { x: width * tx, y: height * ty };
  let x = width * 0.0215, y = height * 0.027;
  const inside = end.y >= y + 136 && end.y <= y + h - 14 && end.x >= x + 14 && end.x <= x + w - 14;
  if (inside) {
    const start = { x: x + w * 0.327, y: y + 102 };
    return { x, y, start, end, control: { x: start.x + 5, y: start.y + elbow * 1.85 }, inside };
  }
  const panelHeight = 115;
  if (end.x < x + w + 18 && end.y < y + panelHeight + 18) {
    if (end.x + 18 + w <= width * 0.98) x = end.x + 18;
    else y = end.y + 18;
  }
  const start = { x: x + clamp(end.x - x, w), y: y + clamp(end.y - y, panelHeight) };
  const dx = end.x - start.x, dy = end.y - start.y;
  const reach = Math.min(elbow, Math.hypot(dx, dy) * 0.65);
  const control = Math.abs(dx) >= Math.abs(dy)
    ? { x: start.x + reach * Math.sign(dx), y: start.y }
    : { x: start.x, y: start.y + reach * Math.sign(dy) };
  return { x, y, start, control, end, inside };
}

export function pointOn(path: ReturnType<typeof route>, t: number): Point {
  const u = 1 - t;
  const axis = (k: keyof Point) => u * u * path.start[k] + 2 * u * t * path.control[k] + t * t * path.end[k];
  return { x: axis('x'), y: axis('y') };
}

export function arrowAt(f: number) {
  return {
    progress: lerpKeys([[0, 0], [4, 0.065], [12, 0.17], [16, 0.33], [20, 0.59], [24, 0.71], [28, 0.795], [36, 0.89], [44, 0.94], [60, 0.991], [70, 1]], f),
    tip: lerpKeys([[14, 0], [16, 0.22], [19, 1]], f),
    caption: lerpKeys([[4, 0], [8, 0.56], [12, 1]], f),
    shift: lerpKeys([[4, -22], [8, -12], [12, -6], [16, -2], [20, 0]], f),
  };
}
