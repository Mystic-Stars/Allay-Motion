// 文件只提供定时标签。音素到嘴形是可更改的近似映射，不能从声音判断讲话内容。
import { z } from 'zod';
import type { Span } from './dialogue';
import type { MouthFrame } from './lip-sync';

export const MAX_PHONEME_BYTES = 512 * 1024;
export const MAX_PHONEMES = 4096;
export const MOUTH_SHAPES = ['a', 'i', 'o', 'u', 'm', 'f', 's', 'l'] as const;
export type MouthShape = (typeof MOUTH_SHAPES)[number];
export type PhonemeClock = 'source' | 'clip' | 'timeline';
export interface Phoneme extends Span { label: string; shape: MouthShape }
export type PhonemeError = 'size' | 'encoding' | 'limit' | 'empty' | 'format' | 'time' | 'overlap' | 'symbol' | 'shape';
export type PhonemeResult = { cues: Phoneme[] } | { error: PhonemeError; line: number; editable?: string };

const symbols: Record<MouthShape, string> = {
  a: 'a aa ae ah aw ay ax ai an ang ɑ ɐ æ ʌ ə 啊',
  i: 'i e eh ey ih iy y ei ia ie in ing ɪ ɛ 咿',
  o: 'o ao ow oy ou ong ɔ 哦',
  u: 'u uh uw w ü ʊ 嘟',
  m: 'm b p em sil pau sp spn rest closed 闭 静音',
  f: 'f v ɸ β',
  s: 's z sh zh ch jh j x q th dh ʃ ʒ tʃ dʒ θ ð',
  l: 'l r n ng d t g k h hh er axr el en nx dx ŋ ɹ',
};
const shapeByLabel = new Map<string, MouthShape>();
for (const shape of MOUTH_SHAPES) for (const token of symbols[shape].split(' ')) shapeByLabel.set(token, shape);
/** 音素标签中的重音数字、IPA 长音符号不影响嘴形建议。 */
export const phonemeSymbol = (label: string) => label.trim().toLowerCase().replace(/^(?:\/|\[)|(?:\/|\])$/g, '').replace(/[0-5ː]$/, '');

