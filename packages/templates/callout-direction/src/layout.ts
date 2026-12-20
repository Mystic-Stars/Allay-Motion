import { lerpKeys } from '../../_lib/src/ref-track';

export type Point = { x: number; y: number };
const clamp = (value: number, max: number) => Math.max(0, Math.min(max, value));

// 原片的箭头画在标题下方的空白里。改指其他位置时先让牌子避开目标，再从最近的框边出发。
export function route(width: number, height: number, w: number, h: number, tx: number, ty: number, elbow: number) {
  const end = { x: width * tx, y: height * ty };
  let x = width * 0.0215, y = height * 0.027;
  const inside = end.y >= y + 136 && end.y <= y + h - 14 && end.x >= x + 14 && end.x <= x + w - 14;
  if (inside) {
    const start = { x: x + w * 0.327, y: y + 102.3 };
    return { x, y, start, end, control: { x: start.x + 1, y: start.y + elbow * 1.98 }, inside };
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
    progress: lerpKeys([[0, 0], [4, .03], [8, .06], [12, .16], [14, .26], [15, .59], [19, .61], [22, .655], [25, .718], [28, .79], [32, .85], [38, .913], [44, .947], [55, .98], [70, 1]], f),
    tip: lerpKeys([[14, 0], [15, .16], [16, .43], [17, .68], [18, .91], [19, 1]], f),
    caption: lerpKeys([[4, 0], [8, 0.56], [12, 1]], f),
    shift: lerpKeys([[4, -22], [8, -12], [12, -6], [16, -2], [20, 0]], f),
  };
}

// 牌内三段虚线从上向下依次滑过。线头与箭镞独立，箭镞在 f15 已经接近弯道末端。
export function dashAt(f: number, index: number, count: number, inside: boolean) {
  const { progress } = arrowAt(f);
  if (!inside) {
    const period = 1 / (count - .36);
    return { start: index * period, end: Math.min(progress, (index + .64) * period) };
  }
  if (index === 0) {
    return { start: 0, end: lerpKeys([[34, 0], [38, .11], [44, .17], [55, .225], [70, .26], [80, .28]], f) };
  }
  if (index === 1) {
    const end = lerpKeys([[19, 0], [20, .14], [25, .305], [28, .37], [32, .45], [38, .57], [44, .625], [55, .68], [70, .71], [80, .72]], f);
    const start = lerpKeys([[19, 0], [20, .05], [25, .05], [28, .11], [32, .19], [38, .31], [44, .365], [55, .42], [70, .45], [80, .46]], f);
    return { start, end };
  }
  const start = lerpKeys([[12, 0], [14, .022], [16, .09], [19, .23], [25, .45], [28, .53], [32, .61], [38, .69], [44, .735], [55, .77], [70, .795]], f);
  const end = f < 25 ? lerpKeys([[0, 0], [8, .06], [12, .16], [14, .26], [16, .36], [19, .5], [25, .718]], f) : progress;
  return { start, end };
}

export function headAt(path: ReturnType<typeof route>, f: number) {
  const { progress, tip } = arrowAt(f);
  const head = pointOn(path, progress);
  const back = pointOn(path, Math.max(0, progress - .05));
  const angle = Math.atan2(back.y - head.y, back.x - head.x);
  const distance = Math.hypot(path.end.x - path.start.x, path.end.y - path.start.y);
  const radius = Math.min(26, distance * .42);
  const wing = (side: number) => {
    const a = angle + side * (path.inside ? .86 : .73) - (path.inside ? .19 : 0);
    const r = radius * (path.inside && side < 0 ? .85 : 1);
    return { x: head.x + r * Math.cos(a), y: head.y + r * Math.sin(a) };
  };
  return { head, top: wing(-1), bottom: wing(1), opacity: tip };
}
