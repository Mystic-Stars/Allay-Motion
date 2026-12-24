// 外部客户端按步骤写的结构 → 格子，和读回去的写法。纯函数，单元测试直接测。
// 坐标是格：x 向东（画面右）、y 向上、z 向南（朝观众），从 0 起，两头都含。
import { AIR, canonicalBlockState, parseBlockState, type StructureData } from '@allay/assets';
import type { FieldIssue } from '../../../shared/animation/issues';
import { MAX_SPEC_READ, MAX_SPEC_STATES, MAX_SPEC_WORK, type StructureStep } from '../../../shared/structure-spec';
import { partnerOf } from './multiblock';
import { boxFrom, boxSize, boxVolume, mirrorState, rotateState, type Box, type Vec3 } from './selection';
import { blockPropSpec, type PropSpec } from './states';

export interface SpecGrid {
  size: Vec3;
  /** palette[0] 是空气 */
  palette: string[];
  blocks: Uint16Array;
}
export const emptyGrid = (size: Vec3): SpecGrid => ({ size, palette: [AIR], blocks: new Uint16Array(size[0] * size[1] * size[2]) });

/** 换大小：从 0 那个角对齐，超出新大小的格子去掉 */
export function resizeGrid(grid: SpecGrid, size: Vec3): SpecGrid {
  const out = { ...emptyGrid(size), palette: grid.palette };
  const [X, Y, Z] = grid.size;
  const width = Math.min(X, size[0]);
  for (let y = 0; y < Math.min(Y, size[1]); y++)
    for (let z = 0; z < Math.min(Z, size[2]); z++) {
      const from = (y * Z + z) * X;
      out.blocks.set(grid.blocks.subarray(from, from + width), (y * size[2] + z) * size[0]);
    }
  return out;
}

type Palette = Readonly<Record<string, string>>;
const stateOf = (text: string, palette: Palette) => parseBlockState(Object.hasOwn(palette, text) ? palette[text]! : text);

/** 这几步写到的每一种方块状态，连同它写在哪个字段 */
export function statesIn(palette: Palette, steps: readonly StructureStep[]): { path: string; text: string }[] {
  const out = Object.entries(palette).map(([key, text]) => ({ path: `palette.${key}`, text }));
  steps.forEach((s, i) => {
    if (s.op === 'rows' || s.op === 'copy') return;
    if (!Object.hasOwn(palette, s.block)) out.push({ path: `steps.${i}.block`, text: s.block });
    if (s.op === 'replace' && !Object.hasOwn(palette, s.with)) out.push({ path: `steps.${i}.with`, text: s.with });
  });
  return out;
}

/** 看不见、存进结构库时会变成空气的 */
const INVISIBLE = /^minecraft:(cave_air|void_air|structure_void|structure_block|barrier|light|jigsaw)$/;
/** 游戏里有、但不影响样子，所以方块状态文件里不写的属性 */
const SILENT = new Set(['waterlogged', 'persistent', 'distance', 'powered', 'triggered', 'occupied', 'enabled', 'note', 'instrument', 'in_wall', 'disarmed', 'unstable', 'stage', 'level', 'age', 'signal_fire', 'natural', 'locked', 'extended', 'short', 'inverted', 'conditional', 'has_record', 'has_book', 'drag', 'bottom', 'eggs', 'rotation', 'attached', 'open']);

/**
 * 核对一个方块状态。json 是资源栈里的方块状态文件，没有时为 null；known 是应用自带目录里有没有这个方块。
 * 没有原版素材时只能核对方块名，自带的表里没有的属性放行
 */
