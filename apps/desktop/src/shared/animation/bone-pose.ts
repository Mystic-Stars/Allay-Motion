// 在画面上摆骨骼的算法（docs/model-editor.md“骨骼动作”）：指针在画面上的移动 → 骨骼图层的属性该改多少。纯函数，单位是屏幕像素。
import type { Rig } from '@allay/template-sdk';

export type Point = readonly [number, number];
type Bone = Rig['bones'][number];
export interface BoneFrame {
  at: Point;
  move: readonly [Point, Point, Point];
  turn: readonly [Ring, Ring, Ring];
}
export interface Ring {
  u: Point;
  v: Point;
}
/** 转环的半径（屏幕像素） */
export const RING = 62;

/** 引擎给的 0 到 1 的位置换成屏幕像素；三个转环一起缩放到 RING 大小，互相的比例不变 */
export function boneFrame(bone: Bone, width: number, height: number): BoneFrame | null {
  if (!bone.at) return null;
  const px = ([x, y]: Point): Point => [x * width, y * height];
  const raw = bone.turn.map(({ u, v }) => ({ u: px(u), v: px(v) }));
  const size = Math.max(...raw.map(({ u, v }) => longest(u, v)));
  if (!(size > 1e-9)) return null;
  const k = ([x, y]: Point): Point => [(x * RING) / size, (y * RING) / size];
  return { at: px(bone.at), move: bone.move.map(px) as unknown as BoneFrame['move'], turn: raw.map(({ u, v }) => ({ u: k(u), v: k(v) })) as unknown as BoneFrame['turn'] };
}

/** 椭圆 u·cos + v·sin 的长半轴 */
function longest(u: Point, v: Point): number {
  const [a, b, c] = [u[0] ** 2 + u[1] ** 2, u[0] * v[0] + u[1] * v[1], v[0] ** 2 + v[1] ** 2];
  return Math.sqrt((a + c + Math.hypot(a - c, 2 * b)) / 2);
}

const on = ({ u, v }: Ring, a: number): Point => [u[0] * Math.cos(a) + v[0] * Math.sin(a), u[1] * Math.cos(a) + v[1] * Math.sin(a)];
/** 转环画成的折线 */
export const ringPoints = (at: Point, ring: Ring, n = 48): Point[] =>
  Array.from({ length: n + 1 }, (_, i) => {
    const p = on(ring, (i / n) * 2 * Math.PI);
    return [at[0] + p[0], at[1] + p[1]];
  });

/** 从 start 拖到现在转了多少度：正对着时按绕轴心的角度，几乎侧对着时按沿着环走了多远。依次喂指针的位置，转过一整圈也接着算 */
export function turner({ at, turn }: BoneFrame, axis: 0 | 1 | 2, start: Point): (p: Point) => number {
  const ring = turn[axis];
  const { u, v } = ring;
  const det = u[0] * v[1] - u[1] * v[0];
  const angle = (p: Point) => {
    const [x, y] = [p[0] - at[0], p[1] - at[1]];
    return Math.atan2((u[0] * y - u[1] * x) / det, (x * v[1] - y * v[0]) / det);
  };
  if (Math.abs(det) < RING * RING * 0.2) {
    let best = 0;
    let near = Infinity;
    for (let i = 0; i < 72; i++) {
      const p = on(ring, (i / 72) * 2 * Math.PI);
      const d = Math.hypot(at[0] + p[0] - start[0], at[1] + p[1] - start[1]);
      if (d < near) [near, best] = [d, (i / 72) * 2 * Math.PI];
    }
    const t: Point = [v[0] * Math.cos(best) - u[0] * Math.sin(best), v[1] * Math.cos(best) - u[1] * Math.sin(best)];
    const n = Math.max(1e-6, Math.hypot(...t));
    return (p) => ((((p[0] - start[0]) * t[0] + (p[1] - start[1]) * t[1]) / n / RING) * 180) / Math.PI;
  }
  let last = angle(start);
  let total = 0;
  return (p) => {
    const next = angle(p);
    total += Math.atan2(Math.sin(next - last), Math.cos(next - last));
    last = next;
    return (total * 180) / Math.PI;
  };
}

/** 沿一根轴移动；轴几乎正对着镜头时没法拖，为 null */
export function slide({ move }: BoneFrame, axis: 0 | 1 | 2): ((d: Point) => number) | null {
  const m = move[axis];
  const n = m[0] ** 2 + m[1] ** 2;
  const max = Math.max(...move.map(([x, y]) => x * x + y * y));
  return n > max * 0.02 && n > 1e-12 ? ([x, y]) => (x * m[0] + y * m[1]) / n : null;
}

/** 跟着指针走，离镜头的远近不变：取三个轴里改动最小的一组 */
export function follow({ move }: BoneFrame, [dx, dy]: Point): [number, number, number] | null {
  let [a, b, c] = [0, 0, 0];
  for (const [x, y] of move) [a, b, c] = [a + x * x, b + x * y, c + y * y];
  const det = a * c - b * b;
  if (!(det > 1e-12 * (a + c) ** 2)) return null;
  const [p, q] = [(c * dx - b * dy) / det, (a * dy - b * dx) / det];
  return move.map(([x, y]) => x * p + y * q) as [number, number, number];
}
