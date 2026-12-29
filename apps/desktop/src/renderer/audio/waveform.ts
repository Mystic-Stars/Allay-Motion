// 时间轴只留峰值和能量，避免复制长录音。缓存跟着解码缓冲走，换资源栈后自动失效。
import type { AudioCue } from '@allay/template-sdk';
import { clipDuration, fadeTimes, levelAt, voiceParams } from './schedule';

export interface Waveform {
  seconds: number;
  step: number;
  peaks: Float32Array;
  energy: Float32Array;
}

/** 常规音频每 5 ms 一格。长文件最多保留 18 万格。每一批间让出界面线程。 */
export async function summarizePCM(channels: readonly Float32Array[], sampleRate: number): Promise<Waveform> {
  const length = channels[0]?.length ?? 0;
  const block = Math.max(1, Math.round(sampleRate * 0.005), Math.ceil(length / 180_000));
  const peaks = new Float32Array(Math.ceil(length / block));
  const energy = new Float32Array(peaks.length);
  let budget = 280_000;
  for (let i = 0; i < peaks.length; i++) {
    const from = i * block;
    const to = Math.min(from + block, length);
    let peak = 0;
    let sum = 0;
    // 逐声道计算，避免相位相反的立体声在波形里消失。
    for (const data of channels) {
      for (let j = from; j < to; j++) {
        const v = data[j]!;
        peak = Math.max(peak, Math.abs(v));
        sum += v * v;
      }
    }
    peaks[i] = peak;
    energy[i] = Math.sqrt(sum / ((to - from) * channels.length));
    budget -= (to - from) * channels.length;
    if (budget <= 0) {
      await new Promise<void>((resolve) => setTimeout(resolve, 0));
      budget = 280_000;
    }
  }
  return { seconds: length / sampleRate, step: block / sampleRate, peaks, energy };
}

const summaries = new WeakMap<AudioBuffer, Promise<Waveform>>();
export function waveFor(buffer: AudioBuffer): Promise<Waveform> {
  const cached = summaries.get(buffer);
  if (cached) return cached;
  const work = summarizePCM(Array.from({ length: buffer.numberOfChannels }, (_, i) => buffer.getChannelData(i)), buffer.sampleRate);
  summaries.set(buffer, work);
  return work;
}

/** 只画缩放后能看见的部分。左右边界用时间轴秒数，波形按素材的播放速度和入点对应。 */
export function peakPath(wave: Waveform, cue: AudioCue, start: number, end: number, width: number): string {
  if (!(end > start) || !(width > 0)) return '';
  const columns = Math.min(1200, Math.max(1, Math.round(width / 2)));
  const { rate } = voiceParams(cue);
  const fades = fadeTimes(cue, clipDuration(cue, wave.seconds));
  const dt = (end - start) / columns;
  const index = (time: number) => ((cue.offset ?? 0) + (time - cue.at) * rate) / wave.step;
  let path = '';
  for (let x = 0; x < columns; x++) {
    const t = start + x * dt;
    const from = Math.max(0, Math.floor(index(t)));
    const to = Math.min(wave.peaks.length, Math.ceil(index(t + dt)));
    let peak = 0;
    for (let i = from; i < to; i++) peak = Math.max(peak, wave.peaks[i]!);
    const h = Math.round(90 * Math.min(1, peak * levelAt(fades, t + dt / 2 - cue.at)));
    if (h > 0) path += `M${x * 2 + 1} ${(100 - h) / 10}V${(100 + h) / 10}`;
  }
  return path;
}

/** 用近处的能量增长找重音，不强行把说话或不等间隔的音效套进等速节拍。结果是源时间。 */
export function detectAccents(wave: Waveform): number[] {
  const { energy, step } = wave;
  const ahead = Math.max(1, Math.round(0.06 / step));
  const gap = Math.max(1, Math.round(0.13 / step));
  const strength = new Float32Array(energy.length);
  const sums = new Float64Array(energy.length + 1);
  let baseline = 0;
  let loudest = 0;
  for (let i = 0; i < energy.length; i++) {
    const e = energy[i]!;
    const previous = energy[i - 1] ?? 0;
    const rise = Math.max(0, e - 0.5 * previous - 0.5 * baseline / Math.max(1, Math.min(ahead, i)));
    strength[i] = rise;
    loudest = Math.max(loudest, rise);
    sums[i + 1] = sums[i]! + rise;
    baseline += e - (energy[i - ahead] ?? 0);
  }
  const peaks: number[] = [];
  for (let i = 0; i < strength.length; i++) {
    const power = strength[i]!;
    if (power < Math.max(0.002, loudest * 0.1) || power <= (strength[i - 1] ?? 0) || power < (strength[i + 1] ?? 0)) continue;
    const from = Math.max(0, i - gap);
    const to = Math.min(strength.length, i + gap + 1);
    const nearby = (sums[to]! - sums[from]! - power) / Math.max(1, to - from - 1);
    if (power < nearby * 2.5) continue;
    const last = peaks.at(-1);
    if (last === undefined || i - last >= gap) peaks.push(i);
    else if (power > strength[last]!) peaks[peaks.length - 1] = i;
  }
  return peaks.map((i) => i * step);
}

export type BeatPlan = { kind: 'accents'; accents: readonly number[] } | { kind: 'grid'; bpm: number; first: number };

/** 裁切和倍速只作用在重音上。等速网格以项目里的 BPM 和第一拍为准。工作区为半开区间。 */
export function beatTimes(cue: AudioCue, seconds: number, range: { from: number; to: number }, plan: BeatPlan, every = 1): number[] {
  const start = Math.max(cue.at, range.from);
  const end = Math.min(cue.at + clipDuration(cue, seconds), range.to);
  if (!(end > start) || !Number.isFinite(start) || !Number.isFinite(end) || !Number.isInteger(every) || every < 1) return [];
  const times: number[] = [];
  if (plan.kind === 'accents') {
    const rate = voiceParams(cue).rate;
    for (const source of plan.accents) {
      const t = cue.at + (source - (cue.offset ?? 0)) / rate;
      if (t >= start - 1e-7 && t < end - 1e-7) times.push(Math.max(start, t));
    }
    return times.filter((_, i) => i % every === 0);
  }
  if (!(plan.bpm >= 20 && plan.bpm <= 400) || !Number.isFinite(plan.first)) return [];
  const step = (60 / plan.bpm) * every;
  const first = Math.ceil((start - plan.first) / step - 1e-7);
  if (!Number.isSafeInteger(first)) return [];
  const total = Math.ceil((end - start) / step) + 1;
  for (let i = 0; i < total; i++) {
    const at = plan.first + (first + i) * step;
    if (at >= end - 1e-7) break;
    times.push(Math.max(start, at));
  }
  return times;
}
