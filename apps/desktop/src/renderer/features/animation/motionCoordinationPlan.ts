// 过渡和双人配对只调整实例。弹窗和提交使用同一份纯函数，提交前重新核对范围、冲突和时长。
import { z } from 'zod';
import { BUILTIN_CLIPS } from '../../../shared/animation/clip-library';
import { compositionPath } from '../../../shared/animation/composition-time';
import type { EaseEval } from '../../../shared/animation/edit';
import { appendMotionClip, editMotionClip, takesMotions, type MotionIssue, type MotionRole } from '../../../shared/animation/motion-clips';
import { motionChannels, motionClipEnd, motionPartOf } from '../../../shared/animation/motion-math';
import { addMarker } from '../../../shared/animation/markers';
import { isHumanoid } from '../../../shared/animation/roles';
import { LAYER_ID_RE, MAX_ANIMATION_DURATION, MAX_ANIMATION_MARKERS, MotionClipSchema, type AnimationDoc, type AnimProp, type MotionClip } from '../../../shared/animation/schema';
import { motionExtension } from './motionDuration';

const id = z.string().regex(LAYER_ID_RE);
const time = z.number().min(0).max(MAX_ANIMATION_DURATION);
const rate = z.number().min(0.1).max(10);
const point = z.number().min(0).max(MAX_ANIMATION_DURATION * 100);
const common = { layer: id, at: time, mark: z.boolean() };
export const CoordinationSchema = z.discriminatedUnion('kind', [
  z.strictObject({ ...common, kind: z.literal('transition'), first: id, second: id, fade: z.number().positive().max(10).optional() }),
  z.strictObject({ ...common, kind: z.literal('handoff'), partner: id, speed: rate, otherSpeed: rate, mirror: z.boolean(), otherMirror: z.boolean() }),
  z.strictObject({ ...common, kind: z.literal('align'), partner: id, first: id, second: id, point, otherPoint: point }),
]);
export type Coordination = z.infer<typeof CoordinationSchema>;
export const CoordinationCommandSchema = z.strictObject({
  request: CoordinationSchema,
  extendTo: time.optional(),
  mix: z.boolean(),
});
export type CoordinationCommand = z.infer<typeof CoordinationCommandSchema>;

export interface CoordinationContext {
  fps: number;
  inside: string | null;
  names: { offer: string; receive: string; marker: string };
}
type Issue = MotionIssue | 'clock' | 'trimmed' | 'limit' | 'nested' | 'disabled' | 'duration' | 'points' | 'marker' | 'confirm' | 'overlap' | 'invisible';
type Failure = { error: Issue };
export interface CoordinatedClip { role: MotionRole; clip: MotionClip; before?: MotionClip | undefined }
export interface CoordinationPlan {
  doc: AnimationDoc;
  first: CoordinatedClip;
  second: CoordinatedClip;
  contact: number;
  fade?: number | undefined;
  extendTo?: number | undefined;
  conflicts: string[];
  existingMarker: boolean;
}

const HANDOFF = 0.72;
const EPS = 1e-8;
const active = (c: MotionClip) => !c.off && c.weight > 0;
const roleIn = (doc: AnimationDoc, id: string) => doc.layers.find((l): l is MotionRole => l.id === id && takesMotions(l));
const parentGroups = (doc: AnimationDoc, role: MotionRole) => compositionPath(doc, role.parent ?? null);
export const canHandoff = (role: MotionRole) => role.type === 'player' || isHumanoid(role.entity);
export const activeMotions = (role: MotionRole) => role.motionClips?.filter(active) ?? [];
export const defaultPoint = (o: MotionClip) => o.source === 'offer' || o.source === 'receive' ? Math.min(o.length, HANDOFF) : o.length / 2;

/** 只列同一合成里的角色。普通文件夹不会分隔两条时间轴。 */
export function motionPartners(doc: AnimationDoc, role: MotionRole): MotionRole[] {
  const byId = new Map(doc.layers.map((l) => [l.id, l]));
  const groupOf = (target: MotionRole) => {
    for (let p = target.parent; p; p = byId.get(p)?.parent) {
      const layer = byId.get(p);
      if (layer?.type === 'group' && layer.composite) return p;
    }
    return null;
  };
  const group = groupOf(role);
  return doc.layers.filter((l): l is MotionRole => takesMotions(l) && l.id !== role.id && !l.locked && groupOf(l) === group);
}

/** 先按较短一轮的四分之一估算，再向下对齐到帧。短于一帧的源仍保留子帧。 */
export function automaticFade(first: MotionClip, second: MotionClip, fps: number): number {
  const span = Math.min(0.2, first.length / first.speed / 4, second.length / second.speed / 4);
  return Math.floor(span * fps + 1e-9) / fps || span;
}

const channelsOf = (role: MotionRole, o: MotionClip) => new Set(motionChannels({ type: role.type, motionClips: [o] }, () => () => 0).keys());
const isRoot = (p: AnimProp) => motionPartOf(p) === 'root';
const coversUntil = (o: MotionClip) => o.fadeOut ? motionClipEnd(o) : Infinity;

