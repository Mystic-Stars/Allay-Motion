// T-SND-5：导入上限和解码上限一致；播放、拖听、区间导出共用素材时间换算。
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AudioCueSchema, type AudioCue } from '../../packages/template-sdk/src/index';
import { importSoundFiles } from '../../apps/desktop/src/main/resources/imported-sounds';
import { MAX_SOUND_FILE_BYTES } from '../../apps/desktop/src/shared/sound-file';
import { AudioWavSchema } from '../../apps/desktop/src/shared/export';
import { mixOffline } from '../../apps/desktop/src/renderer/audio/mix';
import { clipDuration, fadeTimes, levelAt, scheduleCues, voiceWindow } from '../../apps/desktop/src/renderer/audio/schedule';
import { MIX_SAMPLE_RATE, SoundBank } from '../../apps/desktop/src/renderer/audio/sound-bank';
import { encodeWav } from '../../apps/desktop/src/renderer/audio/wav';

const MiB = 1024 * 1024;
const cue = (patch: Partial<AudioCue> = {}): AudioCue => ({
  sound: 'test:voice', at: 2, gain: 0.8, rate: 1, pan: 0,
  variant: { file: 'test:file', volume: 1, pitch: 1 }, ...patch,
});
const buffer = (duration: number) => ({ duration, length: duration * MIX_SAMPLE_RATE, numberOfChannels: 2 }) as AudioBuffer;

// 只模拟 Web Audio 接口，检查送进浏览器的参数。真实解码和离线渲染由引擎测试验证。
class AudioMock {
  static starts: [number, number][] = [];
  static stops: number[] = [];
  static envelope: [string, number, number][] = [];
  static sizes: number[] = [];
  constructor(readonly channels: number, readonly length: number) {}
  destination = {};
  decodeAudioData(bytes: ArrayBuffer) {
    AudioMock.sizes.push(bytes.byteLength);
    if (bytes.byteLength < 44) throw new Error('bad data');
    return Promise.resolve(buffer((bytes.byteLength - 44) / (4 * MIX_SAMPLE_RATE)));
  }
  createBufferSource() {
    return {
      playbackRate: { value: 0 },
      connect: (to: AudioNode) => to,
      start: (at: number, offset: number) => AudioMock.starts.push([at, offset]),
      stop: (when: number) => AudioMock.stops.push(when),
    };
  }
  createGain() {
    return {
      gain: {
        value: 0,
        cancelScheduledValues: () => undefined,
        setValueAtTime: (v: number, t: number) => AudioMock.envelope.push(['set', v, t]),
        linearRampToValueAtTime: (v: number, t: number) => AudioMock.envelope.push(['ramp', v, t]),
      },
      connect: (to: AudioNode) => to,
      disconnect: () => undefined,
    };
  }
  createStereoPanner() { return { pan: { value: 0 }, connect: (to: AudioNode) => to }; }
  startRendering() { return Promise.resolve({ getChannelData: () => new Float32Array(this.length).fill(0.5) }); }
}

afterEach(() => {
  vi.unstubAllGlobals();
  AudioMock.sizes = [];
  AudioMock.starts = [];
  AudioMock.stops = [];
  AudioMock.envelope = [];
});

