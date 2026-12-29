// 不读引擎和文件的检查。所有定位时间都是主合成的秒数；素材序号只用于用户界面重链。
import type { ProjectMediaItem } from '../project-media';
import { compositionPath, outerForInside } from './composition-time';
import { contactHash, staleContacts } from './contact-tracks';
import type { EaseEval } from './edit';
import { eventCues } from './event-cues';
import { docDuration } from './resolve';
import { MAIN_CAMERA, type AnimationDoc, type AnimSound, type Layer, type Perspective } from './schema';
import { cameraIdAt } from './shots';

export type QualityCode = 'slide' | 'float' | 'body' | 'weapon' | 'outside' | 'jump' | 'offset' | 'lostCue' | 'missing' | 'changed' | 'stale';
export interface QualityIssue {
  code: QualityCode;
  at: number;
  until?: number;
  layer?: string;
  other?: string;
  sound?: string;
  media?: number;
  /** 音效偏移为毫秒，脚滑和浮空为格。 */
  amount?: number;
  repair?: { type: 'sound'; at: number } | { type: 'plant' } | { type: 'ground'; y: number };
}

export const observed = (code: QualityCode) => code === 'missing' || code === 'changed' || code === 'offset' || code === 'lostCue' || code === 'stale';
export interface QualityRange { from: number; to: number }
const within = (t: number, r: QualityRange) => t >= r.from && t <= r.to;
export const hasSolo = (doc: AnimationDoc) => doc.layers.some((l) => l.solo && l.type !== 'cell' && l.type !== 'bone' && !(l.type === 'image' && l.referenceOnly));

function audible(doc: AnimationDoc, s: AnimSound): boolean {
  const track = doc.audioTracks?.[(s.track ?? 1) - 1];
  return !s.muted && s.gain > 0 && !track?.muted && track?.gain !== 0 && (!doc.audioTracks?.some((a) => a.solo) || !!track?.solo);
}

