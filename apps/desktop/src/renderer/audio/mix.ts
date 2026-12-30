// 导出的离线混音（docs/05-export.md 5.5）：OfflineAudioContext 走和预览同一段调度代码（schedule.ts），
// 结尾 10 ms 淡出，峰值超过 0 dBFS 时整体压到 −1 dBFS，输出 48 kHz 立体声 16 位 PCM 的 WAV。
import type { AudioCue } from '@allay/template-sdk';
import { MAX_AUDIO_BYTES } from '../../shared/export';
import { gainWindow } from '../../shared/animation/audio-gain';
import { scheduleCues, voiceWindow } from './schedule';
import { MIX_SAMPLE_RATE, type SoundBank } from './sound-bank';
import { encodeWav, sliceStereoWav } from './wav';

export interface MixResult {
  /** 没有能出声的 cue（或混出来全是静音）时为 null：不加音轨（5.5、T-EXP-4） */
  wav: Uint8Array | null;
  /** 峰值超过 0 dBFS，整体压到了 −1 dBFS（界面记一条提示） */
  peakNormalized: boolean;
  /** 放不出声的音效事件 */
  missing: string[];
  /** 其中在本机但不能解码的文件 */
  undecodable: string[];
}

export interface MixOptions {
  spatial?: boolean;
  /** 区间在原时间轴的起点，秒。 */
  from?: number;
  /** 默认在最终成片末尾淡出 10 ms。中间的切片需明确关掉，避免拼接后每个剪辑点都变轻。 */
  fadeTail?: boolean;
  /** 全片的样本数。给定时从整片混音切片，末尾淡出和峰值处理只做一次，忽略 fadeTail。 */
  fullLength?: number;
  /** 同一批任务的身份。仅供本进程缓存，任务结束就可以被回收。 */
  batch?: object;
}

const FADE_SECONDS = 0.01;
const TARGET_PEAK = 10 ** (-1 / 20);

type SoundIssue = { cue: AudioCue; kind: 'missing' | 'undecodable' };
type WholeMix = { result: MixResult; issues: SoundIssue[] };
const batches = new WeakMap<object, { bank: SoundBank; revision: number; key: string; result: Promise<WholeMix> }>();
/** 预检与实际混音用同一个时间窗。被静音、落在选区外、选区内音量曲线始终为零的事件不算缺声。 */
export function audibleInRange(cue: AudioCue, from: number, until: number): boolean {
  if (cue.gain <= 0 || cue.variant?.volume === 0 || cue.at < 0) return false;
  const start = Math.max(0, from - cue.at);
  const end = Math.min(cue.duration ?? Infinity, until - cue.at);
  return end > start && (!cue.gainKeys?.length || gainWindow(cue.gainKeys, start, end).some((key) => key.v > 0));
}

/** 音频的样本数：与视频的长度（帧数 / 帧率）严格相等（5.5） */
export function mixFrames(videoFrames: number, fps: number): number {
  return Math.round((videoFrames / fps) * MIX_SAMPLE_RATE);
}

/**
 * 离线混音。length 是样本数（mixFrames 给出）。同样的 cue、同样的解码结果，两次混音逐样本相同
 * （每个声音单独渲染、按 cue 的顺序相加；淡出和峰值处理在渲染之后用固定的算术做）。
 */
