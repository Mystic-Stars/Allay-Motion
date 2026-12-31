// 角色落地对齐（docs/animation-editor.md 12.10）：算出角色脚下结构表面的高度，把 y 改到刚好站上去。
// 高度取烘焙好的方块模型里朝上的面，所以台阶、半砖、地毯、雪层都按画出来的样子算；草、花这些没有朝上的面，不算。
import { canonicalBlockState, type BakedBlock, type StructureData } from '@allay/assets';
import type { Basis } from './camera-plane';
import { seenAt } from './composition-time';
import { sampleTrack, type EaseEval } from './edit';
import type { ResolvedDoc, ResolvedLayer } from './resolve';
import { roleSize } from './roles';
import { sceneOf } from './scene3d';
import { MAX_KEYS, PROP_DEFAULTS, type AnimationDoc } from './schema';
import { layerPlanes } from './stage-geometry';

export interface GroundStructure { data: StructureData; baked: readonly (BakedBlock | null)[] }
export interface GroundHit { y: number; block: string | null; layer: string; single: boolean }

/** 只取同一个三维场景里可见、独立的地面。挂在手上、正在复制的方块不算。 */
export function groundIndices(doc: Pick<AnimationDoc, 'layers'>, layer: string): number[] {
  const scene = sceneOf(doc, layer);
  if (scene === null) return [];
  const byId = new Map(doc.layers.map((l) => [l.id, l]));
  return doc.layers.flatMap((l, i) => {
    if (l.type !== 'block' && l.type !== 'structure') return [];
    if (l.hidden || l.attach || (l.type === 'block' && l.repeat)) return [];
    let parent = byId.get(l.parent ?? '');
    for (let n = 0; parent && n < doc.layers.length; n++) {
      if (parent.id === scene) return [i];
      if (parent.hidden || parent.attach || (parent.type === 'group' && parent.composite) || parent.type === 'player' || parent.type === 'entity') return [];
      parent = byId.get(parent.parent ?? '');
    }
    return [];
  });
}

function groundLayers(doc: ResolvedDoc, layer: string) {
  return groundIndices(doc as unknown as AnimationDoc, layer).flatMap((i) => {
    const l = doc.layers[i]!;
    return l.type === 'block' || l.type === 'structure' ? [{ l, i }] : [];
  });
}

/** 单格模型和结构用同一份烘焙面。命令批次里刚新建、还没烘焙的方块按完整立方体算。 */
const stateOf = (l: Extract<ResolvedLayer, { type: 'block' }>) => canonicalBlockState({ name: l.block, props: l.state ?? {} });
export const blockGroundKey = (state: string) => `block/${state}`;
export function groundBlocks(doc: ResolvedDoc, layer: string): { layer: string; state: string }[] {
  return groundLayers(doc, layer).flatMap(({ l }) => l.type === 'block' ? [{ layer: l.id, state: stateOf(l) }] : []);
}
export function blockGround(state: string, baked: BakedBlock): GroundStructure {
  return {
    data: { formatVersion: 1, id: '', format: 'nbt', name: '', size: [1, 1, 1], palette: ['minecraft:air', state], blocks: new Uint16Array([1]), dataVersion: null, stats: { solid: 1, distinctStates: 1 }, warnings: [] },
    baked: [null, baked],
  };
}

/** 脚能直接迈上去的高度（格）：高过这个的面算头顶上的东西 */
export const STEP = 1.01;

/** 结构坐标（格，原点在最小角）里 (x, z) 这一柱上，不高于 max 的最高表面；都比 max 高时取最低的那个。没有表面时为 null */
export function surfaceAt(structure: GroundStructure, x: number, z: number, max: number): number | null {
  return surfaceAlong(structure, () => [x, z], max)?.top ?? null;
}

/** 同上，但沿一条线找：at(h) 是这条线在高度 h 处的 (x, z)。结构歪着放时，场景里竖直的一条线在它自己的坐标里是斜的 */
function surfaceAlong({ data, baked }: GroundStructure, at: (h: number) => readonly [number, number], max: number) {
  const [sx, sy, sz] = data.size;
  let below: { top: number; index: number } | null = null;
  let above: { top: number; index: number } | null = null;
  for (let y = 0; y < sy; y++) {
    const [[x0, z0], [x1, z1]] = [at(y), at(y + 1)];
    for (let cz = Math.max(0, Math.floor(Math.min(z0, z1))); cz <= Math.min(sz - 1, Math.max(z0, z1)); cz++) for (let cx = Math.max(0, Math.floor(Math.min(x0, x1))); cx <= Math.min(sx - 1, Math.max(x0, x1)); cx++) {
      const index = data.blocks[(y * sz + cz) * sx + cx]!;
      const block = baked[index];
      if (!block || block.fluid) continue;
      for (const part of block.parts) for (const q of part.choices[0]?.quads ?? []) {
        if (q.dir !== 'up') continue;
        const xs = [q.pos[0]!, q.pos[3]!, q.pos[6]!, q.pos[9]!];
        const ys = [q.pos[1]!, q.pos[4]!, q.pos[7]!, q.pos[10]!];
        const zs = [q.pos[2]!, q.pos[5]!, q.pos[8]!, q.pos[11]!];
        const top = y + Math.max(...ys);
        const [x, z] = at(top);
        const [fx, fz] = [x - cx, z - cz];
        if (fx < Math.min(...xs) || fx > Math.max(...xs) || fz < Math.min(...zs) || fz > Math.max(...zs)) continue;
        if (top <= max) {
          if (!below || top > below.top) below = { top, index };
        } else if (!above || top < above.top) above = { top, index };
      }
    }
  }
  return below ?? above;
}

