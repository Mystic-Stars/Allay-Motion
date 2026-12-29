// 第三轮的类型化命令（docs/animation-editor.md 第 7 节）：暴露为参数、音效轨、多个关键帧、曲线。
// 界面上的操作都经这些命令（或同一组纯函数），将来内置的 agent 或 MCP 调的也是它们；仍然不做 MCP。
// 入参、返回值都有 zod schema；write 命令进撤销历史。“选中的关键帧”是界面状态，命令本身只接受明确的关键帧列表，
// 另有几条带快捷键的命令（复制、粘贴、删除、全选）作用于当前选择。
import { editTime, editDuration } from './composition';
import { hasSelectedSound } from './audioSelection';
import { addBeatMarkers, BeatMarkersSchema, changeAudioTrack, insertSounds, InsertSoundsSchema, TrackChangeSchema, TrackNumber } from '../../../shared/animation/audio-tracks';
import { BlastSoundSchema, planBlastSound } from '../../../shared/animation/blast-sound';
import { useTransportStore } from '../../stores/transportStore';
import { clipRange, cutClip, PlaceOptionsShape, placeClip, saveClip, type ClipError } from '../../../shared/animation/clips';
import { MotionCategorySchema, MotionNameSchema } from '../../../shared/motions';
import { motionOf, saveMotion } from './motionLibrary';
import { MOTION_CLIP_COMMANDS } from './motionActions';
import { holdLimb, releaseLimb, setBoneAim, setGaze, setLimb, strike, type LimbError, type LimbResult } from '../../../shared/animation/limbs';
import { FootRequestSchema } from '../../../shared/animation/foot-events';
import { HandRequestSchema } from '../../../shared/animation/hand-contact';
import { runFootContacts, runHandContact } from './contactActions';
import { addOverlay, mergeOverlay, removeOverlay, setOverlay, type OverlayError } from '../../../shared/animation/overlays';
import { JOINTS, LIMB_NAMES, OVERLAY_SLOTS } from '../../../shared/animation/roles';
import { easeEval } from './easeEval';
import i18next from 'i18next';
import { z } from 'zod';
import {
  alignKeys,
  copyKeys,
  deleteKeys,
  pasteKeys,
  scaleKeys,
  setSegmentBezier,
  shiftKeys,
  snapKeysToFrames,
  keyIndexAt,
  keysOf,
  type KeyClipboard,
  type KeyRef,
} from '../../../shared/animation/edit';
import {
  bindTo,
  BindTargetSchema,
  defaultKeyBase,
  exposeAsParam,
  nextSoundId,
  removeParam,
  SoundPatchSchema,
  unbind,
  updateParam,
  updateSound,
} from '../../../shared/animation/params';
import { docDuration } from '../../../shared/animation/resolve';
import { descendants, removeLayer } from '../../../shared/animation/layers';
import { MAX_ANIMATION_DURATION, MAX_LAYERS, ANIM_PROPS, AnimationDocSchema, AnimParamSchema, isKeyed, LAYER_ID_RE, type AnimationDoc } from '../../../shared/animation/schema';
import { defineCommand, type AnyCommand } from '../../app/registry';
import { notify } from '../../stores/noticeStore';
import { useProjectStore } from '../../stores/projectStore';
import { currentAnimation, isAnimationActive, replaceDoc } from './source';
import { useAnimationUi } from './uiState';

const KeyRefSchema = z.strictObject({ layer: z.string().regex(LAYER_ID_RE), prop: z.enum(ANIM_PROPS), t: z.number().min(0).max(MAX_ANIMATION_DURATION) });
const KeyListSchema = z.array(KeyRefSchema).min(1).max(4096);
const ClipboardSchema = z.strictObject({
  kind: z.literal('allay-keys'),
  version: z.literal(1),
  keys: z
    .array(
      z.strictObject({
        layer: z.string().regex(LAYER_ID_RE),
        prop: z.enum(ANIM_PROPS),
        dt: z.number().min(0).max(MAX_ANIMATION_DURATION),
        v: z.union([z.number().refine(Number.isFinite), z.strictObject({ $param: z.string().max(64) })]),
        ease: z.unknown().optional(),
      }),
    )
    .min(1)
    .max(4096),
});
const BezierSchema = z.tuple([z.number().min(0).max(1), z.number().min(-2).max(3), z.number().min(0).max(1), z.number().min(-2).max(3)]);
const KeysOutput = z.array(KeyRefSchema).nullable();

const write = <T>(fn: (doc: AnimationDoc) => { doc: AnimationDoc; out: T } | null): T | null => {
  const cur = currentAnimation();
  if (!cur) return null;
  const r = fn(cur.doc);
  if (!r) return null;
  return replaceDoc(r.doc) ? r.out : null;
};