export async function mixOffline(cues: readonly AudioCue[], length: number, bank: SoundBank, opts: MixOptions = {}): Promise<MixResult> {
  const { fullLength, batch } = opts;
  if (fullLength === undefined) return renderMix(cues, length, bank, opts);
  const first = Math.round((opts.from ?? 0) * MIX_SAMPLE_RATE);
  if (!Number.isSafeInteger(fullLength) || !Number.isSafeInteger(first) || !Number.isSafeInteger(length)
    || first < 0 || length <= 0 || first + length > fullLength || 44 + fullLength * 4 > MAX_AUDIO_BYTES) {
    throw new RangeError('audio selection outside the full timeline');
  }
  // 在原时间轴上渲染一次再切出每段。逐段调度会重置变速采样相位，也会让每段有不同的峰值增益。
  const key = batch ? JSON.stringify([fullLength, !!opts.spatial, cues]) : '';
  let entry = batch ? batches.get(batch) : undefined;
  if (!entry || entry.bank !== bank || entry.revision !== bank.revision || entry.key !== key) {
    const issues: SoundIssue[] = [];
    const result = renderMix(cues, fullLength, bank, { spatial: !!opts.spatial }, issues).then((value) => ({ result: value, issues }));
    entry = { bank, revision: bank.revision, key, result };
    if (batch) {
      batches.set(batch, entry);
      void result.catch(() => { if (batches.get(batch) === entry) batches.delete(batch); });
    }
  }
  const { result, issues } = await entry.result;
  const missing = new Set<string>();
  const undecodable = new Set<string>();
  for (const issue of issues) {
    if (!audibleInRange(issue.cue, first / MIX_SAMPLE_RATE, (first + length) / MIX_SAMPLE_RATE)) continue;
    missing.add(issue.cue.sound);
    if (issue.kind === 'undecodable') undecodable.add(issue.cue.sound);
  }
  // 整片有声音时，即使这一段完全静音也保留准确样本数，便于直接拼接。
  const wav = result.wav ? sliceStereoWav(result.wav, first, length) : null;
  return { wav, peakNormalized: result.peakNormalized, missing: [...missing], undecodable: [...undecodable] };
}

async function renderMix(cues: readonly AudioCue[], length: number, bank: SoundBank, opts: MixOptions, issues?: SoundIssue[]): Promise<MixResult> {
  const from = opts.from ?? 0;
  const until = from + length / MIX_SAMPLE_RATE;
  const { voices, missing, undecodable } = await bank.prepare(cues.filter((c) => audibleInRange(c, from, until)), (cue, kind) => issues?.push({ cue, kind }));
  if (voices.length === 0 || length <= 0) return { wav: null, peakNormalized: false, missing, undecodable };
  // 每个声音单独在一个离线上下文里渲染（同一个 scheduleCues），再按 cue 的顺序在这里相加。
  // 不把所有声音接到同一个 destination 上：Chromium 对一个节点的多路输入求和的顺序不固定，
  // 浮点加法不满足结合律，叠在一起的声音两次混出来会差几个最低位（e2e 实测，见 docs/decisions.md M6b）。
  const channels = [new Float32Array(length), new Float32Array(length)];
  for (const voice of voices) {
    const window = voiceWindow(voice, { from, startAt: 0, until, includeTails: true });
    if (!window) continue;
    const startFrame = Math.floor((window.start - from) * MIX_SAMPLE_RATE);
    if (startFrame >= length) continue;
    // 这个声音最长占多少个样本（按播放速率换算），多留一个渲染块的余量；不超过视频结尾
    const span = Math.min(length - startFrame, Math.ceil((window.end - window.start) * MIX_SAMPLE_RATE) + 256);
    const ctx = new OfflineAudioContext(2, span, MIX_SAMPLE_RATE);
    const offset = Math.min(from + startFrame / MIX_SAMPLE_RATE, window.start);
    // 和预览同一个函数：时间轴的 offset 对应这个上下文的 0，声音在视频结尾截断
    scheduleCues(ctx, ctx.destination, [voice], { from: offset, startAt: 0, until, spatial: opts.spatial === true, includeTails: true });
    const rendered = await ctx.startRendering();
    for (let c = 0; c < 2; c++) {
      const src = rendered.getChannelData(c);
      const dst = channels[c]!;
      for (let i = 0; i < span; i++) dst[startFrame + i]! += src[i]!;
    }
  }

  // 结尾 10 ms 线性淡出
  const fade = opts.fadeTail === false ? 0 : Math.min(length, Math.round(FADE_SECONDS * MIX_SAMPLE_RATE));
  for (const data of channels) for (let i = 0; i < fade; i++) data[length - fade + i]! *= (fade - 1 - i) / fade;

  let peak = 0;
  for (const data of channels) for (let i = 0; i < length; i++) peak = Math.max(peak, Math.abs(data[i]!));
  if (peak === 0) return { wav: null, peakNormalized: false, missing, undecodable };
  const peakNormalized = peak > 1;
  if (peakNormalized) {
    const k = TARGET_PEAK / peak;
    for (const data of channels) for (let i = 0; i < length; i++) data[i]! *= k;
  }
  return { wav: encodeWav(channels, MIX_SAMPLE_RATE), peakNormalized, missing, undecodable };
}
