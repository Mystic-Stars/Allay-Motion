// 结构编辑器第 4 步（docs/structures.md 13.3）：框选、填充、复制粘贴、旋转、镜像。纯函数，单元测试直接测。
// 旋转和镜像时方块状态跟着变（照游戏结构方块旋转、镜像的做法，凭记忆整理）：朝向、轴向、16 向的 rotation、
// 东南西北的连接属性（栅栏、墙、玻璃板、红石线……）、铁轨的 shape、楼梯镜像时的左右转角、门镜像时的门轴。
import { canonicalBlockState, parseBlockState, type BlockEntityData, type StructureData } from '@allay/assets';

export type Vec3 = [number, number, number];
type Dir = 'north' | 'east' | 'south' | 'west';
const DIRS: readonly Dir[] = ['north', 'east', 'south', 'west'];
const isDir = (v: string): v is Dir => (DIRS as readonly string[]).includes(v);

/** 从上往下看顺时针转 turns 个 90°：北 → 东 → 南 → 西 */
function rotDir(d: Dir, turns: number): Dir {
  return DIRS[(DIRS.indexOf(d) + turns) % 4]!;
}
function mirDir(d: Dir, axis: 'x' | 'z'): Dir {
  if (axis === 'x') return d === 'east' ? 'west' : d === 'west' ? 'east' : d;
  return d === 'north' ? 'south' : d === 'south' ? 'north' : d;
}

/** 铁轨、拼图方块这类用两个方向拼起来的值（north_south、south_east、ascending_east、north_up）：逐个换，再按游戏的写法排 */
function mapCompound(value: string, f: (d: Dir) => Dir): string {
  const parts = value.split('_');
  if (parts[0] === 'ascending' && parts.length === 2 && isDir(parts[1]!)) return `ascending_${f(parts[1])}`;
  if (parts.length === 2 && isDir(parts[0]!) && isDir(parts[1]!)) {
    const a = f(parts[0]);
    const b = f(parts[1]);
    const ns = (d: Dir) => d === 'north' || d === 'south';
    // 游戏的写法：南北的在前（north_east、south_west），都是南北时 north_south，都是东西时 east_west
    if (ns(a) && ns(b)) return 'north_south';
    if (!ns(a) && !ns(b)) return 'east_west';
    return ns(a) ? `${a}_${b}` : `${b}_${a}`;
  }
  if (parts.length === 2 && isDir(parts[0]!) && (parts[1] === 'up' || parts[1] === 'down')) return `${f(parts[0])}_${parts[1]}`;
  if (parts.length === 2 && (parts[0] === 'up' || parts[0] === 'down') && isDir(parts[1]!)) return `${parts[0]}_${f(parts[1])}`;
  return value;
}

function transformState(state: string, f: (d: Dir) => Dir, opts: { turns: number; mirror: 'x' | 'z' | null }): string {
  const s = parseBlockState(state);
  if (!s) return state;
  const p: Record<string, string> = { ...s.props };
  const out: Record<string, string> = { ...p };
  for (const [k, v] of Object.entries(p)) {
    if (k === 'facing' && isDir(v)) out.facing = f(v);
    else if (k === 'axis' && opts.turns % 2 === 1 && (v === 'x' || v === 'z')) out.axis = v === 'x' ? 'z' : 'x';
    else if (k === 'rotation' && /^\d+$/.test(v)) {
      const r = Number(v) & 15;
      let n = (r + 4 * opts.turns) & 15;
      if (opts.mirror === 'x') n = (16 - n) & 15;
      if (opts.mirror === 'z') n = (8 - n + 16) & 15;
      out.rotation = String(n);
    } else if ((k === 'shape' || k === 'orientation') && v.includes('_') && !/^(inner|outer)_/.test(v)) out[k] = mapCompound(v, f);
    else if (k === 'shape' && opts.mirror && /^(inner|outer)_(left|right)$/.test(v)) out.shape = v.replace(/left|right/, (m) => (m === 'left' ? 'right' : 'left'));
    else if (k === 'hinge' && opts.mirror && (v === 'left' || v === 'right')) out.hinge = v === 'left' ? 'right' : 'left';
  }
  // 东南西北的连接属性整体挪位
  const sides = DIRS.filter((d) => d in p);
  if (sides.length > 0) {
    for (const d of sides) delete out[d];
    for (const d of sides) out[f(d)] = p[d]!;
  }
  return canonicalBlockState({ name: s.name, props: out });
}

