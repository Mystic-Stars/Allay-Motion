import { MAX_BLOCK_ENTITIES, sortedBlockEntities, type BlockEntityData } from './block-entity';
import { AIR, canonicalBlockState, MAX_STRUCTURE_PALETTE, parseBlockState, StructureError } from './structure';
import type { JigsawResource } from './jigsaw-data';
import { emptyId, JIGSAW_AXIS, JIGSAW_DEPTH, JIGSAW_VOLUME, limit, type Connector, type Face, type JigsawDefinition, type JigsawPiece, type JigsawPool, type Part, type Point, type PoolElement } from './jigsaw-data';
import { parseProcessors, processorTag, processCells, type Processors } from './jigsaw-processors';

export interface JigsawInputs {
  pools: ReadonlyMap<string, JigsawPool>; pieces: ReadonlyMap<string, JigsawPiece>;
  processors: ReadonlyMap<string, Processors>; tags: ReadonlyMap<string, ReadonlySet<string>>;
}
export interface JigsawOptions { startPool: string; seed: string; depth: number; maxSize?: number; distance: JigsawDefinition['max_distance_from_center']; aliases?: JigsawDefinition['pool_aliases'] }
const horizontal = ['north', 'east', 'south', 'west'] as const;
const delta: Record<Face, Point> = { north: [0, 0, -1], east: [1, 0, 0], south: [0, 0, 1], west: [-1, 0, 0], up: [0, 1, 0], down: [0, -1, 0] };
const opposite: Record<Face, Face> = { north: 'south', south: 'north', east: 'west', west: 'east', up: 'down', down: 'up' };
const axes = [0, 1, 2] as const;
function turnFace(s: string, turns: number): string {
  const i = horizontal.findIndex((f) => f === s);
  return i < 0 ? s : horizontal[(i + turns) % 4]!;
}
function turn([x, y, z]: Point, r: number): Point {
  switch (r) {
    case 1: return [-z, y, x];
    case 2: return [-x, y, -z];
    case 3: return [z, y, -x];
    default: return [x, y, z];
  }
}
function add(a: Point, b: Point): Point { return [a[0]+b[0], a[1]+b[1], a[2]+b[2]]; }
function sub(a: Point, b: Point): Point { return [a[0]-b[0], a[1]-b[1], a[2]-b[2]]; }
function rotateState(raw: string, r: number) {
  if (!r || !raw.includes('[')) return raw;
  const { name, props } = parseBlockState(raw)!;
  const rotated: Record<string, string> = {};
  for (const [k, v] of Object.entries(props)) {
    let value = v;
    if (k === 'facing') value = turnFace(v, r);
    if (k === 'axis' && r % 2 && (v === 'x' || v === 'z')) value = v === 'x' ? 'z' : 'x';
    if (k === 'rotation' && /^\d+$/.test(v)) value = String((Number(v) + 4*r) % 16);
    if (k === 'orientation' || k === 'shape') {
      value = v.split('_').map((f) => turnFace(f, r)).join('_');
      const rails: Record<string, string> = { south_north: 'north_south', west_east: 'east_west', east_north: 'north_east', west_north: 'north_west', east_south: 'south_east', west_south: 'south_west' };
      value = rails[value] ?? value;
    }
    rotated[turnFace(k, r)] = value;
  }
  return canonicalBlockState({ name, props: rotated });
}
interface Box { lo: Point; hi: Point }
function box(a: Point, b: Point): Box { return { lo: [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.min(a[2], b[2])], hi: [Math.max(a[0], b[0]), Math.max(a[1], b[1]), Math.max(a[2], b[2])] }; }
function contains(b: Box, p: Point) { return axes.every((i) => b.lo[i] <= p[i] && p[i] <= b.hi[i]); }
function overlaps(a: Box, b: Box) { return axes.every((i) => a.lo[i] <= b.hi[i] && b.lo[i] <= a.hi[i]); }
function extent(b: Box): Point { return add(sub(b.hi, b.lo), [1, 1, 1]); }
function union(a: Box, b: Box): Box { return { lo: box(a.lo, b.lo).lo, hi: box(a.hi, b.hi).hi }; }
/** 种子按 UTF-16 编码单元作 FNV-1a 散列，再取 SplitMix32 序列。 */
function rng(seed: string) {
  let s = 2166136261;
  for (let i = 0; i < seed.length; i++) s = Math.imul(s ^ seed.charCodeAt(i), 16777619);
  return () => {
    s = (s + 0x9e3779b9) | 0;
    let x = Math.imul(s ^ (s >>> 16), 0x21f0aaad);
    x = Math.imul(x ^ (x >>> 15), 0x735a2d97);
    return ((x ^ (x >>> 15)) >>> 0) / 4294967296;
  };
}
interface PlacedPart { spec: Part; piece: JigsawPiece }
interface Placed { parts: PlacedPart[]; bounds: Box; offset: Point; rotation: number; depth: number; space: Box[]; inside: Box[] }

