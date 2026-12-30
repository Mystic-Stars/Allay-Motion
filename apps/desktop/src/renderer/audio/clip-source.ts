import type { AudioCue } from '@allay/template-sdk';
import type { ResolvedDoc } from '../../shared/animation/resolve';

/** 引擎按文档的顺序返回音效。预览在异步切换时，不能拿前一版的文件或裁剪信息去算波形和口型。 */
export function resolvedCue(sound: ResolvedDoc['sounds'][number], index: number, cues: readonly AudioCue[]): AudioCue | null {
  const cue = cues[index];
  if (!cue || cue.sound !== sound.sound || cue.at !== sound.at || cue.rate !== (sound.rate ?? 1)) return null;
  if (cue.offset !== sound.offset || cue.duration !== sound.duration || cue.fadeIn !== sound.fadeIn || cue.fadeOut !== sound.fadeOut) return null;
  if (cue.gainKeys?.length !== sound.gainKeys?.length || sound.gainKeys?.some((k, j) => k.t !== cue.gainKeys?.[j]?.t || k.v !== cue.gainKeys?.[j]?.v)) return null;
  return cue;
}

/** 拖手柄时声音的位置比引擎的回包更新得快。只借同一事件刚选定的变体来画，位置用最新编辑值。 */
export function displayCue(sound: ResolvedDoc['sounds'][number], index: number, cues: readonly AudioCue[]): AudioCue | null {
  const exact = resolvedCue(sound, index, cues);
  if (exact) return exact;
  const current = cues[index];
  if (!current || current.sound !== sound.sound) return null;
  return {
    sound: sound.sound, at: sound.at, gain: sound.gain, rate: sound.rate ?? 1, pan: sound.pan ?? 0,
    offset: sound.offset, duration: sound.duration, fadeIn: sound.fadeIn, fadeOut: sound.fadeOut, gainKeys: sound.gainKeys, variant: current.variant,
  };
}
