// 音效文件的载入与解码（docs/03-assets.md 3.8）：引擎在 cue 里写好了选定的变体（音效名），
// 这里按音效名取文件、用 decodeAudioData 解码成 48 kHz 的 AudioBuffer 并缓存。
// 解码一律在 48 kHz 的离线上下文里做：预览和导出拿到的是同一份样本，导出结果与声卡的采样率无关。
import type { AudioCue } from '@allay/template-sdk';
import { MAX_SOUND_FILE_BYTES } from '../../shared/sound-file';
import type { CueVoice } from './schedule';

export const MIX_SAMPLE_RATE = 48_000;

/** 按音效名（带命名空间，例如 minecraft:dig/stone1）取文件的原始字节；没有时为 null */
export type SoundLoader = (file: string) => Promise<Uint8Array | null>;

/** 限制并发解码与常驻缓存。正在播放的音源自己持有缓冲，不受缓存淘汰影响。 */
const MAX_DECODING = 2;
const MAX_CACHED_PCM = 192 * 1024 * 1024;
export type DecodedSound = { kind: 'ready'; buffer: AudioBuffer } | { kind: 'missing' | 'undecodable' };
interface CacheEntry {
  result: Promise<DecodedSound>;
  bytes: number;
}

export interface PreparedVoices {
  voices: CueVoice[];
  /** 放不出声的音效事件（资源栈里没有这个事件，或文件缺失、解码失败），去重后按出现顺序 */
  missing: string[];
  /** 已拿到文件但不能解码的那部分（也在 missing 里） */
  undecodable: string[];
}

export class SoundBank {
  private readonly cache = new Map<string, CacheEntry>();
  private readonly pending: (() => void)[] = [];
  private active = 0;
  private bytes = 0;
  private version = 0;
  private decoder: OfflineAudioContext | null = null;

  constructor(private readonly load: SoundLoader) {}

  /** 导出批次可据此复用整片混音。按需取回的音效不会换资源栈，也要使旧混音失效。 */
  get revision(): number { return this.version; }
  invalidateMix(): void { this.version++; }

  /** 资源栈变了：丢掉全部缓存 */
  clear(): void {
    this.cache.clear();
    this.bytes = 0;
    this.invalidateMix();
  }

  /** 缺失的文件不缓存：按需取回后能马上用。相同文件只解码一次，区分缺文件和文件损坏。 */
  inspect(file: string): Promise<DecodedSound> {
    const cached = this.cache.get(file);
    if (cached) {
      this.cache.delete(file);
      this.cache.set(file, cached);
      return cached.result;
    }
    const entry: CacheEntry = {
      bytes: 0,
      result: this.decode(file).then((result) => {
        if (this.cache.get(file) !== entry) return result;
        if (result.kind === 'missing') this.cache.delete(file);
        if (result.kind === 'ready') {
          entry.bytes = result.buffer.length * result.buffer.numberOfChannels * Float32Array.BYTES_PER_ELEMENT;
          this.bytes += entry.bytes;
          for (const [key, older] of this.cache) {
            if (this.bytes <= MAX_CACHED_PCM) break;
            if (older.bytes === 0) continue;
            this.cache.delete(key);
            this.bytes -= older.bytes;
          }
        }
        return result;
      }),
    };
    this.cache.set(file, entry);
    return entry.result;
  }

  async buffer(file: string): Promise<AudioBuffer | null> {
    const result = await this.inspect(file);
    return result.kind === 'ready' ? result.buffer : null;
  }

  /** 把 cue 换成能播的声音；放不出声的事件记进 missing（不报错：缺失时静音，5.5 / 任务约定） */
  async prepare(cues: readonly AudioCue[], onUnavailable?: (cue: AudioCue, kind: 'missing' | 'undecodable') => void): Promise<PreparedVoices> {
    const voices: CueVoice[] = [];
    const missing: string[] = [];
    const undecodable: string[] = [];
    const audible = cues.filter((c) => c.gain > 0 && c.variant?.volume !== 0 && (!c.gainKeys || c.gainKeys.some((k) => k.v > 0)));
    const decoded = await Promise.all(audible.map((c) => (c.variant ? this.inspect(c.variant.file) : null)));
    audible.forEach((cue, i) => {
      const result = decoded[i];
      if (result?.kind === 'ready') voices.push({ cue, buffer: result.buffer });
      else {
        onUnavailable?.(cue, result?.kind ?? 'missing');
        if (!missing.includes(cue.sound)) missing.push(cue.sound);
        if (result?.kind === 'undecodable' && !undecodable.includes(cue.sound)) undecodable.push(cue.sound);
      }
    });
    return { voices, missing, undecodable };
  }

  private async decode(file: string): Promise<DecodedSound> {
    if (this.active >= MAX_DECODING) await new Promise<void>((resolve) => this.pending.push(resolve));
    else this.active++;
    try {
      const bytes = await this.load(file).catch(() => null);
      if (!bytes) return { kind: 'missing' };
      if (bytes.byteLength === 0 || bytes.byteLength > MAX_SOUND_FILE_BYTES) return { kind: 'undecodable' };
      this.decoder ??= new OfflineAudioContext(2, 1, MIX_SAMPLE_RATE);
      // decodeAudioData 会分离传入的缓冲，资源缓存仍要用原字节。
      const buffer = await this.decoder.decodeAudioData(bytes.slice().buffer);
      return buffer.length > 0 ? { kind: 'ready', buffer } : { kind: 'undecodable' };
    } catch {
      return { kind: 'undecodable' };
    } finally {
      const next = this.pending.shift();
      if (next) next();
      else this.active--;
    }
  }
}
