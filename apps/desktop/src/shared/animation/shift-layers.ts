// 在时间上整条平移图层（docs/animation-editor.md 6.4）：时间轴里拖图层条用。
// 文档是编辑器看到的那份（时刻都按当前打开的合成算，见 composition-time.ts）。
import { cloneJson } from './share';
import { timeShifts } from './resolve';
import { groupKeys } from './shots';
import { descendants } from './layers';
import { isKeyed, MAX_ANIMATION_DURATION, type AnimationDoc, type Layer } from './schema';

export interface ShiftOptions {
  /** 正在编辑的合成（没有就是主时间轴） */
  inside: string | null;
  /** 这一层时间轴的时长 */
  duration: number;
  /** 一帧多长：右边至少留一帧在时间轴里 */
  frame: number;
  /** 关键帧和里面的内容一起走；关着时只移动出现区间 */
  contents: boolean;
}

/**
 * 实际会动的图层：普通的组只是文件夹，里面的图层跟着走；整组合成有自己的时间轴，改它的偏移，里面的不用动；
 * 锁定的不动。空对象是变换的父级，不带子图层走。
 */
export function shiftTargets(doc: Pick<AnimationDoc, 'layers'>, ids: readonly string[]): string[] {
  const byId = new Map(doc.layers.map((l) => [l.id, l]));
  const out = new Set<string>();
  const add = (id: string) => {
    const l = byId.get(id);
    if (!l) return;
    if (!l.locked) out.add(id);
    if (l.type === 'group' && !l.composite) for (const c of doc.layers) if (c.parent === id) add(c.id);
  };
  for (const id of ids) add(id);
  // 整组合成在动的时候，里面选中的图层已经跟着走了，不再动第二次
  for (const id of [...out]) {
    const l = byId.get(id)!;
    if (l.type === 'group' && l.composite) for (const c of descendants(doc, id)) out.delete(c);
  }
  return [...out];
}

const trackTimes = (l: Layer): number[] => [
  ...Object.values(l.props).flatMap((p) => (isKeyed(p) ? p.keys.map((k) => k.t) : [])),
  ...(l.type === 'player' || l.type === 'entity' ? [...(l.motionClips ?? []), ...(l.overlays ?? [])].map((o) => o.at) : []),
  ...(l.type === 'group' ? groupKeys(l).map((k) => k.t) : []),
];

/**
 * 能移动多少（秒）：开头和关键帧不早于 0，开头不晚于最后一帧。关键帧可以移到时长之后——那一段看不见，但没有丢，移回来还在。
 * 几个图层一起动时取最紧的，彼此的间隔不变。
 */
export function shiftRange(doc: AnimationDoc, targets: readonly string[], { inside, duration, frame, contents }: ShiftOptions): { min: number; max: number } {
  const shifts = timeShifts(doc, inside);
  let min = -Infinity;
  let max = Infinity;
  for (const id of targets) {
    const l = doc.layers.find((x) => x.id === id);
    if (!l) continue;
    // 存储的时刻不能是负数、不能超过上限，看到的时刻差一个平移
    const base = shifts.get(id) ?? 0;
    const start = l.from ?? 0;
    const times = contents ? trackTimes(l) : [];
    min = Math.max(min, Math.max(0, base) - start, ...times.map((t) => base - t));
    max = Math.min(max, duration - frame - start, ...[l.to ?? 0, ...times].map((t) => base + MAX_ANIMATION_DURATION - t));
    if (contents && l.type === 'group' && l.composite && !l.remap) {
      min = Math.max(min, -MAX_ANIMATION_DURATION - (l.offset ?? 0));
      max = Math.min(max, MAX_ANIMATION_DURATION - (l.offset ?? 0));
    }
  }
  return { min: Math.min(0, min), max: Math.max(0, max) };
}

/** 把 targets（shiftTargets 的结果）平移 dt 秒，夹在 shiftRange 里。没有动就返回 null */
export function shiftLayers(doc: AnimationDoc, targets: readonly string[], dt: number, options: ShiftOptions): AnimationDoc | null {
  const { min, max } = shiftRange(doc, targets, options);
  const by = Math.min(max, Math.max(min, dt));
  if (targets.length === 0 || Math.abs(by) < 1e-9) return null;
  const next = cloneJson(doc);
  const ids = new Set(targets);
  let shifts: Map<string, number> | undefined;
  for (const l of next.layers) {
    if (!ids.has(l.id)) continue;
    const from = (l.from ?? 0) + by;
    // 回到最开头就是“没设开头”，和没动过一样
    if (from < 1e-9) delete l.from;
    else l.from = from;
    // 没设结尾的一直到最后，移动后仍然到最后
    if (l.to !== undefined) l.to += by;
    if (!options.contents) continue;
    if (l.type === 'player' || l.type === 'entity') {
      for (const o of l.motionClips ?? []) o.at += by;
      for (const o of l.overlays ?? []) o.at += by;
    }
    for (const p of Object.values(l.props)) if (isKeyed(p)) for (const k of p.keys) k.t += by;
    // 连同口型自动键的基准一起平移。被手动删掉的键也有基准，过界的不能挡住其余键移动。
    if (l.type === 'player' && l.lipSync) {
      shifts ??= timeShifts(doc, options.inside);
      const base = shifts.get(l.id) ?? 0;
      for (const prop of ['mouthOpen', 'mouthWide'] as const) {
        l.lipSync[prop] = l.lipSync[prop].map((k) => ({ t: k.t + by, v: k.v }))
          .filter((k) => k.t >= base && k.t <= base + MAX_ANIMATION_DURATION);
      }
    }
    if (l.type !== 'group' || !l.composite) continue;
    for (const k of groupKeys(l)) k.t += by;
    if (!l.remap) {
      const offset = (l.offset ?? 0) + by;
      if (Math.abs(offset) < 1e-9) delete l.offset;
      else l.offset = offset;
    }
  }
  return next;
}