export function stateIssue(text: string, json: unknown, known: boolean): string | null {
  const s = parseBlockState(text);
  if (!s) return `"${text}" is not a block state. Write it like oak_stairs[facing=east,half=top]`;
  if (s.name === AIR) return Object.keys(s.props).length > 0 ? 'air has no states' : null;
  if (INVISIBLE.test(s.name)) return `${s.name} is invisible`;
  if (!json && !known) return `unknown block "${s.name}". Search with list_assets, kind "block"`;
  const spec: PropSpec = blockPropSpec(s.name, json);
  // multipart 只写用得到的值，墙的 none、作物的部分 age 不会出现
  const partial = typeof json === 'object' && json !== null && 'multipart' in json;
  for (const [key, value] of Object.entries(s.props)) {
    const values = Object.hasOwn(spec, key) ? spec[key] : undefined;
    if (values ? values.includes(value) || (partial && /^(none|true|false|\d{1,2})$/.test(value)) : SILENT.has(key) || !json) continue;
    if (values) return `${key} of ${s.name} must be one of ${values.join(', ')}`;
    const all = Object.entries(spec).map(([k, v]) => `${k}=${v.join('|')}`).join(', ');
    return `${s.name} has no state "${key}"${all && `. It has ${all}`}`.slice(0, 500);
  }
  return null;
}

type Shape = NonNullable<Extract<StructureStep, { op: 'fill' }>['shape']>;

/** 一格在不在形状里。形状撑满整个框；圆锥的底在 from 那一头，尖在 to 那一头 */
function insideOf(shape: Shape, box: Box, axis: 0 | 1 | 2, down: boolean): (p: Vec3) => boolean {
  const size = boxSize(box);
  if (shape === 'box') return () => true;
  const dist = (p: Vec3, k: number) => ((p[k]! - box.min[k]! + 0.5) / size[k]! - 0.5) * 2;
  const round = ([0, 1, 2] as const).filter((k) => shape === 'ellipsoid' || k !== axis);
  // 边长是偶数时中心在两格之间，尖上至少留住最中间的几格
  const tip = Math.hypot(...round.map((k) => (size[k] % 2 === 0 ? 1 / size[k] : 0)));
  return (p) => {
    const r = Math.hypot(...round.map((k) => dist(p, k)));
    if (shape !== 'cone') return r <= 1 + 1e-9;
    const along = (down ? box.max[axis]! - p[axis]! : p[axis]! - box.min[axis]!) / size[axis]!;
    return r <= Math.max(1 - along, tip) + 1e-9;
  };
}

