import { describe, expect, it } from 'vitest';
import { analyzeSpeech, speechRange } from '../../apps/desktop/src/renderer/audio/speech';
import { resolvedCue } from '../../apps/desktop/src/renderer/audio/clip-source';
import { fitSpeech, shapeAt, type MouthFrame } from '../../apps/desktop/src/shared/animation/lip-sync';
import { sampleTrack, type EaseEval } from '../../apps/desktop/src/shared/animation/edit';
import { resolveShared } from '../../apps/desktop/src/shared/animation/resolve';
import { toLocalTime, toOuterTime } from '../../apps/desktop/src/shared/animation/composition-time';
import { shiftLayers } from '../../apps/desktop/src/shared/animation/shift-layers';
import { AnimationDocSchema, isKeyed, MAX_KEYS, newAnimationDoc, serializeAnimation, parseAnimation } from '../../apps/desktop/src/shared/animation/schema';
import { runAnimation } from './helpers/anim-runtime';
import { playerRig } from './helpers/player-rig';

const ease: EaseEval = () => (v) => v;
const cue = { sound: 'local:speech', variant: { file: 'local:voice', volume: 1, pitch: 1 }, at: 0, gain: 1, rate: 1, pan: 0 };
const options = { fps: 60, gateDb: -42, strength: 1 };
const range = { from: 0, to: 2 };
const target = { player: 'a' };
const project = (more: object = {}, extra: object[] = []) => AnimationDocSchema.parse({
  ...newAnimationDoc('Speech'),
  layers: [{ id: 'a', name: 'A', type: 'player', props: {}, ...more }, ...extra],
});
const pcm = (freqAt: (t: number) => number) => {
  const hz = 16000;
  const samples = Float32Array.from({ length: hz * 2 }, (_, i) => 0.3 * Math.sin(2 * Math.PI * i / hz * freqAt(i / hz)));
  const channels = [samples, samples.map((v) => -v)];
  return { sampleRate: hz, numberOfChannels: 2, duration: 2, getChannelData: (n: number) => channels[n]! };
};
const frames = Array.from({ length: 40 }, (_, i) => ({ t: (i + 0.5) / 20, mouthOpen: i % 3 ? 0.35 : 0.75, mouthWide: 0.25 }));
const generated = () => {
  const result = fitSpeech(project(), frames, range, target, ease);
  if ('error' in result) throw new Error(result.error);
  return result.doc;
};

