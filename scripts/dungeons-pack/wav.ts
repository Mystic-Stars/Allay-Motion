// 地下城内置音效的合成（docs/template-catalog-dungeons.md 3.1、P-D6）：正弦、扫频、噪声脉冲加包络，输出 16 位单声道 WAV。
// 纯 JS 运算、自带的整数散列噪声，同一个 Node 版本输出逐字节相同。不采样、不模仿任何游戏的录音。

export const SAMPLE_RATE = 44100;

/** 一段声音：返回 [-1, 1] 的样本 */
export type Voice = (t: number) => number;

/** 线性起音、指数衰减的包络 */
export function env(t: number, attack: number, decay: number): number {
  if (t < 0) return 0;
  if (t < attack) return t / attack;
  return Math.exp(-(t - attack) / decay);
}

export function sine(freq: number, t: number): number {
  return Math.sin(2 * Math.PI * freq * t);
}

/** 指数扫频的正弦：从 f0 到 f1，用时 dur（之后停在 f1）。相位按解析积分算 */
export function sweep(f0: number, f1: number, dur: number, t: number): number {
  const k = Math.log(f1 / f0) / dur;
  const phase = t < dur ? (f0 * (Math.exp(k * t) - 1)) / k : (f0 * (Math.exp(k * dur) - 1)) / k + f1 * (t - dur);
  return Math.sin(2 * Math.PI * phase);
}

/** 整数散列的白噪声（按样本序号），[-1, 1] */
export function noise(n: number, seed: number): number {
  let h = (Math.imul(n | 0, 0x27d4eb2d) ^ Math.imul(seed | 0, 0x9e3779b9)) >>> 0;
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35) >>> 0;
  return (((h ^ (h >>> 16)) >>> 0) / 4294967296) * 2 - 1;
}

/** 合成 dur 秒：峰值归一到 peak，首尾各 3 ms 淡入淡出（不出咔哒声） */
export function render(voice: Voice, dur: number, peak = 0.8): Float64Array {
  const n = Math.round(dur * SAMPLE_RATE);
  const out = new Float64Array(n);
  let max = 0;
  for (let i = 0; i < n; i++) {
    const v = voice(i / SAMPLE_RATE);
    out[i] = v;
    max = Math.max(max, Math.abs(v));
  }
  const fade = Math.round(0.003 * SAMPLE_RATE);
  const g = max > 0 ? peak / max : 0;
  for (let i = 0; i < n; i++) {
    const edge = Math.min(1, i / fade, (n - 1 - i) / fade);
    out[i] = out[i]! * g * edge;
  }
  return out;
}

/** 简单的反馈梳状混响尾（几条延迟线的平均），wet 是混响的比例 */
export function reverb(dry: Float64Array, wet: number, seconds: number): Float64Array {
  const delays = [0.0297, 0.0371, 0.0411, 0.0437].map((d) => Math.round(d * SAMPLE_RATE));
  const tail = Math.round(seconds * SAMPLE_RATE);
  const out = new Float64Array(dry.length + tail);
  const lines = delays.map((d) => new Float64Array(out.length + d));
  const fb = 0.78;
  for (let i = 0; i < out.length; i++) {
    const x = i < dry.length ? dry[i]! : 0;
    let sum = 0;
    lines.forEach((line, k) => {
      const d = delays[k]!;
      const y = x + (i >= d ? line[i - d]! * fb : 0);
      line[i] = y;
      sum += y;
    });
    out[i] = x * (1 - wet) + (sum / lines.length) * wet * 0.5;
  }
  return out;
}

/** 16 位 PCM 单声道 WAV（RIFF 头里没有任何可变的东西） */
export function encodeWav(samples: Float64Array): Uint8Array {
  const dataBytes = samples.length * 2;
  const buf = new ArrayBuffer(44 + dataBytes);
  const v = new DataView(buf);
  const ascii = (o: number, s: string) => {
    for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i));
  };
  ascii(0, 'RIFF');
  v.setUint32(4, 36 + dataBytes, true);
  ascii(8, 'WAVE');
  ascii(12, 'fmt ');
  v.setUint32(16, 16, true);
  v.setUint16(20, 1, true);
  v.setUint16(22, 1, true);
  v.setUint32(24, SAMPLE_RATE, true);
  v.setUint32(28, SAMPLE_RATE * 2, true);
  v.setUint16(32, 2, true);
  v.setUint16(34, 16, true);
  ascii(36, 'data');
  v.setUint32(40, dataBytes, true);
  for (let i = 0; i < samples.length; i++) {
    const s = Math.max(-1, Math.min(1, samples[i]!));
    v.setInt16(44 + i * 2, Math.round(s * 32767), true);
  }
  return new Uint8Array(buf);
}
