// 对白只分析已经解码的本地缓冲。按播放时间取样，跳过入点、裁掉尾部、变速和音量包络均与预览一致。
import type { AudioCue } from '@allay/template-sdk';
import type { Span } from '../../shared/animation/dialogue';
import type { MouthFrame } from '../../shared/animation/lip-sync';
import { clipDuration, fadeTimes, levelAt, voiceParams } from './schedule';

export type VoiceBuffer = Pick<AudioBuffer, 'duration' | 'sampleRate' | 'numberOfChannels' | 'getChannelData'>;
export interface VoiceOptions {
  fps: number;
  gateDb: number;
  strength: number;
}

const clamp = (n: number, max = 1) => Math.max(0, Math.min(max, n));

/** 各声道分别统计交流分量与 1.1 kHz 以上的相对能量，避免左右反相导致误判静音。 */
function measure(channels: Float32Array[], start: number, end: number, alpha: number) {
  let energy = 0;
  let bright = 0;
  for (const samples of channels) {
    let bass = samples[start] ?? 0;
    let high = 0;
    let sum = 0;
    let squares = 0;
    for (let i = start; i < end; i++) {
      const x = samples[i] ?? 0;
      bass += alpha * (x - bass);
      high += (x - bass) ** 2;
      sum += x;
      squares += x * x;
    }
    energy += Math.max(0, squares - sum * sum / (end - start));
    bright += high;
  }
  return {
    rms: Math.sqrt(energy / (channels.length * (end - start))),
    bright: energy > 0 ? clamp(bright / energy) : 0,
  };
}

export function speechRange(cue: AudioCue, source: VoiceBuffer, span: Span): Span {
  return { from: Math.max(span.from, cue.at), to: Math.min(span.to, cue.at + clipDuration(cue, source.duration)) };
}

/**
 * 短窗能量控制开度，亮暗只作嘴宽建议，不猜台词。用固定时间窗保证单独重算一小段时数值也稳定。
 * 长段分批让出事件循环，关闭面板或换工程后不写回旧结果。
 */
export async function analyzeSpeech(cue: AudioCue, source: VoiceBuffer, span: Span, options: VoiceOptions, cancel?: AbortSignal): Promise<MouthFrame[]> {
  const { from, to } = speechRange(cue, source, span);
  if (!(from < to) || !source.numberOfChannels || !(source.sampleRate > 0)) return [];
  const { gain, rate } = voiceParams(cue);
  const fades = fadeTimes(cue, clipDuration(cue, source.duration));
  const channels = Array.from({ length: source.numberOfChannels }, (_, i) => source.getChannelData(i));
  const hz = source.sampleRate;
  const step = Math.max(1, Math.round(options.fps / 24)) / options.fps;
  const threshold = 10 ** (options.gateDb / 20);
  const alpha = 1 - Math.exp(-2 * Math.PI * 1100 / (hz * rate));
  const samplesAt = (t: number) => Math.round(((cue.offset ?? 0) + (t - cue.at) * rate) * hz);
  const frames: MouthFrame[] = [];
  let batch = 0;
  for (let index = Math.floor((from - cue.at) / step); cue.at + index * step < to; index++) {
    if (cancel?.aborted) return [];
    const left = Math.max(from, cue.at + index * step);
    const right = Math.min(to, cue.at + (index + 1) * step);
    const t = (left + right) / 2;
    const start = Math.max(0, samplesAt(left));
    const end = Math.min(channels[0]!.length, samplesAt(right));
    if (end <= start) continue;
    const { rms, bright } = measure(channels, start, end, alpha);
    const level = rms * gain * levelAt(fades, t - cue.at);
    const power = clamp(Math.log1p(Math.max(0, level - threshold) * 28) / Math.log1p(0.28 * 28));
    // 高频很强的气声和齿音适合窄一些的开度；低频多时嘴形偏圆。
    const open = clamp(power * (1 - 0.36 * bright) * options.strength);
    const wide = (clamp(bright * 1.4) - 0.42) * Math.min(1, power * 3);
    frames.push({ t, mouthOpen: open, mouthWide: open > 0 ? wide : 0 });
    batch += (end - start) * channels.length;
    if (batch >= 500_000) {
      batch = 0;
      await new Promise<void>((resolve) => setTimeout(resolve, 0));
    }
  }
  return frames;
}
