// T-ANIM-AUDIO：旧动画、音频片段和节拍标记。播放结果核对实际生成的模板对 ctx.audio.cue 的调用。
import { describe, expect, it } from 'vitest';
import { AudioCueSchema, MAX_AUDIO_GAIN_KEYS, type AudioCue } from '../../packages/template-sdk/src/index';
import { gainAt, gainKeyIndex, setGainKey, splitGainKeys } from '../../apps/desktop/src/shared/animation/audio-gain';
import { BlastSoundSchema, blastGain, planBlastSound } from '../../apps/desktop/src/shared/animation/blast-sound';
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

describe('T-ANIM-AUDIO-6 音量关键帧', () => {
  const keys = [{ t: 0, v: 1 }, { t: 1, v: 0.2 }, { t: 2, v: 1 }];
  it('共享文档、命令和 Worker 边界拒绝乱序、重复、异常值及超额关键帧', () => {
    const many = Array.from({ length: MAX_AUDIO_GAIN_KEYS }, (_, i) => ({ t: i / 100, v: 1 }));
    for (const gainKeys of [[], [...keys].reverse(), [keys[0], keys[0]], [{ t: 0, v: -1 }], [{ t: 0, v: 2.01 }], [{ t: Infinity, v: 1 }], [...many, { t: 3, v: 1 }]]) {
      expect(AnimSoundSchema.safeParse({ ...modern, gainKeys }).success).toBe(false);
      expect(SoundPatchSchema.safeParse({ gainKeys }).success).toBe(false);
      expect(AudioCueSchema.safeParse({ sound: 'test:v', at: 0, gain: 1, pan: 0, rate: 1, variant: null, gainKeys }).success).toBe(false);
    }
    expect(setGainKey(many, 3, 1)).toBeNull();
    expect(setGainKey(many, 0, 1.2)?.[0]).toEqual({ t: 0, v: 1.2 });
    for (const at of [-1, 0, 0.715, 2.55, 3]) {
      const split = splitGainKeys(many, at);
      for (const gainKeys of split) expect(SoundPatchSchema.safeParse({ gainKeys }).success).toBe(true);
    }
  });

  it('拖动不能覆盖相邻关键帧。片段左端裁短后仍按原时间播放，重新拉长时恢复隐藏的键', () => {
    const moved = setGainKey(keys, 3, 0.4, 1)!;
    expect(moved[1]!.t).toBeLessThan(2);
    expect(gainKeyIndex(moved, moved[1]!.t)).toBe(1);
    expect(gainAt(keys, -1)).toBe(1);
    expect(gainAt(keys, 3)).toBe(1);
    const sound = { ...modern, gainKeys: keys };
    const shorter = AnimSoundSchema.parse({ ...sound, ...trimSound(sound, 'in', 1.5, 10, 1.5, 8) });
    expect(shorter.gainKeys?.[0]?.t).toBe(-0.5);
    expect(gainAt(shorter.gainKeys, 0)).toBeCloseTo(0.6);
    expect(trimSound(shorter, 'in', 1, 10, 1.5, 8)?.gainKeys).toEqual(keys);
    expect(keys[0]!.t).toBe(0);
  });

  it('变长时宿主和 Worker 缩放相同的局部时间。音量和静音仍通过原来的基础增益传递', async () => {
    const doc = AnimationDocSchema.parse({
      ...base(), duration: { $param: 'length' }, params: [{ key: 'length', label: '时长', type: 'duration', default: 8, min: 1, max: 30 }],
      sounds: [{ ...modern, gainKeys: keys }], audioTracks: [{}, { gain: 0.5 }],
    });
    const scaled = resolveDoc(doc, { length: 16 });
    const runtime = await runAnimation(doc, { length: 16 });
    expect(scaled.sounds[0]!.gainKeys).toEqual(keys.map(({ t, v }) => ({ t: t * 2, v })));
    expect(runtime.cues[0]).toMatchObject({ at: 2, opts: { gain: 0.4, gainKeys: scaled.sounds[0]!.gainKeys } });
    const parsed = parseAnimation(serializeAnimation(doc));
    expect(parsed.ok && parsed.doc.sounds[0]!.gainKeys).toEqual(keys);
    expect(resolvedCue(resolveDoc(doc).sounds[0]!, 0, [cue])).toBeNull();
    expect(resolvedCue(resolveDoc(doc).sounds[0]!, 0, [{ ...cue, gainKeys: keys }])).not.toBeNull();
  });
});