const upright = (b: Basis) => Math.hypot(b.up.x, b.up.z) < 1e-6 * Math.abs(b.up.y) && b.up.y > 0;

type Point = readonly [number, number, number];
const WORLD: Basis = { origin: { x: 0, y: 0, z: 0 }, right: { x: 1, y: 0, z: 0 }, up: { x: 0, y: 1, z: 0 }, back: { x: 0, y: 0, z: 1 } };
/** 角色父级坐标里的一点 p 正下方（不高于它 up 那么多）地面的高度；没有时为 null */
export type Ground = (p: Point, t: number, up: number, report?: (hit: GroundHit) => void) => number | null;

const empty = /:(?:air|cave_air|void_air|water|lava)$/;
const cubeAt = (x: number, z: number) => Math.abs(x - 0.5) <= 0.5 && Math.abs(z - 0.5) <= 0.5;

/**
 * 任意一点下面的地面（踩实步伐用，6.23.1）。结构转过、歪着放都算，斜到 60° 以上的不算。
 * 只取能迈上去的面：更高的当成头顶或墙
 */
export function groundUnder(doc: ResolvedDoc, layer: string, ease: EaseEval, structures: ReadonlyMap<string, GroundStructure>): Ground | null {
  const index = doc.layers.findIndex((l) => l.id === layer);
  const surfaces = groundLayers(doc, layer).filter(({ l }) => l.type === 'block' ? !empty.test(l.block) : structures.has(l.id))
    .map(({ l, i }) => ({ l, i, s: structures.get(l.type === 'block' ? blockGroundKey(stateOf(l)) : l.id) }));
  if (index < 0 || !surfaces.length) return null;
  const outer = doc.layers.findIndex((l) => l.id === doc.layers[index]!.parent);
  const cache = new Map<number, ReturnType<typeof layerPlanes>>();
  return ([px, py, pz], t, up, report) => {
    let all = cache.get(t);
    if (!all) {
      if (cache.size >= 32) cache.delete(cache.keys().next().value!);
      cache.set(t, (all = layerPlanes(doc, t, ease)));
    }
    // 不用 parents：它的原点已经挪到图层自己的 z 上
    const parent = outer < 0 ? WORLD : all.planes[outer]!;
    const world = (['x', 'y', 'z'] as const).map((k) => parent.origin[k] + px * parent.right[k] + py * parent.up[k] + pz * parent.back[k]);
    const seen = seenAt(doc, t);
    let best: GroundHit | null = null;
    for (const { l, i, s } of surfaces) {
      if (seen < (l.from ?? 0) || seen >= (l.to ?? Infinity) || (l.shatter && t >= (l.from ?? 0) + l.shatter.at)) continue;
      const single = l.type === 'block';
      const at = all.planes[i]!;
      const d = [world[0]! - at.origin.x, world[1]! - at.origin.y, world[2]! - at.origin.z] as const;
      // 换进结构的格：原点在底面中心
      const into = (v: Point, axis: 'right' | 'up' | 'back') => (v[0] * at[axis].x + v[1] * at[axis].y + v[2] * at[axis].z) / ((at[axis].x ** 2 + at[axis].y ** 2 + at[axis].z ** 2) * l.size);
      const rise: Point = [parent.up.x, parent.up.y, parent.up.z];
      const [from, step] = [(['right', 'up', 'back'] as const).map((a) => into(d, a)), (['right', 'up', 'back'] as const).map((a) => into(rise, a))];
      const climb = step[1]!;
      if (!(climb > 0.5 * Math.hypot(...step))) continue;
      // 独立方块的原点在格子中心，结构在底面中心。
      const h0 = from[1]! + (single ? 0.5 : 0);
      const line = (h: number) => {
        const k = (h - h0) / climb;
        return [from[0]! + k * step[0]! + (s?.data.size[0] ?? 1) / 2, from[2]! + k * step[2]! + (s?.data.size[2] ?? 1) / 2] as const;
      };
      const limit = h0 + up * climb + 1e-6;
      const face = s ? surfaceAlong(s, line, limit) : cubeAt(...line(1)) ? { top: 1, index: 1 } : null;
      if (!face || face.top > limit) continue;
      const y = py + (face.top - h0) / climb;
      if (!best || y > best.y) best = { y, layer: l.id, single, block: single ? l.block : s?.data.palette?.[face.index]?.split('[')[0] ?? null };
    }
    if (best) report?.(best);
    return best?.y ?? null;
  };
}