/** 关键帧的改动：成功时让选择跟着走（挪到新的时刻） */
function keysWrite(fn: (doc: AnimationDoc, duration: number) => { doc: AnimationDoc; refs: KeyRef[] } | null): KeyRef[] | null {
  const refs = write((doc) => {
    const r = fn(doc, editDuration(doc));
    return r ? { doc: r.doc, out: r.refs } : null;
  });
  if (refs) useAnimationUi.getState().selectKeys(refs);
  return refs;
}

/** 动作片段的改动：做不成时告诉用户原因 */
function clipWrite(fn: (doc: AnimationDoc) => { doc: AnimationDoc } | { error: ClipError }): boolean {
  let error: ClipError | null = null;
  const ok = write((doc) => {
    const r = fn(doc);
    if (!('error' in r)) return { doc: r.doc, out: true };
    error = r.error;
    return null;
  });
  if (error) notify('error', i18next.t(`anim.clips.errors.${error as ClipError}`));
  return ok ?? false;
}

/** 动作叠加层的改动：做不成时告诉用户原因 */
function overlayWrite(fn: (doc: AnimationDoc) => { doc: AnimationDoc } | { error: OverlayError }): boolean {
  let error: OverlayError | null = null;
  const ok = write((doc) => {
    const r = fn(doc);
    if (!('error' in r)) return { doc: r.doc, out: true };
    error = r.error;
    return null;
  });
  if (error) notify('error', i18next.t(error === 'motion' ? 'clipsFlow.errors.overlap' : `anim.overlays.errors.${error as OverlayError}`));
  return ok ?? false;
}
const Slot = z.int().min(1).max(OVERLAY_SLOTS);
const OverlayParts = z.array(z.enum(JOINTS)).min(1);

/** 手脚目标的改动：做不成时告诉用户原因 */
function limbWrite(fn: (doc: AnimationDoc) => LimbResult): boolean {
  let error: LimbError | null = null;
  const ok = write((doc) => {
    const r = fn(doc);
    if (!('error' in r)) return { doc: r.doc, out: true };
    error = r.error;
    return null;
  });
  if (error) notify('error', i18next.t(`anim.limbs.errors.${error as LimbError}`));
  return ok ?? false;
}

const selected = () => useAnimationUi.getState().keys;
const hasSelection = () => isAnimationActive() && selected().length > 0;
const fps = () => useProjectStore.getState().output.fps;

/** 当前图层所有有关键帧的属性的全部关键帧 */
function allKeysOf(doc: AnimationDoc, layerIds: readonly string[] | null): KeyRef[] {
  const out: KeyRef[] = [];
  const inside = useAnimationUi.getState().inside;
  const scope = inside ? new Set(descendants(doc, inside)) : null;
  for (const l of doc.layers) {
    if (scope && !scope.has(l.id)) continue;
    if (layerIds && !layerIds.includes(l.id)) continue;
    for (const prop of ANIM_PROPS) if (!l.links?.[prop]) for (const k of keysOf(l.props[prop])) out.push({ layer: l.id, prop, t: k.t });
  }
  return out;
}

export function copySelection(): KeyClipboard | null {
  const cur = currentAnimation();
  if (!cur) return null;
  const clip = copyKeys(cur.doc, selected());
  useAnimationUi.getState().setClipboard(clip);
  return clip;
}

/** 粘到播放头；目标是选中的图层（剪贴板只有一个图层时）、最后点中的属性（剪贴板只有一条属性时） */
export function pasteSelection(): KeyRef[] | null {
  const ui = useAnimationUi.getState();
  if (!ui.clipboard) return null;
  const at = editTime();
  return keysWrite((doc, duration) => pasteKeys(doc, ui.clipboard!, at, duration, { ...(ui.layer ? { layers: [ui.layer] } : {}), ...(ui.key ? { prop: ui.key.prop } : {}) }));
}

