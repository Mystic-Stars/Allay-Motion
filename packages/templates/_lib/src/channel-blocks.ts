// 频道包装的方块件（第 8 批加入，docs/templates/batch-8.md）：片尾画面的框、片头标志的方块墙、摄像头边框。
// 几种方块各一组实例（一次绘制一种）；方块目录里没有、或者没有原版素材时，画同样大小的纯色立方体（面明暗烘进顶点色），不记警告。
// 另有沿矩形一圈的格子和几种搭建顺序（纯函数）。
import type { SetupContext } from '@allay/template-sdk';
import { FACE_SHADE, srgbToLinear } from './block-kit';

type Three = SetupContext['THREE'];
type Matrix4 = InstanceType<Three['Matrix4']>;
type Object3D = InstanceType<Three['Object3D']>;

/** 没有贴图时的颜色：带染料名的取染料色，几种常见的按名字，其余是几种石头和木头的灰褐色 */
const DYE: Readonly<Record<string, string>> = {
  white: '#E9ECEC', orange: '#F07613', magenta: '#BD44B3', light_blue: '#3AAFD9', yellow: '#F8C527', lime: '#70B919', pink: '#ED8DAC', gray: '#3E4447',
  light_gray: '#8E8E86', cyan: '#158991', purple: '#792AAC', blue: '#35399D', brown: '#724728', green: '#546D1B', red: '#A12722', black: '#141519',
};
const NAMED: Readonly<Record<string, string>> = {
  gold: '#F5DA2A', diamond: '#62DBD5', emerald: '#2ACB57', iron: '#DCDCDC', tnt: '#DB2F1D', grass: '#5E9C3A', obsidian: '#1B1529', quartz: '#ECE6DF',
  glowstone: '#F9D38B', stone: '#7F7F7F', oak: '#A2834F', spruce: '#735531', birch: '#C5B57B', dark_oak: '#4B321A', cherry: '#E3B3AD', bamboo: '#C9B65A',
  deepslate: '#4D4D50', blackstone: '#2A2328', sandstone: '#D8CB9B', brick: '#966253', moss: '#596E2D', copper: '#C06C50', amethyst: '#8562C1',
};
const STONES = ['#7F7F7F', '#8B8B8B', '#6E6E6E', '#A2834F', '#9C7F4E'];

export function fallbackBlockColor(id: string): string {
  const name = id.replace(/^.*:/, '');
  const dye = Object.keys(DYE)
    .sort((a, b) => b.length - a.length)
    .find((d) => name.startsWith(`${d}_`));
  if (dye) return DYE[dye]!;
  const named = Object.keys(NAMED)
    .sort((a, b) => b.length - a.length)
    .find((k) => name.includes(k));
  if (named) return NAMED[named]!;
  let h = 0;
  for (const ch of name) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return STONES[h % STONES.length]!;
}

export interface BlockKinds {
  /** 第 kind 种方块的第 i 个实例的变换（边长 1 的方块，中心在原点）；藏起来就给缩放为 0 的矩阵 */
  setMatrix(kind: number, i: number, m: Matrix4): void;
  /** 一帧里改完之后调用一次 */
  commit(): void;
  /** 有几种用的是纯色立方体（没有贴图） */
  fallbacks: number;
  dispose(): void;
}

/**
 * ids[k] 这种方块建 counts[k] 个实例，都加到 parent 里。counts[k] 为 0 的不建。
 * 方块用可选句柄（ctx.resources.block(id, { optional: true })），缺了画纯色立方体。
 */
export async function blockKinds(ctx: SetupContext, ids: readonly string[], counts: readonly number[], parent: Object3D, shading = true): Promise<BlockKinds> {
  const { THREE } = ctx;
  type Group = { setMatrix(i: number, m: Matrix4): void; commit(): void; dispose(): void };
  const groups: (Group | null)[] = [];
  let ownGeometry: InstanceType<Three['BoxGeometry']> | null = null;
  let fallbacks = 0;
  for (let k = 0; k < ids.length; k++) {
    const count = Math.max(0, Math.round(counts[k] ?? 0));
    if (count === 0) {
      groups.push(null);
      continue;
    }
    const handle = await ctx.resources.block(ids[k]!, { shading, optional: true });
    if (handle) {
      const inst = handle.instanced(count);
      parent.add(inst.object);
      groups.push({ setMatrix: (i, m) => inst.setMatrix(i, m), commit: () => inst.commit(), dispose: () => undefined });
      continue;
    }
    fallbacks++;
    if (!ownGeometry) {
      ownGeometry = new THREE.BoxGeometry(1, 1, 1);
      // 面明暗（顺序 +x、−x、+y、−y、+z、−z，同 BoxGeometry），烘进顶点色
      const shades = [FACE_SHADE.east, FACE_SHADE.west, FACE_SHADE.up, FACE_SHADE.down, FACE_SHADE.south, FACE_SHADE.north];
      const col = new Float32Array(24 * 3);
      shades.forEach((v, f) => {
        const l = shading ? srgbToLinear(v) : 1;
        for (let q = 0; q < 4; q++) col.set([l, l, l], (f * 4 + q) * 3);
      });
      ownGeometry.setAttribute('color', new THREE.BufferAttribute(col, 3));
    }
    const material = new THREE.MeshBasicMaterial({ vertexColors: true });
    const mesh = new THREE.InstancedMesh(ownGeometry, material, count);
    mesh.frustumCulled = false;
    const color = new THREE.Color(fallbackBlockColor(ids[k]!));
    for (let i = 0; i < count; i++) mesh.setColorAt(i, color);
    parent.add(mesh);
    groups.push({
      setMatrix: (i, m) => mesh.setMatrixAt(i, m),
      commit: () => {
        mesh.instanceMatrix.needsUpdate = true;
      },
      dispose: () => material.dispose(),
    });
  }
  const geometry = ownGeometry;
  return {
    setMatrix(kind, i, m) {
      groups[kind]?.setMatrix(i, m);
    },
    commit() {
      for (const g of groups) g?.commit();
    },
    fallbacks,
    dispose() {
      for (const g of groups) g?.dispose();
      geometry?.dispose();
    },
  };
}

