// D023 迷雾。为每个采样点预计算第一次进入视野的路程，回头或路线交叉时始终使用最早值。
import type { Point, Route, Size } from './route';

const clamp01 = (x: number) => Math.min(1, Math.max(0, x));

interface Sample {
  first: number;
  distance: number;
  nearest: number;
}

function compare(s: Sample, segment: Route['segments'][number], x: number, y: number, radius: number) {
  const dx = x - segment.a.x;
  const dy = y - segment.a.y;
  const along = dx * segment.dx + dy * segment.dy;
  const across = dx * segment.dy - dy * segment.dx;
  const cross2 = across * across;
  if (cross2 > radius * radius) return;
  const projected = Math.max(0, Math.min(segment.distance, along));
  const d2 = (projected - along) ** 2 + cross2;
  if (d2 > radius * radius) return;
  // 沿线段解圆与射线的交点，先触到的是较小的根。端点由投影范围单独保证。
  const enter = along - Math.sqrt(Math.max(0, radius * radius - cross2));
  s.first = Math.min(s.first, segment.start + Math.max(0, enter));
  if (d2 < s.distance ** 2) {
    s.distance = Math.sqrt(d2);
    s.nearest = segment.start + projected;
  }
}

export function visibilityAt(route: Route, p: Point, radius: number) {
  const result: Sample = { first: Infinity, distance: Infinity, nearest: Infinity };
  if (!route.nodes.length) return { first: 0, strength: 1, distance: Infinity, nearest: 0 };
  if (!route.segments.length) {
    const first = route.nodes[0]!;
    result.distance = Math.hypot(p.x - first.x, p.y - first.y);
    result.first = 0;
    result.nearest = 0;
  }
  for (const segment of route.segments) compare(result, segment, p.x, p.y, radius);
  const strength = clamp01((radius - result.distance) / (0.24 * radius));
  return {
    first: clamp01(result.first / (route.length || 1)),
    strength: strength * strength * (3 - 2 * strength),
    distance: result.distance,
    nearest: clamp01(result.nearest / (route.length || 1)),
  };
}

// 四通道依次是首次到达时间、边缘柔度、路线中心线的覆盖率、最近投影的出现时间。
// 扫描每一段的包围盒，最多处理 32 个节点。地图坐标由上到下，与着色器中的采样方向一致。
export function fogPixels(route: Route, world: Size, radius: number, resolution = 768) {
  const scale = resolution / Math.max(world.width, world.height);
  const width = Math.max(2, Math.round(world.width * scale));
  const height = Math.max(2, Math.round(world.height * scale));
  const pixels = new Uint8Array(width * height * 4);
  if (!route.nodes.length) {
    for (let i = 1; i < pixels.length; i += 4) pixels[i] = 255;
    return { width, height, pixels };
  }
  const sx = width / world.width;
  const sy = height / world.height;
  const len = route.length || 1;
  const distances = new Float32Array(width * height).fill(Infinity);
  const p = route.nodes[0]!;
  const steps = route.segments.length ? route.segments : [{ a: p, b: p, dx: 1, dy: 0, distance: 0, start: 0 }];
  const s: Sample = { first: Infinity, distance: Infinity, nearest: Infinity };
  for (const part of steps) {
    const x0 = Math.max(0, Math.floor((Math.min(part.a.x, part.b.x) - radius) * sx));
    const x1 = Math.min(width, Math.ceil((Math.max(part.a.x, part.b.x) + radius) * sx));
    const y0 = Math.max(0, Math.floor((Math.min(part.a.y, part.b.y) - radius) * sy));
    const y1 = Math.min(height, Math.ceil((Math.max(part.a.y, part.b.y) + radius) * sy));
    for (let row = y0; row < y1; row++) {
      for (let col = x0; col < x1; col++) {
        const idx = row * width + col;
        const offset = 4 * idx;
        s.first = Infinity;
        s.distance = Infinity;
        s.nearest = Infinity;
        compare(s, part, (col + 0.5) / sx, (row + 0.5) / sy, radius);
        if (!Number.isFinite(s.first)) continue;
        const first = Math.round(255 * s.first / len);
        pixels[offset] = Number.isFinite(distances[idx]) ? Math.min(first, pixels[offset]!) : first;
        if (s.distance >= distances[idx]!) continue;
        distances[idx] = s.distance;
        const edge = clamp01((radius - s.distance) / (0.24 * radius));
        pixels[offset + 1] = Math.round(255 * edge * edge * (3 - 2 * edge));
        if (route.length) {
          pixels[offset + 2] = Math.round(255 * clamp01(1.6 - s.distance * scale * 0.7));
          pixels[offset + 3] = Math.round(255 * s.nearest / len);
        }
      }
    }
  }
  return { width, height, pixels };
}
