// 链接读来源的局部属性值，不叠加父变换、路径位置、可见性或复制器延时。与 Worker 的 solveLink、readAt 对应。
import { childTime } from './composition-time';
import { propValue, type EaseEval } from './edit';
import { evalFormula, parseFormula, type FormulaProblem } from './formula';
import { docDuration, type ResolvedDoc, type ResolvedLayer } from './resolve';
import { ANIM_PROPS, linkSources, type AnimProp, type AnyLink, type FormulaLink, type Layer } from './schema';

/** 候选来源如果已经间接跟随目标，就不能再连回去。 */
export function canLink(layers: readonly Layer[], id: string, prop: AnimProp, source: Layer, from: AnimProp): boolean {
  const byId = new Map(layers.map((l) => [l.id, l]));
  const seen = new Set<string>();
  const wait: [Layer, AnimProp][] = [[source, from]];
  for (let at = wait.pop(); at; at = wait.pop()) {
    const [l, p] = at;
    const key = `${l.id}.${p}`;
    if (l.id === id && p === prop) return false;
    if (seen.has(key)) continue;
    seen.add(key);
    const link = l.links?.[p];
    for (const next of link ? linkSources(link) : []) {
      const layer = byId.get(next.source);
      if (!layer) return false;
      wait.push([layer, next.prop]);
    }
  }
  return true;
}

const parsed = new WeakMap<FormulaLink, ReturnType<typeof parseFormula>>();
function parse(link: FormulaLink): ReturnType<typeof parseFormula> {
  let out = parsed.get(link);
  if (!out) parsed.set(link, (out = parseFormula(link.formula, Object.keys(link.inputs))));
  return out;
}

type Report = (layer: string, prop: AnimProp, problem: FormulaProblem) => void;

/** 某一刻各图层的属性值，链接也算进去。back 是往前多少秒 */
function reader(doc: ResolvedDoc, outer: number, ease: EaseEval, localClocks: boolean, report?: Report) {
  const byId = new Map(doc.layers.map((l) => [l.id, l]));
  const times = new Map<string, number>();
  function time(l: ResolvedLayer, back: number): number {
    if (!localClocks || !l.parent) return outer - back;
    const cached = back === 0 ? times.get(l.id) : undefined;
    if (cached !== undefined) return cached;
    const parent = byId.get(l.parent)!;
    const t = time(parent, back);
    const local = parent.type === 'group' && parent.composite ? childTime(parent, t, ease) : t;
    if (back === 0) times.set(l.id, local);
    return local;
  }
  const done = new Map<string, number>();
  function solve(l: ResolvedLayer, prop: AnimProp, link: AnyLink, back: number): number {
    if (!('formula' in link)) {
      const v = value(byId.get(link.source)!, link.prop, back) * link.factor + link.offset;
      return Number.isFinite(v) ? v : 0;
    }
    const f = parse(link);
    const read = (name: string, more: number) => value(byId.get(link.inputs[name]!.source)!, link.inputs[name]!.prop, back + more);
    const v = f.ok ? evalFormula(f.root, time(l, back), read, (problem) => report?.(l.id, prop, problem)) : NaN;
    // 算不出来（除以零、负数开方）时用这条轨道原来的值
    return Number.isFinite(v) ? v : propValue(l, prop, time(l, back), ease);
  }
  function value(l: ResolvedLayer, prop: AnimProp, back = 0): number {
    const link = l.links?.[prop];
    if (!link) return propValue(l, prop, time(l, back), ease);
    if (back !== 0) return solve(l, prop, link, back);
    const key = `${l.id}.${prop}`;
    let v = done.get(key);
    if (v === undefined) done.set(key, (v = solve(l, prop, link, 0)));
    return v;
  }
  return value;
}

/** 一条属性在图层自己时钟的 t 时刻的值，链接也算进去；所有图层取同一个时刻 */
export const linkedValue = (doc: ResolvedDoc, l: ResolvedLayer, prop: AnimProp, t: number, ease: EaseEval): number => reader(doc, t, ease, false)(l, prop);

/** 一次求出这一帧的链接值，源文档和未链接轨道保持原样。 */
export function linkedFrame(doc: ResolvedDoc, outer: number, ease: EaseEval, localClocks = true): ResolvedDoc {
  if (!doc.layers.some((l) => l.links)) return doc;
  const value = reader(doc, outer, ease, localClocks);
  const layers = doc.layers.map((l) => {
    if (!l.links) return l;
    const props = { ...l.props };
    for (const p of ANIM_PROPS) if (l.links[p]) props[p] = value(l, p);
    return { ...l, props };
  });
  return { ...doc, layers };
}

export interface LinkProblem {
  layer: string;
  prop: AnimProp;
  /** 第一次出问题的时刻（整段动画的秒数） */
  t: number;
  problem: FormulaProblem;
}
/** 一次检查最多看这么多个时刻、这么多条算式 */
const CHECK_STEPS = 600;
const CHECK_FORMULAS = 20;

/** 整段动画里哪些算式有算不出来的时刻。按帧看，太长时隔几帧看一次。only 只查这一条 */
export function formulaProblems(doc: ResolvedDoc, ease: EaseEval, fps: number, only?: { layer: string; prop: AnimProp }): LinkProblem[] {
  const wanted = doc.layers
    .flatMap((l) => ANIM_PROPS.flatMap((prop) => {
      const link = l.links?.[prop];
      return link && 'formula' in link && (!only || (only.layer === l.id && only.prop === prop)) ? [{ l, prop }] : [];
    }))
    .slice(0, CHECK_FORMULAS);
  const found = new Map<string, LinkProblem>();
  if (wanted.length === 0) return [];
  const frames = Math.max(1, Math.round(docDuration(doc) * fps));
  const step = Math.max(1, Math.ceil(frames / CHECK_STEPS));
  for (let f = 0; f < frames && found.size < wanted.length; f += step) {
    const t = f / fps;
    const value = reader(doc, t, ease, true, (layer, prop, problem) => {
      const key = `${layer}.${prop}`;
      if (!found.has(key) && wanted.some((w) => w.l.id === layer && w.prop === prop)) found.set(key, { layer, prop, t, problem });
    });
    for (const w of wanted) if (!found.has(`${w.l.id}.${w.prop}`)) value(w.l, w.prop);
  }
  return [...found.values()];
}