describe('T-ANIM-SPEECH 本地音频转口型', () => {
  it('左右反相仍能分辨亮暗和安静，口型在已生成的模板实际播放，乱序逐帧相同', async () => {
    const data = await analyzeSpeech(cue, pcm((t) => t < 0.5 ? 220 : t < 1 ? 0 : 3200), range, options);
    expect(data[0]!.mouthOpen).toBeGreaterThan(0.55);
    expect(data.at(-1)!.mouthWide).toBeGreaterThan(data[0]!.mouthWide);
    expect(data.find((s) => s.t > 0.65)).toMatchObject({ mouthOpen: 0, mouthWide: 0 });
    const result = fitSpeech(project(), data, range, target, ease);
    if ('error' in result) throw new Error(result.error);
    const parsed = parseAnimation(serializeAnimation(result.doc));
    if (!parsed.ok) throw new Error(parsed.issues[0]?.message);
    const rig = playerRig();
    const run = await runAnimation(parsed.doc, {}, undefined, { player: (async () => rig.handle) as never });
    const at = (t: number) => { run.instance.update(t); return rig.pose().face!; };
    const voice = at(0.3).mouthOpen;
    expect(voice).toBeGreaterThan(0.5);
    expect(at(0.75)).toMatchObject({ mouthOpen: 0, mouthWide: 0 });
    expect(at(0.3).mouthOpen).toBe(voice);
  });

  it('使用原声入点、变速、播放时长与淡入，过时的音频、静音、已取消分别处理', async () => {
    const clipped = { ...cue, at: 0.4, offset: 0.5, rate: 2, duration: 0.6, fadeIn: 0.2 };
    const buffer = pcm((t) => t < 1 ? 200 : 0);
    expect(speechRange(clipped, buffer, range)).toEqual({ from: 0.4, to: 1 });
    const data = await analyzeSpeech(clipped, buffer, range, options);
    expect(data[0]!.mouthOpen).toBeLessThan(data[3]!.mouthOpen);
    expect(data.at(-1)!.mouthOpen).toBe(0);
    expect(data.every((f) => f.t >= 0.4 && f.t <= 1)).toBe(true);
    const silent = await analyzeSpeech({ ...cue, gain: 0 }, buffer, range, options);
    expect(silent.every((f) => f.mouthOpen === 0 && f.mouthWide === 0)).toBe(true);
    const aborted = new AbortController();
    aborted.abort();
    expect(await analyzeSpeech(cue, buffer, range, options, aborted.signal)).toEqual([]);
    expect(resolvedCue(clipped, 0, [cue])).toBeNull();
    expect(resolvedCue(clipped, 0, [clipped])).toBe(clipped);
  });

  it('相邻两句中间的静音平台只需两端键，整段每帧闭口，前后都能张嘴', async () => {
    const data = await analyzeSpeech(cue, pcm((t) => t > 0.625 && t < 1.25 ? 0 : 330), range, options);
    const doc = project({}, ['first', 'last'].map((id, i) => ({
      id, type: 'text', name: id, text: id, from: i, to: i + 1, props: {}, dialogue: { speaker: 'a' },
    })));
    const result = fitSpeech(doc, data, range, { captions: ['first', 'last'] }, ease);
    if ('error' in result) throw new Error(result.error);
    const track = resolveShared(result.doc).layers[0]!.props.mouthOpen;
    for (let frame = 42; frame <= 72; frame++) expect(sampleTrack(track, 0, frame / 60, ease)).toBe(0);
    for (const at of [0.3, 1.6]) expect(sampleTrack(track, 0, at, ease)).toBeGreaterThan(0.2);
  });

  it('根据每句的说话人与唇形分配两个角色，保留皮肤表情，换算组内时刻', () => {
    const doc = project({ expression: { brows: false, blink: { every: 4 } } }, [
      { id: 'g', name: 'Group', type: 'group', composite: true, offset: 0.5, props: {} },
      { id: 'b', name: 'B', type: 'player', parent: 'g', props: {} },
      { id: 'first', name: 'One', type: 'text', text: 'one', from: 0, to: 1, props: {}, dialogue: { speaker: 'a', hint: 'u' } },
      { id: 'last', name: 'Two', type: 'text', text: 'two', from: 1, to: 2, props: {}, dialogue: { speaker: 'b', hint: 'i' } },
    ]);
    const result = fitSpeech(doc, frames, range, { captions: ['first', 'last'] }, ease);
    if ('error' in result) throw new Error(result.error);
    const out = resolveShared(result.doc);
    const a = out.layers[0]!;
    const b = out.layers[2]!;
    expect(a).toMatchObject({ expression: { brows: false, blink: { every: 4 } } });
    expect(sampleTrack(a.props.mouthWide, 0, 0.4, ease)).toBeLessThan(-0.5);
    expect(sampleTrack(a.props.mouthOpen, 0, 1.5, ease)).toBe(0);
    expect(sampleTrack(b.props.mouthWide, 0, 1, ease)).toBeGreaterThan(0.5);
    expect(sampleTrack(b.props.mouthOpen, 0, 0.4, ease)).toBe(0);
    expect(shapeAt(frames[1]!, 'm')).toMatchObject({ mouthOpen: 0, mouthWide: 0 });
    expect(shapeAt({ t: 1, mouthOpen: 0, mouthWide: 0 }, 'a').mouthOpen).toBe(0);
    expect(doc.layers[0]!.props).toEqual({});
  });

  it('小段重算后原样保留手调的键、删掉的键、区间外的键和其它属性，保存再开也一样', () => {
    const doc = generated();
    const before = doc.layers[0]!.props;
    before.smile = 0.5;
    if (!isKeyed(before.mouthOpen)) throw new Error('missing keys');
    const kept = before.mouthOpen.keys.find((k) => k.t > 0.3)!;
    kept.v = 0.19;
    kept.ease = 'hold';
    const removed = before.mouthOpen.keys.splice(before.mouthOpen.keys.findIndex((k) => k.t > 0.7), 1)[0]!;
    const tail = before.mouthOpen.keys.filter((k) => k.t > 1);
    let current = doc;
    for (let pass = 0; pass < 2; pass++) {
      const result = fitSpeech(current, frames.map((f) => ({ ...f, mouthOpen: 0.4 })), { from: 0.25, to: 1 }, target, ease);
      if ('error' in result) throw new Error(result.error);
      const parsed = parseAnimation(serializeAnimation(result.doc));
      if (!parsed.ok) throw new Error('invalid');
      current = parsed.doc;
      const track = current.layers[0]!.props.mouthOpen;
      if (!isKeyed(track)) throw new Error('missing keys');
      expect(track.keys.filter((k) => k.t > 1)).toEqual(tail);
      expect(track.keys).toContainEqual(kept);
      expect(track.keys.find((k) => k.t === removed.t)).toBeUndefined();
      expect(current.layers[0]!.props.smile).toBe(0.5);
    }
  });

  it('在硬上限内降采样，无法保全静音边缘或手调键时原子拒绝', () => {
    const doc = { ...project(), duration: 100 };
    const data: MouthFrame[] = Array.from({ length: 2000 }, (_, i) => ({ t: i / 20 + 0.025, mouthOpen: i % 2 ? 0.1 : 1, mouthWide: 0.3 }));
    const result = fitSpeech(doc, data, { from: 0, to: 100 }, target, ease);
    if ('error' in result) throw new Error(result.error);
    expect(result.reduced).toBe(true);
    const keys = result.doc.layers[0]!.props.mouthOpen;
    expect(isKeyed(keys) && keys.keys.length).toBe(MAX_KEYS);
    expect(AnimationDocSchema.safeParse(result.doc).success).toBe(true);
    expect(fitSpeech(doc, data.map((f, i) => i % 2 ? { ...f, mouthOpen: 0 } : f), { from: 0, to: 100 }, target, ease)).toEqual({ error: 'budget' });
    expect(fitSpeech(project({ locked: true }), frames, range, target, ease)).toEqual({ error: 'locked' });
    expect(fitSpeech(project({ props: { mouthOpen: { keys: [{ t: 0, v: 1 }], loop: { after: 'repeat' } } } }), frames, range, target, ease)).toEqual({ error: 'loop' });
  });

  it('整层平移、进入和离开合成后仍能识别自动键，不把平移当手改', () => {
    const doc = generated();
    const grouped = AnimationDocSchema.parse({ ...doc, duration: 4, layers: [
      { id: 'scene', type: 'group', composite: true, offset: 0.35, name: 'Group', props: {} },
      { ...doc.layers[0], parent: 'scene', from: 0 },
    ] });
    const viewed = toOuterTime(grouped);
    expect(toLocalTime(viewed, grouped)).toEqual(grouped);
    const moved = shiftLayers(viewed, ['a'], 0.55, { inside: null, duration: 4, frame: 1 / 60, contents: true })!;
    const stored = toLocalTime(moved, grouped);
    const at = (t: number) => t + 0.9;
    const result = fitSpeech(stored, frames.map((k) => ({ ...k, t: at(k.t) })), { from: at(0), to: at(2) }, target, ease);
    if ('error' in result) throw new Error(result.error);
    expect(result.protected).toBe(0);
    expect(AnimationDocSchema.safeParse(result.doc).success).toBe(true);
  });

  it('动作片段控制嘴部或合成时间重映射时提示冲突，片段排除面部后可生成', () => {
    // 遮罩只能选择片段里确有的部位。保留点头、排除嘴部时，口型可以独立写入。
    const clip = { name: 'Talk', id: 'talk', at: 0.5, length: 1, tracks: {
      headX: [{ t: 0, v: 0 }, { t: 0.5, v: 15 }, { t: 1, v: 0 }],
      mouthOpen: [{ t: 0, v: 0.5 }, { t: 1, v: 0 }],
    } };
    const withClip = project({ motionClips: [clip] });
    expect(fitSpeech(withClip, frames, range, target, ease)).toEqual({ error: 'motion' });
    const headOnly = project({ motionClips: [{ ...clip, mask: ['head'] }] });
    const changed = fitSpeech(headOnly, frames, range, target, ease);
    expect(changed).toHaveProperty('doc');
    if ('doc' in changed) expect(changed.doc.layers[0]).toMatchObject({ motionClips: [{ mask: ['head'], tracks: clip.tracks }] });
    const remapped = project({ parent: 'g' }, [{
      id: 'g', type: 'group', name: 'Remap', composite: true, remap: { keys: [{ t: 0, v: 1 }, { t: 2, v: 0 }] }, props: {},
    }]);
    expect(fitSpeech(remapped, frames, range, target, ease)).toEqual({ error: 'remap' });
  });
});
