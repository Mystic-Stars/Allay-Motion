// 整组合成的独立时间轴（docs/animation-editor.md 6.15）。文档里子层的关键帧和出入点按组自己的时间存储，
// 编辑器以当前打开的合成为时间原点，读文档时只展开当前合成下的平移（toOuterTime），
// 提交前换回各自的局部时刻（toLocalTime）。这样时间轴、曲线、吸附、拆分和播放头处落关键帧都不需要各自换算。
import { cloneJson } from './share';
import type { EaseEval } from './edit';
import { sampleTrack } from './edit';
import { timeShifts } from './resolve';
import { groupKeys, groupTimeTracks } from './shots';
import type { AnimationDoc, Layer } from './schema';
import { isKeyed } from './schema';

function shiftLayer(layer: Layer, by: number): void {
  if (layer.from !== undefined) layer.from += by;
  if (layer.to !== undefined) layer.to += by;
  if (layer.type === 'player' || layer.type === 'entity') {
    for (const o of layer.motionClips ?? []) o.at += by;
    for (const o of layer.overlays ?? []) o.at += by;
  }
  for (const track of Object.values(layer.props)) if (isKeyed(track)) for (const k of track.keys) k.t += by;
  if (layer.type === 'player' && layer.lipSync) for (const keys of Object.values(layer.lipSync)) for (const k of keys) k.t += by;
  // 重映射键的 t 在组所在的时间轴上，跟组自己的关键帧一起平移；v 是组内时刻，不动
  if (layer.type === 'group') for (const k of groupKeys(layer)) k.t += by;
}

const views = new WeakMap<AnimationDoc, Map<string | null, AnimationDoc>>();

/** 编辑器看到的文档：子层时刻加上所在整组合成的累计 offset。没有平移时原样返回；同一份文档返回同一个对象 */
const moved = new WeakMap<Layer, { shift: number; layer: Layer }>();

/** 平移后的图层；同一层、同样的平移返回同一个对象，没变的行不用重画 */
function shifted(l: Layer, shift: number): Layer {
  if (!shift) return l;
  const hit = moved.get(l);
  if (hit?.shift === shift) return hit.layer;
  const layer = cloneJson(l);
  shiftLayer(layer, shift);
  moved.set(l, { shift, layer });
  return layer;
}

export function toOuterTime(doc: AnimationDoc, inside: string | null = null): AnimationDoc {
  const cache = views.get(doc) ?? new Map<string | null, AnimationDoc>();
  const cached = cache.get(inside);
  if (cached) return cached;
  const shifts = timeShifts(doc, inside);
  let view = doc;
  if (shifts.size) {
    view = { ...doc, layers: doc.layers.map((l) => shifted(l, shifts.get(l.id) ?? 0)) };
  }
  cache.set(inside, view);
  views.set(doc, cache);
  return view;
}

/**
 * 把编辑后的外层时刻换回局部时刻。前后都是整组合成的组按编辑前（previous）的 offset 换算：
 * 改 offset 时子层随之整体平移；新成组、改父级、关掉整组合成的图层保持它们在外层的位置。
 */
