// 路径动画的几何（docs/animation-editor.md 3.7）：一条由点和贝塞尔手柄组成的路径，按“走过的长度的比例”取位置，
// 这样 progress 匀速变化时图层也匀速走（不按参数 t，参数 t 在弯的地方会忽快忽慢）。
// 编辑器（预览里画路径、算框）用这里；Worker 里 runtime.template.js 有同样规则的一份（T-ANIM-28 核对两边一致）。
import { z } from 'zod';

const finite = z.number().refine(Number.isFinite, 'must be a finite number');
const Vec = z.strictObject({ x: finite.min(-8000).max(8000), y: finite.min(-8000).max(8000) });

/** 路径上的一个点：位置，和相对它的入、出手柄（不给就是直线） */
export const PathPointSchema = z.strictObject({ x: finite.min(-8000).max(8000), y: finite.min(-8000).max(8000), in: Vec.optional(), out: Vec.optional() });
export type PathPoint = z.infer<typeof PathPointSchema>;

export const PathSchema = z.strictObject({
  points: z.array(PathPointSchema).min(2).max(64),
  /** 首尾相接 */
  closed: z.boolean().default(false),
  /** 自动朝向：图层的 rotZ 加上路径在这一点的切线方向 */
  orient: z.boolean().default(false),
  /** 铺在地上：路径的左右是 x，上下是前后（往上是往远处，−z）。朝向改成绕竖直方向转 */
  flat: z.boolean().optional(),
});
export type AnimPath = z.infer<typeof PathSchema>;

/** 每段分多少小段估长度 */
const STEPS = 32;

type P = { x: number; y: number };

function cubic(a: P, b: P, c: P, d: P, u: number): P {
  const v = 1 - u;
  return { x: v * v * v * a.x + 3 * v * v * u * b.x + 3 * v * u * u * c.x + u * u * u * d.x, y: v * v * v * a.y + 3 * v * v * u * b.y + 3 * v * u * u * c.y + u * u * u * d.y };
}

/** 第 i 段的四个控制点（closed 时最后一段从最后一点回到第一点） */
type Outline = Pick<AnimPath, 'points' | 'closed'>;

function segment(path: Outline, i: number): [P, P, P, P] {
  const n = path.points.length;
  const a = path.points[i]!;
  const b = path.points[(i + 1) % n]!;
  return [a, { x: a.x + (a.out?.x ?? 0), y: a.y + (a.out?.y ?? 0) }, { x: b.x + (b.in?.x ?? 0), y: b.y + (b.in?.y ?? 0) }, b];
}

export interface PathTable {
  /** 每个采样点的累计长度和对应的 (段, u) */
  lengths: number[];
  seg: number[];
  u: number[];
  total: number;
}

/** 长度表：setup 时算一次 */
export function pathTable(path: AnimPath): PathTable {
  const count = path.closed ? path.points.length : path.points.length - 1;
  const lengths = [0];
  const seg = [0];
  const u = [0];
  let prev = path.points[0]!;
  let total = 0;
  for (let i = 0; i < count; i++) {
    const [a, b, c, d] = segment(path, i);
    for (let k = 1; k <= STEPS; k++) {
      const p = cubic(a, b, c, d, k / STEPS);
      total += Math.hypot(p.x - prev.x, p.y - prev.y);
      lengths.push(total);
      seg.push(i);
      u.push(k / STEPS);
      prev = p;
    }
  }
  return { lengths, seg, u, total };
}

/** progress（0–1，超出钳到两端）处的位置和切线方向（度，逆时针为正，0 是 +x） */
export function pathAt(path: AnimPath, table: PathTable, progress: number): { x: number; y: number; angle: number } {
  const target = Math.min(1, Math.max(0, progress)) * table.total;
  const L = table.lengths;
  let lo = 0;
  let hi = L.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (L[mid]! < target) lo = mid + 1;
    else hi = mid;
  }
  const j = Math.max(1, lo);
  const span = L[j]! - L[j - 1]! || 1;
  const f = (target - L[j - 1]!) / span;
  const s = table.seg[j]!;
  const u0 = table.seg[j - 1] === s ? table.u[j - 1]! : 0;
  const u = u0 + (table.u[j]! - u0) * f;
  const [a, b, c, d] = segment(path, s);
  const p = cubic(a, b, c, d, u);
  const q = cubic(a, b, c, d, Math.min(1, u + 1e-3));
  const r = cubic(a, b, c, d, Math.max(0, u - 1e-3));
  const angle = (Math.atan2(q.y - r.y, q.x - r.x) * 180) / Math.PI;
  return { x: p.x, y: p.y, angle };
}

/** 路径上的一点让图层挪多少、转多少（同 Worker 的 localAt） */
export function pathShift(path: Pick<AnimPath, 'orient' | 'flat'>, on: { x: number; y: number; angle: number }): { x: number; y: number; z: number; rotY: number; rotZ: number } {
  const turn = path.orient ? on.angle : 0;
  return path.flat ? { x: on.x, y: 0, z: -on.y, rotY: turn, rotZ: 0 } : { x: on.x, y: on.y, z: 0, rotY: 0, rotZ: turn };
}

/** 画路径用的折线（舞台坐标） */
export function pathPolyline(path: Outline, steps = 24): P[] {
  const count = path.closed ? path.points.length : path.points.length - 1;
  const out: P[] = [path.points[0]!];
  for (let i = 0; i < count; i++) {
    const [a, b, c, d] = segment(path, i);
    for (let k = 1; k <= steps; k++) out.push(cubic(a, b, c, d, k / steps));
  }
  return out;
}

