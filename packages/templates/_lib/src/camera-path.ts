// 相机路径点的插值（docs/structures.md 13.4，S6）：t 的纯函数。点由宿主清洗过（template-sdk 的 sanitizeCameraPath：按 t 排好、最多 16 个）。
// 位置和看向点各自用 Catmull-Rom 样条穿过每个点（两端把首末点重复一次），段内的时间按缓动；正好在某个点的 t 上时位姿等于那个点。

export interface PathPoint {
  t: number;
  pos: readonly [number, number, number];
  look: readonly [number, number, number];
}

type V3 = [number, number, number];

function catmull(p0: readonly number[], p1: readonly number[], p2: readonly number[], p3: readonly number[], s: number): V3 {
  const s2 = s * s;
  const s3 = s2 * s;
  const out: V3 = [0, 0, 0];
  for (let k = 0; k < 3; k++) {
    const a = p0[k]!;
    const b = p1[k]!;
    const c = p2[k]!;
    const d = p3[k]!;
    out[k] = 0.5 * (2 * b + (-a + c) * s + (2 * a - 5 * b + 4 * c - d) * s2 + (-a + 3 * b - 3 * c + d) * s3);
  }
  return out;
}

/** u（0–1，整段时长里的位置）时的相机位置和看向点；没有点时为 null */
export function cameraPathAt(points: readonly PathPoint[], u: number, ease: (x: number) => number = (x) => x): { pos: V3; look: V3 } | null {
  const n = points.length;
  if (n === 0) return null;
  const first = points[0]!;
  const last = points[n - 1]!;
  if (n === 1 || u <= first.t) return { pos: [...first.pos], look: [...first.look] };
  if (u >= last.t) return { pos: [...last.pos], look: [...last.look] };
  let i = 0;
  while (i < n - 2 && u >= points[i + 1]!.t) i++;
  const a = points[i]!;
  const b = points[i + 1]!;
  const span = b.t - a.t;
  const s = span > 0 ? Math.min(1, Math.max(0, ease((u - a.t) / span))) : 1;
  const before = points[Math.max(0, i - 1)]!;
  const after = points[Math.min(n - 1, i + 2)]!;
  return { pos: catmull(before.pos, a.pos, b.pos, after.pos, s), look: catmull(before.look, a.look, b.look, after.look, s) };
}
