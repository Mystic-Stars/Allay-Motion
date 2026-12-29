// T-ANIM-AUDIO：旧动画、音频片段和节拍标记。播放结果核对实际生成的模板对 ctx.audio.cue 的调用。
import { describe, expect, it } from 'vitest';
import type { AudioCue } from '../../packages/template-sdk/src/index';
import { resolvedCue } from '../../apps/desktop/src/renderer/audio/clip-source';
import { beatTimes, detectAccents, peakPath, summarizePCM } from '../../apps/desktop/src/renderer/audio/waveform';
import { addBeatMarkers, changeAudioTrack, insertSounds, trackCount, trimSound } from '../../apps/desktop/src/shared/animation/audio-tracks';
import { SoundPatchSchema, updateSound } from '../../apps/desktop/src/shared/animation/params';
import { resolveDoc } from '../../apps/desktop/src/shared/animation/resolve';
import {
  AnimationDocSchema, AnimSoundSchema, MAX_ANIMATION_MARKERS, MAX_AUDIO_TRACKS, newAnimationDoc, parseAnimation, serializeAnimation,
} from '../../apps/desktop/src/shared/animation/schema';
import { runAnimation } from './helpers/anim-runtime';

const original = { id: 'sound-1', at: 1, sound: 'test:voice', gain: 1 };
const modern = { ...original, id: 'sound-2', track: 2, offset: 1, duration: 2, rate: 1.5, fadeIn: 0.25, fadeOut: 0.5, gain: 0.8, pan: -0.5 };
const base = () => AnimationDocSchema.parse({ ...newAnimationDoc('A', 'B'), duration: 8, layers: [], sounds: [original, modern] });
const cue: AudioCue = { ...modern, variant: { file: 'test:voice/source', volume: 1, pitch: 1 } };

describe('T-ANIM-AUDIO-1 多轨与可逆裁切', () => {
  it('旧触发音效不写新字段；手写缺 id 的声音可以选中，显式重复的 id 仍拒绝', async () => {
    const source = { ...base(), sounds: [original, { at: 1, sound: 'test:effect' }] };
    const doc = AnimationDocSchema.parse(source);
    expect(doc.sounds[0]).toEqual(original);
    expect(doc.sounds[1]!.id).toBe('sound-2');
    expect((await runAnimation(doc)).cues).toEqual([
      { sound: original.sound, at: 1, opts: { gain: 1 } }, { sound: 'test:effect', at: 1, opts: { gain: 1 } },
    ]);
    expect(AnimationDocSchema.safeParse({ ...source, sounds: [original, original] }).success).toBe(false);
    for (const patch of [{ track: MAX_AUDIO_TRACKS + 1 }, { track: 0 }, { offset: -1 }, { duration: 0 }, { fadeOut: -1 }, { pan: 1.01 }]) {
      expect(AnimSoundSchema.safeParse({ ...original, ...patch }).success).toBe(false);
      expect(SoundPatchSchema.safeParse(patch).success).toBe(false);
    }
    expect(SoundPatchSchema.safeParse({ at: 1.25 }).success).toBe(true);
    expect(SoundPatchSchema.safeParse({ fadeIn: 0.8, offset: null }).success).toBe(true);
  });

  it('轨道独听时仍保留全部事件和变体顺序，两级增益相乘，静音优先，存取不变', async () => {
    const source = base();
    const solo = changeAudioTrack(source, { kind: 'update', track: 2, patch: { name: '对白', solo: true, gain: 0.5 } })!;
    const instance = await runAnimation(solo);
    expect(instance.cues).toEqual([
      { sound: 'test:voice', at: 1, opts: { gain: 0 } },
      { sound: 'test:voice', at: 1, opts: { gain: 0.4, rate: 1.5, pan: -0.5, offset: 1, duration: 2, fadeIn: 0.25, fadeOut: 0.5 } },
    ]);
    const trackMuted = changeAudioTrack(solo, { kind: 'update', track: 2, patch: { muted: true } })!;
    const clipMuted = updateSound(solo, 'sound-2', { muted: true })!;
    for (const doc of [trackMuted, clipMuted]) {
      expect((await runAnimation(doc)).cues[1]?.opts).toMatchObject({ gain: 0 });
      const parsed = parseAnimation(serializeAnimation(doc));
      expect(parsed.ok && parsed.doc).toEqual(doc);
    }
    expect(source.audioTracks).toBeUndefined();
  });

  it('时长参数只伸缩时间轴，素材入点和音高不动；预览还没跟上时不拿旧音源算嘴型', async () => {
    const doc = AnimationDocSchema.parse({
      ...base(), duration: { $param: 'length' }, params: [{ key: 'length', label: '时长', type: 'duration', default: 8, min: 1, max: 30 }],
    });
    const scaled = resolveDoc(doc, { length: 16 });
    const expected = { at: 2, offset: 1, duration: 4, fadeIn: 0.5, fadeOut: 1, rate: 1.5 };
    expect(scaled.sounds[1]).toMatchObject(expected);
    const runtime = await runAnimation(doc, { length: 16 });
    expect(runtime.cues[1]).toMatchObject({ at: 2, opts: { offset: 1, duration: 4, fadeIn: 0.5, fadeOut: 1, rate: 1.5 } });
    expect(resolvedCue(scaled.sounds[1]!, 0, [cue])).toBeNull();
    expect(resolvedCue(scaled.sounds[1]!, 0, [{ ...cue, ...expected }])?.variant?.file).toBe('test:voice/source');
  });

  it('左端剪去半秒，源入点前进 0.75 秒，末尾不动。左移受文件开头限制，右端不能超过文件', () => {
    const doc = base();
    const left = trimSound(modern, 'in', 1.5, 8, 1.5, 8)!;
    expect(left).toEqual({ at: 1.5, offset: 1.75, duration: 1.5 });
    const restored = trimSound(modern, 'in', -20, 8, 1.5, 8)!;
    expect(restored.at).toBeCloseTo(1 / 3);
    expect(restored.offset).toBeNull();
    expect(trimSound(modern, 'out', 2.2, 8, 1.5, 8)).toEqual({ duration: 1.2 });
    expect(trimSound(modern, 'out', 8, 8, 1.5, 8)).toEqual({ duration: null });
    const trimmed = updateSound(doc, modern.id, left)!;
    expect(trimmed.sounds[1]).toMatchObject(left);
    expect(doc.sounds[1]).toEqual(modern);
    expect(updateSound(trimmed, modern.id, { offset: null, duration: null })!.sounds[1]).not.toHaveProperty('offset');
  });

  it('多选导入顺次放置，放不下时不重叠；有声音的轨不能删，删空轨时后续片段跟着改号', () => {
    const doc = changeAudioTrack(base(), { kind: 'add' })!;
    const { doc: added, ids } = insertSounds(doc, { track: 4, at: 6, files: [1.25, 1.5, 1].map((seconds) => ({ sound: 'test:voice', seconds })) });
    expect(ids).toEqual(['sound-3', 'sound-4']);
    expect(added.sounds.slice(-2).map((s) => s.at)).toEqual([6, 7.25]);
    expect(trackCount(added)).toBe(4);
    expect(changeAudioTrack(added, { kind: 'remove', track: 4 })).toBeNull();
    const next = changeAudioTrack(added, { kind: 'remove', track: 3 })!;
    expect(next.sounds.at(-1)!.track).toBe(3);
    expect(trackCount(next)).toBe(3);
  });
});

