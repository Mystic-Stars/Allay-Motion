// 音频 cue 的调度（docs/05-export.md 5.5、02-engine.md 2.10）。这一段只写一份：
// 预览时传实时的 AudioContext，导出时传 OfflineAudioContext，两边走同一条 buffer → gain → pan 的链路。
import type { AudioCue } from '@allay/template-sdk';
import { gainAt, gainWindow } from '../../shared/animation/audio-gain';

/** 一个能播的 cue：引擎选定的变体已经解码成 AudioBuffer */
export interface CueVoice {
  cue: AudioCue;
  buffer: AudioBuffer;
}

export interface ScheduleOptions {
  /** 时间轴上的起点（秒）。长音频和剪过的片段从对应的源采样继续播。 */
  from: number;
  /** from 对应的上下文时刻（ctx.currentTime 的刻度） */
  startAt: number;
  /** 时间轴的终点（秒）：声音在这里截断，不拖到下一轮；不给时放完为止 */
  until?: number;
  /** 空间音效开关（2026-11 反馈）：开着时带 spatial 的 cue 按 spatialFactors 衰减和定位 */
  spatial?: boolean;
  /** 区间导出和显式拖听要保留切点前开始的短音效尾音。正常预览仍按触发点播短音效。 */
  includeTails?: boolean;
}

/** 原版 sounds.json 不写 attenuation_distance 时的衰减距离（格） */
export const DEFAULT_ATTENUATION = 16;

/**
 * 空间音效（与原版一致的规则，出处见 docs/decisions.md“2026-11 反馈：素材与音效”）：
 * - 距离衰减：OpenAL 的 AL_LINEAR_DISTANCE，参考距离 0、滚降 1、最大距离 = max(音量, 1) × attenuation_distance，
 *   即 增益 = 1 − min(d, 最大距离) / 最大距离；
 * - 方位：声源方向在听者右轴上的分量（单位向量的 x，即 sin(方位角)·cos(仰角)）作为左右声像；
 * - 只对单声道文件生效：OpenAL 不给立体声缓冲区做空间化，原版的音乐、唱片等立体声文件照常播放。
 * 返回乘到增益上的系数和加到声像上的值；不处理（开关关着、cue 没有位置、立体声）时是 { gain: 1, pan: 0 }。
 */
export function spatialFactors(cue: AudioCue, channels: number, enabled: boolean): { gain: number; pan: number } {
  const p = cue.spatial;
  if (!enabled || !p || channels !== 1) return { gain: 1, pan: 0 };
  const d = Math.hypot(p.x, p.y, p.z);
  if (!Number.isFinite(d)) return { gain: 0, pan: 0 };
  const volume = Math.max(0, (Number.isFinite(cue.gain) ? cue.gain : 1) * (cue.variant?.volume ?? 1));
  const range = Math.max(volume, 1) * (cue.variant?.attenuation ?? DEFAULT_ATTENUATION);
  const gain = 1 - Math.min(d, range) / range;
  return { gain, pan: d > 1e-9 ? p.x / d : 0 };
}

/** 预览和导出共用的数值规则：变体的系数乘到模板给的值上，再钳制到 Web Audio 接受的范围 */
export function voiceParams(cue: AudioCue, spatial?: { channels: number; enabled: boolean }): { gain: number; rate: number; pan: number } {
  const v = cue.variant;
  const finite = (x: number, d: number) => (Number.isFinite(x) ? x : d);
  const s = spatial ? spatialFactors(cue, spatial.channels, spatial.enabled) : { gain: 1, pan: 0 };
  return {
    gain: Math.max(0, finite(cue.gain, 1) * (v?.volume ?? 1) * s.gain),
    rate: Math.min(16, Math.max(1 / 16, finite(cue.rate, 1) * (v?.pitch ?? 1))),
    pan: Math.min(1, Math.max(-1, finite(cue.pan, 0) + s.pan)),
  };
}

/** 播放时长用时间轴秒数。素材的入点始终是源秒数，变速作用在剩余部分。 */
export function clipDuration(cue: AudioCue, sourceSeconds: number): number {
  const available = Math.max(0, (sourceSeconds - (cue.offset ?? 0)) / voiceParams(cue).rate - (cue.trimStart ?? 0));
  return Math.min(available, cue.duration ?? available);
}

/** 两端淡化如果相交，按比例缩短到刚好相接。波形显示、从中间开始和离线混音都走同一条包络。 */
export function fadeTimes(cue: Pick<AudioCue, 'fadeIn' | 'fadeOut' | 'gainKeys' | 'trimStart'>, duration: number) {
  const left = cue.fadeIn ?? 0;
  const right = cue.fadeOut ?? 0;
  const trim = cue.trimStart ?? 0;
  const scale = left + right > duration + trim ? (duration + trim) / (left + right) : 1;
  return { inEnd: left * scale - trim, outStart: duration - right * scale, duration, trim, ...(cue.gainKeys && { gainKeys: cue.gainKeys }) };
}

