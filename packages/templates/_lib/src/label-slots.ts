// 只移动标签，保留地图上的原始坐标。重合的点按输入顺序分配位置。
export interface Point {
  x: number;
  y: number;
}

export function labelSlots(points: readonly Point[], halfWidth: number, halfHeight: number) {
  const labels: Point[] = [];
  const limit = Math.max(0, halfWidth - 52);
  for (const point of points) {
    const anchor = Math.max(-limit, Math.min(limit, point.x));
    const rows = Math.max(0, halfHeight - 12);
    let best = { x: anchor, y: Math.max(-rows, Math.min(rows, point.y - 24)) };
    let score = Infinity;
    for (let y = -rows; y <= rows; y += 17) {
      for (const x of [anchor, -limit, -limit / 2, 0, limit / 2, limit]) {
        if (labels.some(p => Math.abs(p.x - x) < 99 && Math.abs(p.y - y) < 16)) continue;
        if (points.some(p => Math.abs(p.x - x) < 58 && Math.abs(p.y - y) < 17)) continue;
        const dist = (x - point.x) ** 2 + (y - point.y + 24) ** 2;
        if (dist < score) {
          score = dist;
          best = { x, y };
        }
      }
    }
    labels.push(best);
  }
  return labels;
}
