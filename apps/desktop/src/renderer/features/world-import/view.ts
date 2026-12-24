// 俯视图的换算和范围输入（纯函数，单元测试直接测）
import type { WorldBox } from '@allay/assets';
import { TILE_BLOCKS } from '../../../shared/worlds';

export interface MapView {
  /** 画面正中的方块坐标 */
  x: number;
  z: number;
  /** 一个方块几个像素 */
  scale: number;
}

export const MIN_SCALE = 1 / 32;
export const MAX_SCALE = 16;
/** 比这个小时只画哪里有地形，不读方块：一屏会有几千块 */
export const DETAIL_SCALE = 0.25;

export function toBlock(view: MapView, width: number, height: number, px: number, py: number): [number, number] {
  return [view.x + (px - width / 2) / view.scale, view.z + (py - height / 2) / view.scale];
}

/** 以光标下的那一点为准缩放 */
export function zoomAt(view: MapView, width: number, height: number, px: number, py: number, factor: number): MapView {
  const scale = Math.min(MAX_SCALE, Math.max(MIN_SCALE, view.scale * factor));
  const [x, z] = toBlock(view, width, height, px, py);
  return { scale, x: x - (px - width / 2) / scale, z: z - (py - height / 2) / scale };
}

/** 看得见、又有区域文件的那些块，离画面中间近的在前 */
export function visibleTiles(view: MapView, width: number, height: number, regions: ReadonlySet<string>): [number, number][] {
  if (view.scale < DETAIL_SCALE) return [];
  const [x0, z0] = toBlock(view, width, height, 0, 0).map((v) => Math.floor(v / TILE_BLOCKS)) as [number, number];
  const [x1, z1] = toBlock(view, width, height, width, height).map((v) => Math.ceil(v / TILE_BLOCKS) - 1) as [number, number];
  const out: [number, number][] = [];
  for (let z = z0; z <= z1; z++) for (let x = x0; x <= x1; x++) if (regions.has(`${Math.floor((x * TILE_BLOCKS) / 512)},${Math.floor((z * TILE_BLOCKS) / 512)}`)) out.push([x, z]);
  const far = ([x, z]: [number, number]) => ((x + 0.5) * TILE_BLOCKS - view.x) ** 2 + ((z + 0.5) * TILE_BLOCKS - view.z) ** 2;
  return out.sort((a, b) => far(a) - far(b));
}

export const FIELDS = ['x1', 'x2', 'y1', 'y2', 'z1', 'z2'] as const;
export type Field = (typeof FIELDS)[number];
export type Fields = Record<Field, string>;

/** 整数坐标；不合法为 null */
export function parseCoordinate(text: string): number | null {
  return /^\s*[-−]?\d{1,8}\s*$/.test(text) ? Number(text.trim().replace('−', '-')) : null;
}

/** 六个输入框 → 范围；两个角谁大谁小都行。没填全或超出世界为 null */
export function boxOf(fields: Fields): WorldBox | null {
  const [x1, x2, y1, y2, z1, z2] = FIELDS.map((f) => parseCoordinate(fields[f])) as (number | null)[];
  if (x1 == null || x2 == null || y1 == null || y2 == null || z1 == null || z2 == null) return null;
  if ([x1, x2, z1, z2].some((v) => Math.abs(v) > 30_000_000) || [y1, y2].some((v) => v < -2048 || v > 2047)) return null;
  return { min: [Math.min(x1, x2), Math.min(y1, y2), Math.min(z1, z2)], max: [Math.max(x1, x2), Math.max(y1, y2), Math.max(z1, z2)] };
}

/** 同一种方块的不同朝向合成一行，多的在前 */
export function countByName(states: readonly { state: string; count: number }[]): { name: string; count: number }[] {
  const by = new Map<string, number>();
  for (const { state, count } of states) {
    const name = state.split('[', 1)[0]!;
    by.set(name, (by.get(name) ?? 0) + count);
  }
  return [...by].map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count || (a.name < b.name ? -1 : 1));
}

/** 一打开看哪里：出生点附近有地形就看出生点，否则看区域最中间的那一格 */
export function startAt(spawn: readonly [number, number] | null, regions: readonly (readonly [number, number])[]): [number, number] {
  if (spawn && regions.some(([x, z]) => x === Math.floor(spawn[0] / 512) && z === Math.floor(spawn[1] / 512))) return [spawn[0], spawn[1]];
  if (regions.length === 0) return [0, 0];
  const mid = [0, 1].map((k) => regions.reduce((s, r) => s + r[k]!, 0) / regions.length) as [number, number];
  const [x, z] = regions.reduce((best, r) => ((r[0] - mid[0]) ** 2 + (r[1] - mid[1]) ** 2 < (best[0] - mid[0]) ** 2 + (best[1] - mid[1]) ** 2 ? r : best));
  return [x * 512 + 256, z * 512 + 256];
}