/** 依次做完每一步。有一步不成立就整个不做，返回问题 */
export function buildGrid(start: SpecGrid, paletteIn: Palette | undefined, steps: readonly StructureStep[]): { grid: SpecGrid } | { issues: FieldIssue[] } {
  const chars = paletteIn ?? {};
  const [X, Y, Z] = start.size;
  const blocks = start.blocks.slice();
  const palette = [...start.palette];
  const indices = new Map(palette.map((s, i) => [s, i]));
  const at = (x: number, y: number, z: number) => (y * Z + z) * X + x;
  const contains = (p: readonly number[]) => p.every((v, k) => v >= 0 && v < start.size[k]!);
  const indexOf = (state: string) => {
    let i = indices.get(state);
    if (i === undefined) {
      i = palette.length;
      palette.push(state);
      indices.set(state, i);
    }
    return i;
  };
  const block = (text: string) => {
    const s = stateOf(text, chars)!;
    return indexOf(s.name === AIR ? AIR : canonicalBlockState(s));
  };
  const issues: FieldIssue[] = [];
  let work = 0;

  steps.forEach((s, i) => {
    if (issues.length > 0) return;
    const fail = (path: string, message: string) => { issues.push({ path: `steps.${i}.${path}`, message }); };
    const outside = (path: string, p: readonly number[]) => {
      if (contains(p)) return false;
      fail(path, `[${p.join(', ')}] is outside the structure, whose cells go from [0, 0, 0] to [${X - 1}, ${Y - 1}, ${Z - 1}]`);
      return true;
    };
    const spend = (cells: number) => {
      work += cells;
      if (work <= MAX_SPEC_WORK) return true;
      fail('op', `the steps touch more than ${MAX_SPEC_WORK} cells in total. Split them over several calls`);
      return false;
    };
    const each = (box: Box, fn: (x: number, y: number, z: number) => void) => {
      for (let y = box.min[1]; y <= box.max[1]; y++) for (let z = box.min[2]; z <= box.max[2]; z++) for (let x = box.min[0]; x <= box.max[0]; x++) fn(x, y, z);
    };

    switch (s.op) {
      case 'place': {
        const index = block(s.block);
        // 门、床、高草：给了一半就补上另一半，那一格已经有东西时不动
        const other = partnerOf(palette[index]!);
        for (const [n, p] of s.at.entries()) {
          if (outside(`at.${n}`, p)) return;
          blocks[at(...p)] = index;
          const q = other && ([p[0] + other.offset[0], p[1] + other.offset[1], p[2] + other.offset[2]] as const);
          if (q && contains(q) && blocks[at(...q)] === 0) blocks[at(...q)] = indexOf(other.state);
        }
        return;
      }
      case 'fill': {
        if (outside('from', s.from) || outside('to', s.to)) return;
        const box = boxFrom(s.from, s.to);
        if (!spend(boxVolume(box))) return;
        const axis = ({ x: 0, y: 1, z: 2 } as const)[s.axis ?? 'y'];
        const inside = insideOf(s.shape ?? 'box', box, axis, s.from[axis] > s.to[axis]);
        const has = (p: Vec3) => p.every((v, k) => v >= box.min[k]! && v <= box.max[k]!) && inside(p);
        const index = block(s.block);
        each(box, (x, y, z) => {
          const c = at(x, y, z);
          if (!inside([x, y, z]) || (s.onlyAir && blocks[c] !== 0)) return;
          if (s.hollow && has([x - 1, y, z]) && has([x + 1, y, z]) && has([x, y - 1, z]) && has([x, y + 1, z]) && has([x, y, z - 1]) && has([x, y, z + 1])) return;
          blocks[c] = index;
        });
        return;
      }
      case 'rows': {
        if (!spend(s.layers.reduce((n, l) => n + l.reduce((m, r) => m + r.length, 0), 0))) return;
        for (const [dy, layer] of s.layers.entries())
          for (const [dz, row] of layer.entries())
            for (const [dx, key] of [...row].entries()) {
              // 点是不改这一格
              if (key === '.') continue;
              const where = `layers.${dy}.${dz}`;
              if (!Object.hasOwn(chars, key)) return fail(where, `"${key}" is not in the palette`);
              const p: Vec3 = [s.at[0] + dx, s.at[1] + dy, s.at[2] + dz];
              if (outside(where, p)) return;
              blocks[at(...p)] = block(key);
            }
        return;
      }
      case 'copy': {
        if (outside('from', s.from) || outside('to', s.to)) return;
        const box = boxFrom(s.from, s.to);
        const size = boxSize(box);
        const times = s.times ?? 1;
        const turns = s.turns ?? 0;
        if (times > 1 && !s.step) return fail('step', 'is needed to repeat a copy');
        if (!spend(boxVolume(box) * (times + 1))) return;
        // 先整块取下来：放的位置可以和原来的重叠
        const taken: number[] = [];
        const mapped = new Map<number, number>();
        each(box, (x, y, z) => {
          const b = blocks[at(x, y, z)]!;
          if (!mapped.has(b)) {
            const state = palette[b]!;
            const mirrored = s.mirror ? mirrorState(state, s.mirror) : state;
            mapped.set(b, b === 0 ? 0 : indexOf(rotateState(mirrored, turns)));
          }
          taken.push(mapped.get(b)!);
        });
        const placed: Vec3 = turns % 2 === 1 ? [size[2], size[1], size[0]] : size;
        for (let n = 0; n < times; n++) {
          const to = s.at.map((v, k) => v + n * (s.step?.[k] ?? 0)) as Vec3;
          if (outside('at', to) || outside('at', to.map((v, k) => v + placed[k]! - 1))) return;
          let c = 0;
          for (let y = 0; y < size[1]; y++)
            for (let z = 0; z < size[2]; z++)
              for (let x = 0; x < size[0]; x++) {
                const b = taken[c++]!;
                if (b === 0) continue;
                let px = s.mirror === 'x' ? size[0] - 1 - x : x;
                let pz = s.mirror === 'z' ? size[2] - 1 - z : z;
                // 从上往下看顺时针转，和 rotateClip 一样
                let depth = size[2];
                let width = size[0];
                for (let k = 0; k < turns; k++) {
                  [px, pz] = [depth - 1 - pz, px];
                  [width, depth] = [depth, width];
                }
                const d = at(to[0] + px, to[1] + y, to[2] + pz);
                if (!s.onlyAir || blocks[d] === 0) blocks[d] = b;
              }
        }
        return;
      }
      case 'replace': {
        const from = s.from ?? [0, 0, 0];
        const to = s.to ?? [X - 1, Y - 1, Z - 1];
        if (outside('from', from) || outside('to', to)) return;
        const box = boxFrom(from, to);
        if (!spend(boxVolume(box))) return;
        const want = stateOf(s.block, chars)!;
        // 只写了部分状态时，其余不论
        const hit = palette.map((p) => {
          const have = parseBlockState(p)!;
          return have.name === want.name && Object.entries(want.props).every(([k, v]) => have.props[k] === v);
        });
        const index = block(s.with);
        each(box, (x, y, z) => {
          const c = at(x, y, z);
          if (hit[blocks[c]!]) blocks[c] = index;
        });
      }
    }
  });
  if (issues.length > 0) return { issues };

  // 只留用到的状态，按第一次出现的顺序：内容一样时存出来的文件也一样
  const kept = [AIR];
  const order = new Map([[0, 0]]);
  for (let c = 0; c < blocks.length; c++) {
    const b = blocks[c]!;
    let n = order.get(b);
    if (n === undefined) {
      n = kept.length;
      kept.push(palette[b]!);
      order.set(b, n);
    }
    blocks[c] = n;
  }
  if (kept.length === 1) return { issues: [{ path: 'steps', message: 'the structure would be empty' }] };
  if (kept.length - 1 > MAX_SPEC_STATES) return { issues: [{ path: 'steps', message: `at most ${MAX_SPEC_STATES} different block states, this has ${kept.length - 1}` }] };
  return { grid: { size: start.size, palette: kept, blocks } };
}

