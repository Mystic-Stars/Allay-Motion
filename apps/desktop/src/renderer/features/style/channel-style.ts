import {
  FILE_REF_RE, FontDefaultSchema, sameValue, sanitizeValue, SkinValueSchema, type ParamDef, type ParamValues, type SkinValue,
} from '@allay/template-sdk';
import { StyleImage, type ChannelStyle, type StyleSlot } from '../../../shared/channel-styles';
import type { TemplateSource } from '../../templates/catalog';

type Target = Pick<TemplateSource, 'ref' | 'params' | 'hidden'>;
const colors = ['primary', 'secondary', 'foreground', 'background'] as const;
const defaultFont = { family: 'embedded:default', bold: false, italic: false, underline: false, strikethrough: false, shadow: true, outline: null };

export function emptyStyle(name: string): ChannelStyle {
  return {
    name, channel: '', tagline: '', logo: '', avatar: '',
    primary: '#55FFFF', secondary: '#AAAAAA', foreground: '#FFFFFF', background: '#1E1E28',
    heading: { ...defaultFont, bold: true }, body: { ...defaultFont },
    skin: null, outro: null, mappings: {},
  };
}

/** 只把本机图片交给明确允许文件的贴图参数。普通贴图也能手动接皮肤，兼容把皮肤当图片用的模板。 */
export function slotsFor(def: ParamDef): readonly StyleSlot[] {
  switch (def.type) {
    case 'text': return ['channel', 'tagline'];
    case 'color': return colors;
    case 'font': return ['heading', 'body'];
    case 'texture': return def.allowFile ? ['logo', 'avatar', 'skin'] : [];
    case 'skin': return ['skin'];
    default: return [];
  }
}

// 未识别的字段保留原值。多个角色、地图、物品图等不能因为都是图片就被频道头像一并替换。
function suggested(def: ParamDef): StyleSlot {
  const k = def.key;
  switch (def.type) {
    case 'text':
      if (/^(name|channel|channelName|creatorName|author)$/i.test(k)) return 'channel';
      if (/^(tagline|slogan|role)$/i.test(k)) return 'tagline';
      break;
    case 'texture':
      if (/^(logo|logoImage|channelLogo)$/i.test(k)) return 'logo';
      if (/^(avatar|channelAvatar|portrait)$/i.test(k)) return 'avatar';
      if (/^(skin|playerSkin)$/i.test(k)) return 'skin';
      break;
    case 'skin': return /^(skin|playerSkin)$/i.test(k) ? 'skin' : 'keep';
    case 'font': return /^(title|heading|headline|header|name|bold)/i.test(k) ? 'heading' : 'body';
    case 'color':
      if (/^(primary|accent|ring|brand|highlight|line|bar)(Color)?$|^color$/i.test(k)) return 'primary';
      if (/^(note|subtitle|role|tagline|secondary|description)(Color)?$/i.test(k)) return 'secondary';
      if (/^(title|name|label|text|foreground|heading|header)Color$|^foreground$/i.test(k)) return 'foreground';
      if (/^(bg|backdrop|background)(Color)?$/i.test(k)) return 'background';
      break;
  }
  return 'keep';
}

export function styleBindings(source: Target, style: ChannelStyle) {
  const overrides = style.mappings[source.ref.id] ?? {};
  return source.params.flatMap((def) => {
    const choices = slotsFor(def);
    if (!choices.length || source.hidden.includes(def.key)) return [];
    const candidate = Object.hasOwn(overrides, def.key) ? overrides[def.key]! : suggested(def);
    const slot: StyleSlot = choices.includes(candidate) ? candidate : 'keep';
    return [{ def, choices, slot }];
  });
}

/** 只存与建议不同的项。模板版本更新时，同名参数改了类型会落到保留原值。 */
export function bindStyle(style: ChannelStyle, templateId: string, def: ParamDef, slot: StyleSlot): ChannelStyle {
  const mappings = { ...style.mappings };
  const map = { ...mappings[templateId] };
  if (slot === suggested(def)) delete map[def.key];
  else map[def.key] = slot;
  if (Object.keys(map).length) mappings[templateId] = map;
  else delete mappings[templateId];
  return { ...style, mappings };
}

/** 同一项可对应多个参数。提取时按定义顺序取首个非空兼容值，不跨模板复制 asset: 引用。 */
export function captureStyle(source: Target, params: ParamValues, style: ChannelStyle): ChannelStyle {
  const next = { ...style };
  const used = new Set<StyleSlot>();
  for (const { def, slot } of styleBindings(source, style)) {
    const value = params[def.key];
    if (used.has(slot) || slot === 'keep' || value == null || value === '') continue;
    if (slot === 'skin') {
      const parsed = SkinValueSchema.safeParse(value);
      if (!parsed.success) continue;
      next.skin = parsed.data;
    } else if (slot === 'heading' || slot === 'body') {
      const parsed = FontDefaultSchema.required().safeParse(value);
      if (!parsed.success) continue;
      next[slot] = parsed.data;
    } else if (typeof value === 'string') {
      if ((slot === 'avatar' || slot === 'logo') && !StyleImage.safeParse(value).success) continue;
      if ((slot === 'channel' && value.length > 200) || (slot === 'tagline' && value.length > 500)) continue;
      next[slot] = value;
    } else continue;
    used.add(slot);
  }
  return next;
}

export function asTexture(skin: SkinValue, file: string | null): string | null {
  if (skin.source === 'user') return file && FILE_REF_RE.test(file) ? file : null;
  if (skin.source === 'preset') return skin.texture;
  return skin.model === 'wide' ? 'minecraft:entity/player/wide/steve' : 'minecraft:entity/player/slim/alex';
}

/** 只改映射到的参数。未提供的文字、图片留空表示保留原值。清洗后的值既是预览用的值，也是写入工程的值。 */
export function planStyle(source: Target, params: ParamValues, style: ChannelStyle, skinFile: string | null, skinAvailable = true) {
  const patch: ParamValues = {};
  const truncated: string[] = [];
  let needsSkin = false;
  for (const { def, slot } of styleBindings(source, style)) {
    if (slot === 'keep') continue;
    if (slot === 'skin' && !style.skin) continue;
    if (slot === 'skin' && !skinAvailable) {
      needsSkin = true;
      continue;
    }
    const value = slot === 'skin' && style.skin && def.type === 'texture' ? asTexture(style.skin, skinFile) : style[slot];
    if (value === null) {
      needsSkin = true;
      continue;
    }
    if (value === '') continue;
    const clean = sanitizeValue(def, value);
    if (def.type === 'text' && clean !== value) truncated.push(def.key);
    if (!sameValue(clean, params[def.key])) patch[def.key] = clean;
  }
  return { patch, truncated, needsSkin };
}