/** 只查带编排数据的原始组与明确相同的事件 ID，不猜测哪一声来自附近的动作。 */
function checkEvents(doc: AnimationDoc, fps: number, range: QualityRange, issues: QualityIssue[]) {
  const sounds = new Map(doc.sounds.map((s) => [s.id, s]));
  const markers = new Map(doc.markers?.map((m) => [m.id, m.t]));
  const solo = hasSolo(doc);
  for (const l of doc.layers) {
    if (l.hidden) continue;
    if ((l.type === 'player' || l.type === 'entity') && l.contacts?.spans.length) {
      const path = compositionPath(doc, l.parent ?? null);
      if (path.some((p) => p.hidden || p.remap) || (solo && !l.solo && !path.some((p) => p.solo))) continue;
      const shift = path.reduce((n, p) => n + (p.offset ?? 0), 0);
      const old = staleContacts(doc, l.id);
      const first = old.filter((s) => s.from + shift < range.to && s.to + shift > range.from).sort((a, b) => a.from - b.from)[0];
      if (first) issues.push({ code: 'stale', layer: l.id, at: Math.max(range.from, first.from + shift), until: Math.min(range.to, first.to + shift) });
      // 旧地形上的脚步声没有可靠的对齐时刻。已手调过音量等属性时也只报告，不给修正。
      const owner = 'ft-' + contactHash(l.id) + '-';
      for (const [id, t, signature] of l.contacts.sounds ?? []) {
        const at = Math.round((t + shift) * 1e4) / 1e4;
        const s = sounds.get(id);
        if (!id.startsWith(owner) || !s || !within(at, range) || !audible(doc, s) || Math.abs(s.at - at) * fps <= 1 + 1e-6) continue;
        if (old.some((span) => span.kind === 'sounds' && t >= span.from && t < span.to)) continue;
        const canMove = !l.locked && !path.some((p) => p.locked) && contactHash({ ...s, at }) === signature;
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
      const canMove = !l.locked && s.sound === cue.sound && !s.offset && !s.duration && !s.fadeIn && !s.fadeOut && (!plan.markers || markers.get(id) === at);
      issues.push({
        code: 'offset', at, layer: l.id, sound: id, amount: Math.round((s.at - at) * 1000),
        ...(canMove && { repair: { type: 'sound' as const, at } }),
      });
    }
  }
}

type Group = Extract<Layer, { type: 'group' }>;
function checkCamera(doc: AnimationDoc, fps: number, range: QualityRange, issues: QualityIssue[]) {
  const duration = docDuration(doc);
  const solo = hasSolo(doc);
  const track = (camera: Perspective, group?: Group, cameraId = MAIN_CAMERA, shift = 0) => {
    const keys = camera.motion?.keys;
    if (!keys) return;
    for (let i = 1; i < keys.length; i++) {
      const a = keys[i - 1]!, b = keys[i]!;
      const from = a.t + shift, at = b.t + shift;
      const frames = (at - from) * fps;
      if (!within(at, range) || from < 0 || frames > 2.01 || (doc.cutTime !== null && from <= doc.cutTime && at >= doc.cutTime)) continue;
      if (group && (a.t < (group.from ?? 0) || b.t >= (group.to ?? Infinity) || cameraIdAt(group, from, duration) !== cameraId || cameraIdAt(group, at, duration) !== cameraId)) continue;
      const angle = Math.max(...(['pitch', 'yaw', 'roll', 'orbit'] as const).map((p) => Math.abs(a[p] - b[p])));
      const travel = Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
      const dt = Math.max(1, frames);
      if (angle / dt < 25 && travel / dt < 420 && Math.abs(a.fov - b.fov) / dt < 15) continue;
      issues.push({ code: 'jump', at, ...(group && { layer: group.id }) });
    }
  };
  if (doc.camera.type === 'perspective') track(doc.camera);
  for (const l of doc.layers) {
    if (l.type !== 'group' || !l.camera || l.hidden || (solo && !l.solo)) continue;
    const path = compositionPath(doc, l.parent ?? null);
    if (path.some((p) => p.hidden || p.remap)) continue;
    const shift = path.reduce((n, p) => n + (p.offset ?? 0), 0);
    track(l.camera, l, MAIN_CAMERA, shift);
    for (const c of l.shots?.cameras ?? []) track(c.camera, l, c.id, shift);
  }
}

export function timelineIssues(doc: AnimationDoc, fps: number, range: QualityRange): QualityIssue[] {
  const issues: QualityIssue[] = [];
  checkEvents(doc, fps, range, issues);
  checkCamera(doc, fps, range, issues);
  return issues;
}

/** 工程素材始终检查整片，只定位到最早的正式引用。封面版本、仅供参考的图像和已静音的声音不参与。 */
export function mediaIssues(doc: AnimationDoc, fps: number, ease: EaseEval, items: readonly ProjectMediaItem[]): QualityIssue[] {
  const layers = new Map(doc.layers.map((l) => [l.id, l]));
  const sounds = new Map(doc.sounds.map((s, index) => [s.id ?? 'sound-' + (index + 1), s]));
  const duration = docDuration(doc);
  const starts = new Map<string, number>();
  const start = (l: Layer) => {
    if (!starts.has(l.id)) {
      const path = compositionPath(doc, l.parent ?? null);
      const at = outerForInside(path, l.from ?? 0, duration, fps, ease, 0);
      starts.set(l.id, Math.max(0, Math.min(at, duration)));
    }
    return starts.get(l.id)!;
  };
  const issues: QualityIssue[] = [];
  for (const [media, item] of items.entries()) {
    if (item.previewOnly || (item.status !== 'missing' && item.status !== 'changed')) continue;
    let first: QualityIssue | undefined;
    for (const use of item.uses) {
      if (use.coverVersion) continue;
      const l = use.layerId && layers.get(use.layerId);
      const s = use.soundId && sounds.get(use.soundId);
      if (l && (l.hidden || (l.type === 'image' && l.referenceOnly))) continue;
      if (s && !audible(doc, s)) continue;
      const at = l ? start(l) : s ? Math.min(duration, s.at) : 0;
      if (!first || first.at > at) first = { code: item.status, at, media, ...(l && { layer: l.id }), ...(s && s.id && { sound: s.id }) };
    }
    if (first) issues.push(first);
  }
  return issues;
}
