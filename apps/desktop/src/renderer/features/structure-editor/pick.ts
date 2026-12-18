// 结构编辑器的拾取和改格子（docs/structures.md 13.3）：纯函数，单元测试直接测。
// 拾取在界面线程里做（和视口 Worker 用同一套相机数，orbit.ts 的 cameraSpec / rayAt），不用等 Worker 回话。
import { AIR, type StructureData } from '@allay/assets';
import type { Ray } from './orbit';

export type Vec3 = [number, number, number];

export interface Pick {
  /** 射线碰到的方块（格坐标）；碰到的是地面时为 null */
  hit: Vec3 | null;
  /** 碰到的那个面的朝外法线（地面是 [0, 1, 0]） */
  normal: Vec3;
  /** 放方块的位置：hit + normal（地面时就是地面那一格）；出了结构范围为 null */
  place: Vec3 | null;
  /** 射线碰到的点（世界坐标）：放方块时按它在被点的格子里的高度定上下半（台阶、楼梯） */
  point: Vec3;
}

const inside = (size: readonly number[], c: readonly number[]) => c[0]! >= 0 && c[1]! >= 0 && c[2]! >= 0 && c[0]! < size[0]! && c[1]! < size[1]! && c[2]! < size[2]!;

export function cellIndex(size: readonly number[], c: readonly number[]): number {
  return (c[1]! * size[2]! + c[2]!) * size[0]! + c[0]!;
}

/** 射线和盒子 [0, size) 的进出参数（slab 法）；不相交为 null */
function boxEntry(ray: Ray, size: readonly number[]): { t0: number; t1: number } | null {
  let t0 = 0;
  let t1 = Infinity;
  for (let a = 0; a < 3; a++) {
    const o = ray.origin[a]!;
    const d = ray.dir[a]!;
    if (Math.abs(d) < 1e-12) {
      if (o < 0 || o > size[a]!) return null;
      continue;
    }
    let near = (0 - o) / d;
    let far = (size[a]! - o) / d;
    if (near > far) [near, far] = [far, near];
    t0 = Math.max(t0, near);
    t1 = Math.min(t1, far);
    if (t0 > t1) return null;
  }
  return { t0, t1 };
}

/**
 * 沿射线逐格走（Amanatides–Woo），返回第一个 solid(index) 为真的格子和进入它的那个面。
 * 一个方块都没碰到时，看射线和地面 y = 0 在结构范围内的交点
 */
