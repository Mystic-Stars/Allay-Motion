// 不读引擎和文件的检查。所有定位时间都是主合成的秒数；素材序号只用于用户界面重链。
import type { ProjectMediaItem } from '../project-media';
import { childTime, compositionPath } from './composition-time';
import { contactHash, staleContacts } from './contact-tracks';
import type { EaseEval } from './edit';
import { eventCues } from './event-cues';
import { docDuration } from './resolve';
import { MAIN_CAMERA, type AnimationDoc, type AnimSound, type Layer, type Perspective } from './schema';
import { cameraIdAt } from './shots';

export const QUALITY_CODES = ['slide', 'float', 'body', 'weapon', 'outside', 'jump', 'flash', 'offset', 'lostCue', 'missing', 'changed', 'stale'] as const;
export type QualityCode = typeof QUALITY_CODES[number];
export interface QualityIssue {
  code: QualityCode;
  at: number;
  until?: number;
  layer?: string;
  other?: string;
  sound?: string;
  media?: number;
  /** 音效偏移为毫秒，浮空为格。 */
  amount?: number;
  /** 检查动画中的局部修改。踩实会在目标区间前后各渐变最多 0.12 秒，影响区间另列。 */
  repair?: { type: 'sound'; at: number } | { type: 'plant'; from: number; to: number; affected: QualityRange } | { type: 'ground'; y: number };
}

export const observed = (code: QualityCode) => code === 'missing' || code === 'changed' || code === 'offset' || code === 'lostCue' || code === 'stale';
export interface QualityRange { from: number; to: number }
const within = (t: number, r: QualityRange) => t >= r.from && t < r.to;
export const hasSolo = (doc: AnimationDoc) => doc.layers.some((l) => l.solo && l.type !== 'cell' && l.type !== 'bone' && !(l.type === 'image' && l.referenceOnly));

function audible(doc: AnimationDoc, s: AnimSound): boolean {
  const track = doc.audioTracks?.[(s.track ?? 1) - 1];
  return !s.muted && s.gain > 0 && !track?.muted && track?.gain !== 0 && (!doc.audioTracks?.some((a) => a.solo) || !!track?.solo);
}

/** 父图层即使不是整组合成，出入点、独显、隐藏和锁定仍影响对子图层的判断。 */
function ancestors(l: Layer, byId: ReadonlyMap<string, Layer>) {
  const chain: Layer[] = [];
  for (let p = l.parent; p && chain.length < byId.size; ) {
    const parent = byId.get(p);
    if (!parent) break;
    chain.unshift(parent);
    p = parent.parent;
  }
  return chain;
}

/** 所有整组合成逐级换算，返回图层时钟，处在任意上级出入点以外时返回 null。 */
export function qualityClock(parents: readonly Layer[], l: Layer, outer: number, ease: EaseEval): number | null {
  let t = outer;
  for (const p of parents) {
    if (p.hidden || t < (p.from ?? 0) || t >= (p.to ?? Infinity)) return null;
    if (p.type === 'group' && p.composite) {
      t = childTime(p, t, ease);
      if (p.length !== undefined && (t < 0 || t >= p.length)) return null;
    }
  }
  return l.hidden || t < (l.from ?? 0) || t >= (l.to ?? Infinity) ? null : t;
}

