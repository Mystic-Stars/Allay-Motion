import { compareVersionStrings, isResourceId, sanitizeParams, type ParamValues } from '@allay/template-sdk';
import type { CatalogEntry } from '@allay/ui/editor';
import type { PresetEntry, TemplateEntry } from '../../../shared/templates';
import type { TemplateSource } from '../../templates/catalog';

// 只选现有的内置模板。预览、生成、插入图层始终共用同一个版本和同一份参数。
export const INTRO_FORMATS = {
  tooltip: { id: 'allay.builtin.item-tooltip', lines: 12, limit: 600 },
  specimen: { id: 'allay.builtin.captioned-specimen', lines: 2, limit: 80 },
  toast: { id: 'allay.builtin.advancement-toast', lines: 1, limit: 60 },
} as const;
export type IntroFormat = keyof typeof INTRO_FORMATS;
export const formatKeys = Object.keys(INTRO_FORMATS) as IntroFormat[];

export function introEntry(entries: readonly TemplateEntry[], format: IntroFormat): TemplateEntry | undefined {
  return entries.filter((e) => e.source === 'builtin' && e.kind === 'script' && !e.baseMissing && e.id === INTRO_FORMATS[format].id)
    .sort((a, b) => compareVersionStrings(b.version, a.version))[0];
}

/** 没有游戏素材时，优先选默认包里的物品，避免第一眼看到空图标。 */
export function suggestItem(items: readonly CatalogEntry[], recent: readonly string[], hasAssets: boolean): string {
  const previous = recent.find((id) => items.some((e) => e.id === id && (hasAssets || e.origin === 'builtin')));
  if (previous) return previous;
  if (!hasAssets) {
    const local = items.find((e) => e.origin === 'builtin' && e.id === 'allay:dungeons/icons/soul_lit') ?? items.find((e) => e.origin === 'builtin');
    if (local) return local.id;
  }
  return items.find((e) => e.id === 'minecraft:diamond')?.id ?? items[0]?.id ?? '';
}

/** 两行标本卡没有自动换行。手动换行优先，单行超长时尽量在单词边界分行，按码点计数。 */
function specimenLines(text: string): string[] {
  const chars = Array.from(text);
  if (text.includes('\n') || chars.length <= 40) return text.split('\n');
  const space = chars.findLastIndex((c, i) => c === ' ' && i > 0 && i <= 40 && chars.length - i - 1 <= 40);
  const cut = space < 0 ? 40 : space;
  return [chars.slice(0, cut).join(''), chars.slice(cut + Number(space >= 0)).join('')];
}

export interface IntroDraft {
  item: string;
  label: string;
  format: IntroFormat;
  description: string;
}

type IntroResult =
  | { ok: true; preset: PresetEntry; shortened: boolean }
  | { ok: false; reason: 'unavailable' | 'invalidItem' | 'longText' | 'manyLines' | 'wideLine' };

export function prepareIntro(
  source: Pick<TemplateSource, 'ref' | 'params' | 'hidden'>, draft: IntroDraft, locale: string, hasAssets: boolean,
): IntroResult {
  const { item, format, label } = draft;
  if (!isResourceId(item) || !label.trim()) return { ok: false, reason: 'invalidItem' };
  const spec = INTRO_FORMATS[format];
  if (source.ref.id !== spec.id) return { ok: false, reason: 'unavailable' };
  const text = draft.description.replace(/\r\n?/g, '\n').trim();
  if (Array.from(format === 'specimen' ? text.replaceAll('\n', '') : text).length > spec.limit) return { ok: false, reason: 'longText' };
  const lines = format === 'specimen' ? specimenLines(text) : text.split('\n');
  if (lines.length > spec.lines) return { ok: false, reason: 'manyLines' };
  if (format === 'specimen' && lines.some((line) => Array.from(line).length > 40)) return { ok: false, reason: 'wideLine' };
  const title = label.replace(/[\r\n]+/g, ' ').trim();
  const limit = format === 'tooltip' ? 60 : 40;
  const chars = Array.from(title);
  const name = chars.length <= limit ? title : chars.slice(0, limit - 1).join('') + '…';
  let fields: ParamValues;
  switch (format) {
    case 'tooltip':
      fields = { item, name, lore: text, loreStyle: 'plain', showItem: true, motion: 'drift' };
      break;
    case 'specimen':
      fields = { item, title: name, first: lines[0] ?? '', second: lines[1] ?? '' };
      break;
    case 'toast':
      fields = { icon: item, header: name, title: text, kind: 'advancement' };
      break;
  }
  if (!hasAssets) for (const def of source.params) if (def.type === 'sound') fields[def.key] = null;
  const params = sanitizeParams(source.params, fields, { locale });
  // 模板升级后若关键字段不存在、隐藏或被 SDK 改写，不能让用户生成一份仍写着例子文字的作品。
  if (Object.keys(fields).some((key) => source.hidden.includes(key) || params[key] !== fields[key])) return { ok: false, reason: 'unavailable' };
  return {
    ok: true, shortened: chars.length > limit,
    preset: { id: 'intro:' + format, name, template: source.ref, params, createdAt: '' },
  };
}
