// 字幕是普通文字图层。对白面板始终读写主时间轴，保留其它图层的内容、顺序、链接和参数。
import { z } from 'zod';
import { round } from './edit';
import { docDuration, timeShifts } from './resolve';
import { isParamRef, LayerSchema, MAX_ANIMATION_DURATION, MAX_LAYERS, type AnimationDoc, type Layer } from './schema';
import { stageSize } from './stage-geometry';

export type CaptionLayer = Extract<Layer, { type: 'text' }>;
export type Speaker = Extract<Layer, { type: 'player' }>;
export type Dialogue = NonNullable<CaptionLayer['dialogue']>;
export type Viseme = NonNullable<Dialogue['hint']>;
export interface Span { from: number; to: number }
export const MAX_SRT_BYTES = 2 * 1024 * 1024;
const SrtText = z.string().max(MAX_SRT_BYTES);
const SrtLine = z.string().trim().min(1).max(500);
const captionName = (text: string) => Array.from(text.trim().replace(/\s+/g, ' ')).slice(0, 30).join('');
const clock = /^(\d{1,3}):([0-5]\d):([0-5]\d)[,.](\d{1,3})$/;

export interface Subtitle extends Span { text: string; voice?: string }
export type SrtResult = { cues: Subtitle[] } | { error: 'empty' | 'size' | 'encoding' | 'timing' | 'text' | 'limit'; line: number };

function seconds(raw: string): number {
  const m = clock.exec(raw.trim());
  if (!m) return NaN;
  return +m[1]! * 3600 + +m[2]! * 60 + +m[3]! + Number('0.' + m[4]!);
}

/** 只读纯文本。去掉常见标记，但保留可见的说话人前缀；同名玩家需要明确选择。 */
function subtitleLine(raw: string): { text: string; voice?: string } | null {
  const tag = /^<v\s+([^<>\n]{1,60})>/i.exec(raw);
  const clean = raw.replace(/^<v\s+[^<>\n]{1,60}>/i, '').replace(/<\/?(?:i|b|u|v|font)(?:[ \t][^<>\n]{0,128})?>/gi, '');
  const parsed = SrtLine.safeParse(clean);
  if (!parsed.success) return null;
  const prefix = /^(?:【([^】\n]{1,60})】|\[([^\]\n]{1,60})\]|([^:：\n]{1,32})[:：])\s*\S/.exec(parsed.data);
  const voice = (tag?.[1] ?? prefix?.[1] ?? prefix?.[2] ?? prefix?.[3])?.trim();
  return { text: parsed.data, ...(voice && { voice }) };
}

/** UTF-8、BOM、不同换行和省略序号的 SRT；错误返回文件中的实际行号，整次导入原子失败。 */
export function parseSrt(input: unknown): SrtResult {
  const parsed = SrtText.safeParse(input);
  if (!parsed.success) return { error: 'size', line: 1 };
  const source = parsed.data.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  if (source.includes('\0')) return { error: 'encoding', line: 1 };
  const lines = source.split('\n');
  const cues: Subtitle[] = [];
  let i = 0;
  while (i < lines.length) {
    if (!lines[i]!.trim()) { i++; continue; }
    if (/^\d+$/.test(lines[i]!.trim())) i++;
    const line = i + 1;
    const times = (lines[i++] ?? '').split('-->');
    const from = seconds(times[0] ?? '');
    const to = seconds(times[1] ?? '');
    if (times.length !== 2 || !(from < to)) return { error: 'timing', line };
    const start = i;
    while (i < lines.length && lines[i]!.trim()) {
      // 忘了空行时不能把后一条时间码吞进前一条的正文。
      if (lines[i]!.includes('-->') && /^\s*\d{1,3}:/.test(lines[i]!)) return { error: 'timing', line: i + 1 };
      i++;
    }
    const body = subtitleLine(lines.slice(start, i).join('\n').trim());
    if (!body) return { error: 'text', line: start + 1 };
    if (cues.length >= MAX_LAYERS) return { error: 'limit', line };
    cues.push({ from: round(from), to: round(to), ...body });
  }
  return cues.length ? { cues: cues.sort((a, b) => a.from - b.from) } : { error: 'empty', line: 1 };
}

export function decodeSrt(input: Uint8Array): SrtResult {
  if (input.byteLength > MAX_SRT_BYTES) return { error: 'size', line: 1 };
  try {
    return parseSrt(new TextDecoder('utf-8', { fatal: true }).decode(input));
  } catch {
    return { error: 'encoding', line: 1 };
  }
}

export function speakers(doc: AnimationDoc): Speaker[] {
  return doc.layers.filter((l): l is Speaker => l.type === 'player');
}

type EditError = 'limit' | 'range' | 'duration' | 'text' | 'bound' | 'speaker' | 'locked' | 'selection' | 'remap';
export type CaptionEdit = { doc: AnimationDoc; ids: string[] } | { error: EditError };

/** 转为主时刻时不能无损展开的轨道。重映射可反向、冻结，不猜它的逆。 */
export function hasRemap(doc: AnimationDoc, layer: Layer): boolean {
  const byId = new Map(doc.layers.map((l) => [l.id, l]));
  for (let p = layer.parent && byId.get(layer.parent); p; p = p.parent && byId.get(p.parent)) {
    if (p.type === 'group' && p.composite && p.remap) return true;
  }
  return false;
}