/** 方块状态顺时针（从上往下看）转 turns 个 90° */
export function rotateState(state: string, turns: number): string {
  const t = ((Math.round(turns) % 4) + 4) % 4;
  if (t === 0) return state;
  return transformState(state, (d) => rotDir(d, t), { turns: t, mirror: null });
}

/** 方块状态镜像：'x' 东西对调，'z' 南北对调 */
export function mirrorState(state: string, axis: 'x' | 'z'): string {
  return transformState(state, (d) => mirDir(d, axis), { turns: 0, mirror: axis });
}

// ---- 框选 ----

/** 框选的范围（两头都含） */
export interface Box {
  min: Vec3;
  max: Vec3;
}

export function boxFrom(a: readonly number[], b: readonly number[]): Box {
  return { min: [Math.min(a[0]!, b[0]!), Math.min(a[1]!, b[1]!), Math.min(a[2]!, b[2]!)], max: [Math.max(a[0]!, b[0]!), Math.max(a[1]!, b[1]!), Math.max(a[2]!, b[2]!)] };
}

/** 夹到结构的范围里；完全在外面时为 null */
export function clampBox(box: Box, size: readonly number[]): Box | null {
  const min = box.min.map((v) => Math.max(0, v)) as Vec3;
  const max = box.max.map((v, i) => Math.min(size[i]! - 1, v)) as Vec3;
  return min.every((v, i) => v <= max[i]!) ? { min, max } : null;
}

export function boxSize(box: Box): Vec3 {
  return [box.max[0] - box.min[0] + 1, box.max[1] - box.min[1] + 1, box.max[2] - box.min[2] + 1];
}

export function boxVolume(box: Box): number {
  const s = boxSize(box);
  return s[0] * s[1] * s[2];
}

/** 一次操作最多改多少格 */
export const MAX_SELECTION_CELLS = 1_000_000;

/** 框里每一格的下标（y、z、x 递增） */
export function boxIndices(size: readonly number[], box: Box): number[] {
  const out: number[] = [];
  const [X, , Z] = size as [number, number, number];
  for (let y = box.min[1]; y <= box.max[1]; y++) for (let z = box.min[2]; z <= box.max[2]; z++) for (let x = box.min[0]; x <= box.max[0]; x++) out.push((y * Z + z) * X + x);
  return out;
}

// ---- 剪贴板 ----

/**
 * 复制下来的一块：尺寸和每格的方块状态（空气为 null），下标 (y·Z + z)·X + x。
 * entities 是每格的方块实体数据（旗帜图案、告示牌文字等，没有为 null），整块都没有时不写
 */
export interface Clip {
  size: Vec3;
  states: (string | null)[];
  entities?: (BlockEntityData | null)[];
}

export function copyBox(data: Pick<StructureData, 'size' | 'palette' | 'blocks' | 'blockEntities'>, box: Box): Clip {
  const size = boxSize(box);
  const [X, , Z] = data.size;
  const states: (string | null)[] = [];
  const entities: (BlockEntityData | null)[] = [];
  const byIndex = new Map((data.blockEntities ?? []).map((e) => [e.index, e.data] as const));
  for (let y = box.min[1]; y <= box.max[1]; y++)
    for (let z = box.min[2]; z <= box.max[2]; z++)
      for (let x = box.min[0]; x <= box.max[0]; x++) {
        const i = (y * Z + z) * X + x;
        const p = data.blocks[i]!;
        states.push(p === 0 ? null : (data.palette[p] ?? null));
        entities.push(p === 0 ? null : (byIndex.get(i) ?? null));
      }
  return entities.some((e) => e !== null) ? { size, states, entities } : { size, states };
}

