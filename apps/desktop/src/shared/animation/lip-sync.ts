// 将局部音量和频带建议写成普通的嘴部关键帧。只有人工点选的玩家、时间段和这两个属性会变。
import { hasRemap, type Span, type Speaker, type Viseme } from './dialogue';
import { KEY_EPSILON, keysOf, round, sampleTrack, type EaseEval, type ResolvedTrack } from './edit';
import { docDuration, resolveShared, timeShifts } from './resolve';
import { motionClipEnd } from './motion-math';
import type { MouthShape, Phoneme } from './phonemes';
import { isKeyed, isParamRef, MAX_ANIMATION_DURATION, MAX_KEYS, type AnimationDoc, type Keyframe } from './schema';

const MOUTH = ['mouthOpen', 'mouthWide'] as const;
type Mouth = (typeof MOUTH)[number];
export interface MouthFrame { t: number; mouthOpen: number; mouthWide: number }
interface GuidedFrame extends MouthFrame { phoneme?: Phoneme; anchor?: boolean }
interface Key { t: number; v: number }
interface Point extends Key { required: boolean }
interface Line extends Span { hint?: Viseme | undefined }
export type LipRequest = ({ player: string } | { captions: readonly string[] }) & { phonemes?: readonly Phoneme[] };
type LipError = 'range' | 'selection' | 'speaker' | 'remap' | 'locked' | 'bound' | 'budget' | 'loop' | 'motion' | 'noHints';
export type LipResult = { doc: AnimationDoc; ids: string[]; generated: number; protected: number; reduced: boolean; hints?: number } | { error: LipError };

/** 只在有声音的地方应用提示，人工闭唇（m / b / p）始终优先。 */
export function shapeAt(frame: MouthFrame, hint?: MouthShape): MouthFrame {
  const { mouthOpen: open, t } = frame;
  if (open <= 0 || hint === 'm') return { t, mouthOpen: 0, mouthWide: 0 };
  if (!hint) return frame;
  const [height, width] = ({
    a: [1.25, 0.1], i: [0.5, 0.72], o: [0.85, -0.54], u: [0.42, -0.88],
    f: [0.24, 0.18], s: [0.18, 0.46], l: [0.57, 0.25],
  } as const)[hint];
  return { t, mouthOpen: Math.min(1, open * height), mouthWide: width * Math.min(1, open * 4) };
}

/**
 * 先把主时间轴标签对齐到分析帧。短音可能完全落在两个采样点之间，给它补一个使用邻近音量的中点。
 * 闭唇单独保留两端。其它相邻音素直接过渡，避免每个音素都先闭口再张开。
 */
function guidedFrames(frames: readonly MouthFrame[], range: Span, phonemes: readonly Phoneme[]): readonly GuidedFrame[] {
  if (!phonemes.length) return frames;
  let index = 0;
  const tagged: GuidedFrame[] = frames.map((f) => {
    while (index < phonemes.length && phonemes[index]!.to <= f.t) index++;
    const phoneme = phonemes[index];
    return phoneme && f.t >= phoneme.from ? { ...f, phoneme } : f;
  });
  let near = 0;
  for (const phoneme of phonemes) {
    const from = Math.max(range.from, phoneme.from);
    const to = Math.min(range.to, phoneme.to);
    if (to <= from) continue;
    const times = phoneme.shape === 'm' && to - from >= KEY_EPSILON ? [from, to] : [(from + to) / 2];
    for (const t of times) {
      while (near + 1 < frames.length && Math.abs(frames[near + 1]!.t - t) < Math.abs(frames[near]!.t - t)) near++;
      tagged.push({ ...frames[near]!, t, phoneme, anchor: true });
    }
  }
  const ordered: GuidedFrame[] = [];
  for (const f of tagged.sort((a, b) => a.t - b.t)) {
    const prev = ordered.at(-1);
    if (!prev || f.t - prev.t >= KEY_EPSILON) ordered.push(f);
    else if (f.anchor && (!prev.anchor || f.phoneme?.shape === 'm')) ordered[ordered.length - 1] = f;
  }
  return ordered;
}

/** 先留区间端点和静音边缘，再逐次拆分直线插值误差最大的区间。不能保全闭口时整次拒绝。 */
function simplify(points: Point[], budget: number) {
  const picked = new Set<number>();
  const pending: { start: number; end: number; split: number; delta: number }[] = [];
  const segment = (start: number, end: number) => {
    const a = points[start]!;
    const b = points[end]!;
    let delta = 0.04;
    let split = -1;
    for (let i = start + 1; i < end; i++) {
      const k = points[i]!;
      const error = Math.abs(k.v - (a.v + (b.v - a.v) * (k.t - a.t) / (b.t - a.t)));
      if (error > delta) { delta = error; split = i; }
    }
    if (split >= 0) pending.push({ start, end, split, delta });
  };
  let start = 0;
  points.forEach((p, i) => {
    if (!p.required && i !== 0 && i + 1 < points.length) return;
    picked.add(i);
    if (i) segment(start, i);
    start = i;
  });
  if (picked.size > budget) return null;
  while (pending.length && picked.size < budget) {
    let best = 0;
    for (let j = 1; j < pending.length; j++) if (pending[j]!.delta > pending[best]!.delta) best = j;
    const { start, end, split } = pending.splice(best, 1)[0]!;
    picked.add(split);
    segment(start, split);
    segment(split, end);
  }
  return { keys: points.flatMap((p, i) => picked.has(i) ? [{ t: p.t, v: p.v }] : []), reduced: pending.length > 0 };
}

