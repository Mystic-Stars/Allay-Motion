// 占两格的方块（docs/structures.md 13.3，主控要求）：放一半自动补另一半，删一半另一半跟着删。规则照游戏，按方块状态的属性认，
// 不按方块名单：
// - half=lower|upper（门、高草、大型蕨、向日葵等大型花、瓶子草、高海草、小型垂滴叶……）：上半在下半正上方一格；
//   楼梯、活板门、台阶用的是 top/bottom，不算。
// - part=foot|head（床）：床头在床脚往 facing 方向一格。
// 游戏里另一半的位置放不下（出了范围或者已经有方块）时整个放不下；这里也一样。两半除了 half/part 其余属性相同。
import { canonicalBlockState, parseBlockState } from '@allay/assets';

export type Vec3 = [number, number, number];

const OFFSET: Record<string, Vec3> = { north: [0, 0, -1], south: [0, 0, 1], east: [1, 0, 0], west: [-1, 0, 0] };

/** 另一半：位置（相对这一格的偏移）和状态；不是两格的方块为 null */
export function partnerOf(state: string): { offset: Vec3; state: string } | null {
  const s = parseBlockState(state);
  if (!s) return null;
  const p = s.props;
  const swap = (key: string, value: string) => canonicalBlockState({ name: s.name, props: { ...p, [key]: value } });
  if (p.half === 'lower') return { offset: [0, 1, 0], state: swap('half', 'upper') };
  if (p.half === 'upper') return { offset: [0, -1, 0], state: swap('half', 'lower') };
  if ((p.part === 'foot' || p.part === 'head') && p.facing && OFFSET[p.facing]) {
    const d = OFFSET[p.facing]!;
    return p.part === 'foot' ? { offset: [...d], state: swap('part', 'head') } : { offset: [0 - d[0], 0 - d[1], 0 - d[2]], state: swap('part', 'foot') };
  }
  return null;
}

interface Grid {
  size: readonly number[];
  /** 某一格现在的方块状态（空气为 null） */
  stateAt(index: number): string | null;
}

function indexOf(size: readonly number[], x: number, y: number, z: number): number | null {
  const [X, Y, Z] = size as [number, number, number];
  if (x < 0 || y < 0 || z < 0 || x >= X || y >= Y || z >= Z) return null;
  return (y * Z + z) * X + x;
}

/** 放一格：两格的方块连同另一半一起放；另一半放不下时返回 null（什么都不放） */
export function placeCells(grid: Grid, at: readonly number[], state: string): { index: number; state: string }[] | null {
  const i = indexOf(grid.size, at[0]!, at[1]!, at[2]!);
  if (i === null) return null;
  const partner = partnerOf(state);
  if (!partner) return [{ index: i, state }];
  const j = indexOf(grid.size, at[0]! + partner.offset[0], at[1]! + partner.offset[1], at[2]! + partner.offset[2]);
  if (j === null || grid.stateAt(j) !== null) return null;
  return [
    { index: i, state },
    { index: j, state: partner.state },
  ];
}

/** 删一格：两格的方块另一半也删（另一半确实是同一个方块的另一半时） */
export function removeCells(grid: Grid, at: readonly number[]): { index: number; state: null }[] {
  const i = indexOf(grid.size, at[0]!, at[1]!, at[2]!);
  if (i === null) return [];
  const out: { index: number; state: null }[] = [{ index: i, state: null }];
  const cur = grid.stateAt(i);
  const partner = cur ? partnerOf(cur) : null;
  if (partner) {
    const j = indexOf(grid.size, at[0]! + partner.offset[0], at[1]! + partner.offset[1], at[2]! + partner.offset[2]);
    // 同一个方块、half/part 是另一半的就算（别的属性可能不完全一样，比如导入的结构）
    const other = j !== null ? parseBlockState(grid.stateAt(j) ?? '') : null;
    const want = parseBlockState(partner.state)!;
    const key = 'half' in want.props ? 'half' : 'part';
    if (j !== null && other && other.name === want.name && other.props[key] === want.props[key]) out.push({ index: j, state: null });
  }
  return out;
}