// 读回去用的字符：先字母数字，再用不会和它们弄混的西里尔和希腊字母
const range = (a: number, b: number) => Array.from({ length: b - a + 1 }, (_, i) => String.fromCodePoint(a + i));
const KEYS = [...range(97, 122), ...range(65, 90), ...range(48, 57), ...range(0x3b1, 0x3c9), ...range(0x410, 0x44f), ...range(0x4e00, 0x4e00 + MAX_SPEC_STATES)];

/** 一块格子写成和 rows 一样的写法：每层从北到南一行行，空气是点 */
export function readGrid(data: Pick<StructureData, 'size' | 'palette' | 'blocks'>, from?: Vec3, to?: Vec3) {
  const [X, Y, Z] = data.size;
  const a = from ?? [0, 0, 0];
  const b = to ?? [X - 1, Y - 1, Z - 1];
  for (const [path, p] of [['from', a], ['to', b]] as const)
    if (p.some((v, k) => v < 0 || v >= data.size[k]!)) return { issues: [{ path, message: `is outside the structure, whose cells go from [0, 0, 0] to [${X - 1}, ${Y - 1}, ${Z - 1}]` }] };
  const box = boxFrom(a, b);
  if (boxVolume(box) > MAX_SPEC_READ) return { issues: [{ path: 'to', message: `at most ${MAX_SPEC_READ} cells at a time. The structure is ${X} x ${Y} x ${Z}` }] };
  const keys = new Map<number, string>([[0, '.']]);
  const palette: Record<string, string> = {};
  const counts: Record<string, number> = {};
  const layers: string[][] = [];
  for (let y = box.min[1]; y <= box.max[1]; y++) {
    const layer: string[] = [];
    for (let z = box.min[2]; z <= box.max[2]; z++) {
      let row = '';
      for (let x = box.min[0]; x <= box.max[0]; x++) {
        const p = data.blocks[(y * Z + z) * X + x]!;
        let key = keys.get(p);
        if (key === undefined) {
          key = KEYS[keys.size - 1]!;
          keys.set(p, key);
          palette[key] = data.palette[p]!;
          counts[key] = 0;
        }
        if (p !== 0) counts[key]!++;
        row += key;
      }
      layer.push(row);
    }
    layers.push(layer);
  }
  return { content: { from: box.min, palette, counts, layers } };
}
