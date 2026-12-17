// 地下城模板的自建音效：参数表（格式见 spec.ts）。能用 Java 原版事件的直接用原版事件 ID，这里只做原版里没有合适替代的几个，
// 事件 ID 是 allay:dungeons.<名字>，文件在内置层 assets/allay/sounds/dungeons/。
//
// **现在三个都是占位（status: 'placeholder'）**：音高、时长、包络凭印象定，没有对照游戏的录音。
// 拿到参考录屏后量出音高（基频和泛音）、时长、起音和衰减，改这里的数，status 改成 'measured'。
// 合成而不是采样：不把游戏的声音录下来放进仓库（硬性规则 1）。
// 加新音效：往 SOUNDS 里加一项（只加自己批次的），pnpm dungeons:gen。
import type { RefSource, SoundSpec } from './spec';
import { env, noise, render, reverb, sine, sweep } from './wav';

const awaiting = (screen: string): RefSource => ({ file: null, screen, generation: 1, kind: 'video', region: null });

export const SOUNDS: readonly SoundSpec[] = [
  {
    name: 'artifact_ready',
    usedBy: 'D008',
    status: 'placeholder',
    ref: awaiting('神器冷却结束、格子闪亮时的提示音（录屏带声音，只开音效、关音乐）'),
    duration: 0.42,
    peak: 0.8,
    recipe: 'chime',
    notes: [
      { freq: 1046.5, at: 0, attack: 0.004, decay: 0.07 },
      { freq: 1568, at: 0.1, attack: 0.004, decay: 0.11 },
    ],
    harmonic: { ratio: 2, gain: 0.3 },
  },
  {
    name: 'souls_full',
    usedBy: 'D009',
    status: 'placeholder',
    ref: awaiting('灵魂槽涨满那一下的声音（录屏带声音）'),
    duration: 0.9,
    peak: 0.8,
    recipe: 'riser',
    riser: { from: 300, to: 1400, sweep: 0.35, attack: 0.03, decay: 0.22, second: 1.5, secondGain: 0.4, noiseGain: 0.25, noiseDecay: 0.08, dryDuration: 0.55, wet: 0.45, tail: 0.35 },
  },
  {
    name: 'enchant_point',
    usedBy: 'D012',
    status: 'placeholder',
    ref: awaiting('升级、获得附魔点时的提示音（录屏带声音）'),
    duration: 0.5,
    peak: 0.8,
    recipe: 'chime',
    notes: [
      { freq: 1318.5, at: 0, attack: 0.003, decay: 0.12 },
      { freq: 1760, at: 0.045, attack: 0.003, decay: 0.12 },
      { freq: 2637, at: 0.09, attack: 0.003, decay: 0.12 },
    ],
    harmonic: { ratio: 2.01, gain: 0.2 },
  },
];

function normalize(s: Float64Array, peak: number): Float64Array {
  let max = 0;
  for (const v of s) max = Math.max(max, Math.abs(v));
  const g = max > 0 ? peak / max : 0;
  return s.map((v) => v * g);
}

/** 按参数表合成一个音效（[-1, 1] 的样本） */
export function synthSound(s: SoundSpec): Float64Array {
  if (s.recipe === 'chime') {
    const notes = s.notes ?? [];
    const h = s.harmonic ?? { ratio: 2, gain: 0 };
    return render((t) => {
      let v = 0;
      for (const n of notes) {
        const tn = t - n.at;
        v += env(tn, n.attack, n.decay) * (sine(n.freq, tn) + h.gain * sine(n.freq * h.ratio, tn));
      }
      return v;
    }, s.duration, s.peak);
  }
  const r = s.riser!;
  const dry = render((t) => {
    const body = env(t, r.attack, r.decay) * (sweep(r.from, r.to, r.sweep, t) + r.secondGain * sweep(r.from * r.second, r.to * r.second, r.sweep, t));
    const air = env(t, 0.01, r.noiseDecay) * noise(Math.round(t * 44100), 7) * r.noiseGain;
    return body + air;
  }, r.dryDuration);
  return normalize(reverb(dry, r.wet, r.tail), s.peak);
}

/** 内置层的 assets/allay/sounds.json：每个自建音效一个事件（不写字幕键：语言文件只读 minecraft 命名空间，选择器里显示事件 ID） */
export function soundsJson(): string {
  const out: Record<string, { sounds: { name: string }[] }> = {};
  for (const s of SOUNDS) out[`dungeons.${s.name}`] = { sounds: [{ name: `allay:dungeons/${s.name}` }] };
  return `${JSON.stringify(out, null, 2)}\n`;
}
