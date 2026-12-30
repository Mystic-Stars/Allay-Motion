// 非破坏性动作编排。放置时复制单轮源，之后的编辑只改这个实例。求值与 Worker 共用 motion-math.js。
import type { z } from 'zod';
import { BUILTIN_CLIPS, builtinClipsFor, CLIP_GROUPS, isBuiltinClip } from './clip-library';
import { clipDefaults, clipOf, type ClipContent, type PlaceOptions } from './clips';
import { propValue, type EaseEval } from './edit';
import { facingYaw } from './facing';
import { motionClipEnd, motionMirrorName, motionPartOf } from './motion-math';
import { resolveShared } from './resolve';
import { isHumanoid, jointsOf, roleSize } from './roles';
import { CLIP_ROOT_PROPS, MAX_ANIMATION_DURATION, MAX_MOTION_CLIPS, MotionClipSchema, MotionSettingsSchema, type AnimationDoc, type Layer, type MotionClip, type MotionPart } from './schema';

export type MotionRole = Extract<Layer, { type: 'player' | 'entity' }>;
export const takesMotions = (layer?: Layer): layer is MotionRole => layer?.type === 'player' || layer?.type === 'entity';
export type MotionIssue = 'clip' | 'layer' | 'locked' | 'target' | 'mask' | 'full' | 'linked' | 'tooMany' | 'range' | 'bound' | 'empty' | 'binding';
export type MotionResult = { doc: AnimationDoc; id: string } | { error: MotionIssue };
// Zod 4 的 partial 会给遗漏字段填默认值。补丁必须只改显式提供的选项。
const settings = MotionSettingsSchema.shape;
export const MotionPatchSchema = MotionSettingsSchema.partial().extend({
  speed: settings.speed.removeDefault().optional(), repeat: settings.repeat.removeDefault().optional(),
  mirror: settings.mirror.removeDefault().optional(), inPlace: settings.inPlace.removeDefault().optional(),
  fadeIn: settings.fadeIn.removeDefault().optional(), fadeOut: settings.fadeOut.removeDefault().optional(),
  hold: settings.hold.removeDefault().optional(), mode: settings.mode.removeDefault().optional(),
  weight: settings.weight.removeDefault().optional(), mask: settings.mask.nullable(),
});
export type MotionPatch = z.input<typeof MotionPatchSchema>;
export type InsertMotionOptions = Omit<PlaceOptions, 'bones'> & { name: string; mode?: MotionClip['mode'] | undefined; weight?: number | undefined; mask?: MotionPart[] | undefined };

function nextId(role: MotionRole): string {
  const used = new Set(role.motionClips?.map((clip) => clip.id));
  for (let i = 1; ; i++) if (!used.has(`act-${i}`)) return `act-${i}`;
}

export function motionPartsOf(clip: Pick<MotionClip, 'tracks' | 'mirror'>): MotionPart[] {
  return [...new Set(Object.keys(clip.tracks).map((p) => motionPartOf(clip.mirror ? motionMirrorName(p) : p)))];
}

/** 有的四足动物没有可转动的尾巴。保留完整快照，只把缺少的可选部位从当前遮罩中去掉。 */
export function availableMotionParts(role: MotionRole, clip: MotionClip): MotionPart[] {
  const joints: readonly string[] = jointsOf(role);
  const human = role.type === 'player' || isHumanoid(role.entity);
  return motionPartsOf(clip).filter((p) => p === 'root' || p === 'stride' || (p === 'face' ? role.type === 'player' : p === 'grip' ? human : joints.includes(p)));
}

export function motionFits(role: MotionRole, clip: MotionClip): boolean {
  const human = role.type === 'player' || isHumanoid(role.entity);
  if ((clip.rig === 'human' && !human) || (clip.rig === 'animal' && human)) return false;
  const parts = motionPartsOf(clip);
  const available = availableMotionParts(role, clip);
  const active = clip.mask ?? parts;
  return active.some((p) => available.includes(p)) && active.every((p) => available.includes(p) || (p === 'tail' && clip.rig === 'animal' && parts.includes(p)));
}

