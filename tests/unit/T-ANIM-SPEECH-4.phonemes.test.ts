import { describe, expect, it } from 'vitest';
import { analyzeSpeech } from '../../apps/desktop/src/renderer/audio/speech';
import { voiceParams } from '../../apps/desktop/src/renderer/audio/schedule';
import { sampleTrack, type EaseEval } from '../../apps/desktop/src/shared/animation/edit';
import { fitSpeech, type MouthFrame } from '../../apps/desktop/src/shared/animation/lip-sync';
import {
  alignPhonemes, decodePhonemes, draftShapes, mapShape, MAX_PHONEME_BYTES, MAX_PHONEMES, movePhonemeEdge, parsePhonemes, phonemeText, type Phoneme,
} from '../../apps/desktop/src/shared/animation/phonemes';
import { resolveShared } from '../../apps/desktop/src/shared/animation/resolve';
import { AnimationDocSchema, newAnimationDoc, parseAnimation, serializeAnimation } from '../../apps/desktop/src/shared/animation/schema';
import { runAnimation } from './helpers/anim-runtime';
import { playerRig } from './helpers/player-rig';

const ease: EaseEval = () => (v) => v;
const span = { from: 0, to: 2 };
const frames: MouthFrame[] = Array.from({ length: 40 }, (_, i) => ({ t: (i + 0.5) / 20, mouthOpen: 0.6, mouthWide: 0.15 }));
const project = (props: object = {}, extra: object[] = []) => AnimationDocSchema.parse({
  ...newAnimationDoc('Speech'),
  layers: [{ id: 'actor', name: 'P', type: 'player', props, expression: { brows: false, mouth: [2, 5, 3, 2] } }, ...extra],
});
const read = (input: string) => {
  const result = parsePhonemes(input);
  if ('error' in result) throw new Error(result.error);
  return result.cues;
};