describe('T-ANIM-AUDIO-2 波形和节拍', () => {
  it('反相立体声仍有峰值；静音段没有重音；裁剪、倍速和工作区共同决定标记', async () => {
    const left = new Float32Array(5000);
    for (const i of [250, 1000, 1750, 2500, 3250, 4000, 4750]) left.fill(0.7, i, i + 25);
    const wave = await summarizePCM([left, left.map((v) => -v)], 1000);
    const accents = detectAccents(wave);
    expect(accents).toEqual([0.25, 1, 1.75, 2.5, 3.25, 4, 4.75]);
    expect(detectAccents(await summarizePCM([new Float32Array(500)], 1000))).toEqual([]);
    expect(peakPath(wave, cue, 1, 3, 250)).toContain('M');
    expect(peakPath(wave, cue, 1.1, 1.4, 250)).toBe('');
    expect(beatTimes(cue, wave.seconds, { from: 1.4, to: 3 }, { kind: 'accents', accents })).toEqual([1.5, 2, 2.5]);
    expect(beatTimes(cue, wave.seconds, { from: 0, to: 3 }, { kind: 'grid', first: 1.25, bpm: 120 }, 2)).toEqual([1.25, 2.25]);
  });
  it('批量写入保留原标记、拒绝超限，重跑不重复', () => {
    const doc = { ...base(), markers: [{ id: 'look', t: 1, label: '看向右边' }] };
    const batch = { label: '节拍', times: [0, 0.5, 1, 1.5] };
    const next = addBeatMarkers(doc, batch)!;
    expect(next.markers?.map((m) => m.t)).toEqual(batch.times);
    expect(next.markers?.[2]).toEqual(doc.markers[0]);
    expect(addBeatMarkers(next, batch)).toBe(next);
    expect(addBeatMarkers(doc, { label: 'a', times: Array.from({ length: MAX_ANIMATION_MARKERS }, (_, i) => i / 100) })).toBeNull();
    expect(doc.markers).toHaveLength(1);
  });
});