/** 沿用目标原来的尺寸、朝向、链接和外观。快照的数值始终按格和角度存，不反复乘除。 */
function bind(doc: AnimationDoc, role: MotionRole, clip: MotionClip, solve: EaseEval): MotionIssue | null {
  if (!motionFits(role, clip)) return 'target';
  const available = availableMotionParts(role, clip);
  const active = clip.mask ?? motionPartsOf(clip);
  if (active.some((p) => !available.includes(p))) clip.mask = active.filter((p) => available.includes(p));
  if (!active.includes('root')) return null;
  const view = resolveShared(doc);
  const layer = view.layers.find((l) => l.id === role.id);
  if (!layer || (layer.type !== 'player' && layer.type !== 'entity')) return 'layer';
  const factor = role.type !== 'entity' ? 1 : isHumanoid(role.entity) ? role.baby ? 0.5 : 1 : clip.rig === 'animal' ? roleSize(role)[1] : 1;
  clip.scale = factor * propValue(layer, 'scale', clip.at, solve);
  clip.yaw = propValue(layer, 'rotY', clip.at, solve) + facingYaw(layer, clip.at, solve, view);
  if (!Number.isFinite(clip.yaw) || !Number.isFinite(clip.scale)) return 'clip';
  return null;
}

function change(source: AnimationDoc, layerId: string, clips: MotionClip[], id: string): MotionResult {
  const layers = source.layers.map((l) => {
    if (l.id !== layerId || !takesMotions(l)) return l;
    const next = { ...l };
    if (clips.length > 0) next.motionClips = clips;
    else delete next.motionClips;
    return next;
  });
  return { doc: { ...source, layers }, id };
}

/** 放置或重绑一个快照。对话框只需传入源动作和目标，不依赖发包方的动作库。 */
export function appendMotionClip(doc: AnimationDoc, layerId: string, snapshot: MotionClip, solve: EaseEval): MotionResult {
  const layer = doc.layers.find((l) => l.id === layerId);
  if (!takesMotions(layer)) return { error: 'layer' };
  if (layer.locked) return { error: 'locked' };
  if ((layer.motionClips?.length ?? 0) >= MAX_MOTION_CLIPS) return { error: 'full' };
  if (snapshot.at < 0 || snapshot.at > MAX_ANIMATION_DURATION) return { error: 'range' };
  const parsed = MotionClipSchema.safeParse({ ...snapshot, id: nextId(layer) });
  if (!parsed.success) return { error: 'clip' };
  const clip = parsed.data;
  const error = bind(doc, layer, clip, solve);
  if (error) return { error };
  return change(doc, layerId, [...(layer.motionClips ?? []), clip], clip.id);
}

export function insertMotionClip(doc: AnimationDoc, layerId: string, from: string | ClipContent, options: InsertMotionOptions, solve: EaseEval): MotionResult {
  const layer = doc.layers.find((l) => l.id === layerId);
  if (!takesMotions(layer)) return { error: 'layer' };
  const src = typeof from === 'string' ? clipOf(doc, from) : from;
  if (!src) return { error: 'clip' };
  const built = typeof from === 'string' && isBuiltinClip(from) && !doc.clips?.some((c) => c.id === from) ? from : null;
  if (built && !builtinClipsFor(layer).includes(built)) return { error: 'target' };
  if (src.bones && Object.keys(src.bones).length > 0) return { error: 'target' };
  const rig = !built || built === 'look' ? 'generic' : (CLIP_GROUPS.animal as readonly string[]).includes(built) ? 'animal' : 'human';
  const keep = built ? CLIP_ROOT_PROPS.filter((p) => BUILTIN_CLIPS[built].keep.some((k) => p === k)) : [];
  const defaults = built ? clipDefaults(built) : undefined;
  const parsed = MotionClipSchema.safeParse({
    id: 'new', length: src.length, tracks: src.tracks, keep, rig, ...(src.contacts && { contacts: src.contacts }), ...(built && { source: built }),
    name: options.name, at: options.at, weight: options.weight, mode: options.mode, mask: options.mask,
    speed: options.speed, repeat: options.repeat ?? defaults?.repeat, mirror: options.mirror, inPlace: options.inPlace,
    hold: options.hold, fadeIn: options.fadeIn ?? defaults?.fadeIn, fadeOut: options.fadeOut ?? defaults?.fadeOut,
  });
  return parsed.success ? appendMotionClip(doc, layerId, parsed.data, solve) : { error: 'clip' };
}

