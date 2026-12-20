import type { SetupContext } from '@allay/template-sdk';
import type { Gui } from '../../_lib/src/gui-kit';

// 参考片第 160 帧沿笔画中心取点。弯头加密，长直段保留手绘起伏。
const knots = [
  [288,106.7],[275,104.5],[263,105.5],[252,109],[245.18,114.13],[241.8,122.5],[244.8,131.6],[251,136.9],
  [264,140.5],[284,142],[312,143],[327,143.3],[348,141.6],[373,139.74],[384,141.6],[392.4,146.6],
  [397.4,154.9],[397.9,163.1],[395.1,171.4],[388.1,177.2],[380,179.5],[359,180.25],[333,178.8],[304,175.6],
  [281,174.7],[262,174.9],[249,177],[240.2,181.75],[235.7,187.4],[233.7,194],[236,201.5],[242,207.5],
  [254,211.6],[273,213.25],[298,212.2],[319,209.75],[349,206.8],[366,207.9],[380,210.5],
  [390,215],[397.6,222.7],[400.2,232],[398.7,241.9],[392.1,251.1],[379.2,259.5],[364,262],
] as const;

// 取每个节点前后约 3.5 像素，在法线方向累加笔画覆盖率。末端与箭头重合，沿用相邻线宽。
const widths = [
  4.4,4.62,4.3,4.46,4.36,4.2,4.83,4.59,4.26,4.62,4.51,3.47,4.34,4.02,4.31,4.36,
  4,4.03,4,3.91,3.92,4.16,5.35,4.85,4.23,4.13,3.83,3.63,4.15,4.41,4.47,4.25,
  4.36,4.51,4.64,4.67,4,3.79,5.13,4.46,4.58,4.4,4.47,3.78,4.43,4.43,
] as const;

// 屏幕坐标，依次为指尖、上角、下角。以连接处附近为缩放中心。
export const arrowhead = [[354,263.8],[363.1,251.8],[368.2,273]] as const;
const pivot = [362,262.5] as const;

function centerline() {
  const points: { x: number; y: number; length: number; width: number }[] = [];
  let length = 0;
  for (let i = 0; i < knots.length - 1; i++) {
    const a = knots[Math.max(0, i - 1)]!, b = knots[i]!, c = knots[i + 1]!, d = knots[Math.min(i + 2, knots.length - 1)]!;
    const n = Math.ceil(Math.hypot(c[0] - b[0], c[1] - b[1]) * 2);
    for (let j = i ? 1 : 0; j <= n; j++) {
      const t = j / n;
      const coord = (k: 0 | 1) => b[k] + .5 * t * (c[k] - a[k] + t * (2 * a[k] - 5 * b[k] + 4 * c[k] - d[k]
        + t * (-a[k] + 3 * b[k] - 3 * c[k] + d[k])));
      const x = coord(0), y = coord(1);
      const prev = points.at(-1);
      if (prev) length += Math.hypot(x - prev.x, y - prev.y);
      points.push({ x, y, length, width: widths[i]! * (1 - t) + widths[i + 1]! * t });
    }
  }
  return points;
}

const path = centerline();
const total = path[path.length - 1]!.length;
export function tipIndex(progress: number) {
  let lo = 0, hi = path.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (path[mid]!.length < total * progress) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}
export const tip = (progress: number) => path[tipIndex(progress)]!;

export function ribbon(ctx: SetupContext, gui: Gui, color: string) {
  const T = ctx.THREE;
  const material = new T.MeshBasicMaterial({ color, side: T.DoubleSide, transparent: true, depthWrite: false });
  const vertices = new Float32Array(6 * path.length);
  const indices: number[] = [];
  path.forEach(({ x, y, width }, i) => {
    const a = path[Math.max(0, i - 1)]!, b = path[Math.min(path.length - 1, i + 1)]!;
    const dx = b.x - a.x, dy = b.y - a.y;
    const w = .5 * width / Math.hypot(dx, dy);
    vertices.set([x - 320 + dy * w, 180 - y + dx * w, 0, x - 320 - dy * w, 180 - y - dx * w, 0], i * 6);
    const j = i * 2;
    if (i) indices.push(j - 2, j - 1, j, j, j - 1, j + 1);
  });
  const strip = new T.BufferGeometry();
  strip.setAttribute('position', new T.BufferAttribute(vertices, 3));
  strip.setIndex(indices);
  const triangle = new T.BufferGeometry();
  const corners = arrowhead.flatMap(([x, y]) => [x - pivot[0], pivot[1] - y, 0]);
  triangle.setAttribute('position', new T.BufferAttribute(new Float32Array(corners), 3));
  const circle = new T.CircleGeometry(.5, 16);
  const line = new T.Mesh(strip, material), arrow = new T.Mesh(triangle, material), cap = new T.Mesh(circle, material);
  gui.put(line, 0, 0, 1);
  gui.put(arrow, 0, 0, 1);
  gui.put(cap, 0, 0, 1);
  return {
    update(progress: number, x: number, y: number, size: number, alpha: number) {
      const stop = tipIndex(progress);
      const point = path[stop]!;
      strip.setDrawRange(0, stop * 6);
      material.opacity = alpha;
      line.position.set(x, -y, 1);
      cap.visible = stop > 0;
      cap.scale.setScalar(point.width);
      cap.position.set(point.x - 320 + x, 180 - point.y - y, 1);
      arrow.visible = size > 0;
      arrow.position.set(pivot[0] - 320 + x, 180 - pivot[1] - y, 1);
      arrow.scale.setScalar(size);
    },
    dispose() {
      strip.dispose();
      triangle.dispose();
      circle.dispose();
      material.dispose();
    },
  };
}