function conflictsFor(item: CoordinatedClip, both: CoordinatedClip[], names: Set<string>): Issue | null {
  const { role, clip } = item;
  const touched = channelsOf(role, clip);
  if (!touched.size || [...touched].some((p) => role.links?.[p])) return 'linked';
  for (const other of activeMotions(role)) {
    if (both.some((entry) => entry.role.id === role.id && entry.clip.id === other.id)) continue;
    if (other.at >= coversUntil(clip) - EPS || clip.at >= coversUntil(other) - EPS) continue;
    if ([...channelsOf(role, other)].some((p) => touched.has(p))) names.add(`${role.name} · ${other.name}`);
  }
  for (const o of role.overlays ?? []) {
    if (o.off || o.at >= coversUntil(clip) - EPS) continue;
    if (Object.keys(o.tracks).some((p) => touched.has(p as AnimProp) && (!o.parts || o.parts.some((part) => part === motionPartOf(p))))) names.add(`${role.name} · ${o.name}`);
  }
  return null;
}

/** 当前文档是编辑器展开到所选时间轴的视图，检查出入点时也用这个坐标系。 */
function checkWindow(doc: AnimationDoc, item: CoordinatedClip, ctx: CoordinationContext) {
  const { role, clip } = item;
  const end = motionClipEnd(clip);
  const groups = parentGroups(doc, role);
  if (ctx.inside && !groups.some((l) => l.id === ctx.inside)) return { reason: 'clock' } as const;
  const local = groups.slice(groups.findIndex((l) => l.id === ctx.inside) + 1);
  if (local.some((l) => l.remap)) return { reason: 'clock' } as const;
  const shift = local.reduceRight((by, group) => by + (group.offset ?? 0), 0);
  if (clip.at < shift || clip.at < 0) return { reason: 'points' } as const;
  if (end > MAX_ANIMATION_DURATION + EPS || end - shift > MAX_ANIMATION_DURATION + EPS) return { reason: 'limit' } as const;
  const layers = new Map(doc.layers.map((l) => [l.id, l]));
  for (let l = layers.get(role.id); l && l.id !== ctx.inside; l = l.parent ? layers.get(l.parent) : undefined) {
    if (l.locked) return { reason: 'locked' } as const;
    if (l.hidden) return { reason: 'invisible' } as const;
    if ((l.from !== undefined && l.from > clip.at + EPS) || (l.to !== undefined && l.to < end - EPS)) return { reason: 'trimmed' } as const;
  }
  return motionExtension(doc, role, clip, ctx.inside, ctx.fps);
}

function handoff(doc: AnimationDoc, role: MotionRole, name: string, source: 'offer' | 'receive', at: number, speed: number, mirror: boolean, solve: EaseEval) {
  // 直接取内置快照，工程里恰好同名的自定义片段不会改变双方的接触点。
  const { length, tracks } = BUILTIN_CLIPS[source];
  if (at > MAX_ANIMATION_DURATION) return { error: 'limit' } as const;
  const clip = MotionClipSchema.safeParse({
    id: source, name, source, rig: 'human', tracks, length, at, speed, mirror,
    fadeIn: 0.15 / speed, fadeOut: 0.2 / speed,
  });
  return clip.success ? appendMotionClip(doc, role.id, clip.data, solve) : { error: 'clip' } as const;
}