export const ANIMATION_R3_COMMANDS: AnyCommand[] = [
  ...MOTION_CLIP_COMMANDS,
  // ---- 参数 ----
  defineCommand({
    id: 'animAddParam',
    titleKey: 'anim.commands.addParam',
    effect: 'write',
    undoLabelKey: 'anim.history.params',
    hideInPalette: true,
    enabled: isAnimationActive,
    input: z.strictObject({ param: AnimParamSchema }),
    output: z.boolean(),
    run: ({ param }) => write((doc) => (doc.params.some((p) => p.key === param.key) ? null : { doc: { ...doc, params: [...doc.params, param] }, out: true })) ?? false,
  }),
  defineCommand({
    id: 'animUpdateParam',
    titleKey: 'anim.commands.updateParam',
    effect: 'write',
    undoLabelKey: 'anim.history.params',
    hideInPalette: true,
    enabled: isAnimationActive,
    input: z.strictObject({ key: z.string().max(64), patch: z.record(z.string(), z.unknown()) }),
    output: z.boolean(),
    run: ({ key, patch }) => {
      const { key: _k, type: _t, ...rest } = patch;
      return write((doc) => {
        const next = updateParam(doc, key, rest as never);
        return next ? { doc: next, out: true } : null;
      }) ?? false;
    },
  }),
  defineCommand({
    id: 'animRemoveParam',
    titleKey: 'anim.commands.removeParam',
    effect: 'write',
    undoLabelKey: 'anim.history.params',
    hideInPalette: true,
    enabled: isAnimationActive,
    input: z.strictObject({ key: z.string().max(64) }),
    output: z.boolean(),
    run: ({ key }) => write((doc) => (doc.params.some((p) => p.key === key) ? { doc: removeParam(doc, key), out: true } : null)) ?? false,
  }),
  defineCommand({
    id: 'animExposeParam',
    titleKey: 'anim.commands.exposeParam',
    effect: 'write',
    undoLabelKey: 'anim.history.params',
    hideInPalette: true,
    enabled: isAnimationActive,
    input: z.strictObject({ target: BindTargetSchema, label: z.string().trim().min(1).max(60), key: z.string().max(64).optional() }),
    output: z.string().nullable(),
    run: ({ target, label, key }) =>
      write((doc) => {
        const r = exposeAsParam(doc, target, label, key ?? defaultKeyBase(target));
        return r ? { doc: r.doc, out: r.key } : null;
      }),
  }),
  defineCommand({
    id: 'animBindParam',
    titleKey: 'anim.commands.bindParam',
    effect: 'write',
    undoLabelKey: 'anim.history.params',
    hideInPalette: true,
    enabled: isAnimationActive,
    input: z.strictObject({ target: BindTargetSchema, key: z.string().max(64) }),
    output: z.boolean(),
    run: ({ target, key }) =>
      write((doc) => {
        const next = bindTo(doc, target, key);
        return next ? { doc: next, out: true } : null;
      }) ?? false,
  }),
  defineCommand({
    id: 'animUnbindParam',
    titleKey: 'anim.commands.unbindParam',
    effect: 'write',
    undoLabelKey: 'anim.history.params',
    hideInPalette: true,
    enabled: isAnimationActive,
    input: z.strictObject({ target: BindTargetSchema }),
    output: z.boolean(),
    run: ({ target }) =>
      write((doc) => {
        const next = unbind(doc, target);
        return next ? { doc: next, out: true } : null;
      }) ?? false,
  }),

  // ---- 音效轨 ----
  defineCommand({
    id: 'animBakeExplosionSound',
    titleKey: 'audioEdit.blast.bake',
    effect: 'write',
    hideInPalette: true,
    enabled: isAnimationActive,
    input: BlastSoundSchema,
    output: z.string().nullable(),
    run: (options) => {
      const current = currentAnimation();
      const raw = current?.source.animation?.doc;
      if (!raw || !current || current.issues.length) return null;
      const result = planBlastSound(raw, options, useProjectStore.getState().output, easeEval);
      if ('error' in result || result.issue) {
        notify('info', i18next.t(`audioEdit.blast.errors.${'error' in result ? result.error : result.issue}`));
        return null;
      }
      const { sound } = result;
      const sounds = [...current.doc.sounds, sound].sort((a, b) => a.at - b.at);
      if (!replaceDoc({ ...current.doc, sounds })) return null;
      useTransportStore.getState().setPlaying(false);
      useTransportStore.getState().setTime(sound.at);
      const ui = useAnimationUi.getState();
      if (ui.inside) ui.setInside(null);
      ui.selectSound(sound.id);
      return sound.id;
    },
  }),
  defineCommand({
    id: 'animAudioTrack',
    titleKey: 'audioEdit.trackSettings',
    effect: 'write',
    hideInPalette: true,
    enabled: isAnimationActive,
    input: TrackChangeSchema,
    output: z.boolean(),
    run: (change) => write((doc) => {
      const next = changeAudioTrack(doc, change);
      return next ? { doc: next, out: true } : null;
    }) ?? false,
  }),
  defineCommand({
    id: 'animInsertSounds',
    titleKey: 'audioEdit.import',
    effect: 'write',
    hideInPalette: true,
    enabled: isAnimationActive,
    input: InsertSoundsSchema,
    output: z.array(z.string()),
    run: (settings) => {
      const ids = write((doc) => {
        const next = insertSounds(doc, settings);
        return next.ids.length ? { doc: next.doc, out: next.ids } : null;
      }) ?? [];
      if (ids[0]) useAnimationUi.getState().selectSound(ids[0]);
      return ids;
    },
  }),
  defineCommand({
    id: 'animBeatMarkers',
    titleKey: 'audioEdit.addMarkers',
    effect: 'write',
    hideInPalette: true,
    enabled: isAnimationActive,
    input: BeatMarkersSchema,
    output: z.boolean(),
    run: (batch) => write((doc) => {
      const next = addBeatMarkers(doc, batch);
      return next ? { doc: next, out: true } : null;
    }) ?? false,
  }),
  defineCommand({
    id: 'animAddSound',
    titleKey: 'anim.commands.addSound',
    effect: 'write',
    undoLabelKey: 'anim.history.sound',
    hideInPalette: true,
    enabled: isAnimationActive,
    input: z.strictObject({ sound: z.string().max(256), at: z.number().min(0).max(MAX_ANIMATION_DURATION).optional(), gain: z.number().min(0).max(2).optional(), track: TrackNumber.optional() }),
    output: z.string().nullable(),
    run: ({ sound, at, gain, track }) => {
      const id = write((doc) => {
        const nid = nextSoundId(doc);
        const t = Math.min(docDuration(doc), at ?? useTransportStore.getState().time);
        const next = { ...doc, sounds: [...doc.sounds, { id: nid, at: Math.round(t * 10000) / 10000, sound, gain: gain ?? 1, ...(track && track !== 1 && { track }) }].sort((a, b) => a.at - b.at) };
        return { doc: next, out: nid };
      });
      if (id) useAnimationUi.getState().selectSound(id);
      return id;
    },
  }),
  defineCommand({
    id: 'animUpdateSound',
    titleKey: 'anim.commands.updateSound',
    effect: 'write',
    undoLabelKey: 'anim.history.sound',
    hideInPalette: true,
    enabled: isAnimationActive,
    input: z.strictObject({ id: z.string().regex(LAYER_ID_RE), patch: SoundPatchSchema }),
    output: z.boolean(),
    run: ({ id, patch }) =>
      write((doc) => {
        const next = updateSound(doc, id, patch);
        return next ? { doc: next, out: true } : null;
      }) ?? false,
  }),
  defineCommand({
    id: 'animRemoveSound',
    titleKey: 'anim.commands.removeSound',
    effect: 'write',
    undoLabelKey: 'anim.history.sound',
    hideInPalette: true,
    enabled: isAnimationActive,
    input: z.strictObject({ id: z.string().regex(LAYER_ID_RE) }),
    output: z.boolean(),
    run: ({ id }) => {
      const ok = write((doc) => (doc.sounds.some((s) => s.id === id) ? { doc: { ...doc, sounds: doc.sounds.filter((s) => s.id !== id) }, out: true } : null)) ?? false;
      if (ok && useAnimationUi.getState().sound === id) useAnimationUi.getState().selectSound(null);
      return ok;
    },
  }),

  // ---- 多个关键帧 ----
  defineCommand({
    id: 'animMoveKeys',
    titleKey: 'anim.commands.moveKeys',
    effect: 'write',
    undoLabelKey: 'anim.history.keyframe',
    hideInPalette: true,
    enabled: isAnimationActive,
    input: z.strictObject({ keys: KeyListSchema, dt: z.number().min(-MAX_ANIMATION_DURATION).max(MAX_ANIMATION_DURATION) }),
    output: KeysOutput,
    run: ({ keys, dt }) => keysWrite((doc, duration) => shiftKeys(doc, keys, dt, duration)),
  }),
  defineCommand({
    id: 'animScaleKeys',
    titleKey: 'anim.commands.scaleKeys',
    effect: 'write',
    undoLabelKey: 'anim.history.keyframe',
    hideInPalette: true,
    enabled: isAnimationActive,
    input: z.strictObject({ keys: KeyListSchema, pivot: z.number().min(0).max(MAX_ANIMATION_DURATION), factor: z.number().positive().max(100) }),
    output: KeysOutput,
    run: ({ keys, pivot, factor }) => keysWrite((doc, duration) => scaleKeys(doc, keys, pivot, factor, duration)),
  }),
  defineCommand({
    id: 'animAlignKeys',
    titleKey: 'anim.commands.alignKeys',
    effect: 'write',
    undoLabelKey: 'anim.history.keyframe',
    hideInPalette: true,
    enabled: isAnimationActive,
    input: z.strictObject({ keys: KeyListSchema, to: z.union([z.literal('playhead'), z.literal('frame'), z.number().min(0).max(MAX_ANIMATION_DURATION)]) }),
    output: KeysOutput,
    run: ({ keys, to }) =>
      keysWrite((doc, duration) => {
        if (to === 'frame') return snapKeysToFrames(doc, keys, fps(), duration);
        return alignKeys(doc, keys, to === 'playhead' ? editTime() : to, duration);
      }),
  }),
  defineCommand({
    id: 'animDeleteKeys',
    titleKey: 'anim.commands.deleteKeys',
    effect: 'write',
    undoLabelKey: 'anim.history.keyframe',
    hideInPalette: true,
    enabled: isAnimationActive,
    input: z.strictObject({ keys: KeyListSchema }),
    output: z.boolean(),
    run: ({ keys }) => {
      const ok = write((doc) => ({ doc: deleteKeys(doc, keys), out: true })) ?? false;
      if (ok) useAnimationUi.getState().selectKeys([]);
      return ok;
    },
  }),
  defineCommand({
    id: 'animCopyKeys',
    titleKey: 'anim.commands.copyKeys',
    effect: 'read',
    hideInPalette: true,
    enabled: isAnimationActive,
    input: z.strictObject({ keys: KeyListSchema }),
    output: ClipboardSchema.nullable(),
    run: ({ keys }) => {
      const cur = currentAnimation();
      return cur ? copyKeys(cur.doc, keys) : null;
    },
  }),
  defineCommand({
    id: 'animPasteKeys',
    titleKey: 'anim.commands.pasteKeys',
    effect: 'write',
    undoLabelKey: 'anim.history.keyframe',
    hideInPalette: true,
    enabled: isAnimationActive,
    input: z.strictObject({ clip: ClipboardSchema, at: z.number().min(0).max(MAX_ANIMATION_DURATION), layers: z.array(z.string().regex(LAYER_ID_RE)).max(MAX_LAYERS).optional(), prop: z.enum(ANIM_PROPS).optional() }),
    output: KeysOutput,
    run: ({ clip, at, layers, prop }) => keysWrite((doc, duration) => pasteKeys(doc, clip as KeyClipboard, at, duration, { ...(layers ? { layers } : {}), ...(prop ? { prop } : {}) })),
  }),
  defineCommand({
    id: 'animSetSegmentCurve',
    titleKey: 'anim.commands.setSegmentCurve',
    effect: 'write',
    undoLabelKey: 'anim.history.keyframe',
    hideInPalette: true,
    enabled: isAnimationActive,
    input: z.strictObject({ layer: z.string().regex(LAYER_ID_RE), prop: z.enum(ANIM_PROPS), t: z.number().min(0).max(MAX_ANIMATION_DURATION), bezier: BezierSchema }),
    output: z.boolean(),
    run: ({ layer, prop, t, bezier }) =>
      write((doc) => {
        const next = structuredClone(doc);
        const l = next.layers.find((x) => x.id === layer);
        const track = l?.props[prop];
        if (!l || l.links?.[prop] || !isKeyed(track)) return null;
        const r = setSegmentBezier(track, keyIndexAt(track, t), bezier);
        if (!r) return null;
        l.props[prop] = r;
        return { doc: next, out: true };
      }) ?? false,
  }),

  // ---- 动作片段 ----
  defineCommand({
    id: 'animSetLimb',
    titleKey: 'anim.limbs.on',
    effect: 'write',
    undoLabelKey: 'anim.history.limb',
    hideInPalette: true,
    enabled: isAnimationActive,
    // 角色要写 limb，骨骼图层不写；骨骼图层另外给 point（末端现在的位置），打开时就不跳。target 是图层，null 是固定的点；create 在手脚现在的位置新建空对象当目标；on: false 去掉
    input: z.strictObject({ layer: z.string().regex(LAYER_ID_RE), limb: z.enum(LIMB_NAMES).optional(), on: z.boolean().optional(), target: z.string().regex(LAYER_ID_RE).nullable().optional(), create: z.boolean().optional(), point: z.tuple([z.number(), z.number(), z.number()]).optional() }),
    output: z.boolean(),
    run: ({ layer, limb, create, ...set }) => limbWrite((doc) => {
      const l = doc.layers.find((x) => x.id === layer);
      const settings = { ...set, ...(create && { create: i18next.t('anim.limbs.targetName', { name: l?.name ?? '' }) }) };
      return limb ? setLimb(doc, layer, limb, settings, editTime(), easeEval) : setBoneAim(doc, layer, settings);
    }),
  }),
  defineCommand({
    id: 'animSetGaze',
    titleKey: 'anim.gaze.on',
    effect: 'write',
    undoLabelKey: 'anim.history.gaze',
    hideInPalette: true,
    enabled: isAnimationActive,
    // target 是图层，null 是固定的点；create 在脸前面新建空对象当目标；on: false 去掉
    input: z.strictObject({ layer: z.string().regex(LAYER_ID_RE), on: z.boolean().optional(), target: z.string().regex(LAYER_ID_RE).nullable().optional(), create: z.boolean().optional(), limit: z.number().min(0).max(180).optional(), body: z.number().min(0).max(1).optional(), delay: z.number().min(0).max(2).optional() }),
    output: z.boolean(),
    run: ({ layer, create, ...set }) => limbWrite((doc) => setGaze(doc, layer, { ...set, ...(create && { create: i18next.t('anim.limbs.targetName', { name: doc.layers.find((x) => x.id === layer)?.name ?? '' }) }) }, editTime(), easeEval)),
  }),
  defineCommand({
    id: 'animStrike',
    titleKey: 'anim.hit.quick',
    effect: 'write',
    undoLabelKey: 'anim.history.strike',
    hideInPalette: true,
    enabled: isAnimationActive,
    // at 不给是播放头
    input: z.strictObject({ layer: z.string().regex(LAYER_ID_RE), kind: z.enum(['hit', 'death']), at: z.number().min(0).max(MAX_ANIMATION_DURATION).optional() }),
    output: z.boolean(),
    run: ({ layer, kind, at = editTime() }) => limbWrite((doc) => strike(doc, layer, kind, at, easeEval)),
  }),
  defineCommand({
    id: 'animHoldLimb',
    titleKey: 'anim.limbs.hold',
    effect: 'write',
    undoLabelKey: 'anim.history.limb',
    hideInPalette: true,
    enabled: isAnimationActive,
    // at 不给是播放头；release 从 at 起放开
    input: z.strictObject({ layer: z.string().regex(LAYER_ID_RE), limb: z.enum(LIMB_NAMES), at: z.number().min(0).max(MAX_ANIMATION_DURATION).optional(), to: z.number().min(0).max(MAX_ANIMATION_DURATION).optional(), release: z.boolean().optional() }),
    output: z.boolean(),
    run: ({ layer, limb, at = editTime(), to, release }) => limbWrite((doc) => (release ? releaseLimb(doc, layer, limb, at, easeEval) : holdLimb(doc, layer, limb, at, to, easeEval))),
  }),
  defineCommand({
    id: 'animPlantFeet',
    titleKey: 'anim.limbs.walk',
    effect: 'write',
    undoLabelKey: 'anim.history.plantFeet',
    hideInPalette: true,
    enabled: isAnimationActive,
    input: FootRequestSchema,
    output: z.boolean(),
    run: runFootContacts,
  }),
  defineCommand({
    id: 'animHandContact',
    titleKey: 'contactsFlow.carry',
    effect: 'write',
    hideInPalette: true,
    enabled: isAnimationActive,
    input: HandRequestSchema,
    output: z.boolean(),
    run: runHandContact,
  }),
  defineCommand({
    id: 'animPlaceClip',
    titleKey: 'anim.clips.place',
    effect: 'write',
    undoLabelKey: 'anim.history.placeClip',
    hideInPalette: true,
    enabled: isAnimationActive,
    // at 不给是播放头；bones 是目标模型的骨骼名，缺的骨骼图层按它补
    input: z.strictObject({ layer: z.string().regex(LAYER_ID_RE), clip: z.string().regex(LAYER_ID_RE), at: z.number().min(0).max(MAX_ANIMATION_DURATION).optional(), ...PlaceOptionsShape, bones: z.array(z.string().max(256)).max(512).optional() }),
    output: z.boolean(),
    run: ({ layer, clip, at, ...options }) => clipWrite((doc) => placeClip(doc, layer, motionOf(clip) ?? clip, { ...options, at: at ?? editTime() }, easeEval)),
  }),
  defineCommand({
    id: 'animAddOverlay',
    titleKey: 'anim.overlays.add',
    effect: 'write',
    undoLabelKey: 'anim.history.addOverlay',
    hideInPalette: true,
    enabled: isAnimationActive,
    // at 不给是播放头；parts 不给是上半身（动作里没有上半身就是全部）
    input: z.strictObject({ layer: z.string().regex(LAYER_ID_RE), clip: z.string().regex(LAYER_ID_RE), name: z.string().trim().min(1).max(60), at: z.number().min(0).max(MAX_ANIMATION_DURATION).optional(), mode: z.enum(['replace', 'add']).optional(), parts: OverlayParts.optional(), ...PlaceOptionsShape }),
    output: z.boolean(),
    run: ({ layer, clip, at, inPlace: _inPlace, ...options }) => overlayWrite((doc) => addOverlay(doc, layer, motionOf(clip) ?? clip, { ...options, at: at ?? editTime() })),
  }),
  defineCommand({
    id: 'animSetOverlay',
    titleKey: 'anim.overlays.title',
    effect: 'write',
    undoLabelKey: 'anim.history.overlay',
    hideInPalette: true,
    enabled: isAnimationActive,
    input: z.strictObject({ layer: z.string().regex(LAYER_ID_RE), slot: Slot, name: z.string().trim().min(1).max(60).optional(), mode: z.enum(['replace', 'add']).optional(), parts: OverlayParts.optional(), off: z.boolean().optional(), at: z.number().min(0).max(MAX_ANIMATION_DURATION).optional() }),
    output: z.boolean(),
    run: ({ layer, slot, ...patch }) => overlayWrite((doc) => setOverlay(doc, layer, slot, patch)),
  }),
  defineCommand({
    id: 'animRemoveOverlay',
    titleKey: 'anim.overlays.remove',
    effect: 'write',
    undoLabelKey: 'anim.history.removeOverlay',
    hideInPalette: true,
    enabled: isAnimationActive,
    input: z.strictObject({ layer: z.string().regex(LAYER_ID_RE), slot: Slot }),
    output: z.boolean(),
    run: ({ layer, slot }) => overlayWrite((doc) => removeOverlay(doc, layer, slot)),
  }),
  defineCommand({
    id: 'animMergeOverlay',
    titleKey: 'anim.overlays.merge',
    effect: 'write',
    undoLabelKey: 'anim.history.mergeOverlay',
    hideInPalette: true,
    enabled: isAnimationActive,
    input: z.strictObject({ layer: z.string().regex(LAYER_ID_RE), slot: Slot }),
    output: z.boolean(),
    run: ({ layer, slot }) => overlayWrite((doc) => mergeOverlay(doc, layer, slot, easeEval)),
  }),
  defineCommand({
    id: 'animSaveClip',
    titleKey: 'anim.clips.save',
    effect: 'write',
    undoLabelKey: 'anim.history.saveClip',
    hideInPalette: true,
    enabled: isAnimationActive,
    // 给了 keys 只存它们所在的轨道、从最早到最晚的一段；不给是整个角色的全部关键帧
    input: z.strictObject({ layer: z.string().regex(LAYER_ID_RE), name: z.string().trim().min(1).max(60), keys: KeyListSchema.optional() }),
    output: z.boolean(),
    run: ({ layer, name, keys }) => clipWrite((doc) => {
      const range = keys ? { from: Math.min(...keys.map((k) => k.t)), to: Math.max(...keys.map((k) => k.t)) } : clipRange(doc, layer);
      if (!range) return { error: 'empty' };
      return saveClip(doc, layer, { ...range, name, ...(keys && { only: new Set(keys.map((k) => `${k.layer}.${k.prop}`)) }) }, easeEval);
    }),
  }),
  defineCommand({
    id: 'animSaveMotion',
    titleKey: 'anim.motions.save',
    effect: 'read',
    hideInPalette: true,
    enabled: isAnimationActive,
    // 存进个人动作库：动画不变，不进撤销。clip 是工程里已有的片段；不给就取图层的关键帧，keys 同 animSaveClip
    input: z.strictObject({ layer: z.string().regex(LAYER_ID_RE).optional(), clip: z.string().regex(LAYER_ID_RE).optional(), name: MotionNameSchema, category: MotionCategorySchema.default(''), keys: KeyListSchema.optional() }),
    output: z.boolean(),
    run: async ({ layer, clip, name, category, keys }) => {
      const doc = currentAnimation()?.doc;
      if (!doc) return false;
      const own = doc.clips?.find((c) => c.id === clip);
      const range = keys ? { from: Math.min(...keys.map((k) => k.t)), to: Math.max(...keys.map((k) => k.t)) } : layer ? clipRange(doc, layer) : null;
      const cut = own ?? (layer && range ? cutClip(doc, layer, { ...range, ...(keys && { only: new Set(keys.map((k) => `${k.layer}.${k.prop}`)) }) }, easeEval) : { error: 'empty' as const });
      if ('error' in cut) {
        notify('error', i18next.t(`anim.clips.errors.${cut.error}`));
        return false;
      }
      const saved = await saveMotion({ name, category, length: cut.length, tracks: cut.tracks, ...(cut.bones && { bones: cut.bones }), ...(cut.contacts && { contacts: cut.contacts }) });
      if (saved.ok) notify('info', i18next.t('anim.motions.saved', { name }));
      else notify('error', i18next.t(`anim.motions.errors.${saved.error}`));
      return saved.ok;
    },
  }),
  defineCommand({
    id: 'animRemoveClip',
    titleKey: 'anim.clips.remove',
    effect: 'write',
    undoLabelKey: 'anim.history.removeClip',
    hideInPalette: true,
    enabled: isAnimationActive,
    input: z.strictObject({ id: z.string().regex(LAYER_ID_RE) }),
    output: z.boolean(),
    run: ({ id }) =>
      write((doc) => {
        const { clips = [], ...rest } = doc;
        const left = clips.filter((c) => c.id !== id);
        return left.length === clips.length ? null : { doc: left.length > 0 ? { ...rest, clips: left } : rest, out: true };
      }) ?? false,
  }),

  // ---- 作用于当前选择、带快捷键的 ----
  defineCommand({
    id: 'animCopySelection',
    titleKey: 'anim.commands.copySelection',
    shortcut: 'Ctrl+C',
    category: 'edit',
    effect: 'read',
    enabled: hasSelection,
    run: () => {
      if (copySelection()) notify('info', i18next.t('anim.keys.copied', { count: selected().length }));
    },
  }),
  defineCommand({
    id: 'animPasteSelection',
    titleKey: 'anim.commands.pasteSelection',
    shortcut: 'Ctrl+V',
    category: 'edit',
    effect: 'write',
    undoLabelKey: 'anim.history.keyframe',
    enabled: () => isAnimationActive() && !hasSelectedSound() && useAnimationUi.getState().clipboard !== null,
    run: () => void pasteSelection(),
  }),
  defineCommand({
    id: 'animDeleteSelection',
    titleKey: 'anim.commands.deleteSelection',
    shortcut: 'Delete',
    category: 'edit',
    effect: 'write',
    undoLabelKey: 'anim.history.keyframe',
    enabled: () => isAnimationActive() && (selected().length > 0 || hasSelectedSound() || useAnimationUi.getState().layers.length > 0),
    run: () => {
      const ui = useAnimationUi.getState();
      if (ui.keys.length > 0) {
        const doc = currentAnimation()?.doc;
        if (doc && replaceDoc(deleteKeys(doc, ui.keys))) ui.selectKeys([]);
      } else if (ui.sound) {
        const doc = currentAnimation()?.doc;
        if (doc && replaceDoc({ ...doc, sounds: doc.sounds.filter((s) => s.id !== ui.sound) })) ui.selectSound(null);
      } else if (ui.layers.length > 0) {
        // 删选中的图层（子图层改挂到被删图层的父级）；锁定的不删
        let doc = currentAnimation()?.doc ?? null;
        for (const id of ui.layers) {
          if (!doc || doc.layers.find((l) => l.id === id)?.locked) continue;
          doc = removeLayer(doc, id) ?? doc;
        }
        if (doc && replaceDoc(doc)) ui.selectLayers([]);
      }
    },
  }),
  defineCommand({
    id: 'animSelectAllKeys',
    titleKey: 'anim.commands.selectAllKeys',
    shortcut: 'Ctrl+A',
    category: 'edit',
    effect: 'read',
    enabled: isAnimationActive,
    run: () => {
      const cur = currentAnimation();
      if (!cur) return;
      const layer = useAnimationUi.getState().layer;
      useAnimationUi.getState().selectKeys(allKeysOf(cur.doc, layer ? [layer] : null));
    },
  }),
  defineCommand({
    id: 'animAlignSelectionToPlayhead',
    titleKey: 'anim.commands.alignToPlayhead',
    category: 'edit',
    effect: 'write',
    undoLabelKey: 'anim.history.keyframe',
    enabled: hasSelection,
    run: () => void keysWrite((doc, duration) => alignKeys(doc, selected(), editTime(), duration)),
  }),
  defineCommand({
    id: 'animSnapSelectionToFrames',
    titleKey: 'anim.commands.snapToFrames',
    category: 'edit',
    effect: 'write',
    undoLabelKey: 'anim.history.keyframe',
    enabled: hasSelection,
    run: () => void keysWrite((doc, duration) => snapKeysToFrames(doc, selected(), fps(), duration)),
  }),
  defineCommand({
    id: 'animToggleSnap',
    titleKey: 'anim.commands.toggleSnap',
    category: 'view',
    effect: 'read',
    enabled: isAnimationActive,
    run: () => useAnimationUi.getState().setSnap(!useAnimationUi.getState().snap),
  }),
  defineCommand({
    id: 'animToggleGraph',
    titleKey: 'anim.commands.toggleGraph',
    shortcut: 'Ctrl+Tab',
    category: 'view',
    effect: 'read',
    enabled: isAnimationActive,
    run: () => useAnimationUi.getState().setView(useAnimationUi.getState().view === 'graph' ? 'keys' : 'graph'),
  }),
];

/** 校验通过才提交的整份替换（命令和界面共用；不合法时提示并返回 false） */
export function validDoc(doc: unknown): AnimationDoc | null {
  const r = AnimationDocSchema.safeParse(doc);
  return r.success ? r.data : null;
}
