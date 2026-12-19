// D025。界面输入是左上角起算的百分比。先换算成图上等距坐标，再截到目的地、圆滑转角、累计真实路程。
import type { ParamValues } from '@allay/template-sdk';
import { bool, num, str } from '../../_lib/src/gui-kit';

export interface Point { x: number; y: number }
export interface Size { width: number; height: number }
export interface Station extends Point { name: string }
export interface Stop extends Station {
  distance: number;
  destination: boolean;
  friend: boolean;
}

export const LIMITS = { route: 32, stations: 8, name: 36, samples: 12, snap: 0.055 };
const EPS = 1e-6;
const distance = (a: Point, b: Point) => Math.hypot(b.x - a.x, b.y - a.y);
const clamp = (x: number, hi: number) => Math.max(0, Math.min(hi, x));

export function parseLocations(text: string, max: number): Station[] {
  const rows: Station[] = [];
  for (const line of text.split(/[\n;；]/)) {
    const [left = '', top = '', ...parts] = line.split(/[,，]/);
    if (!left.trim() || !top.trim()) continue;
    const x = Number(left);
    const y = Number(top);
    if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
    const name = Array.from(parts.join(',').trim()).slice(0, LIMITS.name).join('');
    rows.push({ x: clamp(x, 100), y: clamp(y, 100), name });
    if (rows.length >= max) break;
  }
  return rows;
}

export function worldSize(aspect: number): Size {
  const ratio = Number.isFinite(aspect) && aspect > 0 ? aspect : 16 / 9;
  return { width: 1920 * Math.min(1, ratio), height: 1920 * Math.min(1, 1 / ratio) };
}

export function toMap(p: Point, size: Size): Point {
  return { x: p.x * size.width / 100, y: p.y * size.height / 100 };
}

function append(path: Point[], p: Point) {
  if (!path.length || distance(p, path[path.length - 1]!) > EPS) path.push({ x: p.x, y: p.y });
}

/** 找到站点在折线上的最近投影。路段交叉时按首次经过点亮，选终点时优先最后一次经过。 */
export function nearest(path: readonly Point[], p: Point, last = false) {
  const first = path[0] ?? p;
  let result = { point: first, segment: 0, distance: 0, gap: distance(first, p) };
  let walked = 0;
  for (let i = 1; i < path.length; i++) {
    const a = path[i - 1]!;
    const b = path[i]!;
    const length = distance(a, b);
    if (length <= EPS) continue;
    const dx = (b.x - a.x) / length;
    const dy = (b.y - a.y) / length;
    const along = clamp((p.x - a.x) * dx + (p.y - a.y) * dy, length);
    const point = { x: a.x + dx * along, y: a.y + dy * along };
    const gap = distance(point, p);
    if (gap < result.gap || (last && Math.abs(gap - result.gap) < EPS)) {
      result = { point, segment: i - 1, distance: walked + along, gap };
    }
    walked += length;
  }
  return result;
}

// 每个轴单独限斜率。折返处切线为零，避免平滑后越过图像边界。
function tangent(a: number, b: number) {
  return a * b > 0 ? 2 * a * b / (a + b) : 0;
}

function arc(points: readonly Point[]) {
  const nodes: Point[] = [];
  if (points[0]) append(nodes, points[0]);
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1]!;
    const b = points[i]!;
    const before = points[i - 2] ?? a;
    const after = points[i + 1] ?? b;
    for (let j = 1; j <= LIMITS.samples; j++) {
      const t = j / LIMITS.samples;
      const blend = t * t * (3 - 2 * t);
      const axis = (key: 'x' | 'y') => {
        const d = b[key] - a[key];
        const start = tangent(a[key] - before[key], d);
        const end = tangent(d, after[key] - b[key]);
        return a[key] + d * blend + t * (1 - t) * ((1 - t) * start - t * end);
      };
      append(nodes, { x: axis('x'), y: axis('y') });
    }
  }
  let length = 0;
  const distances = nodes.map((p, i) => {
    if (i > 0) length += distance(p, nodes[i - 1]!);
    return length;
  });
  return { nodes, distances, length };
}

export function journey(params: Readonly<ParamValues>, size: Size) {
  const stations = parseLocations(str(params.stations, ''), LIMITS.stations)
    .map(station => ({ ...toMap(station, size), name: station.name }));
  const route = parseLocations(str(params.route, ''), LIMITS.route);
  const path: Point[] = [];
  for (const p of route) append(path, toMap(p, size));
  if (!path.length) for (const station of stations) append(path, station);
  const friend = bool(params.friend, false);
  const target = Math.round(clamp(num(params.target, 5) - 1, Math.max(0, stations.length - 1)));
  const friendLocation = toMap({ x: clamp(num(params.friendX, 78), 100), y: clamp(num(params.friendY, 25), 100) }, size);
  const fallback = path[path.length - 1] ?? { x: size.width / 2, y: size.height / 2 };
  const end: Station = friend
    ? { ...friendLocation, name: str(params.friendName, '').replace(/[\r\n]+/g, ' ').trim() }
    : stations[target] ?? { ...fallback, name: '' };

  // 终点在支路时补最后一段，确保标记、镜头和路程使用同一个精确落点。
  const hit = nearest(path, end, true);
  const prefix = path.slice(0, hit.segment + 1);
  append(prefix, hit.point);
  append(prefix, end);
  const track = arc(prefix);
  const stops: Stop[] = [];
  const threshold = Math.min(size.width, size.height) * LIMITS.snap;
  for (const [i, station] of stations.entries()) {
    if (!friend && i === target) continue;
    const crossing = nearest(track.nodes, station);
    // 远离这次路线的站仍留在地图上，距离设为无穷，整程不点亮。
    const at = crossing.gap <= threshold ? crossing.distance : Infinity;
    stops.push({ ...station, distance: at, destination: false, friend: false });
  }
  stops.sort((a, b) => a.distance === b.distance ? 0 : a.distance - b.distance);
  const destination: Stop = { ...end, distance: track.length, destination: true, friend };
  stops.push(destination);
  return { ...track, stops, destination, size };
}

export type Journey = ReturnType<typeof journey>;

export function locationAt(trip: Journey, progress: number): Point {
  const d = clamp(progress, 1) * trip.length;
  if (d <= 0) return trip.nodes[0]!;
  if (d >= trip.length) return { x: trip.destination.x, y: trip.destination.y };
  const i = trip.distances.findIndex(length => length >= d);
  const a = trip.nodes[i - 1]!;
  const b = trip.nodes[i]!;
  const start = trip.distances[i - 1]!;
  const u = (d - start) / (trip.distances[i]! - start);
  return { x: a.x + u * (b.x - a.x), y: a.y + u * (b.y - a.y) };
}