/** 剪贴板顺时针（从上往下看）转 turns 个 90°：位置和每格的状态一起转；X、Z 尺寸对调 */
export function rotateClip(clip: Clip, turns: number): Clip {
  let c = clip;
  const t = ((Math.round(turns) % 4) + 4) % 4;
  for (let i = 0; i < t; i++) {
    const [X, Y, Z] = c.size;
    const size: Vec3 = [Z, Y, X];
    const states = new Array<string | null>(X * Y * Z).fill(null);
    // 方块实体数据跟着格子走，内容不变（旗帜、告示牌的朝向在方块状态里）
    const entities = c.entities ? new Array<BlockEntityData | null>(X * Y * Z).fill(null) : undefined;
    for (let y = 0; y < Y; y++)
      for (let z = 0; z < Z; z++)
        for (let x = 0; x < X; x++) {
          const s = c.states[(y * Z + z) * X + x]!;
          // 顺时针：(x, z) → (Z−1−z, x)，西北角到东北角
          const nx = Z - 1 - z;
          const nz = x;
          states[(y * size[2] + nz) * size[0] + nx] = s === null ? null : rotateState(s, 1);
          if (entities) entities[(y * size[2] + nz) * size[0] + nx] = c.entities![(y * Z + z) * X + x] ?? null;
        }
    c = entities ? { size, states, entities } : { size, states };
  }
  return c;
}

/** 剪贴板镜像：'x' 东西翻、'z' 南北翻 */
export function mirrorClip(clip: Clip, axis: 'x' | 'z'): Clip {
  const [X, Y, Z] = clip.size;
  const states = new Array<string | null>(X * Y * Z).fill(null);
  const entities = clip.entities ? new Array<BlockEntityData | null>(X * Y * Z).fill(null) : undefined;
  for (let y = 0; y < Y; y++)
    for (let z = 0; z < Z; z++)
      for (let x = 0; x < X; x++) {
        const s = clip.states[(y * Z + z) * X + x]!;
        const nx = axis === 'x' ? X - 1 - x : x;
        const nz = axis === 'z' ? Z - 1 - z : z;
        states[(y * Z + nz) * X + nx] = s === null ? null : mirrorState(s, axis);
        if (entities) entities[(y * Z + nz) * X + nx] = clip.entities![(y * Z + z) * X + x] ?? null;
      }
  return entities ? { size: [X, Y, Z], states, entities } : { size: [X, Y, Z], states };
}

/** 粘贴：剪贴板的最小角放在 at；出了结构范围的格子丢掉；withAir 为 false 时空气不覆盖原来的方块。有方块实体数据的格子带上 data */
export function pasteCells(size: readonly number[], clip: Clip, at: readonly number[], withAir = true): { index: number; state: string | null; data?: BlockEntityData }[] {
  const out: { index: number; state: string | null; data?: BlockEntityData }[] = [];
  const [X, Y, Z] = clip.size;
  const [SX, SY, SZ] = size as [number, number, number];
  for (let y = 0; y < Y; y++)
    for (let z = 0; z < Z; z++)
      for (let x = 0; x < X; x++) {
        const s = clip.states[(y * Z + z) * X + x]!;
        if (s === null && !withAir) continue;
        const wx = at[0]! + x;
        const wy = at[1]! + y;
        const wz = at[2]! + z;
        if (wx < 0 || wy < 0 || wz < 0 || wx >= SX || wy >= SY || wz >= SZ) continue;
        const data = clip.entities?.[(y * Z + z) * X + x];
        out.push(data ? { index: (wy * SZ + wz) * SX + wx, state: s, data } : { index: (wy * SZ + wz) * SX + wx, state: s });
      }
  return out;
}