export function toLocalTime(edited: AnimationDoc, previous: AnimationDoc, inside: string | null = null): AnimationDoc {
  const before = new Map(previous.layers.map((l) => [l.id, l]));
  const structure = {
    layers: edited.layers.map((l) => {
      const old = before.get(l.id);
      // 关掉整组合成时按新结构换算，子层留在外层原来的时刻
      return l.type === 'group' && l.composite && old?.type === 'group' && old.composite ? { ...l, offset: old.offset, remap: old.remap } : l;
    }),
  };
  const shifts = timeShifts(structure, inside);
  if (!shifts.size) return edited;
  // 浮点加减不可逆：没动过的时刻（与编辑前视图里的值相同、平移也相同）直接取回存储的原值，避免每次编辑都改动原文
  const view = toOuterTime(previous, inside);
  const oldShifts = timeShifts(previous, inside);
  const viewed = new Map(view.layers.map((l) => [l.id, l]));
  const restore = (shift: number, value: number, seen: number | undefined, stored: number | undefined) => (seen === value && stored !== undefined ? stored : value - shift);
  const out = cloneJson(edited);
  for (const l of out.layers) {
    const shift = shifts.get(l.id) ?? 0;
    if (!shift) continue;
    const seen = (oldShifts.get(l.id) ?? 0) === shift ? viewed.get(l.id) : undefined;
    const stored = seen && before.get(l.id);
    if (l.from !== undefined) l.from = restore(shift, l.from, seen?.from, stored ? stored.from : undefined);
    if (l.to !== undefined) l.to = restore(shift, l.to, seen?.to, stored ? stored.to : undefined);
    if (l.type === 'player' || l.type === 'entity') {
      const prior = seen?.type === 'player' || seen?.type === 'entity' ? seen : null;
      const raw = stored?.type === 'player' || stored?.type === 'entity' ? stored : null;
      for (const o of l.motionClips ?? []) o.at = restore(shift, o.at, prior?.motionClips?.find((x) => x.id === o.id)?.at, raw?.motionClips?.find((x) => x.id === o.id)?.at);
      for (const o of l.overlays ?? []) o.at = restore(shift, o.at, prior?.overlays?.find((x) => x.slot === o.slot)?.at, raw?.overlays?.find((x) => x.slot === o.slot)?.at);
    }
    const seenTracks = seen?.type === 'group' ? groupTimeTracks(seen) : undefined;
    if (l.type === 'player' && l.lipSync) {
      for (const prop of ['mouthOpen', 'mouthWide'] as const) {
        const prev = seen?.type === 'player' ? seen.lipSync?.[prop] : undefined;
        const raw = stored?.type === 'player' ? stored.lipSync?.[prop] : undefined;
        // 与 props 同按时刻匹配。挪动以后一个键可能正好落在另一个原有键的位置。
        const priorTimes = new Map(prev?.map((k, i) => [k.t, raw?.[i]?.t]));
        for (const k of l.lipSync[prop]) k.t = priorTimes.get(k.t) ?? k.t - shift;
      }
    }
    const storedTracks = stored?.type === 'group' ? groupTimeTracks(stored) : undefined;
    if (l.type === 'group') for (const [n, keys] of groupTimeTracks(l)) {
      const seenKeys = seenTracks?.get(n) ?? [];
      const storedKeys = storedTracks?.get(n) ?? [];
      for (const k of keys) {
        const i = seenKeys.findIndex((x) => x.t === k.t);
        k.t = restore(shift, k.t, seenKeys[i]?.t, storedKeys[i]?.t);
      }
    }
    for (const [prop, track] of Object.entries(l.props) as [keyof Layer['props'], Layer['props'][keyof Layer['props']]][]) {
      if (!isKeyed(track)) continue;
      const seenTrack = seen?.props[prop];
      const storedTrack = stored ? stored.props[prop] : undefined;
      const seenKeys = isKeyed(seenTrack) ? seenTrack.keys : [];
      const storedKeys = isKeyed(storedTrack) ? storedTrack.keys : [];
      for (const k of track.keys) {
        const i = seenKeys.findIndex((s) => s.t === k.t);
        k.t = restore(shift, k.t, seenKeys[i]?.t, storedKeys[i]?.t);
      }
    }
  }
  return out;
}

type Group = Extract<Layer, { type: 'group' }>;

/** 以存储文档为准，从主时间轴按顺序经过每一层整组合成。 */
export function compositionPath(doc: AnimationDoc, id: string | null): Group[] {
  const path: Group[] = [];
  const byId = new Map(doc.layers.map((l) => [l.id, l]));
  for (let l = id ? byId.get(id) : undefined; l; l = l.parent ? byId.get(l.parent) : undefined) {
    if (l.type === 'group' && l.composite) path.unshift(l);
  }
  return path;
}

/**
 * 判断图层出入点用的时刻（runtime.template.js 里有同样的一份）。成片两端都渲染，末帧恰好在 t = duration：
 * 区间左闭右开，到时长为止的图层会在这一帧全部消失，所以末帧的出入点按结束前一瞬判断。转场除外，它的末帧要让出全透明画面。
 */
export function seenAt(doc: { category: AnimationDoc['category']; duration: number }, outer: number): number {
  return doc.category !== 'transition' && outer >= doc.duration ? doc.duration - 1e-4 : outer;
}

export function childTime(group: Group, t: number, ease: EaseEval): number {
  return group.remap ? sampleTrack(group.remap, 0, t, ease) : t - (group.offset ?? 0);
}

export function insideClock(path: readonly Group[], outer: number, ease: EaseEval): number {
  return path.reduce((t, g) => childTime(g, t, ease), outer);
}

/** 平移有精确逆；重映射可能凝固、折返，选误差最小且离当前播放头最近的一帧。 */
export function outerForInside(path: readonly Group[], target: number, duration: number, fps: number, ease: EaseEval, current: number): number {
  if (!path.some((g) => g.remap)) return path.reduce((t, g) => t + (g.offset ?? 0), target);
  let best = current;
  let error = Infinity;
  for (let i = 0; i <= Math.ceil(duration * fps); i++) {
    const t = Math.min(duration, i / fps);
    const diff = Math.abs(insideClock(path, t, ease) - target);
    if (diff < error - 1e-9 || (Math.abs(diff - error) < 1e-9 && Math.abs(t - current) < Math.abs(best - current))) {
      best = t;
      error = diff;
    }
  }
  return best;
}