describe('T-SND-5 导入和声音预检', () => {
  it('以前 16 MiB 以上能复制却无法解码；现在 100 秒的双声道和 32 MiB 边界都交给解码器', async () => {
    vi.stubGlobal('OfflineAudioContext', AudioMock);
    const tmp = mkdtempSync(join(tmpdir(), 'audio-import-'));
    try {
      const source = join(tmp, 'voice.wav');
      const samples = new Float32Array(100 * MIX_SAMPLE_RATE);
      samples[0] = 0.5;
      writeFileSync(source, encodeWav([samples, samples], MIX_SAMPLE_RATE));
      const out = join(tmp, 'imported');
      const event = await importSoundFiles(out, [source]);
      expect(event).toEqual({ ids: ['allay_user:imported.voice'], skipped: 0 });
      const file = join(out, 'assets/allay_user/sounds/imported/voice.wav');
      const bank = new SoundBank(async (name) => name === 'voice' ? new Uint8Array(readFileSync(file)) : new Uint8Array(Number(name)));
      expect((await bank.buffer('voice'))?.duration).toBe(100);
      expect(MAX_SOUND_FILE_BYTES).toBe(32 * MiB);
      for (const size of [16 * MiB, 16 * MiB + 4, 20 * MiB, 32 * MiB]) {
        expect((await bank.inspect(String(size))).kind).toBe('ready');
      }
      expect((await bank.inspect(String(32 * MiB + 1))).kind).toBe('undecodable');
      expect(AudioMock.sizes).toEqual([100 * MIX_SAMPLE_RATE * 4 + 44, 16 * MiB, 16 * MiB + 4, 20 * MiB, 32 * MiB]);
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });

  it('缺失可重试，解码失败单列并去重，静音轨不报错，换资源层后重新解码', async () => {
    vi.stubGlobal('OfflineAudioContext', AudioMock);
    let voice: Uint8Array | null = null;
    const bank = new SoundBank(async () => voice);
    const cues = [cue(), cue(), cue({ sound: 'test:muted', variant: null, gain: 0 }), cue({ sound: 'test:none', variant: null })];
    cues.push(cue({ sound: 'test:silent', variant: null, gainKeys: [{ t: 0, v: 0 }, { t: 1, v: 0 }] }));
    expect(await bank.prepare(cues)).toEqual({ voices: [], missing: ['test:voice', 'test:none'], undecodable: [] });
    voice = new Uint8Array(8);
    expect(await bank.prepare(cues)).toEqual({ voices: [], missing: ['test:voice', 'test:none'], undecodable: ['test:voice'] });
    bank.clear();
    voice = new Uint8Array(100);
    expect((await bank.prepare(cues)).voices).toHaveLength(2);
    expect(AudioMock.sizes).toEqual([8, 100]);
  });
});

describe('T-SND-6 起止、重放、区间混音', () => {
  it('T-SND-11 子模板已裁的时间按播放速率及变体音高换算音源入点，淡入和关键帧不重头播', () => {
    const cut = cue({ at: 2, offset: 0.25, trimStart: 1, rate: 1.25, duration: 2, fadeIn: 2,
      gainKeys: [{ t: -1, v: 0 }, { t: 1, v: 2 }], variant: { file: 'test:file', volume: 1, pitch: 1.2 } });
    const voice = { cue: cut, buffer: buffer(4.75) };
    expect(clipDuration(cut, voice.buffer.duration)).toBe(2);
    expect(voiceWindow(voice, { from: 0, startAt: 0 })).toMatchObject({ start: 2, offset: 1.75, end: 4 });
    expect(voiceWindow(voice, { from: 2.5, startAt: 0 })).toMatchObject({ start: 2.5, offset: 2.5, end: 4 });
    expect(voiceWindow({ cue: cut, buffer: buffer(1.5) }, { from: 0, startAt: 0 })).toBeNull();
    expect(levelAt(fadeTimes(cut, 2), 0)).toBe(0.5);
    expect(levelAt(fadeTimes(cut, 2), 0.5)).toBe(0.75 * 1.5);
    expect(AudioCueSchema.safeParse({ ...cut, trimStart: -1 }).success).toBe(false);
  });

  it('T-SND-10 十秒录音从第五秒继续，增益线和淡入分别插值，预览和离线调度只差上下文起点', async () => {
    const raw = { cue: cue({ at: 0 }), buffer: buffer(10) };
    expect(voiceWindow(raw, { from: 5, startAt: 11 })).toMatchObject({ start: 5, offset: 5, end: 10 });
    const gainKeys = [{ t: 0, v: 0 }, { t: 8, v: 2 }, { t: 10, v: 1 }];
    const sound = cue({ at: 0, gain: 1, duration: 10, fadeIn: 8, gainKeys });
    const ctx = new AudioMock(2, 1) as unknown as BaseAudioContext;
    scheduleCues(ctx, ctx.destination, [{ cue: sound, buffer: buffer(10) }], { from: 5, startAt: 11, until: 9 });
    expect(AudioMock.starts).toEqual([[11, 5]]);
    expect(AudioMock.stops).toEqual([15]);
    expect(AudioMock.envelope).toEqual([
      ['set', 0.625, 11], ['ramp', 1, 14],
      ['set', 1.25, 11], ['ramp', 2, 14], ['ramp', 1.5, 15],
    ]);
    expect(levelAt(fadeTimes(sound, 10), 5)).toBe(0.625 * 1.25);
    const preview = AudioMock.envelope;
    AudioMock.envelope = [];
    vi.stubGlobal('OfflineAudioContext', AudioMock);
    const bank = new SoundBank(async () => new Uint8Array(44 + 4 * 10 * MIX_SAMPLE_RATE));
    await mixOffline([sound], 4 * MIX_SAMPLE_RATE, bank, { from: 5, fadeTail: false });
    expect(AudioMock.starts.at(-1)).toEqual([0, 5]);
    expect(AudioMock.envelope).toEqual(preview.map(([kind, v, t]) => [kind, v, t - 11]));
  });

  it('预览从变速长音频中间继续播，短音效仍在触发点播放，区间导出保留短音效的尾音', () => {
    const long = { cue: cue({ rate: 2 }), buffer: buffer(20) };
    const short = { cue: cue(), buffer: buffer(0.25) };
    expect(voiceWindow(long, { from: 4, until: 7, startAt: 0 })).toMatchObject({ offset: 4, start: 4, end: 7 });
    expect(voiceWindow(long, { from: 12, startAt: 0 })).toBeNull();
    expect(voiceWindow(short, { from: 2.125, startAt: 0 })).toBeNull();
    expect(voiceWindow(short, { from: 2.125, startAt: 0, includeTails: true })).toMatchObject({ offset: 0.125, end: 2.25 });
    expect(voiceWindow(short, { from: 0, startAt: 0, until: 2 })).toBeNull();
  });

  it('剪入点按素材时间，变体速率同时生效，淡入中间开始时延续包络', () => {
    const sound = cue({ offset: 3, rate: 1.5, duration: 6, fadeIn: 2, fadeOut: 1, variant: { file: 'test:x', pitch: 2, volume: 0.5 } });
    expect(clipDuration(sound, 30)).toBe(6);
    expect(clipDuration(sound, 9)).toBe(2);
    const ctx = new AudioMock(2, 100) as unknown as BaseAudioContext;
    scheduleCues(ctx, ctx.destination, [{ cue: sound, buffer: buffer(30) }], { from: 3, startAt: 10 });
    expect(AudioMock.starts).toEqual([[10, 6]]);
    expect(AudioMock.stops).toEqual([15]);
    expect(AudioMock.envelope).toEqual([['set', 0.2, 10], ['ramp', 0.4, 11], ['set', 0.4, 14], ['ramp', 0, 15]]);
    const fades = fadeTimes({ fadeIn: 8, fadeOut: 2 }, 5);
    expect([0, 2, 4, 4.5, 5].map((t) => levelAt(fades, t))).toEqual([0, 0.5, 1, 0.5, 0]);
    expect(AudioCueSchema.safeParse({ ...sound, offset: -1 }).success).toBe(false);
    expect(AudioCueSchema.safeParse({ ...sound, duration: 0 }).success).toBe(false);
  });

  it('导出绝对时间区间，削去前半段，排除范围外的声音，输出样本数不变', async () => {
    vi.stubGlobal('OfflineAudioContext', AudioMock);
    const bank = new SoundBank(async () => new Uint8Array(44 + 4 * 4 * MIX_SAMPLE_RATE));
    const cues = [cue({ at: 0, duration: 1 }), cue({ at: 1, offset: 0.25, rate: 2 }), cue({ at: 3, variant: null })];
    const result = await mixOffline(cues, MIX_SAMPLE_RATE / 2, bank, { from: 2 });
    expect(result.wav?.byteLength).toBe(44 + 2 * MIX_SAMPLE_RATE);
    expect(result.missing).toEqual([]);
    expect(AudioMock.starts).toEqual([[0, 2.25]]);
    expect(AudioMock.stops).toEqual([0.5]);
    expect(result.wav?.at(-1)).toBe(0);
    const middle = await mixOffline(cues, MIX_SAMPLE_RATE / 2, bank, { from: 2, fadeTail: false });
    // 中间的切片保留最后一个样本，和后一个镜头相接时没有 10 ms 的凹口。
    expect(middle.wav?.at(-1)).toBe(64);
  });
  it('T-SND-9 分镜从全片按样本切片，静音段不丢长度，缺声只报所选段，批次缓存按资源和事件失效', async () => {
    vi.stubGlobal('OfflineAudioContext', AudioMock);
    const bank = new SoundBank(async (file) => new Uint8Array(file === 'bad' ? 3 : 44 + 4 * MIX_SAMPLE_RATE));
    const batch = {};
    const fullLength = MIX_SAMPLE_RATE;
    const cues = [
      cue({ at: 0.25, duration: 0.25 }), cue({ at: 0.25, duration: 0.25 }), cue({ at: 0.25, duration: 0.25 }),
      cue({ at: 0.2, duration: 0.1, variant: null, sound: 'test:lost' }),
      cue({ at: 0.8, duration: 0.1, sound: 'test:broken', variant: { file: 'bad', volume: 1, pitch: 1 } }),
    ];
    const full = await mixOffline(cues, fullLength, bank);
    expect(full.peakNormalized).toBe(true);
    const first = await mixOffline(cues, 12000, bank, { fullLength, batch });
    expect(first.missing).toEqual(['test:lost']);
    expect(first.undecodable).toEqual([]);
    expect(AudioWavSchema.safeParse(first.wav).success).toBe(true);
    expect(first.wav!.subarray(44).every((v) => v === 0)).toBe(true);
    const next = await mixOffline(structuredClone(cues), 12000, bank, { fullLength, from: 0.25, batch });
    expect(next.missing).toEqual(['test:lost']);
    expect(next.wav?.at(-1)).not.toBe(0);
    const last = await mixOffline(cues, 24000, bank, { fullLength, from: 0.5, batch });
    expect(last.missing).toEqual(['test:broken']);
    expect(last.undecodable).toEqual(['test:broken']);
    const joined = Buffer.concat([first, next, last].map((part) => part.wav!.subarray(44)));
    expect(Buffer.compare(joined, full.wav!.subarray(44))).toBe(0);
    expect(AudioMock.starts).toHaveLength(6);
    bank.clear();
    await mixOffline(cues, 12000, bank, { fullLength, batch });
    expect(AudioMock.starts).toHaveLength(9);
    await mixOffline(cues.slice(1), 12000, bank, { fullLength, batch });
    expect(AudioMock.starts).toHaveLength(11);
    await expect(mixOffline(cues, 1, bank, { fullLength, from: 1, batch })).rejects.toThrow(RangeError);
  });
});

it('T-SND-8 可停止长录音试听；拖听只排播放头后的 90 ms，开始播放时不会和试听叠音', async () => {
  const { previewAudio, useLongAudition } = await import('../../apps/desktop/src/renderer/audio/app-audio');
  const { useTransportStore } = await import('../../apps/desktop/src/renderer/stores/transportStore');
  const { usePreviewStore } = await import('../../apps/desktop/src/renderer/stores/previewStore');
  vi.stubGlobal('window', { allay: { resources: {
    soundVariants: async () => [{ file: 'test:file', weight: 1, volume: 1, pitch: 1 }],
    soundFiles: async () => ({ ok: true, states: { 'test:file': 'local' } }),
    read: async () => new Uint8Array(44 + 3 * 4 * MIX_SAMPLE_RATE),
  } } });
  vi.stubGlobal('OfflineAudioContext', AudioMock);
  vi.stubGlobal('AudioContext', class extends AudioMock {
    readonly currentTime = 100;
    readonly sampleRate = MIX_SAMPLE_RATE;
    readonly state = 'running';
    constructor() { super(2, 1); }
  });
  previewAudio.start();
  useTransportStore.setState({ time: 0.5, playing: false, duration: 4 });
  usePreviewStore.getState().setAudioCues([cue({ at: 0 })]);
  await previewAudio.preview('test:voice');
  expect(useLongAudition.getState().id).toBe('test:voice');
  previewAudio.stopPreview();
  expect(previewAudio.debug().auditioning).toBe(false);
  await previewAudio.preview('test:voice');
  await previewAudio.scrub(1.25);
  expect(useLongAudition.getState().id).toBeNull();
  expect(AudioMock.starts.at(-1)).toEqual([100.004, 1.25]);
  expect(AudioMock.stops.at(-1)).toBeCloseTo(100.094);
  previewAudio.endScrub();
  await previewAudio.preview('test:voice');
  useTransportStore.getState().setPlaying(true);
  await vi.waitFor(() => expect(previewAudio.debug().scheduled).toBe(1));
  expect(previewAudio.debug().auditioning).toBe(false);
  expect(AudioMock.starts.at(-1)).toEqual([100.01, 0.5]);
  useTransportStore.getState().setPlaying(false);
});