/** 定时提示只影响选中的角色和可见区间，在标注之外仍使用整句提示或本地分析结果。 */
function samples(frames: readonly GuidedFrame[], lines: readonly Line[], shift: number, used: Set<Phoneme>): GuidedFrame[] {
  const out: GuidedFrame[] = [];
  let index = 0;
  const put = (frame: GuidedFrame) => {
    const t = round(frame.t - shift, 8);
    const prev = out.at(-1);
    if (prev && t - prev.t < KEY_EPSILON) return;
    out.push({ ...frame, t });
  };
  for (const line of lines) {
    put({ t: line.from, mouthOpen: 0, mouthWide: 0 });
    while (index < frames.length && frames[index]!.t < line.to) {
      const f = frames[index++]!;
      if (f.t < line.from + KEY_EPSILON || f.t > line.to - KEY_EPSILON) continue;
      if (f.phoneme) used.add(f.phoneme);
      const shape = shapeAt(f, f.phoneme?.shape ?? line.hint);
      put(f.anchor ? { ...shape, anchor: true } : shape);
    }
    put({ t: line.to, mouthOpen: 0, mouthWide: 0 });
  }
  return out;
}

/** 保留人工指定的嘴形、开口峰值和静音边缘。无法装下时不丢提示，交给调用方报告。 */
function requiredPoints(frames: readonly GuidedFrame[]): Set<number> {
  const keep = new Set<number>();
  let peak = -1;
  for (const [i, frame] of frames.entries()) {
    if (frame.anchor) keep.add(i);
    if (frame.mouthOpen > 0) {
      if (peak < 0 || frame.mouthOpen > frames[peak]!.mouthOpen) peak = i;
    } else {
      if (peak >= 0) { keep.add(peak); peak = -1; }
      if (frames[i - 1]?.mouthOpen || frames[i + 1]?.mouthOpen) keep.add(i);
    }
  }
  return keep;
}

function rebuild(player: Speaker, prop: Mouth, resolved: ResolvedTrack | undefined, frames: readonly MouthFrame[], required: ReadonlySet<number>, spans: Span[], ease: EaseEval) {
  const source = player.props[prop];
  const prior = player.lipSync?.[prop] ?? [];
  const original = new Map(prior.map((k) => [k.t, k.v]));
  const inside = (t: number) => spans.some((r) => t >= r.from - 1e-8 && t <= r.to + 1e-8);
  const all = keysOf(source);
  // 改过数值、时间、绑定或缓动，或者从前就手调过的键，都不再算自动键。
  const auto = (k: Keyframe): k is Key => k.ease === undefined && typeof k.v === 'number' && original.get(k.t) === k.v;
  const retained = all.filter((k) => !inside(k.t) || !auto(k));
  const manual = retained.filter((k) => !auto(k));
  // 保留被手动删除的时刻。删后再次、反复重算都不在原时刻偷偷补键。
  const current = new Set(all.map((k) => k.t));
  const removed = prior.filter((k) => !current.has(k.t));
  const reserved = [...retained, ...removed];
  const points: Point[] = [];
  const first = spans[0]!.from;
  const last = spans.at(-1)!.to;
  const preserveBefore = typeof source === 'number' || manual.some((k) => k.t < first);
  const preserveAfter = typeof source === 'number' || manual.some((k) => k.t > last);
  frames.forEach((f, i) => {
    if (reserved.some((k) => Math.abs(k.t - f.t) < KEY_EPSILON)) return;
    const edge = spans.some((r) => Math.abs(r.from - f.t) < KEY_EPSILON || Math.abs(r.to - f.t) < KEY_EPSILON);
    const preserve = (i === 0 && preserveBefore) || (i === frames.length - 1 && preserveAfter);
    const v = preserve ? sampleTrack(resolved, 0, f.t, ease) : f[prop];
    const limit = Math.min(1, Math.max(prop === 'mouthOpen' ? 0 : -1, v));
    const adjacent = manual.some((k) => k.t > (frames[i - 1]?.t ?? -Infinity) && k.t < (frames[i + 1]?.t ?? Infinity));
    points.push({ t: f.t, v: round(limit), required: edge || required.has(i) || adjacent });
  });
  const unchanged = retained.filter(auto);
  const result = simplify(points, MAX_KEYS - Math.max(retained.length, unchanged.length + removed.length));
  if (!result || !result.keys.length) return null;
  const byTime = (a: { t: number }, b: { t: number }) => a.t - b.t;
  return {
    keys: [...retained, ...result.keys].sort(byTime),
    reference: [...removed, ...unchanged, ...result.keys].sort(byTime),
    generated: result.keys.length,
    protected: manual.filter((k) => inside(k.t)).length + removed.filter((k) => inside(k.t)).length,
    reduced: result.reduced,
  };
}