const Shape = z.enum(MOUTH_SHAPES);
const Time = z.number().finite().nonnegative().max(86_400);
const PhonemeText = z.string().max(MAX_PHONEME_BYTES);
const Label = z.string().min(1).max(32).regex(/^[\p{L}\p{M}\p{N}._/[\]-]+$/u);
const decimal = /^(?:\d+(?:\.\d*)?|\.\d+)$/;
/** mouthCues 的字母是嘴形代号，例如 A 为闭唇，不能当作元音 A。 */
const cueShapes = { A: 'm', B: 's', C: 'i', D: 'a', E: 'o', F: 'u', G: 'f', H: 'l', X: 'm' } as const;
const MouthJson = z.object({ mouthCues: z.array(z.strictObject({
  start: Time, end: Time, value: z.enum(['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'X']),
})).min(1).max(MAX_PHONEMES) });

function readMouthJson(raw: string): PhonemeResult {
  let source: unknown;
  try { source = JSON.parse(raw); } catch { return { error: 'format', line: 1 }; }
  // 先挡住大量小对象的输入，避免给每一条越界记录都分配校验错误。
  if (source && typeof source === 'object' && 'mouthCues' in source && Array.isArray(source.mouthCues) && source.mouthCues.length > MAX_PHONEMES)
    return { error: 'limit', line: MAX_PHONEMES + 1 };
  const parsed = MouthJson.safeParse(source);
  if (!parsed.success) {
    const first = parsed.error.issues[0];
    return { error: first?.code === 'too_big' && first.path.length === 1 ? 'limit' : 'format', line: typeof first?.path[1] === 'number' ? first.path[1] + 1 : 1 };
  }
  const cues: Phoneme[] = [];
  for (const [i, c] of parsed.data.mouthCues.entries()) {
    if (c.end <= c.start) return { error: 'time', line: i + 1 };
    if (c.start < (cues.at(-1)?.to ?? 0)) return { error: 'overlap', line: i + 1 };
    cues.push({ from: c.start, to: c.end, label: 'cue-' + c.value, shape: cueShapes[c.value] });
  }
  return { cues };
}

/** 支持空白/制表符或逗号分列的时间标签，第四列可覆盖默认映射。错误定位到物理行或 JSON 条目。 */
export function parsePhonemes(input: unknown): PhonemeResult {
  const parsed = PhonemeText.safeParse(input);
  if (!parsed.success) return { error: 'size', line: 1 };
  const raw = parsed.data.replace(/^\uFEFF/, '');
  if (raw.includes('\0') || raw.includes('\uFFFD')) return { error: 'encoding', line: 1 };
  if (raw.trimStart().startsWith('{')) return readMouthJson(raw);
  const cues: Phoneme[] = [];
  let header = false;
  for (const [i, part] of raw.split(/\r\n?|\n/).entries()) {
    const row = part.trim();
    if (!row || row.startsWith('#')) continue;
    const line = i + 1;
    if (cues.length >= MAX_PHONEMES) return { error: 'limit', line };
    const fields = row.includes(',') ? row.split(',', 5).map((s) => s.trim()) : row.split(/\s+/, 5);
    if (!header && !cues.length && /^(start|from) (end|to) (phoneme|label)( (shape|viseme))?$/i.test(fields.join(' '))) {
      header = true;
      continue;
    }
    const [left, right, label, override] = fields;
    if (!left || !right || !label || fields.length > 4 || !Label.safeParse(label).success) return { error: 'format', line };
    const from = Number(left);
    const to = Number(right);
    if (!decimal.test(left) || !decimal.test(right) || !Time.safeParse(from).success || !Time.safeParse(to).success || from >= to) return { error: 'time', line };
    if (from < (cues.at(-1)?.to ?? 0)) return { error: 'overlap', line };
    const shape = Shape.safeParse(override ? override.toLowerCase() : shapeByLabel.get(phonemeSymbol(label)));
    if (!shape.success) return { error: override ? 'shape' : 'symbol', line };
    cues.push({ from, to, label, shape: shape.data });
  }
  return cues.length ? { cues } : { error: 'empty', line: 1 };
}

export function decodePhonemes(bytes: Uint8Array): PhonemeResult {
  if (bytes.byteLength > MAX_PHONEME_BYTES) return { error: 'size', line: 1 };
  try {
    const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    const result = parsePhonemes(text);
    // 对可修复的文本错误保留原行，让用户直接补第四列或校正时间。
    if ('error' in result && !text.trimStart().startsWith('{') && ['symbol', 'shape', 'time', 'overlap'].includes(result.error))
      return { ...result, editable: text };
    return result;
  } catch {
    return { error: 'encoding', line: 1 };
  }
}

/** 把导入结果展开为可编辑的四列文本，不带 JSON 中的文件名或路径。 */
export function phonemeText(cues: readonly Phoneme[]): string {
  const seconds = (n: number) => Number(n.toFixed(6));
  return cues.map((c) => [seconds(c.from), seconds(c.to), c.label, c.shape].join('\t')).join('\n');
}

export function mapShape(cues: readonly Phoneme[], index: number, shape: MouthShape, all: boolean): Phoneme[] {
  const label = phonemeSymbol(cues[index]!.label);
  return cues.map((cue, i) => i === index || (all && phonemeSymbol(cue.label) === label) ? { ...cue, shape } : cue);
}

/** 相接两段共用一个边界，挪动时一起改。原来有空隙则只动当前段，不挤到邻段里面。 */
export function movePhonemeEdge(cues: readonly Phoneme[], index: number, side: 'from' | 'to', time: number): readonly Phoneme[] {
  const cue = cues[index];
  if (!cue || !Time.safeParse(time).success) return cues;
  const left = side === 'from';
  const neighbor = index + (left ? -1 : 1);
  const next = cues[neighbor];
  const other = left ? 'to' : 'from';
  const shared = next?.[other] === cue[side];
  const t = Number(time.toFixed(6));
  if (left ? t >= cue.to : t <= cue.from) return cues;
  if (next && (left ? (shared ? t <= next.from : t < next.to) : (shared ? t >= next.to : t > next.from))) return cues;
  return cues.map((c, i) => i === index ? { ...c, [side]: t } : shared && i === neighbor ? { ...c, [other]: t } : c);
}

/** 源录音以原文件零点为起点，剪辑时间以裁切后的播放起点为零，主时间则无需换算。 */
export function alignPhonemes(cues: readonly Phoneme[], clock: PhonemeClock, clip: { at: number; offset?: number; rate: number }): Phoneme[] {
  const time = (t: number) => clock === 'timeline' ? t : clip.at + (clock === 'source' ? (t - (clip.offset ?? 0)) / clip.rate : t);
  return cues.map((c) => ({ ...c, from: time(c.from), to: time(c.to) }));
}

/** 仅将已有声学曲线量化成可编辑嘴形。孤立跳动取两侧相同的形状，静音单独保留。 */
export function draftShapes(frames: readonly MouthFrame[], span: Span): Phoneme[] {
  const shapes = frames.map<MouthShape>((f) => {
    if (!f.mouthOpen) return 'm';
    if (f.mouthWide > 0.2) return f.mouthOpen < 0.25 ? 's' : 'i';
    if (f.mouthOpen > 0.62) return 'a';
    if (f.mouthWide < -0.28) return f.mouthOpen < 0.3 ? 'u' : 'o';
    return f.mouthOpen < 0.2 ? 'f' : 'l';
  });
  const out: Phoneme[] = [];
  for (const [i, value] of shapes.entries()) {
    const prev = shapes[i - 1];
    const shape = value !== 'm' && prev && prev !== 'm' && prev === shapes[i + 1] ? prev : value;
    if (out.at(-1)?.shape === shape) continue;
    const from = i ? (frames[i - 1]!.t + frames[i]!.t) / 2 : span.from;
    if (out.length) out[out.length - 1]!.to = from;
    out.push({ from, to: span.to, label: shape.toUpperCase(), shape });
  }
  return out;
}
