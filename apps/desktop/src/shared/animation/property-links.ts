// 链接读来源的局部属性值，不叠加父变换、路径位置、可见性或复制器延时。与 Worker 的 placeLink 对应。
import { childTime } from './composition-time';
import { propValue, type EaseEval } from './edit';
import type { ResolvedDoc, ResolvedLayer } from './resolve';
import { ANIM_PROPS, type AnimProp, type Layer } from './schema';

/** 候选来源如果已经间接跟随目标，就不能再连回去。 */
export function canLink(layers: readonly Layer[], id: string, prop: AnimProp, source: Layer, from: AnimProp): boolean {
  for (let i = 0; i <= layers.length * ANIM_PROPS.length; i++) {
    if (source.id === id && from === prop) return false;
    const link = source.links?.[from];
    if (!link) return true;
    const next = layers.find((l) => l.id === link.source);
    if (!next) return false;
    source = next;
    from = link.prop;
  }
  return false;
}

/** 一次求出这一帧的链接值，源文档和未链接轨道保持原样。 */
export function linkedFrame(doc: ResolvedDoc, outer: number, ease: EaseEval, localClocks = true): ResolvedDoc {
  if (!doc.layers.some((l) => l.links)) return doc;
  const layers = doc.layers.map((l) => (l.links ? { ...l, props: { ...l.props } } : l));
  const byId = new Map(layers.map((l) => [l.id, l]));
  const times = new Map<string, number>();
  function time(l: ResolvedLayer): number {
    if (!localClocks || !l.parent) return outer;
    const cached = times.get(l.id);
    if (cached !== undefined) return cached;
    const parent = byId.get(l.parent)!;
    const t = time(parent);
    const local = parent.type === 'group' && parent.composite ? childTime(parent, t, ease) : t;
    times.set(l.id, local);
    return local;
  }
  const done = new Set<string>();
  function value(l: ResolvedLayer, prop: AnimProp): number {
    const link = l.links?.[prop];
    if (!link) return propValue(l, prop, time(l), ease);
    const key = `${l.id}.${prop}`;
    if (!done.has(key)) {
      const v = value(byId.get(link.source)!, link.prop) * link.factor + link.offset;
      l.props[prop] = Number.isFinite(v) ? v : 0;
      done.add(key);
    }
    return l.props[prop] as number;
  }
  for (const l of layers) if (l.links) for (const p of ANIM_PROPS) if (l.links[p]) value(l, p);
  return { ...doc, layers };
}