/** 输入原始存储文档。按说话人分组，平移合成时刻，所有轨道一起检查预算，一次提交。 */
export function fitSpeech(doc: AnimationDoc, frames: readonly MouthFrame[], range: Span, request: LipRequest, ease: EaseEval): LipResult {
  if (!(range.from >= 0 && range.from < range.to && range.to <= docDuration(doc)) || !frames.length) return { error: 'range' };
  const byId = new Map(doc.layers.map((l) => [l.id, l]));
  const shifts = timeShifts(doc);
  const lines = new Map<string, Line[]>();
  if ('player' in request) lines.set(request.player, [range]);
  else {
    for (const id of new Set(request.captions)) {
      const text = byId.get(id);
      if (text?.type !== 'text') return { error: 'selection' };
      if (hasRemap(doc, text)) return { error: 'remap' };
      const offset = shifts.get(id) ?? 0;
      const from = Math.max(range.from, (text.from ?? 0) + offset);
      const to = Math.min(range.to, text.to === undefined ? range.to : text.to + offset);
      if (!(from < to)) continue;
      const actor = text.dialogue?.speaker;
      if (!actor) return { error: 'speaker' };
      const prior = lines.get(actor) ?? [];
      prior.push({ from, to, hint: text.dialogue?.hint });
      lines.set(actor, prior);
    }
  }
  if (!lines.size) return { error: 'selection' };
  const guided = guidedFrames(frames, range, request.phonemes ?? []);
  const used = new Set<Phoneme>();
  const resolved = resolveShared(doc);
  const changes = new Map<string, Speaker>();
  let generated = 0;
  let protectedCount = 0;
  let reduced = false;
  for (const [id, input] of lines) {
    const player = byId.get(id);
    if (player?.type !== 'player') return { error: 'speaker' };
    if (player.locked) return { error: 'locked' };
    if (hasRemap(doc, player)) return { error: 'remap' };
    const shift = shifts.get(id) ?? 0;
    const visible = { from: Math.max(range.from, shift), to: Math.min(range.to, MAX_ANIMATION_DURATION + shift) };
    for (let parent: AnimationDoc['layers'][number] | undefined = player; parent; parent = parent.parent ? byId.get(parent.parent) : undefined) {
      const offset = shifts.get(parent.id) ?? 0;
      if (parent.from !== undefined) visible.from = Math.max(visible.from, parent.from + offset);
      if (parent.to !== undefined) visible.to = Math.min(visible.to, parent.to + offset);
      if (parent.type === 'group' && parent.composite && parent.length !== undefined) visible.to = Math.min(visible.to, offset + (parent.offset ?? 0) + parent.length);
    }
    const active: Line[] = [];
    for (const line of input.sort((a, b) => a.from - b.from)) {
      const from = Math.max(visible.from, line.from);
      const to = Math.min(visible.to, line.to);
      if (to - from < 2 * KEY_EPSILON) continue;
      const prev = active.at(-1);
      if (prev && prev.to >= from && line.hint === prev.hint) prev.to = Math.max(prev.to, to);
      else if (!prev || prev.to < to) active.push({ from: Math.max(from, prev?.to ?? 0), to, hint: line.hint });
    }
    if (!active.length) return { error: 'range' };
    const spans = active.map((r) => ({ from: r.from - shift, to: r.to - shift }));
    // 动作实例在普通属性之后混合，不能让界面承诺的闭口被另一条正在播放的嘴部曲线覆盖。
    if (player.motionClips?.some((o) => !o.off && o.weight > 0 && (!o.mask || o.mask.includes('face'))
      && (o.tracks.mouthOpen || o.tracks.mouthWide)
      && spans.some((r) => r.to > o.at && (o.fadeOut === 0 || r.from < motionClipEnd(o))))) return { error: 'motion' };
    const local = samples(guided, active, shift, used);
    const anchors = requiredPoints(local);
    const resolvedProps = resolved.layers.find((l) => l.id === id)!.props;
    const next = { ...player, props: { ...player.props }, expression: player.expression ?? { brows: false }, lipSync: { mouthOpen: [] as Key[], mouthWide: [] as Key[] } };
    for (const prop of MOUTH) {
      const source = player.props[prop];
      if (player.links?.[prop] || isParamRef(source)) return { error: 'bound' };
      if (isKeyed(source) && source.loop) return { error: 'loop' };
      const result = rebuild(player, prop, resolvedProps[prop], local, anchors, spans, ease);
      if (!result) return { error: 'budget' };
      next.props[prop] = { keys: result.keys };
      next.lipSync[prop] = result.reference;
      generated += result.generated;
      protectedCount += result.protected;
      reduced ||= result.reduced;
    }
    changes.set(id, next);
  }
  if (request.phonemes?.length && !used.size) return { error: 'noHints' };
  return { doc: { ...doc, layers: doc.layers.map((l) => changes.get(l.id) ?? l) }, ids: [...changes.keys()], generated, protected: protectedCount, reduced,
    ...(request.phonemes?.length && { hints: used.size }) };
}