export type MotionAction =
  | { kind: 'edit'; patch: MotionPatch }
  | { kind: 'raise' | 'lower' | 'remove' }
  | { kind: 'copy' | 'move'; target: string; at: number };

export function editMotionClip(doc: AnimationDoc, layerId: string, id: string, action: MotionAction, solve: EaseEval): MotionResult {
  const role = doc.layers.find((l) => l.id === layerId);
  if (!takesMotions(role)) return { error: 'layer' };
  if (role.locked) return { error: 'locked' };
  const clips = [...(role.motionClips ?? [])];
  const i = clips.findIndex((c) => c.id === id);
  const clip = clips[i];
  if (!clip) return { error: 'clip' };
  if (action.kind === 'copy' || action.kind === 'move') {
    if (action.kind === 'move' && action.target === layerId) return editMotionClip(doc, layerId, id, { kind: 'edit', patch: { at: action.at } }, solve);
    const result = appendMotionClip(doc, action.target, { ...clip, at: action.at }, solve);
    if ('error' in result || action.kind === 'copy') return result;
    return change(result.doc, layerId, clips.filter((o) => o.id !== id), result.id);
  }
  if (action.kind === 'remove') clips.splice(i, 1);
  else if (action.kind === 'edit') {
    const patch = MotionPatchSchema.safeParse(action.patch);
    if (!patch.success) return { error: 'clip' };
    const { mask, ...values } = patch.data;
    const next = { ...clip, ...Object.fromEntries(Object.entries(values).filter(([, v]) => v !== undefined)) };
    if (mask === null) delete next.mask;
    else if (mask) next.mask = mask;
    else if (clip.mask && next.mirror !== clip.mirror) next.mask = clip.mask.map((p) => motionMirrorName(p) as MotionPart);
    if (!motionFits(role, next)) return { error: 'mask' };
    if (next.at !== clip.at || (clip.mask && !clip.mask.includes('root') && (!next.mask || next.mask.includes('root')))) {
      const rest = change(doc, layerId, clips.filter((o) => o.id !== id), id);
      if ('error' in rest) return rest;
      const error = bind(rest.doc, role, next, solve);
      if (error) return { error };
    }
    clips[i] = next;
  } else {
    const j = i + (action.kind === 'raise' ? 1 : -1);
    if (!clips[j]) return { error: 'range' };
    [clips[i], clips[j]] = [clips[j], clip];
  }
  return change(doc, layerId, clips, id);
}

/** 顺序按文档决定。接龙时上一段的淡出与下一段的淡入重叠，其余片段不变。 */
export function sequenceMotionClips(doc: AnimationDoc, layerId: string, start: number, solve: EaseEval): MotionResult {
  const role = doc.layers.find((l) => l.id === layerId);
  if (!takesMotions(role)) return { error: 'layer' };
  if (role.locked) return { error: 'locked' };
  const items = role.motionClips ?? [];
  if (!items.length) return { error: 'empty' };
  let at = start;
  let result = change(doc, layerId, [], '');
  for (const [i, clip] of items.entries()) {
    if ('error' in result) return result;
    const prior = items[i - 1];
    if (prior) at -= Math.min(prior.fadeOut, clip.fadeIn);
    if (at > MAX_ANIMATION_DURATION) return { error: 'range' };
    const placed = { ...clip, at };
    const error = bind(result.doc, role, placed, solve);
    if (error) return { error };
    const current = result.doc.layers.find((l) => l.id === layerId);
    if (!takesMotions(current)) return { error: 'layer' };
    result = change(doc, layerId, [...(current.motionClips ?? []), placed], clip.id);
    at = motionClipEnd(placed);
  }
  return result;
}
