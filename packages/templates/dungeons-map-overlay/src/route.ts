// D023 所有可编辑坐标均为左上角起算的百分比。动画和雾场先换算到等距的地图坐标。
import type { ParamValues, StageInfo } from '@allay/template-sdk';
import { refBlock } from '../../_lib/src/dungeons/layout';
import { roundRectDistance } from '../../_lib/src/dungeons/mask';
import type { Anchor } from '../../_lib/src/gui';
import { num, str } from '../../_lib/src/gui-kit';
import { progress, type Windows } from '../../_lib/src/timing';

export interface Point { x: number; y: number }
export interface Size { width: number; height: number }
export type Kind = 'player' | 'chest' | 'objective';
export interface Marker extends Point { kind: Kind; label: string }
export const DEFAULT_ROUTE = '14,73\n30,59\n42,70\n55,57\n44,47\n63,30\n76,42\n88,31';
export const WALK = { start: 0.055, end: 0.92 } as const;
export const MINI_SIZE = 408;
const clamp = (n: number, min: number, max: number) => Math.min(max, Math.max(min, n));

function coordinate(token: string | undefined) {
  if (!token?.trim()) return null;
  const n = Number(token.trim());
  return Number.isFinite(n) ? clamp(n, 0, 100) : null;
}

export function parseRoute(value: string): Point[] {
  const path: Point[] = [];
  for (const line of value.split(/[\n;；]/)) {
    const [left, top] = line.split(/[,，]/);
    const x = coordinate(left);
    const y = coordinate(top);
    const prev = path.at(-1);
    if (x === null || y === null || (prev && prev.x === x && prev.y === y)) continue;
    path.push({ x, y });
    if (path.length === 32) break;
  }
  return path;
}

export function parseMarkers(value: string): Marker[] {
  const markers: Marker[] = [];
  for (const line of value.split('\n')) {
    const [symbol = '', left, top, ...text] = line.split(/[,，]/);
    let kind: Kind;
    switch (symbol.trim().toLowerCase()) {
      case '目标': case 'goal': case 'objective': kind = 'objective'; break;
      case '宝箱': case 'chest': kind = 'chest'; break;
      case '玩家': case 'player': kind = 'player'; break;
      default: continue;
    }
    const x = coordinate(left);
    const y = coordinate(top);
    if (x === null || y === null) continue;
    markers.push({ kind, x, y, label: [...text.join(',').trim()].slice(0, 40).join('') });
    if (markers.length === 16) break;
  }
  return markers;
}

export const toMap = (p: Point, world: Size): Point => ({ x: p.x * world.width / 100, y: p.y * world.height / 100 });

export function trace(points: Point[], world: Size) {
  const nodes = points.map((p) => toMap(p, world));
  const segments = [];
  let length = 0;
  for (let i = 1; i < nodes.length; i++) {
    const a = nodes[i - 1]!;
    const b = nodes[i]!;
    const distance = Math.hypot(b.x - a.x, b.y - a.y);
    if (distance < 1e-5) continue;
    const dx = (b.x - a.x) / distance;
    const dy = (b.y - a.y) / distance;
    segments.push({ a, b, dx, dy, start: length, distance });
    length += distance;
  }
  return { nodes, segments, length };
}

export type Route = ReturnType<typeof trace>;

export function walkAt(t: number, win: Windows) {
  const hold = win.out.start - win.in.end;
  const u = progress(t, { start: win.in.end + WALK.start * hold, end: win.in.end + WALK.end * hold });
  // 仅在首尾各 10% 内匀加减速，中段保持恒定的地图行走速度。
  if (u < 0.1) return u * u / 0.18;
  if (u > 0.9) return 1 - (1 - u) ** 2 / 0.18;
  return (u - 0.05) / 0.9;
}

export function walker(route: Route, u: number, fallback: Point) {
  const d = clamp(u, 0, 1) * route.length;
  const segment = route.segments.find((s) => s.start + s.distance >= d) ?? route.segments.at(-1);
  if (!segment) return { ...(route.nodes[0] ?? fallback), angle: 0 };
  const along = clamp(d - segment.start, 0, segment.distance);
  const p = d >= route.length ? segment.b : { x: segment.a.x + segment.dx * along, y: segment.a.y + segment.dy * along };
  return { ...p, angle: Math.atan2(-segment.dx, -segment.dy) };
}

export function mapLayout(stage: Pick<StageInfo, 'width' | 'height'>, params: Readonly<ParamValues>, imageAspect?: number) {
  const mode = str(params.mode, 'auto');
  const mini = mode === 'mini' || (mode === 'auto' && params.generation === '2');
  const anchor = str(params.anchor, 'auto');
  const side = mini ? { width: MINI_SIZE, height: MINI_SIZE } : stage;
  const block = refBlock(stage, side.width, side.height, {
    anchor: anchor === 'auto' ? (mini ? 'topRight' : 'center') : anchor as Anchor,
    scale: num(params.scale, 1),
    margin: num(params.margin, 0),
  });
  // 用户图的长宽比参与投影，保证百分比标注与图片内容一起移动。
  const natural = imageAspect && imageAspect > 0 && Number.isFinite(imageAspect) ? imageAspect : null;
  const aspect = natural ?? (mini ? 16 / 9 : stage.width / stage.height);
  const world = { width: 1920 * Math.min(1, aspect), height: 1920 * Math.min(1, 1 / aspect) };
  const unit = Math.min(world.width, world.height);
  const base = mini ? MINI_SIZE / unit : Math.min(block.width / world.width, block.height / world.height);
  const zoom = base * (mini ? num(params.zoom, 1.3) : 1);
  const radius = unit * num(params.radius, 0.19);
  const corner = mini ? MINI_SIZE * num(params.round, 0.22) / 2 : 0;
  return { block, world, mini, zoom, radius, corner };
}

export type MapLayout = ReturnType<typeof mapLayout>;

export function mapView(layout: MapLayout, focus: Point) {
  const { block, world, zoom } = layout;
  const w = block.width / zoom;
  const h = block.height / zoom;
  const start = (at: number, size: number, view: number) => view >= size ? (size - view) / 2 : clamp(at - view / 2, 0, size - view);
  const x = start(focus.x, world.width, w);
  const y = start(focus.y, world.height, h);
  return { x, y, w, h };
}

export function projectMarker(layout: MapLayout, view: ReturnType<typeof mapView>, p: Point, size: number) {
  const { block, zoom, corner } = layout;
  const hw = block.width / 2;
  const hh = block.height / 2;
  const x = (p.x - view.x) * zoom - hw;
  const y = (p.y - view.y) * zoom - hh;
  // 视野外的标记逐渐隐去。画面边缘的可见点往内收，让整个图标始终落在圆角内。
  const d = roundRectDistance(x, y, hw, hh, corner);
  const inset = size * 0.78;
  const alpha = layout.mini ? clamp(1 - d / inset, 0, 1) : 1;
  const dx = clamp(x, inset - hw, hw - inset);
  const dy = clamp(y, inset - hh, hh - inset);
  const overflow = roundRectDistance(dx, dy, hw, hh, corner) + inset;
  const pull = Math.max(0, overflow) / Math.max(1, Math.min(hw, hh) - inset + Math.max(0, overflow));
  return { x: hw + dx * (1 - pull), y: hh + dy * (1 - pull), alpha };
}