/**
 * cols × rows 的格子最外一圈（cols、rows ≥ 1），从左上角起顺时针：上边从左到右、右边从上到下、下边从右到左、左边从下到上。
 * 每格是 [列, 行]，行从上往下数。只有一行或一列时不重复。
 */
export function ringCells(cols: number, rows: number): [number, number][] {
  const c = Math.max(1, Math.round(cols));
  const r = Math.max(1, Math.round(rows));
  if (r === 1) return Array.from({ length: c }, (_, i) => [i, 0]);
  if (c === 1) return Array.from({ length: r }, (_, i) => [0, i]);
  const out: [number, number][] = [];
  for (let i = 0; i < c; i++) out.push([i, 0]);
  for (let j = 1; j < r; j++) out.push([c - 1, j]);
  for (let i = c - 2; i >= 0; i--) out.push([i, r - 1]);
  for (let j = r - 2; j >= 1; j--) out.push([0, j]);
  return out;
}

/** 搭一圈框的顺序 */
export type RingOrder = 'clockwise' | 'bottomUp' | 'corners' | 'random';
export const RING_ORDERS: readonly RingOrder[] = ['clockwise', 'bottomUp', 'corners', 'random'];
export const toRingOrder = (v: unknown, fallback: RingOrder): RingOrder => RING_ORDERS.find((o) => o === v) ?? fallback;

/**
 * 一圈格子各自开始落位的先后（0–1，最早的是 0、最晚的是 1；只有一格时是 0）。
 * clockwise：沿圈顺时针一块接一块；bottomUp：从下边的中点起，左右两边同时往上搭，在上边的中点合拢；
 * corners：四个角先落，往各边中点长；random：打乱（random 给 [0, 1) 的数）。
 */
export function ringOrder(order: RingOrder, cells: readonly (readonly [number, number])[], cols: number, rows: number, random: () => number): number[] {
  const n = cells.length;
  if (n <= 1) return cells.map(() => 0);
  let key: number[];
  if (order === 'clockwise') key = cells.map((_, i) => i);
  else if (order === 'random') {
    const r = cells.map(() => random());
    const rank = r.map((_, i) => i).sort((a, b) => r[a]! - r[b]! || a - b);
    key = new Array<number>(n);
    rank.forEach((cellIndex, k) => (key[cellIndex] = k));
  } else if (order === 'bottomUp') {
    // 沿圈离下边中点的路程（两边对称）
    const cx = (cols - 1) / 2;
    const bottom = rows - 1;
    key = cells.map(([c, r]) => (r === bottom ? Math.abs(c - cx) : cx + (bottom - r) + (r === 0 ? cx - Math.abs(c - cx) : 0)));
  } else {
    // 离最近一个角的路程（沿边）
    key = cells.map(([c, r]) => {
      const onTopBottom = r === 0 || r === rows - 1;
      const onSides = c === 0 || c === cols - 1;
      const dc = Math.min(c, cols - 1 - c);
      const dr = Math.min(r, rows - 1 - r);
      if (onTopBottom && onSides) return 0;
      return onTopBottom ? dc : dr;
    });
  }
  const lo = Math.min(...key);
  const hi = Math.max(...key);
  return key.map((k) => (hi > lo ? (k - lo) / (hi - lo) : 0));
}

/**
 * n 块按先后 u（0–1）落位的时刻：第一块在 start 开始，最后一块在 end 落定；每块落位用 length 秒。
 * length = (end − start) × share（share 默认 0.35），其余的时间按 u 错开。
 */
export function staggerTimes(u: readonly number[], start: number, end: number, share = 0.35): { starts: number[]; length: number } {
  const span = Math.max(1e-6, end - start);
  const length = span * Math.min(1, Math.max(0.05, share));
  return { starts: u.map((v) => start + (span - length) * Math.min(1, Math.max(0, v))), length };
}

/** 落位的缩放：从 0 回弹到 1（过冲约 10%），两端精确 */
export function popIn(p: number): number {
  if (p <= 0) return 0;
  if (p >= 1) return 1;
  const c = 1.70158;
  const q = p - 1;
  return 1 + (c + 1) * q * q * q + c * q * q;
}
