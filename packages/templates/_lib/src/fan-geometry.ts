// 平面多边形的几何体：从一个中心点向轮廓连扇形三角（轮廓对中心点是“星形”的才对：凸多边形、星形、圆角矩形）。
// 只用模板接口 THREE 子集里的 BufferGeometry / BufferAttribute（子集里没有 Shape、ShapeGeometry）。
// 轮廓顺时针时自动倒过来，正面总是朝 +z（和 ShapeGeometry 一样）。
import type { SetupContext } from '@allay/template-sdk';

type Three = SetupContext['THREE'];

export function fanGeometry(THREE: Three, outline: readonly (readonly [number, number])[], center: readonly [number, number] = [0, 0]) {
  let area = 0;
  for (let i = 0; i < outline.length; i++) {
    const [x0, y0] = outline[i]!;
    const [x1, y1] = outline[(i + 1) % outline.length]!;
    area += x0 * y1 - x1 * y0;
  }
  const pts = area < 0 ? [...outline].reverse() : [...outline];
  const pos = [center[0], center[1], 0, ...pts.flatMap(([x, y]) => [x, y, 0])];
  const idx: number[] = [];
  for (let i = 0; i < pts.length; i++) idx.push(0, 1 + i, 1 + ((i + 1) % pts.length));
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pos), 3));
  g.setIndex(idx);
  return g;
}

/** 圆角矩形的轮廓（中心在原点，宽 w、高 h、圆角半径 r，每个角 segments 段二次曲线），给 fanGeometry 用 */
export function roundedRectOutline(w: number, h: number, r: number, segments = 4): [number, number][] {
  const sx = w / 2, sy = h / 2;
  const out: [number, number][] = [];
  // 每个角：从一条边的切点经过角点（控制点）到下一条边的切点
  const corners: [[number, number], [number, number], [number, number]][] = [
    [[sx - r, -sy], [sx, -sy], [sx, -sy + r]],
    [[sx, sy - r], [sx, sy], [sx - r, sy]],
    [[-sx + r, sy], [-sx, sy], [-sx, sy - r]],
    [[-sx, -sy + r], [-sx, -sy], [-sx + r, -sy]],
  ];
  for (const [a, c, b] of corners) {
    for (let i = 0; i <= segments; i++) {
      const t = i / segments, u = 1 - t;
      out.push([u * u * a[0] + 2 * u * t * c[0] + t * t * b[0], u * u * a[1] + 2 * u * t * c[1] + t * t * b[1]]);
    }
  }
  return out;
}
