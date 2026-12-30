// 复制和拆分只改片段引用。保留同一音源、相同播放速度、左右声像和空间位置。
import type { AudioCue } from '@allay/template-sdk';
import i18next from 'i18next';
import { splitGainKeys } from '../../../shared/animation/audio-gain';
import { nextSoundId } from '../../../shared/animation/params';
import { docDuration, resolveShared } from '../../../shared/animation/resolve';
import { isParamRef, MAX_SOUNDS, type AnimationDoc, type AnimSound } from '../../../shared/animation/schema';
import { resolvedCue } from '../../audio/clip-source';
import { clipDuration, fadeTimes, voiceParams } from '../../audio/schedule';
import { soundBank } from '../../audio/sound-files';
import { notify } from '../../stores/noticeStore';
import { usePreviewStore } from '../../stores/previewStore';
import { projectRevision, withOrigin } from '../../stores/projectStore';
import { useTransportStore } from '../../stores/transportStore';
import { currentAnimation, replaceDoc } from './source';
import { useAnimationUi } from './uiState';

type Action = 'duplicate' | 'split';
type Issue = 'loading' | 'unavailable' | 'variants' | 'bound' | 'full' | 'room' | 'occupied' | 'outside' | 'fade' | 'stale';
export type ClipSource = { error: Issue } | { seconds: number; variant: NonNullable<AudioCue['variant']> };
type Plan = { error: Issue } | { at: number; length: number; rate: number; inEnd: number; outStart: number };

export function hasSelectedSound(): boolean {
  const { sound, inside } = useAnimationUi.getState();
  return !inside && !!sound && !!currentAnimation()?.doc.sounds.some((s) => s.id === sound);
}

/** 同一音效按出现次序选变体。多变体事件拆开会换文件或音高，也会影响后面的同名声音。 */
export async function readClipSource(event: string): Promise<ClipSource> {
  const variants = (await window.allay.resources.soundVariants(event).catch(() => null))?.filter((v) => v.weight > 0);
  const variant = variants?.[0];
  if (!variants || !variant) return { error: 'unavailable' };
  if (variants.length > 1) return { error: 'variants' };
  const buffer = await soundBank.buffer(variant.file);
  return buffer ? { seconds: buffer.duration, variant } : { error: 'unavailable' };
}

/** 在播放头切开时，原来的淡入只留在前段、淡出只留在后段。淡化中途无法用现有字段表达，不重置原来的包络。 */
export function planSoundEdit(doc: AnimationDoc, clip: AnimSound, source: ClipSource, action: Action, time: number): Plan {
  if (doc.sounds.length >= MAX_SOUNDS) return { error: 'full' };
  if (isParamRef(clip.sound) || (action === 'split' && isParamRef(doc.duration))) return { error: 'bound' };
  if ('error' in source) return source;
  const cue: AudioCue = { ...clip, sound: clip.sound, pan: clip.pan ?? 0, rate: clip.rate ?? 1, variant: source.variant };
  const length = clipDuration(cue, source.seconds);
  if (!(length > 0)) return { error: 'unavailable' };
  const { inEnd, outStart } = fadeTimes(cue, length);
  const end = clip.at + length;
  const duration = docDuration(doc);
  if (action === 'split') {
    if (time <= clip.at || time >= Math.min(duration, end)) return { error: 'outside' };
    if (time < clip.at + inEnd || time > clip.at + outStart) return { error: 'fade' };
  } else {
    if (end + length > duration + 1e-9) return { error: 'room' };
    if (doc.sounds.some((s) => (s.track ?? 1) === (clip.track ?? 1) && s.at >= end && s.at < end + length)) return { error: 'occupied' };
  }
  return { at: action === 'split' ? time : end, length, rate: voiceParams(cue).rate, inEnd, outStart };
}

/** 另一段更早开始的录音可能延伸到副本的位置。只在复制时核对可能相交的声音。 */
async function freeTail(doc: AnimationDoc, clip: AnimSound, at: number): Promise<boolean> {
  const cues = usePreviewStore.getState().audioCues;
  for (const [index, other] of resolveShared(doc).sounds.entries()) {
    if (other.id === clip.id || (other.track ?? 1) !== (clip.track ?? 1) || other.at >= at || other.at + (other.duration ?? Infinity) <= at) continue;
    const cue = resolvedCue(other, index, cues);
    if (!cue?.variant) return false;
    const buffer = await soundBank.buffer(cue.variant.file);
    if (!buffer || other.at + clipDuration(cue, buffer.duration) > at + 1e-9) return false;
  }
  return true;
}

export async function editSelectedSound(action: Action): Promise<boolean> {
  const id = useAnimationUi.getState().sound;
  const current = currentAnimation();
  const clip = current?.doc.sounds.find((s) => s.id === id);
  if (!id || !current || !clip) return false;
  const fail = (error: Issue) => {
    notify('info', i18next.t(`audioEdit.editErrors.${error}`));
    return false;
  };
  if (current.issues.length || useAnimationUi.getState().inside) return fail('stale');
  if (isParamRef(clip.sound)) return fail('bound');
  const { doc } = current;
  const revision = projectRevision();
  const resources = soundBank.revision;
  const { time, setPlaying } = useTransportStore.getState();
  setPlaying(false);
  const plan = planSoundEdit(doc, clip, await readClipSource(clip.sound), action, time);
  if ('error' in plan) return fail(plan.error);
  if (action === 'duplicate' && !await freeTail(doc, clip, plan.at)) return fail('occupied');
  if (revision !== projectRevision() || resources !== soundBank.revision || id !== useAnimationUi.getState().sound) return fail('stale');
  const next = { ...doc, sounds: [...doc.sounds] };
  const copy = { ...clip, id: nextSoundId(doc), at: plan.at };
  if (action === 'split') {
    const elapsed = plan.at - clip.at;
    const left = { ...clip, duration: elapsed };
    if (clip.gainKeys) [left.gainKeys, copy.gainKeys] = splitGainKeys(clip.gainKeys, elapsed);
    delete left.fadeOut;
    if (clip.fadeIn !== undefined) left.fadeIn = plan.inEnd;
    next.sounds[doc.sounds.indexOf(clip)] = left;
    copy.offset = (clip.offset ?? 0) + elapsed * plan.rate;
    if (clip.duration !== undefined) copy.duration = plan.length - elapsed;
    delete copy.fadeIn;
    if (clip.fadeOut !== undefined) copy.fadeOut = plan.length - plan.outStart;
  }
  next.sounds.push(copy);
  next.sounds.sort((a, b) => a.at - b.at);
  if (!withOrigin({ labelKey: 'audioEdit.' + action, source: 'command' }, () => replaceDoc(next))) return false;
  useAnimationUi.getState().selectSound(copy.id);
  useTransportStore.getState().setTime(copy.at);
  return true;
}