export function pickCell(size: readonly [number, number, number], ray: Ray, solid: (index: number) => boolean): Pick | null {
  const entry = boxEntry(ray, size);
  if (entry) {
    const t = entry.t0 + 1e-6;
    const p = [0, 1, 2].map((a) => ray.origin[a]! + ray.dir[a]! * t);
    const cell: Vec3 = [0, 1, 2].map((a) => Math.min(size[a]! - 1, Math.max(0, Math.floor(p[a]!)))) as Vec3;
    const step = ray.dir.map((d) => (d > 0 ? 1 : d < 0 ? -1 : 0));
    const tMax = [0, 1, 2].map((a) => {
      const d = ray.dir[a]!;
      if (d === 0) return Infinity;
      const boundary = cell[a]! + (d > 0 ? 1 : 0);
      return (boundary - ray.origin[a]!) / d;
    });
    const tDelta = ray.dir.map((d) => (d === 0 ? Infinity : Math.abs(1 / d)));
    // 进入当前格子时的射线参数
    let tEnter = entry.t0;
    // 进入盒子时穿过的那个面：t0 最大的那一轴
    let normal: Vec3 = [0, 0, 0];
    {
      let best = -Infinity;
      for (let a = 0; a < 3; a++) {
        const d = ray.dir[a]!;
        if (d === 0) continue;
        const near = ((d > 0 ? 0 : size[a]!) - ray.origin[a]!) / d;
        if (near > best) {
          best = near;
          normal = [0, 0, 0];
          normal[a] = d > 0 ? -1 : 1;
        }
      }
    }
    for (let guard = 0; guard < size[0] + size[1] + size[2] + 3; guard++) {
      if (!inside(size, cell)) break;
      if (solid(cellIndex(size, cell))) {
        const place: Vec3 = [cell[0] + normal[0], cell[1] + normal[1], cell[2] + normal[2]];
        const point: Vec3 = [ray.origin[0] + ray.dir[0] * tEnter, ray.origin[1] + ray.dir[1] * tEnter, ray.origin[2] + ray.dir[2] * tEnter];
        return { hit: [...cell], normal, place: inside(size, place) ? place : null, point };
      }
      // 走到下一格：tMax 最小的那一轴
      const a = tMax[0]! < tMax[1]! ? (tMax[0]! < tMax[2]! ? 0 : 2) : tMax[1]! < tMax[2]! ? 1 : 2;
      cell[a] += step[a]!;
      tEnter = tMax[a]!;
      tMax[a] = tMax[a]! + tDelta[a]!;
      normal = [0, 0, 0];
      normal[a] = -step[a]!;
    }
  }
  // 地面
  if (ray.dir[1] >= 0) return null;
  const t = -ray.origin[1] / ray.dir[1];
  if (t < 0) return null;
  const gx = Math.floor(ray.origin[0] + ray.dir[0] * t);
  const gz = Math.floor(ray.origin[2] + ray.dir[2] * t);
  const place: Vec3 = [gx, 0, gz];
  if (!inside(size, place)) return null;
  return { hit: null, normal: [0, 1, 0], place, point: [ray.origin[0] + ray.dir[0] * t, 0, ray.origin[2] + ray.dir[2] * t] };
}

/** 调色板的查找表（方块状态 → 下标）；第一次用时建 */
const paletteIndex = new WeakMap<StructureData, Map<string, number>>();

function indexOf(data: StructureData): Map<string, number> {
  let m = paletteIndex.get(data);
  if (!m) {
    m = new Map(data.palette.map((s, i) => [s, i]));
    paletteIndex.set(data, m);
  }
  return m;
}

export interface CellChange {
  index: number;
  /** 改之前和改之后的调色板下标 */
  from: number;
  to: number;
  /** 这次是不是给调色板加了一个新的方块状态 */
  added: boolean;
}

/**
 * 改一格（原地改 data.blocks、必要时往调色板末尾加一项、更新 stats.solid）。state 为 null 或空气时是删除。
 * 没有变化时返回 null
 */
export function setCell(data: StructureData, index: number, state: string | null): CellChange | null {
  if (!Number.isInteger(index) || index < 0 || index >= data.blocks.length) return null;
  const key = state === null ? AIR : state;
  const map = indexOf(data);
  let to = map.get(key);
  let added = false;
  if (to === undefined) {
    if (data.palette.length >= 0xffff) return null;
    to = data.palette.length;
    data.palette.push(key);
    map.set(key, to);
    data.stats.distinctStates = data.palette.length - 1;
    added = true;
  }
  const from = data.blocks[index]!;
  if (from === to) return null;
  data.blocks[index] = to;
  if (from === 0 && to !== 0) data.stats.solid++;
  else if (from !== 0 && to === 0) data.stats.solid--;
  return { index, from, to, added };
}

/** 一格所在的 16³ 分块，以及改了它要重建哪些分块（贴着分块边时连邻居一起：面剔除跨分块） */
export const CHUNK = 16;

export function chunksAffected(size: readonly number[], c: readonly number[]): string[] {
  const out = new Set<string>();
  for (const [dx, dy, dz] of [[0, 0, 0], [1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]] as const) {
    const n = [c[0]! + dx, c[1]! + dy, c[2]! + dz];
    if (!inside(size, n)) continue;
    out.add(`${Math.floor(n[0]! / CHUNK)},${Math.floor(n[1]! / CHUNK)},${Math.floor(n[2]! / CHUNK)}`);
  }
  return [...out].sort();
}