/** 生成器只在缺少输入时挂起。主进程按需读取同一 jar；纯函数入口使用预先给定的映射。 */
export function* planJigsaw(data: JigsawInputs, options: JigsawOptions) {
  const { depth, distance } = options;
  const maxSize = options.maxSize ?? JIGSAW_AXIS;
  if (!Number.isInteger(depth) || depth < 0 || depth > JIGSAW_DEPTH || !Number.isInteger(maxSize) || maxSize < 1 || maxSize > JIGSAW_AXIS) limit();
  const random = rng(options.seed);
  let budget = 64_000_000;
  function spend(n: number) {
    budget -= n;
    if (budget < 0) limit();
  }
  let slice = budget;
  function* checkpoint(): Generator<JigsawResource, void, void> {
    if (slice - budget >= 50_000) {
      slice = budget;
      yield { kind: 'checkpoint' };
    }
  }
  function weighted<T>(items: readonly { weight: number; data: T }[]) {
    spend(items.length);
    let ticket = random()*items.reduce((sum, e) => sum+e.weight, 0);
    return items.findIndex((e) => (ticket -= e.weight) < 0);
  }
  function shuffle<T>(values: T[]) {
    for (let i = values.length-1; i > 0; i--) {
      const j = Math.floor(random()*(i+1));
      [values[i], values[j]] = [values[j]!, values[i]!];
    }
    return values;
  }
  function* load<T>(kind: Exclude<JigsawResource['kind'], 'checkpoint'>, map: ReadonlyMap<string, T>, id: string): Generator<JigsawResource, T | undefined, void> {
    if (!map.has(id)) yield { kind, id };
    return map.get(id);
  }
  const aliases = new Map<string, string>();
  for (const binding of options.aliases ?? []) {
    const group = binding.type === 'minecraft:random_group' ? binding.groups[weighted(binding.groups)]!.data : [binding];
    for (const b of group) aliases.set(b.alias, b.type === 'minecraft:direct' ? b.target : b.targets[weighted(b.targets)]!.data);
  }
  const placed: Placed[] = [];
  const stats = { pieces: 0, skippedElements: 0, skippedProcessors: 0 };
  // placement_priority 比较整个零件的扩展顺序。同优先级按放置顺序处理。
  const pending: { parent: Placed; sockets: Connector[]; priority: number }[] = [];
  let pendingSockets = 0;
  const world: Box[] = [];
  const enclosures = new Map<Box[], Box>();
  let bounds: Box = box([0, 0, 0], [0, 0, 0]);
  let center: Point = [0, 0, 0];
  const reaches: Point = typeof distance === 'number' ? [distance, distance, distance] : [distance.horizontal, distance.vertical, distance.horizontal];
  function accept(parts: PlacedPart[], r: number, offset: Point, parent?: Placed, target?: Point, used?: Connector, priority = 0) {
    spend(parts.length);
    const size = parts.reduce<Point>((s, p) => box(s, p.piece.size).hi, [1, 1, 1]);
    const b = box(offset, add(offset, turn(sub(size, [1, 1, 1]), r)));
    const internal = parent && target && contains(parent.bounds, target);
    const space = internal ? parent.inside : parent?.space ?? world;
    // 外接的后代沿用父节点所在空间；内部空间里的整条支路都受外壳边界约束。
    const enclosure = enclosures.get(space);
    if (enclosure && !(contains(enclosure, b.lo) && contains(enclosure, b.hi))) return false;
    spend(space.length + 1);
    if (space.some((other) => overlaps(other, b))) return false;
    if (!parent) center = axes.map((i) => Math.floor((b.lo[i]+b.hi[i])/2)) as Point;
    if (axes.some((i) => center[i]-b.lo[i] > reaches[i] || b.hi[i]-center[i] > reaches[i])) return false;
    const next = parent ? union(bounds, b) : b;
    const dims = extent(next);
    if (dims.some((n) => n > maxSize) || dims[0]*dims[1]*dims[2] > JIGSAW_VOLUME || placed.length >= 4096) limit();
    bounds = next;
    space.push(b);
    const p: Placed = { parts, bounds: b, offset, rotation: r, depth: parent ? parent.depth+1 : 0, space, inside: [] };
    enclosures.set(p.inside, b);
    placed.push(p);
    if (p.depth < depth) {
      const sockets = shuffle([...parts[0]!.piece.connectors])
        .filter((socket) => socket !== used && socket.pool !== emptyId)
        .sort((a, b) => b.selection_priority - a.selection_priority);
      pendingSockets += sockets.length;
      if (pendingSockets > 32768) limit();
      if (sockets.length) pending.push({ parent: p, sockets, priority });
    }
    return true;
  }
  function* attach(poolId: string, parent?: Placed, socket?: Connector): Generator<JigsawResource, boolean, void> {
    const seen = new Set<string>();
    const front = socket && turnFace(socket.front, parent!.rotation) as Face;
    const top = socket && turnFace(socket.top, parent!.rotation);
    const target = socket && add(add(turn(socket.pos, parent!.rotation), parent!.offset), delta[front!]);
    let id = aliases.get(poolId) ?? poolId;
    while (!seen.has(id) && id !== emptyId) {
      if (seen.size >= 64) limit();
      seen.add(id);
      const pool = yield* load('pools', data.pools, id);
      if (!pool) {
        if (parent) stats.skippedElements++;
        return false;
      }
      const candidates = [...pool.elements];
      while (candidates.length) {
        yield* checkpoint();
        const e: PoolElement = candidates.splice(weighted(candidates), 1)[0]!.data;
        stats.skippedElements += e.skipped;
        if (e.empty) return false;
        const parts: PlacedPart[] = [];
        spend(e.parts.length);
        for (const spec of e.parts) {
          const piece = yield* load('pieces', data.pieces, spec.location);
          if (!piece) {
            stats.skippedElements++;
            break;
          }
          parts.push({ spec, piece });
        }
        if (!parts.length || parts.length !== e.parts.length) continue;
        const rotations = shuffle([0, 1, 2, 3]);
        if (!parent && accept(parts, rotations[0]!, [0, 0, 0])) return true;
        if (!socket || !target || !front) continue;
        for (const r of rotations) {
          const sockets = parts[0]!.piece.connectors;
          spend(sockets.length+1);
          for (const child of shuffle([...sockets]).sort((a, b) => b.selection_priority-a.selection_priority)) {
            if (child.name !== socket.target || turnFace(child.front, r) !== opposite[front] || (socket.joint === 'aligned' && turnFace(child.top, r) !== top)) continue;
            if (accept(parts, r, sub(target, turn(child.pos, r)), parent, target, child, socket.placement_priority)) return true;
          }
        }
      }
      id = aliases.get(pool.fallback) ?? pool.fallback;
    }
    return false;
  }
  if (!(yield* attach(options.startPool))) throw new StructureError('unsupported', '没有可放置的起始零件');
  while (pending.length) {
    yield* checkpoint();
    spend(pending.length);
    let best = 0;
    for (let i = 1; i < pending.length; i++) {
      if (pending[i]!.priority > pending[best]!.priority) best = i;
    }
    const { parent, sockets } = pending.splice(best, 1)[0]!;
    pendingSockets -= sockets.length;
    for (const socket of sockets) yield* attach(socket.pool, parent, socket);
  }
  const size = extent(bounds);
  const volume = size[0]*size[1]*size[2];
  const entities = new Map<number, BlockEntityData>();
  let skippedEntities = 0, skippedFields = 0;
  const blocks = new Uint16Array(volume);
  const order = new Uint32Array(volume);
  const palette = [AIR];
  const index = new Map([[AIR, 0]]);
  const hidden = new Set([AIR, 'minecraft:void_air', 'minecraft:cave_air', 'minecraft:light', 'minecraft:jigsaw', 'minecraft:structure_void', 'minecraft:structure_block', 'minecraft:barrier']);
  const cellIndex = (c: { x: number; y: number; z: number }) => (c.y*size[2]+c.z)*size[0]+c.x;
  const inline = new Map<Part, Processors>();
  for (const p of placed) {
    for (const { spec, piece } of p.parts) {
      yield* checkpoint();
      if (++stats.pieces > 4096) limit();
      spend(piece.cells.length);
      skippedEntities += piece.skippedEntities;
      skippedFields += piece.skippedFields;
      let pipeline: Processors | undefined;
      if (typeof spec.processors === 'string') {
        if (spec.processors !== emptyId) pipeline = yield* load('processors', data.processors, spec.processors);
        if (!pipeline && spec.processors !== emptyId) stats.skippedProcessors++;
      } else {
        pipeline = inline.get(spec);
        if (!pipeline) {
          pipeline = parseProcessors(spec.processors);
          inline.set(spec, pipeline);
        }
      }
      stats.skippedProcessors += pipeline?.skipped ?? 0;
      const active = [];
      for (const processor of pipeline?.processors ?? []) {
        const tag = processorTag(processor);
        if (tag && !(yield* load('tags', data.tags, tag))) stats.skippedProcessors++;
        else active.push(processor);
      }
      const cells = piece.cells.filter((c) => !(spec.legacy && c.state === AIR)).map((c) => {
        const [x, y, z] = sub(add(p.offset, turn(c.pos, p.rotation)), bounds.lo);
        return { x, y, z, localY: c.pos[1], state: c.state, ...(c.entity ? { entity: c.entity } : {}) };
      });
      const rotated = new Map<string, number>();
      for (const c of processCells(cells, active, data.tags, (v) => palette[blocks[cellIndex(v)]!]!, random, spend)) {
        let i = rotated.get(c.state);
        if (i === undefined) {
          const value = rotateState(c.state, p.rotation);
          i = hidden.has(value.split('[', 1)[0]!) ? 0 : index.get(value);
          if (i === undefined) {
            if (palette.length >= MAX_STRUCTURE_PALETTE) limit();
            i = palette.length;
            index.set(value, i);
            palette.push(value);
          }
          rotated.set(c.state, i);
        }
        const at = cellIndex(c);
        blocks[at] = i;
        // 位置和方块状态随零件转动，图案、两面的文字和陶片顺序随方块原样保存。
        if (i && c.entity) {
          entities.set(at, c.entity);
          if (entities.size > MAX_BLOCK_ENTITIES) limit();
        } else entities.delete(at);
        order[at] = i ? stats.pieces : 0;
      }
    }
  }
  return {
    size, palette, blocks, order, ...sortedBlockEntities(entities),
    stats: {
      ...stats,
      ...(skippedEntities ? { skippedBlockEntities: skippedEntities } : {}),
      ...(skippedFields ? { skippedBlockEntityFields: skippedFields } : {}),
    },
    dataVersion: placed[0]!.parts[0]!.piece.dataVersion,
  };
}

export function assembleJigsaw(data: JigsawInputs, options: JigsawOptions) {
  const plan = planJigsaw(data, options);
  let step = plan.next();
  while (!step.done) step = plan.next();
  return step.value;
}