/** 导入前统一算好新时间，不把超界的对白悄悄截掉。只允许明确延长未绑定时长的合成。 */
export function addCaptions(doc: AnimationDoc, cues: readonly Subtitle[], options: {
  output: { width: number; height: number };
  offset: number;
  extend: boolean;
  speaker?: string | undefined;
}): CaptionEdit {
  if (!cues.length) return { error: 'selection' };
  if (doc.layers.length + cues.length > MAX_LAYERS) return { error: 'limit' };
  const duration = docDuration(doc);
  const actors = speakers(doc);
  if (options.speaker && !actors.some((a) => a.id === options.speaker)) return { error: 'speaker' };
  const taken = new Set(doc.layers.map((l) => l.id));
  const added: Layer[] = [];
  let end = duration;
  let serial = 0;
  const { height } = stageSize(options.output);
  // 同一刻的几句对白分行放，普通字幕在下方安全区内。字号用引擎的字体像素单位。
  let occupied: { first: number; last: number; until: number }[] = [];
  for (const cue of cues) {
    const from = round(cue.from + options.offset);
    const to = round(cue.to + options.offset);
    if (!(0 <= from && from < to && to <= MAX_ANIMATION_DURATION)) return { error: 'range' };
    if (to > duration && (!options.extend || isParamRef(doc.duration))) return { error: 'duration' };
    end = Math.max(end, to);
    const text = cue.text.trim();
    if (!text || text.length > 500) return { error: 'text' };
    const matches = cue.voice ? actors.filter((l) => l.name === cue.voice) : [];
    const speaker = options.speaker ?? (matches.length === 1 ? matches[0]!.id : undefined);
    let id: string;
    do { id = 'caption-' + ++serial; } while (taken.has(id));
    taken.add(id);
    const lines = text.split('\n').length;
    // 每句只占一段连续行。按段找空位，避免很长的多行对白大量重叠时逐行扫描。
    occupied = occupied.filter((slot) => slot.until > from);
    let first = 0;
    let index = 0;
    while (index < occupied.length && first + lines > occupied[index]!.first) first = occupied[index++]!.last;
    occupied.splice(index, 0, { first, last: first + lines, until: to });
    added.push(LayerSchema.parse({
      id, type: 'text', name: captionName(text),
      text, from, to, pinned: true, tagColor: 'blue', size: 5, align: 'center', shadow: true,
      font: { family: 'embedded:sans', bold: true }, outline: '#151515', outlineWidth: 0.4,
      props: { y: Math.round(-height * 0.39 + (first + (lines - 1) / 2) * 62) },
      dialogue: { ...(speaker && { speaker }), ...(cue.voice && { voice: cue.voice }) },
    }));
  }
  return { doc: { ...doc, layers: [...doc.layers, ...added], duration: end > duration ? end : doc.duration }, ids: added.map((l) => l.id) };
}

export interface CaptionPatch {
  text?: string;
  span?: Span;
  shift?: number;
  speaker?: string | null;
  hint?: Viseme | null;
  style?: Pick<CaptionLayer, 'color' | 'size' | 'shadow' | 'font' | 'align'> & { outline?: string | null };
}

/** 批处理先检查所有引用和绑定，任一条不合适，所有文字都保持原样。 */
export function editCaptions(doc: AnimationDoc, ids: readonly string[], patch: CaptionPatch): CaptionEdit {
  const selected = new Set(ids);
  const layers = doc.layers.filter((l): l is CaptionLayer => selected.has(l.id) && l.type === 'text');
  if (!layers.length || layers.length !== selected.size) return { error: 'selection' };
  if (patch.speaker && !speakers(doc).some((a) => a.id === patch.speaker)) return { error: 'speaker' };
  if (patch.text !== undefined && !SrtLine.safeParse(patch.text).success) return { error: 'text' };
  const shifts = timeShifts(doc);
  const duration = docDuration(doc);
  const changes = new Map<string, CaptionLayer>();
  for (const source of layers) {
    if (source.locked) return { error: 'locked' };
    const next = { ...source };
    if (patch.text !== undefined) {
      if (isParamRef(source.text)) return { error: 'bound' };
      next.text = patch.text.trim();
      // 只有按原台词自动命名的字幕才跟随校对，手动起的图层名不改。
      if (source.dialogue && source.name === captionName(source.text)) next.name = captionName(next.text);
    }
    if (patch.shift !== undefined || patch.span) {
      if (hasRemap(doc, source)) return { error: 'remap' };
      const shift = shifts.get(source.id) ?? 0;
      const from = (patch.span ? patch.span.from - shift : source.from ?? 0) + (patch.shift ?? 0);
      const to = (patch.span ? patch.span.to - shift : source.to ?? duration - shift) + (patch.shift ?? 0);
      next.from = round(from, 8);
      next.to = round(to, 8);
      if (!(next.from >= 0 && next.from < next.to && next.to <= MAX_ANIMATION_DURATION && next.from + shift >= -1e-8 && next.to + shift <= duration + 1e-8)) return { error: 'range' };
    }
    if (patch.speaker !== undefined || patch.hint !== undefined) {
      next.dialogue = { ...source.dialogue };
      if (patch.speaker === null) delete next.dialogue.speaker;
      else if (patch.speaker) next.dialogue.speaker = patch.speaker;
      if (patch.hint === null) delete next.dialogue.hint;
      else if (patch.hint) next.dialogue.hint = patch.hint;
    }
    if (patch.style) {
      if ([source.size, source.font, source.color].some(isParamRef)) return { error: 'bound' };
      const { outline, ...style } = patch.style;
      Object.assign(next, style);
      if (outline) next.outline = outline;
      else if (outline === null) { delete next.outline; delete next.outlineWidth; }
    }
    changes.set(source.id, next);
  }
  return { doc: { ...doc, layers: doc.layers.map((l) => changes.get(l.id) ?? l) }, ids: [...selected] };
}
