// 挂在部位上（docs/animation-editor.md 6.27）：把图层挂到角色的部位、模型的骨骼上，或者取下来。纯函数，界面和类型化命令共用。
// 部位现在在哪里由引擎量（Rig.anchors）；这里换算图层自己的位置、朝向、大小，让它在 t 时刻的画面上一点不动。
import type { Basis } from './camera-plane';
import { isKeyed, isParamRef, isPartLayer, PROP_DEFAULTS, type AnimationDoc, type AnimProp, type Layer } from './schema';
import { propValue, round, type EaseEval } from './edit';
import { pathAt, pathShift, pathTable } from './path';
import { splitLayers, type LayerEditError } from './layer-edit';
import { descendants } from './layers';
import { compositionOf } from './limbs';
import { resolveDoc } from './resolve';
import { socketsOf, type Socket } from './roles';
import { layerPlanes, mounted, type MeasuredBounds, type SocketMatrix } from './stage-geometry';

export type AttachError = LayerEditError | 'layer' | 'host' | 'part' | 'locked' | 'unready';
export type AttachResult = { doc: AnimationDoc; id: string } | { error: AttachError };

type Host = Extract<Layer, { type: 'player' | 'entity' | 'model' }>;
export const isHost = (l: Layer | undefined): l is Host => l?.type === 'player' || l?.type === 'entity' || l?.type === 'model';
/** 骨骼、方块格图层只管自己的模型和结构，调整层没有自己的位置 */
export const canAttach = (l: Layer): boolean => !isPartLayer(l.type) && l.type !== 'adjust';

/** 能挂的角色和模型：同一个合成里、不是自己和自己下面的 */
export function hostsFor(doc: AnimationDoc, id: string): Host[] {
  const box = compositionOf(doc, id);
  const below = new Set([id, ...descendants(doc, id)]);
  return doc.layers.filter((l): l is Host => isHost(l) && !below.has(l.id) && compositionOf(doc, l.id) === box);
}

export interface AttachOptions {
  /** 挂到哪个图层；null 是取下来，放到原来那个角色的父级下面 */
  to: string | null;
  /** 部位名，模型是骨骼名 */
  part?: string | undefined;
  /** 在图层所在合成的哪一刻画面不动 */
  t: number;
  /** 只从 t 起改：在 t 处切成两段，改后一段 */
  split?: { suffix: string; duration: number } | undefined;
  /** 不保持原位：贴到部位上，位移和转动归零 */
  snap?: boolean | undefined;
  /** 引擎量出来的：已经挂着的图层各自的部位在哪里 */
  measured?: MeasuredBounds | undefined;
  /** 要挂的那个部位在 to 的坐标里的矩阵；snap 时可以没有 */
  socket?: SocketMatrix | null | undefined;
}

type V3 = [number, number, number];
type M3 = [V3, V3, V3];
const DEG = 180 / Math.PI;
const AXES = ['x', 'y', 'z'] as const;
const TURNS = ['rotX', 'rotY', 'rotZ'] as const;
const STRETCHES = ['scaleX', 'scaleY', 'scaleZ'] as const;

const columns = (b: Basis): M3 => [b.right, b.up, b.back].map((v) => [v.x, v.y, v.z]) as M3;
const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

/** 世界里的向量 → 用 m 的三个方向表示；压成一片的 m 没有逆，为 null */
function solver(m: M3): ((v: V3) => V3) | null {
  const det = dot(m[0], cross(m[1], m[2]));
  const size = Math.hypot(...m[0]) * Math.hypot(...m[1]) * Math.hypot(...m[2]);
  if (!(Math.abs(det) > 1e-9 * size)) return null;
  const rows = [cross(m[1], m[2]), cross(m[2], m[0]), cross(m[0], m[1])];
  return (v) => rows.map((r) => dot(r, v) / det) as V3;
}

/** 三个方向 → YXZ 次序的转角（度），取离原来的转角最近的那一种写法 */
function turnsOf(m: M3, near: V3): V3 {
  const [x, y, z] = m;
  const pitch = Math.asin(Math.min(1, Math.max(-1, -z[1])));
  const flat = Math.abs(z[1]) > 0.99999;
  const yaw = flat ? Math.atan2(-x[2], x[0]) : Math.atan2(z[0], z[2]);
  const roll = flat ? 0 : Math.atan2(x[1], y[1]);
  const close = (v: number, to: number) => v + Math.round((to - v) / 360) * 360;
  const ways: V3[] = [[pitch * DEG, yaw * DEG, roll * DEG], [180 - pitch * DEG, yaw * DEG + 180, roll * DEG + 180]];
  const all = ways.map((w) => w.map((v, i) => close(v, near[i]!)) as V3);
  const far = (w: V3) => w.reduce((s, v, i) => s + Math.abs(v - near[i]!), 0);
  return far(all[1]!) < far(all[0]!) - 1e-6 ? all[1]! : all[0]!;
}

/** 整条轨道一起改：常量改常量，有关键帧的每一帧都改 */
function retrack(layer: Layer, prop: AnimProp, change: (v: number) => number, digits: number): AttachError | null {
  const track = layer.props[prop];
  if (layer.links?.[prop]) return 'linked';
  if (isParamRef(track) || (isKeyed(track) && track.keys.some((k) => isParamRef(k.v)))) return 'bound';
  if (isKeyed(track)) for (const k of track.keys) k.v = round(change(k.v as number), digits);
  else layer.props[prop] = round(change(track ?? PROP_DEFAULTS[prop]), digits);
  return null;
}

