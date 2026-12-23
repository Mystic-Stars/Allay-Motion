// 角色落地对齐（docs/animation-editor.md 12.10）：算出角色脚下结构表面的高度，把 y 改到刚好站上去。
// 高度取烘焙好的方块模型里朝上的面，所以台阶、半砖、地毯、雪层都按画出来的样子算；草、花这些没有朝上的面，不算。
import type { BakedBlock, StructureData } from '@allay/assets';
import type { Basis } from './camera-plane';
import { sampleTrack, type EaseEval } from './edit';
import type { ResolvedDoc } from './resolve';
import { ROLES } from './roles';
import { sceneOf } from './scene3d';
import { MAX_KEYS, PROP_DEFAULTS, type AnimationDoc } from './schema';
import { layerPlanes } from './stage-geometry';

export interface GroundStructure { data: StructureData; baked: readonly (BakedBlock | null)[] }

/** 脚能直接迈上去的高度（格）：高过这个的面算头顶上的东西 */
const STEP = 1.01;

/** 结构坐标（格，原点在最小角）里 (x, z) 这一柱上，不高于 max 的最高表面；都比 max 高时取最低的那个。没有表面时为 null */
export function surfaceAt({ data, baked }: GroundStructure, x: number, z: number, max: number): number | null {
  const [sx, sy, sz] = data.size;
  const [cx, cz] = [Math.floor(x), Math.floor(z)];
  if (cx < 0 || cz < 0 || cx >= sx || cz >= sz) return null;
  const [fx, fz] = [x - cx, z - cz];
  let below: number | null = null;
  let above: number | null = null;
  for (let y = 0; y < sy; y++) {
    const block = baked[data.blocks[(y * sz + cz) * sx + cx]!];
    if (!block || block.fluid) continue;
    for (const part of block.parts) for (const q of part.choices[0]?.quads ?? []) {
      if (q.dir !== 'up') continue;
      const xs = [q.pos[0]!, q.pos[3]!, q.pos[6]!, q.pos[9]!];
      const ys = [q.pos[1]!, q.pos[4]!, q.pos[7]!, q.pos[10]!];
      const zs = [q.pos[2]!, q.pos[5]!, q.pos[8]!, q.pos[11]!];
      if (fx < Math.min(...xs) || fx > Math.max(...xs) || fz < Math.min(...zs) || fz > Math.max(...zs)) continue;
      const top = y + Math.max(...ys);
      if (top <= max) below = Math.max(below ?? -Infinity, top);
      else above = Math.min(above ?? Infinity, top);
    }
  }
  return below ?? above;
}

const upright = (b: Basis) => Math.hypot(b.up.x, b.up.z) < 1e-6 * Math.abs(b.up.y) && b.up.y > 0;

/** 场景里和这个角色在一起的结构：[图层 id, 结构 id] */
export function groundStructures(doc: ResolvedDoc, layer: string): { layer: string; structure: string }[] {
  const scene = sceneOf(doc as unknown as AnimationDoc, layer);
  if (scene === null) return [];
  return doc.layers.flatMap((l) => (l.type === 'structure' && l.structure && !l.hidden && sceneOf(doc as unknown as AnimationDoc, l.id) === scene ? [{ layer: l.id, structure: l.structure }] : []));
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
  const height = (role.type === 'player' ? ROLES.player.size : ROLES[role.entity][role.baby ? 'baby' : 'size'])[1]! * Math.max(1, Math.min(4000, role.size));
  const foot = own.origin.y - (own.up.y * height) / 2;
  let best: number | null = null;
  let bestAbove: number | null = null;
  doc.layers.forEach((l, i) => {
    const s = l.type === 'structure' ? structures.get(l.id) : undefined;
    const at = planes[i];
    if (l.type !== 'structure' || !s || !at || !upright(at)) return;
    const unit = at.up.y * l.size;
    if (!(unit > 0)) return;
    const [dx, dz] = [own.origin.x - at.origin.x, own.origin.z - at.origin.z];
    const len = at.up.y * unit;
    const x = (dx * at.right.x + dz * at.right.z) / len + s.data.size[0] / 2;
    const z = (dx * at.back.x + dz * at.back.z) / len + s.data.size[2] / 2;
    const limit = (foot - at.origin.y) / unit + STEP;
    const top = surfaceAt(s, x, z, limit);
    if (top === null) return;
    const world = at.origin.y + top * unit;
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