function fadeAt(fades: ReturnType<typeof fadeTimes>, elapsed: number): number {
  if (elapsed < 0 || elapsed > fades.duration) return 0;
  if (elapsed < fades.inEnd) return (elapsed + fades.trim) / (fades.inEnd + fades.trim);
  if (elapsed > fades.outStart) return (fades.duration - elapsed) / (fades.duration - fades.outStart);
  return 1;
}

/** 画波形和对白分析所用的包络与实时、离线 Web Audio 的两个串联增益节点相同。 */
export function levelAt(fades: ReturnType<typeof fadeTimes>, elapsed: number): number {
  return fadeAt(fades, elapsed) * gainAt(fades.gainKeys, elapsed);
}

/** 完全在区间外的声音不调度。原来没有裁切、没有包络的短触发音效不在普通预览跳转时补播。 */
export function voiceWindow(voice: CueVoice, opts: ScheduleOptions) {
  const { cue, buffer } = voice;
  if (!Number.isFinite(cue.at) || cue.at < 0) return null;
  const duration = clipDuration(cue, buffer.duration);
  if (cue.at < opts.from && !opts.includeTails && duration <= 1
    && cue.offset === undefined && cue.duration === undefined && cue.fadeIn === undefined && cue.fadeOut === undefined && !cue.gainKeys && !cue.trimStart) return null;
  const start = Math.max(cue.at, opts.from);
  const end = Math.min(cue.at + duration, opts.until ?? Infinity);
  if (!(end > start)) return null;
  const elapsed = start - cue.at;
  const offset = (cue.offset ?? 0) + (elapsed + (cue.trimStart ?? 0)) * voiceParams(cue).rate;
  return { elapsed, offset, duration, start, end };
}

/**
 * 把 cue 排进上下文：AudioBufferSourceNode（playbackRate = rate）→ GainNode → StereoPannerNode → destination，
 * 在 at 秒开始（5.5）。返回建好的音源，调用方停止时用。
 */
export function scheduleCues(ctx: BaseAudioContext, destination: AudioNode, voices: readonly CueVoice[], opts: ScheduleOptions): AudioBufferSourceNode[] {
  const sources: AudioBufferSourceNode[] = [];
  for (const voice of voices) {
    const { cue, buffer } = voice;
    const window = voiceWindow(voice, opts);
    if (!window) continue;
    const p = voiceParams(cue, { channels: buffer.numberOfChannels, enabled: opts.spatial === true });
    if (p.gain <= 0) continue;
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.playbackRate.value = p.rate;
    const gain = ctx.createGain();
    const when = Math.max(0, opts.startAt + (window.start - opts.from));
    const fades = fadeTimes(cue, window.duration);
    const level = fadeAt(fades, window.elapsed);
    gain.gain.value = p.gain * level;
    if (fades.inEnd > 0 || fades.outStart < window.duration) {
      gain.gain.setValueAtTime(p.gain * level, when);
      if (window.elapsed < fades.inEnd) gain.gain.linearRampToValueAtTime(p.gain, when + (fades.inEnd - window.elapsed));
      if (fades.outStart < window.duration) {
        if (window.elapsed < fades.outStart && fades.outStart > fades.inEnd) gain.gain.setValueAtTime(p.gain, when + (fades.outStart - window.elapsed));
        gain.gain.linearRampToValueAtTime(0, when + (window.duration - window.elapsed));
      }
    }
    const pan = ctx.createStereoPanner();
    pan.pan.value = p.pan;
    // 两条斜线相乘是曲线，不能只把拐点的值相乘后再直线插值。让 Web Audio 逐样本相乘。
    const automation = cue.gainKeys ? ctx.createGain() : null;
    if (automation) {
      const keys = gainWindow(cue.gainKeys, window.elapsed, window.end - cue.at);
      automation.gain.setValueAtTime(gainAt(cue.gainKeys, window.elapsed), when);
      for (let i = 1; i < keys.length; i++) {
        const key = keys[i]!;
        automation.gain.linearRampToValueAtTime(key.v, when + (key.t - window.elapsed));
      }
      source.connect(gain).connect(automation).connect(pan).connect(destination);
    } else source.connect(gain).connect(pan).connect(destination);
    source.start(when, window.offset);
    source.stop(when + (window.end - window.start));
    source.onended = () => {
      source.disconnect();
      gain.disconnect();
      automation?.disconnect();
      pan.disconnect();
    };
    sources.push(source);
  }
  return sources;
}