/** 只查带编排数据的原始组与明确相同的事件 ID，不猜测哪一声来自附近的动作。 */
function checkEvents(doc: AnimationDoc, fps: number, range: QualityRange, issues: QualityIssue[]) {
  const sounds = new Map(doc.sounds.map((s) => [s.id, s]));
  const byId = new Map(doc.layers.map((l) => [l.id, l]));
  const markers = new Map(doc.markers?.map((m) => [m.id, m.t]));
  const solo = hasSolo(doc);
  for (const l of doc.layers) {
    if (l.hidden) continue;
    if ((l.type === 'player' || l.type === 'entity') && l.contacts?.spans.length) {
      const parents = ancestors(l, byId);
      const path = compositionPath(doc, l.parent ?? null);
      if (parents.some((p) => p.hidden) || path.some((p) => p.remap) || (solo && !l.solo && !parents.some((p) => p.solo))) continue;
      const shift = path.reduce((n, p) => n + (p.offset ?? 0), 0);
      const old = staleContacts(doc, l.id);
      const spans = old.filter((s) => s.from + shift < range.to && s.to + shift > range.from).sort((a, b) => a.from - b.from);
      let previous: QualityIssue | undefined;
      for (const span of spans) {
        const at = Math.max(range.from, span.from + shift), until = Math.min(range.to, span.to + shift);
        if (previous && previous.until !== undefined && at <= previous.until) previous.until = Math.max(previous.until, until);
        else {
          previous = { code: 'stale', layer: l.id, at, until };
          issues.push(previous);
        }
      }
      // 旧地形上的脚步声没有可靠的对齐时刻。已手调过音量等属性时也只报告，不给修正。
      const owner = 'ft-' + contactHash(l.id) + '-';
      for (const [id, t, signature] of l.contacts.sounds ?? []) {
        const at = Math.round((t + shift) * 1e4) / 1e4;
        const s = sounds.get(id);
        if (!id.startsWith(owner) || !s || !within(at, range) || !audible(doc, s) || Math.abs(s.at - at) * fps <= 1 + 1e-6) continue;
        if (old.some((span) => span.kind === 'sounds' && t >= span.from && t < span.to)) continue;
        const linked = l.contacts.spans.some((span) => span.kind === 'sounds' && t >= span.from && t < span.to);
        const canMove = linked && within(s.at, range) && !l.locked && !parents.some((p) => p.locked) && contactHash({ ...s, at }) === signature;
        issues.push({ code: 'offset', at, layer: l.id, sound: id, amount: Math.round((s.at - at) * 1000),
          ...(canMove && { repair: { type: 'sound' as const, at } }) });
      }
    }
    if (l.type !== 'group' || !l.eventSequence || l.parent || l.offset || (solo && !l.solo) || !/^event-\d{1,4}$/.test(l.id)) continue;
    const plan = l.eventSequence.plan;
    if (!plan.sound || !plan.gain || l.remap) continue;
    for (const cue of eventCues(plan)) {
      if (!cue.sound || !within(cue.at, range) || cue.at < (l.from ?? 0) || cue.at >= (l.to ?? Infinity)) continue;
      const id = l.id + '-' + cue.key;
      const at = cue.at;
      const s = sounds.get(id);
      if (!s) {
        issues.push({ code: 'lostCue', at, layer: l.id });
        continue;
      }
      if (!audible(doc, s) || Math.abs(s.at - at) * fps <= 1 + 1e-6) continue;
      // 用户改了标记、音效来源或裁剪时仍如实显示时差，但不替用户决定哪个时间为准。
      const canMove = !l.locked && within(s.at, range) && s.sound === cue.sound && !s.offset && !s.duration && !s.fadeIn && !s.fadeOut &&
        ((!plan.markers && !markers.has(id)) || markers.get(id) === at);
      issues.push({
        code: 'offset', at, layer: l.id, sound: id, amount: Math.round((s.at - at) * 1000),
        ...(canMove && { repair: { type: 'sound' as const, at } }),
      });
    }
  }
}

type Group = Extract<Layer, { type: 'group' }>;
function checkCamera(doc: AnimationDoc, fps: number, range: QualityRange, issues: QualityIssue[], ease: EaseEval) {
  const duration = docDuration(doc);
  const solo = hasSolo(doc);
  const byId = new Map(doc.layers.map((l) => [l.id, l]));
  const track = (camera: Perspective, group?: Group, cameraId = MAIN_CAMERA, shift = 0, parents: Layer[] = []) => {
    const keys = camera.motion?.keys;
    if (!keys) return;
    for (let i = 1; i < keys.length; i++) {
      const a = keys[i - 1]!, b = keys[i]!;
      const from = a.t + shift, at = b.t + shift;
      const frames = (at - from) * fps;
      if (!within(at, range) || from < 0 || frames > 2.01 || (doc.cutTime !== null && from <= doc.cutTime && at >= doc.cutTime)) continue;
      if (group && (qualityClock(parents, group, from, ease) === null || qualityClock(parents, group, at, ease) === null ||
        cameraIdAt(group, from, duration) !== cameraId || cameraIdAt(group, at, duration) !== cameraId ||
        group.shots?.cuts.some((cut) => cut.t > from && cut.t <= at && cut.camera !== cameraId))) continue;
      const angle = Math.max(...(['pitch', 'yaw', 'roll', 'orbit'] as const).map((p) => Math.abs(a[p] - b[p])));
      const travel = Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
      const dt = Math.max(1, frames);
      if (angle / dt < 25 && travel / dt < 420 && Math.abs(a.fov - b.fov) / dt < 15) continue;
      issues.push({ code: 'jump', at, ...(group && { layer: group.id }) });
    }
  };
  if (doc.camera.type === 'perspective') track(doc.camera);
  for (const l of doc.layers) {
    if (l.type !== 'group' || !l.camera || l.hidden) continue;
    const parents = ancestors(l, byId);
    if (parents.some((p) => p.hidden) || (solo && !l.solo && !parents.some((p) => p.solo))) continue;
    // 主动切到另一个机位本身不算问题。只提示中间机位在两帧内就切回原机位的闪切。
    const cuts = l.shots?.cuts ?? [];
    for (let i = 1; i + 1 < cuts.length; i++) {
      const prev = cuts[i - 1]!, cut = cuts[i]!, next = cuts[i + 1]!;
      if (prev.camera === cut.camera || next.camera !== prev.camera || !within(cut.t, range) || next.t >= duration) continue;
      if (doc.cutTime !== null && cut.t <= doc.cutTime && doc.cutTime <= next.t) continue;
      const first = Math.ceil(cut.t * fps), after = Math.ceil(next.t * fps);
      if (after - first > 2 || qualityClock(parents, l, cut.t, ease) === null || qualityClock(parents, l, next.t, ease) === null) continue;
      issues.push({ code: 'flash', at: cut.t, until: next.t, layer: l.id });
    }
    const path = compositionPath(doc, l.parent ?? null);
    if (path.some((p) => p.hidden || p.remap)) continue;
    const shift = path.reduce((n, p) => n + (p.offset ?? 0), 0);
    track(l.camera, l, MAIN_CAMERA, shift, parents);
    for (const c of l.shots?.cameras ?? []) track(c.camera, l, c.id, shift, parents);
  }
}

