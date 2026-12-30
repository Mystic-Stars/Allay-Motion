// 字幕对齐和口型分析共用一个音频选择。索引只用于读取这一版引擎返回的 cue。
import type { AudioCue } from '@allay/template-sdk';
import { useLayoutEffect, useState } from 'react';
import { resolveShared } from '../../../../shared/animation/resolve';
import type { AnimationDoc } from '../../../../shared/animation/schema';
import { resolvedCue } from '../../../audio/clip-source';
import { usePreviewStore } from '../../../stores/previewStore';
import { currentStamp, useResourceStore } from '../../../stores/resourceStore';
import { useAnimationUi } from '../uiState';

interface VoiceRef {
  id: string;
  source: string;
  variant: string | null;
}

/** 片段 ID 在移除后可以再次分配。还要校对具体的音源、裁切区间和变体。 */
export function voiceAt(doc: AnimationDoc, id: string | null, stamp: string, cues: readonly AudioCue[]): VoiceRef | null {
  if (!id) return null;
  const index = doc.sounds.findIndex((s) => s.id === id);
  const sound = resolveShared(doc).sounds[index];
  if (!sound) return null;
  const cue = resolvedCue(sound, index, cues);
  return {
    id,
    source: JSON.stringify([stamp, doc.sounds[index]!.sound, sound.sound, sound.at, sound.offset, sound.duration, sound.rate,
      sound.track, sound.gain, sound.muted, sound.fadeIn, sound.fadeOut]),
    variant: cue ? JSON.stringify(cue.variant) : null,
  };
}

/** 预览还未追上文档的短暂空档不换选择。确认删除或替换后，即使恢复了同名片段也要显式重选。 */
export function keepVoice(previous: VoiceRef | null, current: VoiceRef | null): VoiceRef | null {
  if (!previous || !current || previous.id !== current.id || previous.source !== current.source) return null;
  if (previous.variant && current.variant && previous.variant !== current.variant) return null;
  return previous.variant || !current.variant ? previous : current;
}

export function useVoiceSelection(doc: AnimationDoc) {
  const stamp = useResourceStore((s) => s.state?.stamp ?? '');
  const cues = usePreviewStore((s) => s.audioCues);
  const [choice, setChoice] = useState(() => {
    const id = useAnimationUi.getState().sound ?? doc.sounds[0]?.id;
    return id ? voiceAt(doc, id, stamp, cues) : undefined;
  });
  const valid = keepVoice(choice ?? null, voiceAt(doc, choice?.id ?? null, stamp, cues));
  useLayoutEffect(() => {
    if (choice && valid !== choice) setChoice(valid);
  }, [valid, choice]);
  const select = (id: string, from = doc) => setChoice(voiceAt(from, id, currentStamp(), usePreviewStore.getState().audioCues));
  return { id: valid?.id ?? null, index: valid ? doc.sounds.findIndex((s) => s.id === valid.id) : -1, stale: choice !== undefined && !valid, select };
}

export type VoiceSelection = ReturnType<typeof useVoiceSelection>;