/** 新路径：从 (x, y) 起往右的一条缓弧，三个点 */
export function defaultPath(x: number, y: number): AnimPath {
  return {
    points: [
      { x: x - 400, y, out: { x: 150, y: 200 } },
      { x, y: y + 150, in: { x: -150, y: 0 }, out: { x: 150, y: 0 } },
      { x: x + 400, y, in: { x: -150, y: 200 } },
    ],
    closed: false,
    orient: false,
  };
}

// ---- 自由贝塞尔形状（shape 图层）：点在图层自己的坐标里，规则同上 ----

/** 外框的半宽、半高：以原点为中心、包住所有点和手柄端点（至少 1）。Worker 里 runtime.template.js 的 shapeHalf 同规则 */
export function shapeHalf(points: readonly PathPoint[]): { hw: number; hh: number } {
  let hw = 1;
  let hh = 1;
  for (const q of points)
    for (const h of [undefined, q.in, q.out]) {
      hw = Math.max(hw, Math.abs(q.x + (h?.x ?? 0)));
      hh = Math.max(hh, Math.abs(q.y + (h?.y ?? 0)));
    }
  return { hw, hh };
}

/** 点在不在闭合形状里（奇偶规则，按折线近似） */
export function insideShape(shape: Outline, x: number, y: number): boolean {
  const poly = pathPolyline({ points: shape.points, closed: true }, 16);
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i]!;
    const b = poly[j]!;
    if (a.y > y !== b.y > y && x < ((b.x - a.x) * (y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
  }
  return inside;
}

const r2 = (v: number) => Math.round(v * 100) / 100 || 0;

/** 在第 i 段正中按 de Casteljau 拆开插一个点：形状不变，新点的手柄沿切线 */
export function splitSegment(shape: Outline, i: number): PathPoint[] {
  const n = shape.points.length;
  const [a, b, c, d] = segment(shape, i);
  const ab = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
  const bc = { x: (b.x + c.x) / 2, y: (b.y + c.y) / 2 };
  const cd = { x: (c.x + d.x) / 2, y: (c.y + d.y) / 2 };
  const abc = { x: (ab.x + bc.x) / 2, y: (ab.y + bc.y) / 2 };
  const bcd = { x: (bc.x + cd.x) / 2, y: (bc.y + cd.y) / 2 };
  const m = { x: (abc.x + bcd.x) / 2, y: (abc.y + bcd.y) / 2 };
  const points = shape.points.map((p) => ({ ...p }));
  const first = points[i]!;
  const last = points[(i + 1) % n]!;
  const straight = !first.out && !last.in;
  if (first.out) first.out = { x: r2(ab.x - a.x), y: r2(ab.y - a.y) };
  if (last.in) last.in = { x: r2(cd.x - d.x), y: r2(cd.y - d.y) };
  const mid: PathPoint = straight ? { x: r2(m.x), y: r2(m.y) } : { x: r2(m.x), y: r2(m.y), in: { x: r2(abc.x - m.x), y: r2(abc.y - m.y) }, out: { x: r2(bcd.x - m.x), y: r2(bcd.y - m.y) } };
  points.splice(i + 1, 0, mid);
  return points;
}

/** 平滑点 ↔ 角点：有手柄时去掉；没有时按相邻两点的方向给一对对称手柄（长度是到相邻点平均距离的 1/3） */
export function toggleSmooth(shape: Outline, i: number): PathPoint[] {
  const n = shape.points.length;
  const points = shape.points.map((p) => ({ ...p }));
  const q = points[i]!;
  if (q.in || q.out) {
    delete q.in;
    delete q.out;
    return points;
  }
  const prev = i > 0 ? points[i - 1]! : shape.closed ? points[n - 1]! : q;
  const next = i < n - 1 ? points[i + 1]! : shape.closed ? points[0]! : q;
  let dx = next.x - prev.x;
  let dy = next.y - prev.y;
  const len = Math.hypot(dx, dy) || 1;
  const reach = (Math.hypot(next.x - q.x, next.y - q.y) + Math.hypot(prev.x - q.x, prev.y - q.y)) / 6 || 40;
  dx = (dx / len) * reach;
  dy = (dy / len) * reach;
  q.out = { x: r2(dx), y: r2(dy) };
  q.in = { x: r2(-dx), y: r2(-dy) };
  return points;
}

/** 新形状：一个朝上的三角 */
export function defaultShape(): PathPoint[] {
  return [
    { x: 0, y: 150 },
    { x: 160, y: -120 },
    { x: -160, y: -120 },
  ];
}

/** 拖动平滑点的一侧，另一侧只转方向。已折断的角点保持独立，Alt 可主动折断。 */
export function moveHandle(point: PathPoint, side: 'in' | 'out', handle: P, detach: boolean): PathPoint {
  const other = side === 'out' ? 'in' : 'out';
  const a = point[side];
  const b = point[other];
  const moved = { ...point, [side]: handle };
  if (detach || !a || !b || a.x * b.x + a.y * b.y >= 0) return moved;
  // 兼容旧工程中保留两位小数的手柄端点。
  const length = Math.hypot(b.x, b.y);
  const reach = Math.hypot(handle.x, handle.y);
  if (!reach || Math.abs(a.x * b.y - a.y * b.x) > 0.01 * (Math.hypot(a.x, a.y) + length)) return moved;
  const opposite = { x: -handle.x * length / reach, y: -handle.y * length / reach };
  return { ...moved, [other]: opposite };
}