describe('T-ANIM-SPEECH-4 定时音素和口型草稿', () => {
  it('UTF-8、TSV/CSV、重音数字、IPA、闭口、逐段覆盖与按标签批改后可回读', () => {
    const source = '\uFEFFstart,end,phoneme,shape\r\n0,0.1,M\r\n0.1\t0.2\tIY0\r\n.2 .3 IY1 o\n.3 .4 /ʃ/\n.4 .5 [ŋ]\n.6 .7 unknown u\n.7 .8 静音';
    const decoded = decodePhonemes(new TextEncoder().encode(source));
    if ('error' in decoded) throw new Error(decoded.error);
    expect(decoded.cues.map((c) => c.shape)).toEqual(['m', 'i', 'o', 's', 'l', 'u', 'm']);
    const first = mapShape(decoded.cues, 1, 's', false);
    expect(first[2]!.shape).toBe('o');
    const all = mapShape(first, 1, 'f', true);
    expect(all.map((c) => c.shape)).toEqual(['m', 'f', 'f', 's', 'l', 'u', 'm']);
    expect(read(phonemeText(all))).toEqual(all);
    expect(decoded.cues[1]!.shape).toBe('i');
  });

  it('mouthCues 代号与音素分开映射，展开只保留时间、标签与嘴型', () => {
    const cues = read(JSON.stringify({
      metadata: { soundFile: 'private.wav' },
      mouthCues: ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'X'].map((value, i) => ({ start: i, end: i + 1, value })),
    }));
    expect(cues.map((c) => c.shape)).toEqual(['m', 's', 'i', 'a', 'o', 'u', 'f', 'l', 'm']);
    expect(phonemeText(cues)).not.toContain('private');
    expect(read(phonemeText(cues))).toEqual(cues);
    expect(read('0 0.1 A')[0]!.shape).toBe('a');
  });

  it('可以在窗口修正未知音素、移动共用边界或单独缩短一段，不影响源标签或跨越空隙', () => {
    const raw = '0 0.1 B\n0.1 0.2 unknown\n0.4 0.5 EH';
    const invalid = decodePhonemes(new TextEncoder().encode(raw));
    expect(invalid).toEqual({ error: 'symbol', line: 2, editable: raw });
    const cues = read(raw.replace('unknown', 'unknown u'));
    const edited = movePhonemeEdge(cues, 1, 'from', 0.12);
    expect(edited[0]!.to).toBe(0.12);
    expect(edited[1]!.from).toBe(0.12);
    expect(cues[0]!.to).toBe(0.1);
    const trimmed = movePhonemeEdge(edited, 1, 'to', 0.18);
    expect(trimmed[1]!.to).toBe(0.18);
    expect(trimmed[2]!.from).toBe(0.4);
    expect(movePhonemeEdge(trimmed, 1, 'to', 0.41)).toBe(trimmed);
    expect(movePhonemeEdge(trimmed, 0, 'to', 0.25)).toBe(trimmed);
    expect(movePhonemeEdge(trimmed, 1, 'from', NaN)).toBe(trimmed);
  });

  it('整批拒绝损坏文件、重叠区间、非法数字、未知音素和无效映射，带错误行号', () => {
    expect(decodePhonemes(new Uint8Array([0xff]))).toEqual({ error: 'encoding', line: 1 });
    expect(decodePhonemes(new Uint8Array(MAX_PHONEME_BYTES + 1))).toEqual({ error: 'size', line: 1 });
    expect(parsePhonemes('# note\n0 0.5 B\n0.3 0.8 AH')).toEqual({ error: 'overlap', line: 3 });
    for (const s of ['NaN 0.1 M', '-0.1 0 B', '1 1 O', '2 1 L', '0 Infinity A', '0 0x10 F']) {
      expect(parsePhonemes(s)).toEqual({ error: 'time', line: 1 });
    }
    expect(parsePhonemes('0 1 unknown')).toEqual({ error: 'symbol', line: 1 });
    expect(parsePhonemes('0 1 P extra')).toEqual({ error: 'shape', line: 1 });
    expect(parsePhonemes('0 1 P m 5')).toEqual({ error: 'format', line: 1 });
    expect(parsePhonemes('{"mouthCues":[{"start":0,"end":1,"value":"bad"}]}')).toEqual({ error: 'format', line: 1 });
    expect(parsePhonemes('{"mouthCues":[')).toEqual({ error: 'format', line: 1 });
    const huge = Array.from({ length: MAX_PHONEMES + 1 }, (_, i) => [i, i + 1, 'm'].join(' ')).join('\n');
    expect(parsePhonemes(huge)).toEqual({ error: 'limit', line: MAX_PHONEMES + 1 });
  });

  it('原录音标签跟随跳过的源时间、片段起点、变速和变体音高，静音优先于元音', async () => {
    const cue = { sound: 'local:voice', variant: { file: 'local:voice', volume: 1, pitch: 1.25 }, gain: 1, rate: 1.6, offset: 0.5, at: 0.5, pan: 0 };
    const hz = 16_000;
    const data = Float32Array.from({ length: hz * 3 }, (_, i) => i >= 1.5 * hz && i < 2.5 * hz ? 0 : Math.sin(220 * 2 * Math.PI * i / hz) * 0.32);
    const sound = { sampleRate: hz, numberOfChannels: 1, duration: data.length / hz, getChannelData: () => data };
    const audio = await analyzeSpeech(cue, sound, span, { fps: 60, strength: 1, gateDb: -42 });
    const original = read('0 0.5 M\n0.5 1 IY1\n1 1.5 UW\n1.5 2.5 AA1\n2.5 3 F');
    const clip = { at: cue.at, offset: cue.offset, rate: voiceParams(cue).rate };
    const phonemes = alignPhonemes(original, 'source', clip);
    expect(phonemes[1]).toMatchObject({ from: 0.5, to: 0.75 });
    expect(alignPhonemes(original, 'clip', clip)[1]).toMatchObject({ from: 1, to: 1.5 });
    expect(alignPhonemes(original, 'timeline', clip)).toEqual(original);
    const result = fitSpeech(project(), audio, { from: 0.5, to: 1.75 }, { player: 'actor', phonemes }, ease);
    if ('error' in result) throw new Error(result.error);
    expect(result.hints).toBe(4);
    const parsed = parseAnimation(serializeAnimation(result.doc));
    if (!parsed.ok) throw new Error('invalid');
    const rig = playerRig();
    const run = await runAnimation(parsed.doc, {}, undefined, { player: (async () => rig.handle) as never });
    const at = (t: number) => { run.instance.update(t); return rig.pose().face!; };
    expect(at(0.62).mouthWide).toBeGreaterThan(0.6);
    expect(at(0.85).mouthWide).toBeLessThan(-0.7);
    expect(at(1.2)).toMatchObject({ mouthOpen: 0, mouthWide: 0 });
    expect(at(1.6).mouthOpen).toBeLessThan(0.3);
    expect(at(0.62).mouthWide).toBeGreaterThan(0.6);
  });

  it('一个字幕内可以连续引导多个嘴型，空隙跟随整句提示，短音可被保留，手工姿态和区间外的键不动', () => {
    const custom = { t: 0.5, v: -0.1, ease: 'hold' };
    const doc = project({ mouthWide: { keys: [custom, { t: 1.8, v: 0.23 }] }, smile: 0.25 }, [
      { id: 'one', type: 'text', name: 'Line', text: 'hi', from: 0, to: 1.4, dialogue: { speaker: 'actor', hint: 'i' }, props: {} },
    ]);
    const phonemes = read('0.2 0.4 m\n0.4 0.7 u\n0.840 0.860 o\n1.5 1.7 a');
    const result = fitSpeech(doc, frames, span, { captions: ['one'], phonemes }, ease);
    if ('error' in result) throw new Error(result.error);
    expect(result.hints).toBe(3);
    const actor = resolveShared(result.doc).layers[0]!;
    expect(actor).toMatchObject({ expression: { mouth: [2, 5, 3, 2] }, props: { smile: 0.25 } });
    expect(actor.props.mouthWide).toMatchObject({ keys: expect.arrayContaining([custom, { t: 1.8, v: 0.23 }]) });
    const wide = (at: number) => sampleTrack(actor.props.mouthWide, 0, at, ease);
    expect(wide(0.1)).toBeGreaterThan(0.5);
    for (const at of [0.2, 0.3, 0.4]) expect(wide(at)).toBe(0);
    expect(wide(0.6)).toBeLessThan(-0.5);
    expect(wide(0.85)).toBeLessThan(-0.4);
    expect(wide(1.1)).toBeGreaterThan(0.5);
    expect(fitSpeech(doc, frames, span, { captions: ['one'], phonemes: read('1.5 1.7 a') }, ease)).toEqual({ error: 'noHints' });
  });

  it('自动分段能再编辑，静音保持，超出关键帧预算时不写入半个草稿', () => {
    const coarse = draftShapes(frames.map((f, i) => i > 10 && i < 20 ? { ...f, mouthOpen: 0, mouthWide: 0 } : f), span);
    expect(coarse.map((c) => c.shape)).toEqual(['l', 'm', 'l']);
    const edited = mapShape(coarse, 0, 'u', false);
    const result = fitSpeech(project(), frames, span, { player: 'actor', phonemes: edited }, ease);
    if ('error' in result) throw new Error(result.error);
    const wide = resolveShared(result.doc).layers[0]!.props.mouthWide;
    expect(sampleTrack(wide, 0, 0.2, ease)).toBeLessThan(-0.7);
    expect(sampleTrack(wide, 0, 0.75, ease)).toBe(0);
    const dense: Phoneme[] = Array.from({ length: 300 }, (_, i) => ({ from: i / 150, to: (i + 1) / 150, label: 'A', shape: 'a' }));
    expect(fitSpeech(project(), frames, span, { player: 'actor', phonemes: dense }, ease)).toEqual({ error: 'budget' });
  });
});