export function planCoordination(doc: AnimationDoc, request: Coordination, ctx: CoordinationContext, solve: EaseEval): CoordinationPlan | Failure {
  if (doc.cover || !(ctx.fps > 0 && Number.isFinite(ctx.fps))) return { error: 'clock' };
  const a = roleIn(doc, request.layer);
  const b = request.kind === 'transition' ? a : roleIn(doc, request.partner);
  if (!a || !b || (request.kind !== 'transition' && a.id === b.id)) return { error: 'layer' };
  if (a.locked || b.locked) return { error: 'locked' };
  if (parentGroups(doc, a).at(-1)?.id !== parentGroups(doc, b).at(-1)?.id) return { error: 'clock' };
  let edited: AnimationDoc;
  let first: CoordinatedClip;
  let second: CoordinatedClip;
  let contact: number;
  let fade: number | undefined;
  if (request.kind === 'handoff') {
    if (!canHandoff(a) || !canHandoff(b)) return { error: 'target' };
    const lead = HANDOFF / Math.min(request.speed, request.otherSpeed);
    contact = request.at + lead;
    // 先算延迟，确保较慢一方的起点保持原值，避免子合成起点因浮点抵消误差变成负数。
    const giver = handoff(doc, a, ctx.names.offer, 'offer', request.at + (lead - HANDOFF / request.speed), request.speed, request.mirror, solve);
    if ('error' in giver) return giver;
    const taker = handoff(giver.doc, b, ctx.names.receive, 'receive', request.at + (lead - HANDOFF / request.otherSpeed), request.otherSpeed, request.otherMirror, solve);
    if ('error' in taker) return taker;
    edited = taker.doc;
    first = { role: a, clip: roleIn(edited, a.id)!.motionClips!.at(-1)! };
    second = { role: b, clip: roleIn(edited, b.id)!.motionClips!.at(-1)! };
  } else {
    const one = a.motionClips?.find((c) => c.id === request.first);
    const two = b.motionClips?.find((c) => c.id === request.second);
    if (!one || !two || !active(one) || !active(two)) return { error: 'disabled' };
    let at: number;
    let otherAt: number;
    if (request.kind === 'transition') {
      const row = activeMotions(a);
      if (row[row.indexOf(one) + 1] !== two) return { error: 'disabled' };
      fade = request.fade ?? automaticFade(one, two, ctx.fps);
      if (!(fade > 0 && fade <= Math.min(one.length / one.speed, two.length / two.speed) / 2 + EPS)) return { error: 'duration' };
      at = request.at;
      const seam = at + one.length * one.repeat / one.speed + one.hold;
      // 替换式动作在上层淡满后再放开下层，避免中间露出底下的站姿。
      // 位移和相加式动作不能提前走第二遍，改在上一轮收步时交接两边的权重。
      const additive = two.mode === 'add' || ([...channelsOf(a, one)].some(isRoot) && [...channelsOf(b, two)].some(isRoot));
      otherAt = additive ? seam : seam - fade;
      contact = otherAt;
    } else {
      if (request.point > one.length * one.repeat + EPS || request.otherPoint > two.length * two.repeat + EPS) return { error: 'points' };
      contact = request.at;
      at = contact - request.point / one.speed;
      otherAt = contact - request.otherPoint / two.speed;
      if (at < -EPS || otherAt < -EPS) return { error: 'points' };
      at = Math.max(0, at);
      otherAt = Math.max(0, otherAt);
    }
    if (at > MAX_ANIMATION_DURATION || otherAt > MAX_ANIMATION_DURATION) return { error: 'limit' };
    // 同一角色的后段可能还在前段的新起点上方。换算朝向时先移出它，避免把将要移走的转身也带进去。
    const movingBoth = a.id === b.id && at !== one.at;
    const base = movingBoth ? { ...doc, layers: doc.layers.map((l) => l === a ? { ...a, motionClips: a.motionClips!.filter((c) => c.id !== two.id) } : l) } : doc;
    const r1 = editMotionClip(base, a.id, one.id, { kind: 'edit', patch: { at, ...(fade !== undefined && { fadeOut: fade }) } }, solve);
    if ('error' in r1) return r1;
    const revised = roleIn(r1.doc, a.id)!.motionClips!.find((c) => c.id === one.id)!;
    const firstOnly = movingBoth ? { ...doc, layers: doc.layers.map((l) => l === a ? { ...a, motionClips: a.motionClips!.map((c) => c.id === one.id ? revised : c) } : l) } : r1.doc;
    const r2 = editMotionClip(firstOnly, b.id, two.id, { kind: 'edit', patch: { at: otherAt, ...(fade !== undefined && { fadeIn: fade }) } }, solve);
    if ('error' in r2) return r2;
    edited = r2.doc;
    first = { role: a, clip: roleIn(edited, a.id)!.motionClips!.find((c) => c.id === one.id)!, before: one };
    second = { role: b, clip: roleIn(edited, b.id)!.motionClips!.find((c) => c.id === two.id)!, before: two };
  }
  const conflicts = new Set<string>();
  const pair = [first, second];
  let extendTo: number | undefined;
  for (const item of pair) {
    const check = checkWindow(doc, item, ctx);
    if (check && 'reason' in check) return { error: check.reason };
    if (check) extendTo = Math.max(extendTo ?? 0, check.duration);
    const error = conflictsFor(item, pair, conflicts);
    if (error) return { error };
  }
  const existingMarker = !!doc.markers?.some((m) => Math.abs(m.t - contact) < 1e-6);
  if (request.mark) {
    if (ctx.inside || (!existingMarker && (doc.markers?.length ?? 0) >= MAX_ANIMATION_MARKERS)) return { error: 'marker' };
    edited = addMarker(edited, contact, ctx.names.marker).doc;
  }
  return { doc: edited, first, second, contact, fade, conflicts: [...conflicts], extendTo, existingMarker };
}

/** 需要延长或将混合第三段动作时，必须先在预览中明确选择。全程只提交一份文档。 */
export function applyCoordination(doc: AnimationDoc, command: CoordinationCommand, ctx: CoordinationContext, solve: EaseEval): Failure | { doc: AnimationDoc; id: string } {
  const result = planCoordination(doc, command.request, ctx, solve);
  if ('error' in result) return result;
  if (result.extendTo !== command.extendTo) return { error: 'confirm' } as const;
  if (result.conflicts.length && !command.mix) return { error: 'overlap' } as const;
  const next = result.extendTo === undefined ? result.doc : { ...result.doc, duration: result.extendTo };
  const selected = command.request.kind === 'transition' ? result.second : result.first;
  return { doc: next, id: selected.clip.id };
}