/** 场景里和这个角色在一起的结构：[图层 id, 结构 id] */
export function groundStructures(doc: ResolvedDoc, layer: string): { layer: string; structure: string }[] {
  return groundLayers(doc, layer).flatMap(({ l }) => l.type === 'structure' && l.structure ? [{ layer: l.id, structure: l.structure }] : []);
}

/**
 * t 时刻（场景自己的时间）角色站到脚下的表面上时 y 属性该是多少。角色或结构歪着放（绕 x、z 转过）、脚下没有东西时为 null。
 * 只看竖直方向：x、z 不动
 */
export function groundY(doc: ResolvedDoc, layer: string, t: number, ease: EaseEval, structures: ReadonlyMap<string, GroundStructure>): number | null {
  const index = doc.layers.findIndex((l) => l.id === layer);
  const role = doc.layers[index];
  if (role?.type !== 'player' && role?.type !== 'entity') return null;
  const { planes, parents } = layerPlanes(doc, t, ease);
  const [own, parent] = [planes[index]!, parents[index]!];
  if (!upright(own) || !upright(parent)) return null;
  const height = roleSize(role)[1] * Math.max(1, Math.min(4000, role.size));
  const foot = own.origin.y - (own.up.y * height) / 2;
  let best: number | null = null;
  let bestAbove: number | null = null;
  const seen = seenAt(doc, t);
  groundLayers(doc, layer).forEach(({ l, i }) => {
    const s = structures.get(l.type === 'block' ? blockGroundKey(stateOf(l)) : l.id);
    const at = planes[i];
    if (seen < (l.from ?? 0) || seen >= (l.to ?? Infinity) || (l.shatter && t >= (l.from ?? 0) + l.shatter.at)) return;
    if (!at || !upright(at) || (l.type === 'structure' ? !s : empty.test(l.block))) return;
    const unit = at.up.y * l.size;
    if (!(unit > 0)) return;
    const [dx, dz] = [own.origin.x - at.origin.x, own.origin.z - at.origin.z];
    const projected = (d: 'right' | 'back') => (dx * at[d].x + dz * at[d].z) / ((at[d].x ** 2 + at[d].z ** 2) * l.size);
    const x = projected('right') + (s?.data.size[0] ?? 1) / 2;
    const z = projected('back') + (s?.data.size[2] ?? 1) / 2;
    if (!Number.isFinite(x) || !Number.isFinite(z)) return;
    const base = at.origin.y - (l.type === 'block' ? unit / 2 : 0);
    const limit = (foot - base) / unit + STEP;
    const top = s ? surfaceAt(s, x, z, limit) : cubeAt(x, z) ? 1 : null;
    if (top === null) return;
    const world = base + top * unit;
    if (top <= limit) best = Math.max(best ?? -Infinity, world);
    else bestAbove = Math.min(bestAbove ?? Infinity, world);
  });
  const ground = best ?? bestAbove;
  if (ground === null) return null;
  return sampleTrack(role.props.y, PROP_DEFAULTS.y, t, ease) + (ground - foot) / parent.up.y;
}

/**
 * 整段路都贴着地面走：从 from 到 to 每隔一小段算一次，返回 y 的关键帧。上一次的高度作为下一次的起点，所以会一级一级上台阶；
 * 高度不变的一段只留两头，跳变落在相邻两次之间。有一处脚下没有东西就沿用上一处的高度，全都没有时为 null
 */
export function groundPath(doc: ResolvedDoc, layer: string, from: number, to: number, ease: EaseEval, structures: ReadonlyMap<string, GroundStructure>): { t: number; v: number }[] | null {
  const walk = structuredClone(doc);
  const role = walk.layers.find((l) => l.id === layer);
  if (!role || !(to > from)) return null;
  for (let step = Math.max(1 / 30, (to - from) / 600); ; step *= 2) {
    const n = Math.max(1, Math.ceil((to - from) / step));
    const points: { t: number; v: number }[] = [];
    let y: number | null = null;
    for (let i = 0; i <= n; i++) {
      const t = i === n ? to : from + i * step;
      if (y !== null) role.props.y = y;
      const next = groundY(walk, layer, t, ease, structures);
      y = next ?? y;
      if (y !== null) points.push({ t: Math.round(t * 1e4) / 1e4, v: Math.round(y * 100) / 100 });
    }
    if (points.length === 0) return null;
    const keys = points.filter((p, i) => i === 0 || i === points.length - 1 || p.v !== points[i - 1]!.v || p.v !== points[i + 1]!.v);
    if (keys.length <= MAX_KEYS) return keys;
  }
}