export function timelineIssues(doc: AnimationDoc, fps: number, range: QualityRange, ease: EaseEval): QualityIssue[] {
  const issues: QualityIssue[] = [];
  checkEvents(doc, fps, range, issues);
  checkCamera(doc, fps, range, issues, ease);
  if (doc.script?.code.trim()) for (const issue of issues) delete issue.repair;
  return issues;
}

/** 所有父级的出入点求交。重映射可能折返，按帧从片头查找第一次真正显示的时刻。 */
function firstShown(l: Layer, parents: readonly Layer[], duration: number, fps: number, ease: EaseEval): number | null {
  if (l.hidden || parents.some((p) => p.hidden)) return null;
  let t = 0, shift = 0;
  for (const p of parents) {
    t = Math.max(t, shift + (p.from ?? 0));
    if (p.type === 'group' && p.composite) {
      if (p.remap) {
        for (let i = Math.ceil(t * fps); i / fps < duration; i++) if (qualityClock(parents, l, i / fps, ease) !== null) return i / fps;
        return null;
      }
      shift += p.offset ?? 0;
    }
  }
  t = Math.max(t, shift + (l.from ?? 0));
  // 局部时刻经过多级平移时可能在入点前少一个浮点尾数。
  if (t < duration && qualityClock(parents, l, t, ease) !== null) return t;
  return t + 1e-9 < duration && qualityClock(parents, l, t + 1e-9, ease) !== null ? t + 1e-9 : null;
}

/** 工程素材始终检查整片。每个用到它的图层或音效都可定位，同一图层重复用同一项只列一次。 */
export function mediaIssues(doc: AnimationDoc, fps: number, ease: EaseEval, items: readonly ProjectMediaItem[]): QualityIssue[] {
  const layers = new Map(doc.layers.map((l) => [l.id, l]));
  const sounds = new Map(doc.sounds.map((s, index) => [s.id ?? 'sound-' + (index + 1), s]));
  const duration = docDuration(doc);
  const starts = new Map<string, number | null>();
  const start = (l: Layer) => {
    if (!starts.has(l.id)) {
      starts.set(l.id, firstShown(l, ancestors(l, layers), duration, fps, ease));
    }
    return starts.get(l.id) ?? null;
  };
  const issues: QualityIssue[] = [];
  for (const [media, item] of items.entries()) {
    if (item.previewOnly || (item.status !== 'missing' && item.status !== 'changed')) continue;
    const seen = new Set<string>();
    let unbound = false;
    for (const use of item.uses) {
      if (use.coverVersion) continue;
      const l = use.layerId && layers.get(use.layerId);
      const s = use.soundId && sounds.get(use.soundId);
      if (l && (l.hidden || (l.type === 'image' && l.referenceOnly))) continue;
      if (s && (!audible(doc, s) || s.at >= duration)) continue;
      if (!l && !s) { unbound = true; continue; }
      const location = l ? 'layer:' + l.id : 'sound:' + use.soundId;
      if (seen.has(location)) continue;
      const at = l ? start(l) : s ? s.at : null;
      if (at === null) continue;
      seen.add(location);
      issues.push({ code: item.status, at, media, ...(l && { layer: l.id }), ...(s && s.id && { sound: s.id }) });
    }
    if (!seen.size && unbound) issues.push({ code: item.status, at: 0, media });
  }
  return issues;
}