describe('T-ANIM-AUDIO-7 从爆炸位置烘焙普通音效', () => {
  const output = { width: 1920, height: 1080 };
  const options = { layer: 'fx', sound: 'test:boom', track: 1, unit: 160, range: 10, gain: 1 };
  const solve = () => (x: number) => x;
  const fx = { id: 'fx', type: 'fx', name: 'Blast', kind: 'explosion', from: 0.5, props: { x: 480, z: 640 } };
  const doc = (...layers: object[]) => AnimationDocSchema.parse({ ...base(), sounds: [], layers });

  it('中心、边界和范围外的音量，目标图层的转向，以及听者在爆炸时刻的位置', () => {
    expect([0, 5, 10, 20].map((n) => blastGain(n, 10, 1))).toEqual([1, 0.5, 0, 0]);
    const source = doc(fx);
    expect(planBlastSound(source, options, output, solve)).toMatchObject({
      sound: { at: 0.5, sound: 'test:boom', track: 1, gain: 0.5, pan: 0.6 }, distance: 5, issue: null,
    });
    const moving = doc(
      { id: 'actor', name: 'Listener', type: 'null', props: { x: { keys: [{ t: 0, v: 0 }, { t: 1, v: 320 }] } } },
      { id: 'source', name: 'Source', type: 'null', props: { x: 160, rotY: 90 } },
      { ...fx, target: 'source' },
    );
    const planned = planBlastSound(moving, { ...options, listener: 'actor' }, output, solve);
    expect(planned).toMatchObject({ sound: { gain: 0.5, pan: 0.8 } });
    expect(source.sounds).toEqual([]);
  });

  it('场景偏移与硬切镜头都按实际爆点计算。重复、超距和不能唯一定位的爆点不写入', () => {
    const scene = { id: 'scene', name: 'Stage', type: 'group', composite: true, scene3d: true, props: {} };
    const blast = { ...fx, parent: 'scene', props: {} };
    const source = doc({
      ...scene, offset: 2, camera: { type: 'perspective', fov: 30 },
      shots: { main: 'A', cameras: [{ id: 'other', name: 'B', camera: { type: 'perspective', fov: 90 } }],
        cuts: [{ t: 0, camera: 'main' }, { t: 2.5, camera: 'other' }] },
    }, blast);
    const req = { ...options, unit: 108 };
    const measured = planBlastSound(source, req, output, solve);
    if ('error' in measured) throw new Error(measured.error);
    expect(measured.sound).toMatchObject({ at: 2.5, gain: 0.5, pan: 0 });
    expect(measured.sound).not.toHaveProperty('position');
    expect(planBlastSound({ ...source, sounds: [measured.sound] }, req, output, solve)).toMatchObject({ issue: 'duplicate' });
    expect(planBlastSound(source, { ...req, range: 2 }, output, solve)).toMatchObject({ issue: 'silent' });
    const remap = doc({ ...scene, remap: { keys: [{ t: 0, v: 0 }, { t: 1, v: 2 }] } }, blast);
    expect(planBlastSound(remap, req, output, solve)).toEqual({ error: 'remap' });
    expect(planBlastSound(remap, { ...req, manual: { distance: 2, pan: -0.1, at: 0.25 } }, output, solve)).toMatchObject({ sound: { gain: 0.8, pan: -0.1, at: 0.25 } });
    expect(BlastSoundSchema.safeParse({ ...req, range: 0 }).success).toBe(false);
    expect(BlastSoundSchema.safeParse({ ...req, listener: '../../' }).success).toBe(false);
  });
});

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