function partError(host: Host, part: string | undefined): AttachError | null {
  if (!part) return 'part';
  return host.type === 'model' || socketsOf(host).includes(part as Socket) ? null : 'part';
}

export function attachLayer(source: AnimationDoc, id: string, opts: AttachOptions, ease: EaseEval): AttachResult {
  const before = source.layers.find((l) => l.id === id);
  if (!before || !canAttach(before)) return { error: 'layer' };
  if (before.locked) return { error: 'locked' };
  if (opts.to === null && before.attach === undefined) return { error: 'layer' };
  const host = opts.to === null ? null : hostsFor(source, id).find((l) => l.id === opts.to);
  if (host === undefined) return { error: 'host' };
  if (host) {
    const wrong = partError(host, opts.part);
    if (wrong) return { error: wrong };
  }
  if (before.attach !== undefined && !opts.snap && !opts.measured?.[id]?.socket) return { error: 'unready' };
  if (host && !opts.snap && !opts.socket) return { error: 'unready' };

  const resolved = resolveDoc(source);
  const { planes, parents } = layerPlanes(resolved, opts.t, ease, opts.measured);
  const index = source.layers.indexOf(before);
  const planeOf = (layer: string | undefined): Basis | undefined => planes[source.layers.findIndex((l) => l.id === layer)];
  const parentId = host ? host.id : source.layers.find((l) => l.id === before.parent)?.parent;
  const base = mounted(planeOf(parentId), host ? opts.socket ?? undefined : undefined);

  let doc = structuredClone(source);
  let target = id;
  if (opts.split) {
    const cut = splitLayers(source, [id], opts.t, opts.split.suffix, opts.split.duration);
    if ('error' in cut) return cut;
    doc = cut.doc;
    target = cut.ids[0]!;
  }
  const layer = doc.layers.find((l) => l.id === target)!;
  if (parentId) layer.parent = parentId;
  else delete layer.parent;
  if (host) layer.attach = opts.part!;
  else delete layer.attach;

  const seen = resolved.layers[index]!;
  const value = (p: AnimProp) => propValue(seen, p, opts.t, ease);
  const own = planes[index]!;
  const into = solver(columns(base));
  const old = solver(columns(mounted(parents[index], undefined)));
  if (!into || !old) return { error: 'projection' };
  const now = columns(own).map(into) as M3;
  const was = columns(own).map(old) as M3;
  const lengths = now.map((v) => Math.hypot(...v)) as V3;
  const ratio = lengths.map((n, i) => n / (Math.hypot(...was[i]!) || 1)) as V3;
  if (ratio.some((k) => !(k > 1e-6) || !Number.isFinite(k))) return { error: 'projection' };

  if (opts.snap) {
    for (const p of [...AXES, ...TURNS]) {
      if (layer.links?.[p]) return { error: 'linked' };
      delete layer.props[p];
    }
    if (layer.path) delete layer.path;
  } else {
    const at = into([own.origin.x - base.origin.x, own.origin.y - base.origin.y, own.origin.z - base.origin.z]);
    const from = old([own.origin.x - parents[index]!.origin.x, own.origin.y - parents[index]!.origin.y, own.origin.z - parents[index]!.origin.z]);
    // parents 里已经含着图层自己的 z 和铺在地上的路径（stage-geometry.ts）
    from[2] += value('z') + (seen.path ? pathShift(seen.path, pathAt(seen.path, pathTable(seen.path), value('progress'))).z : 0);
    const near = TURNS.map(value) as V3;
    const unit = (m: M3) => m.map((v) => v.map((n) => n / (Math.hypot(...v) || 1))) as M3;
    const start = turnsOf(unit(was), near);
    const turned = turnsOf(unit(now), start);
    for (const [i, p] of AXES.entries()) {
      const by = at[i]! - from[i]!;
      const wrong = Math.abs(by) > 1e-6 ? retrack(layer, p, (v) => v + by, 3) : null;
      if (wrong) return { error: wrong };
    }
    for (const [i, p] of TURNS.entries()) {
      const by = turned[i]! - start[i]!;
      const wrong = Math.abs(by) > 1e-6 ? retrack(layer, p, (v) => v + by, 4) : null;
      if (wrong) return { error: wrong };
    }
  }
  const even = Math.max(...ratio) - Math.min(...ratio) < 1e-4 * Math.max(...ratio);
  if (even) {
    if (Math.abs(ratio[0] - 1) > 1e-6) {
      const wrong = retrack(layer, 'scale', (v) => v * ratio[0], 6);
      if (wrong) return { error: wrong };
    }
  } else for (const [i, p] of STRETCHES.entries()) {
    const wrong = retrack(layer, p, (v) => v * ratio[i]!, 6);
    if (wrong) return { error: wrong };
  }
  return { doc, id: target };
}

/** 换了角色、生物以后，不再有的部位上的东西改成跟着整个角色走 */
export function dropLostParts(layers: Layer[], host: Layer): void {
  if (host.type !== 'player' && host.type !== 'entity') return;
  const has: readonly string[] = socketsOf(host);
  for (const l of layers) {
    if (l.parent === host.id && l.attach !== undefined && !has.includes(l.attach)) delete l.attach;
    if (l.type !== 'fx') continue;
    if (l.start === host.id && l.startPart !== undefined && !has.includes(l.startPart)) delete l.startPart;
    if (l.target === host.id && l.targetPart !== undefined && !has.includes(l.targetPart)) delete l.targetPart;
  }
}
