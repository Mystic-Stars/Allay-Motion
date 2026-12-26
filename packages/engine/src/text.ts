// 文字（docs/02-engine.md 2.8、03-assets.md 3.9）：位图字，像素对齐，不做平滑。
// 字形来源按字体族（font 参数，4.4）：资源栈里的字体（bitmap、space、unihex 提供器）、用户导入的 BDF；
// 找不到的字形依次退回 minecraft:default 和系统字体（SystemGlyphs）；内嵌 Unifont 的两种模式见 embeddedGlyphSource。整段用系统字体、用户导入的矢量字体另走 vector-text.ts。
//
// 一段文字栅格化成一张贴图、按行配四边形。为了表示游戏里的半像素（Unifont 画成一半大小、它的阴影和粗体只偏 0.5 像素），
// 栅格在“子像素”上做：一个字体像素 = SUB × SUB 个子像素。阴影、描边、粗体、下划线、删除线都直接画进贴图（颜色也烘进去），
// 和游戏一样逐字形按各自的偏移量画；斜体是把每一行的四边形错切，和游戏错切字形四边形的做法相同。
import { findBdfGlyph, glyphInkWidth, GLYPH_SPACING, SPACE_ADVANCE } from '@allay/assets';
import { TitleStyleSchema, type BitmapFontPayload, type FontPayload, type FontProviderPayload, type FontStyle, type TextBitmap, type TextObject, type TextOptions, type TitleStyle } from '@allay/template-sdk';
import * as THREE from 'three';
import { flipRowsInto, makeDataTexture, type Warn } from './resources';
import { outputPixelUniform } from './pipeline';
import { readTextDepth, solidTextObject, type SolidRegion } from './solid-text';
import { scaleNearest, strokeMargin, strokeRgba, type Rgba } from './stroke-text';
import { titleResolution, titleRgba } from './title-raster';

/** 一个字体像素的子像素数 */
export const SUB = 2;

type BitmapProvider = Extract<FontProviderPayload, { type: 'bitmap' }>;
type TableProvider = Pick<BitmapFontPayload, 'ascent' | 'descent' | 'oversample' | 'codepoints' | 'metrics' | 'offsets' | 'bits'>;

/** 一个字形，单位都是子像素：画在 (笔位 + dx, 基线 + dy) 处，宽 w 高 h；y 向下 */
export interface Glyph {
  advance: number;
  dx: number;
  dy: number;
  w: number;
  h: number;
  alpha(x: number, y: number): number;
  /** 基线以上、以下占的子像素（排行高用） */
  above: number;
  below: number;
  /** 阴影、粗体、描边的偏移（子像素）：位图字 1 个字体像素，Unifont 半个 */
  offset: number;
}

/** 一种字形来源：资源栈字体的一个提供器、一张 BDF / Unifont 字形表 */
interface Provider {
  glyph(cp: number): Glyph | null | undefined;
  readonly size: number;
}

class SpaceProvider implements Provider {
  constructor(private readonly advances: Map<number, number>) {}
  get size() {
    return this.advances.size;
  }
  glyph(cp: number): Glyph | undefined {
    const adv = this.advances.get(cp);
    if (adv === undefined) return undefined;
    return { advance: Math.round(adv * SUB), dx: 0, dy: 0, w: 0, h: 0, alpha: () => 0, above: 0, below: 0, offset: SUB };
  }
}

class BitmapSheet implements Provider {
  private readonly index = new Map<number, { row: number; col: number }>();
  private readonly cols: number;
  constructor(private readonly p: BitmapProvider) {
    this.cols = Math.max(1, ...p.rows.map((r) => r.length));
    p.rows.forEach((r, row) =>
      r.forEach((cp, col) => {
        if (cp !== 0 && !this.index.has(cp)) this.index.set(cp, { row, col });
      }),
    );
  }
  get size() {
    return this.index.size;
  }
  glyph(cp: number): Glyph | undefined {
    const hit = this.index.get(cp);
    if (!hit) return undefined;
    const p = this.p;
    const cw = Math.floor(p.image.width / this.cols);
    const ch = Math.floor(p.image.height / p.rows.length);
    if (cw <= 0 || ch <= 0) return undefined;
    const x0 = hit.col * cw;
    const y0 = hit.row * ch;
    const src = (x: number, y: number) => p.image.data[((y0 + y) * p.image.width + x0 + x) * 4 + 3] ?? 0;
    // 提供器的 height 是显示高度：格子按 height / 格子高 缩放（游戏里的规则），按最近邻取样
    const scale = p.height / ch;
    const ink = glyphInkWidth(cw, ch, src);
    const w = Math.max(0, Math.round(ink * scale));
    const advance = cp === 0x20 ? SPACE_ADVANCE : Math.floor(0.5 + ink * scale) + GLYPH_SPACING;
    const k = scale * SUB;
    return {
      advance: advance * SUB,
      dx: 0,
      dy: -p.ascent * SUB,
      w: w * SUB,
      h: p.height * SUB,
      alpha: (x, y) => src(Math.min(cw - 1, Math.floor(x / k)), Math.min(ch - 1, Math.floor(y / k))),
      above: p.ascent * SUB,
      below: Math.max(0, p.height - p.ascent) * SUB,
      offset: SUB,
    };
  }
}

/** BDF 和 Unifont 的定长字形表。oversample 个表像素 = 1 个字体像素 */
class GlyphTable implements Provider {
  constructor(private readonly f: TableProvider) {}
  get size() {
    return this.f.codepoints.length;
  }
  glyph(cp: number): Glyph | undefined {
    const f = this.f;
    const k = findBdfGlyph(f.codepoints, cp);
    if (k < 0) return undefined;
    const os = f.oversample ?? 1;
    // 一个表像素占几个子像素（Unifont 1 个，BDF 2 个）
    const s = SUB / os;
    const [dwidth, w, h, xoff, yoff] = [f.metrics[k * 5]!, f.metrics[k * 5 + 1]!, f.metrics[k * 5 + 2]!, f.metrics[k * 5 + 3]!, f.metrics[k * 5 + 4]!];
    const rowBytes = Math.ceil(w / 8);
    const off = f.offsets[k]!;
    const advance = cp === 0x20 && w === 0 && os === 1 ? Math.max(dwidth, 1) : dwidth;
    return {
      advance: advance * s,
      dx: xoff * s,
      dy: -(yoff + h) * s,
      w: w * s,
      h: h * s,
      alpha: (x, y) => {
        const px = Math.floor(x / s);
        const py = Math.floor(y / s);
        return (f.bits[off + py * rowBytes + (px >> 3)]! >> (7 - (px & 7))) & 1 ? 255 : 0;
      },
      above: f.ascent * s,
      below: f.descent * s,
      offset: s,
    };
  }
}

/**
 * 系统字体的 CSS 字体栈（没有原版字体、或原版字体里没有某个字形时的兜底）。
 * 结果取决于这台机器装了哪些字体：同一台机器上预览和导出走同一条路径、逐帧一致，换机器可能不同（decisions.md）。
 */
export const SYSTEM_FONT_STACK = '"Microsoft YaHei", "PingFang SC", "Noto Sans CJK SC", "Noto Sans SC", "Source Han Sans SC", sans-serif';

/** 系统字体的单个字形：一个 em = 8 个字体像素（与 Unifont 的字形同高），基线在格子顶下 7 个字体像素 */
const SYS_EM = 8 * SUB;
const SYS_BASELINE = 7 * SUB;
const SYS_CELL_H = 10 * SUB;

/**
 * 原版字体里缺的字形，用系统字体在 OffscreenCanvas 上按子像素画出来，再按 alpha ≥ 50% 二值化，
 * 和位图字一样是硬边像素（混排时不会一半糊一半锐）。阴影和粗体偏移同 Unifont（半个字体像素）。
 * Worker 里没有 2D 画布时这个来源什么都没有，缺的字形照常报警告。
 */
export class SystemGlyphs implements Provider {
  private readonly g: OffscreenCanvasRenderingContext2D | null;
  private readonly canvas: OffscreenCanvas | null;
  constructor() {
    const canvas = typeof OffscreenCanvas === 'function' ? new OffscreenCanvas(4 * SYS_EM, SYS_CELL_H) : null;
    const g = canvas?.getContext('2d', { willReadFrequently: true }) ?? null;
    if (g) {
      g.font = `${SYS_EM}px ${SYSTEM_FONT_STACK}`;
      g.textBaseline = 'alphabetic';
      g.fillStyle = '#FFFFFF';
    }
    this.canvas = canvas;
    this.g = g;
  }
  get size() {
    return this.g ? 1 : 0;
  }
  glyph(cp: number): Glyph | undefined {
    const g = this.g;
    if (!g || !this.canvas || cp < 0x20 || (cp >= 0x7f && cp < 0xa0)) return undefined;
    const ch = String.fromCodePoint(cp);
    const width = g.measureText(ch).width;
    if (!(width > 0)) return undefined;
    const W = this.canvas.width;
    g.clearRect(0, 0, W, SYS_CELL_H);
    g.fillText(ch, SUB, SYS_BASELINE);
    const data = g.getImageData(0, 0, W, SYS_CELL_H).data;
    let right = -1;
    let left = W;
    for (let y = 0; y < SYS_CELL_H; y++) {
      for (let x = 0; x < W; x++) {
        if (data[(y * W + x) * 4 + 3]! >= 128) {
          if (x < left) left = x;
          if (x > right) right = x;
        }
      }
    }
    // 前进宽度：量出的宽度向上取整到整字体像素，加 1 像素字间距（中文 8 + 1 = 9，与游戏的 Unifont 字形一致）
    const advance = (Math.ceil(width / SUB) + (cp === 0x20 ? 0 : GLYPH_SPACING)) * SUB;
    if (right < 0) return { advance, dx: 0, dy: 0, w: 0, h: 0, alpha: () => 0, above: 0, below: 0, offset: 1 };
    const w = right - left + 1;
    const mask = new Uint8Array(w * SYS_CELL_H);
    for (let y = 0; y < SYS_CELL_H; y++) for (let x = 0; x < w; x++) mask[y * w + x] = data[(y * W + left + x) * 4 + 3]! >= 128 ? 255 : 0;
    return {
      advance,
      dx: left - SUB,
      dy: -SYS_BASELINE,
      w,
      h: SYS_CELL_H,
      alpha: (x, y) => mask[y * w + x] ?? 0,
      above: SYS_BASELINE,
      below: SUB,
      offset: 1,
    };
  }
}

/** 一个字体族的字形查找：按提供器顺序第一个有这个码位的胜出，再退回后备链 */
export class GlyphSource {
  private readonly cache = new Map<number, Glyph | null>();
  readonly hasAny: boolean;

  constructor(
    private readonly providers: readonly Provider[],
    private readonly fallbacks: readonly GlyphSource[] = [],
  ) {
    this.hasAny = providers.some((p) => p.size > 0) || fallbacks.some((f) => f.hasAny);
  }

  /** 这个字体族自己（不含后备）有没有字形 */
  get ownGlyphs(): boolean {
    return this.providers.some((p) => p.size > 0);
  }

  /** 缺失时返回 null */
  glyph(cp: number): Glyph | null {
    let g = this.cache.get(cp);
    if (g === undefined) {
      g = null;
      for (const p of this.providers) {
        const hit = p.glyph(cp);
        if (hit) {
          g = hit;
          break;
        }
      }
      if (!g) for (const f of this.fallbacks) if ((g = f.glyph(cp))) break;
      this.cache.set(cp, g);
    }
    return g;
  }
}

/** 资源栈字体（展开后的提供器列表）的字形来源 */
export function stackGlyphSource(font: FontPayload | null, fallbacks: readonly GlyphSource[] = []): GlyphSource {
  const providers: Provider[] = [];
  for (const p of font?.providers ?? []) {
    if (p.type === 'space') providers.push(new SpaceProvider(new Map(p.advances)));
    else if (p.type === 'bitmap') providers.push(new BitmapSheet(p));
    else providers.push(new GlyphTable(p));
  }
  return new GlyphSource(providers, fallbacks);
}

/** BDF 字体（用户导入的 BDF）的字形来源 */
export function tableGlyphSource(table: BitmapFontPayload | null, fallbacks: readonly GlyphSource[] = []): GlyphSource {
  return new GlyphSource(table ? [new GlyphTable(table)] : [], fallbacks);
}

/** 系统字体字形的来源（整个 Worker 共用一个画布） */
let systemGlyphs: GlyphSource | null = null;
export function systemGlyphSource(): GlyphSource {
  systemGlyphs ??= new GlyphSource([new SystemGlyphs()]);
  return systemGlyphs;
}

/** 游戏 include/space 的两个空白：空格 4 个字体像素、零宽不连字 0（Unifont 里的空格没有墨迹，按 unihex 的规则只有 1 像素宽） */
const EMBEDDED_SPACES: [number, number][] = [
  [0x20, 4],
  [0x200c, 0],
];

/**
 * 内嵌 Unifont 的两种模式（protocol.ts 的 EMBEDDED_*_FONT_ID）：
 * - 普通模式：资源栈 minecraft:default 的 bitmap、space 提供器在前（资源栈里的 unihex 不用：中日韩等字形一律取内嵌的这份，
 *   有没有原版素材、换不换机器结果都一样），然后是空格、内嵌 Unifont；
 * - 强制 Unicode 模式（uniform）：只有空格和内嵌 Unifont。
 * 两种都是内嵌 Unifont 也没有的字形退回系统字体。
 */
export function embeddedGlyphSource(vanilla: FontPayload | null, unifont: BitmapFontPayload, uniform: boolean): GlyphSource {
  const providers: Provider[] = [];
  if (!uniform)
    for (const p of vanilla?.providers ?? []) {
      if (p.type === 'space') providers.push(new SpaceProvider(new Map(p.advances)));
      else if (p.type === 'bitmap') providers.push(new BitmapSheet(p));
    }
  providers.push(new SpaceProvider(new Map(EMBEDDED_SPACES)), new GlyphTable(unifont));
  return new GlyphSource(providers, [systemGlyphSource()]);
}

/** minecraft:default，缺的字形退回系统字体 */
export function createGlyphSource(vanilla: FontPayload | null): GlyphSource {
  return stackGlyphSource(vanilla, [systemGlyphSource()]);
}

function isCjk(cp: number): boolean {
  return (cp >= 0x2e80 && cp <= 0x9fff) || (cp >= 0xac00 && cp <= 0xd7af) || (cp >= 0xf900 && cp <= 0xfaff) || (cp >= 0xff00 && cp <= 0xffef) || (cp >= 0x20000 && cp <= 0x3134f);
}

/** 解析好的文字样式 */
export interface ResolvedStyle {
  bold: boolean;
  italic: boolean;
  underline: boolean;
  strikethrough: boolean;
  shadow: boolean;
  /** 描边颜色；null 不描边 */
  outline: string | null;
  /** 描边的方向数：不写是八方向（默认）；4 是上下左右（经验等级数字的画法）。只在有描边时出现，默认时不写，缓存键不变 */
  outlineDirections?: 4;
  /** 粗描边的宽度（字体像素，0–16）：只在有描边且给了大于 0 的值时出现，默认时不写，缓存键不变（stroke-text.ts） */
  outlineWidth?: number;
  titleStyle?: TitleStyle;
}

const OUTLINE_RE = /^#[0-9a-fA-F]{6}$/;
/** 粗描边宽度的上限（字体像素） */
export const MAX_OUTLINE_WIDTH = 16;

/** 合并 TextOptions 的样式字段和 font 对象（对象里写了的优先） */
export function resolveStyle(opts: TextOptions): { family: string | null; style: ResolvedStyle } {
  const font: Partial<FontStyle> = typeof opts.font === 'object' && opts.font !== null ? opts.font : {};
  const family = typeof opts.font === 'string' ? opts.font : typeof font.family === 'string' ? font.family : null;
  const pick = (k: 'bold' | 'italic' | 'underline' | 'strikethrough' | 'shadow'): boolean => (typeof font[k] === 'boolean' ? font[k] : opts[k] === true);
  const outlineRaw = font.outline !== undefined ? font.outline : opts.outline;
  const dirs = opts.outlineDirections;
  if (dirs !== undefined && dirs !== 4 && dirs !== 8) throw new RangeError('outlineDirections must be 4 or 8');
  const outline = typeof outlineRaw === 'string' && OUTLINE_RE.test(outlineRaw) ? outlineRaw : null;
  const style: ResolvedStyle = {
    bold: pick('bold'),
    italic: pick('italic'),
    underline: pick('underline'),
    strikethrough: pick('strikethrough'),
    shadow: pick('shadow'),
    outline,
  };
  if (outline && dirs === 4) style.outlineDirections = 4;
  const ow = opts.outlineWidth;
  if (ow !== undefined && (typeof ow !== 'number' || Number.isNaN(ow))) throw new RangeError('outlineWidth must be a number');
  if (outline && typeof ow === 'number' && ow > 0) style.outlineWidth = Math.min(MAX_OUTLINE_WIDTH, ow);
  if (opts.titleStyle !== undefined && opts.depth === undefined) style.titleStyle = TitleStyleSchema.parse(opts.titleStyle);
  return { family, style };
}

/** 描边各遍的偏移（字体像素）：八方向是周围 8 格；四方向是上下左右，字形外角缺一个像素（游戏画经验等级数字的做法） */
export function outlineOffsets(style: ResolvedStyle): readonly (readonly [number, number])[] {
  return style.outlineDirections === 4 ? OUTLINE_4 : OUTLINE_8;
}

const OUTLINE_8: readonly (readonly [number, number])[] = [-1, 0, 1].flatMap((dy) => [-1, 0, 1].filter((dx) => dx !== 0 || dy !== 0).map((dx) => [dx, dy] as const));
const OUTLINE_4: readonly (readonly [number, number])[] = [
  [0, -1],
  [-1, 0],
  [1, 0],
  [0, 1],
];

/**
 * 排版用的一段：ctx.text.create 的 text 是分段数组时每段一个（04-templates.md 4.5 TextSpan），段里没写的样式取整段的；
 * 是字符串时整段就是一段。
 */
export interface Run {
  text: string;
  /** #RRGGBB */
  color: string;
  bold: boolean;
  italic: boolean;
  underline: boolean;
  strikethrough: boolean;
  /** 乱码字（§k）：每个游戏刻按种子换成同前进宽度的字形 */
  obfuscated: boolean;
}

/** 一段文字最多几段、整段最多多少个 UTF-16 单元 */
export const MAX_TEXT_SPANS = 1000;
export const MAX_TEXT_LENGTH = 10_000;
const COLOR_RE = /^#[0-9a-fA-F]{6}/;

/** opts.text → 排版用的段。color 是整段的颜色（已检查过） */
export function textRuns(text: unknown, style: ResolvedStyle, color: string): Run[] {
  const base = { color, bold: style.bold, italic: style.italic, underline: style.underline, strikethrough: style.strikethrough, obfuscated: false };
  if (!Array.isArray(text)) return [{ text: String(text ?? '').slice(0, MAX_TEXT_LENGTH), ...base }];
  if (text.length > MAX_TEXT_SPANS) throw new RangeError(`text has more than ${MAX_TEXT_SPANS} spans`);
  const runs: Run[] = [];
  let left = MAX_TEXT_LENGTH;
  for (const span of text as unknown[]) {
    if (typeof span !== 'object' || span === null || typeof (span as { text?: unknown }).text !== 'string') throw new TypeError('each text span must be an object with a string "text"');
    const s = span as { text: string } & Partial<Record<'color' | 'bold' | 'italic' | 'underline' | 'strikethrough' | 'obfuscated', unknown>>;
    const flag = (k: 'bold' | 'italic' | 'underline' | 'strikethrough' | 'obfuscated'): boolean => {
      const v = s[k];
      return typeof v === 'boolean' ? v : base[k];
    };
    const t = s.text.slice(0, left);
    left -= t.length;
    runs.push({
      text: t,
      color: typeof s.color === 'string' && COLOR_RE.test(s.color) ? s.color.slice(0, 7) : color,
      bold: flag('bold'),
      italic: flag('italic'),
      underline: flag('underline'),
      strikethrough: flag('strikethrough'),
      obfuscated: flag('obfuscated'),
    });
  }
  return runs;
}

/** 有没有乱码字的段（有的话这段文字随 t 变，不进文字缓存） */
export function hasObfuscated(text: unknown): boolean {
  return Array.isArray(text) && (text as unknown[]).some((s) => typeof s === 'object' && s !== null && (s as { obfuscated?: unknown }).obfuscated === true);
}

export interface Placed {
  g: Glyph;
  x: number;
  /** 所在的段 */
  run: number;
  /** 在整段文字里是第几个字形（乱码字的种子用） */
  ordinal: number;
}

interface Line {
  glyphs: Placed[];
  /** 子像素 */
  width: number;
  above: number;
  below: number;
}

/** 前进宽度（子像素）：粗体加上它的偏移（游戏的 getAdvance(bold)） */
const advanceOf = (g: Glyph, bold: boolean) => g.advance + (bold ? g.offset : 0);

/** 断行：显式换行；超过 maxWidth（子像素）时在空格处断，中日韩字符可以逐字断。各段接在一起排，粗细按字形所在的段 */
function layoutLines(runs: readonly Run[], source: GlyphSource, maxWidth: number, onMissing: (cp: number) => void): Line[] {
  const paras: { cp: number; run: number }[][] = [[]];
  runs.forEach((r, run) => {
    for (const ch of r.text) {
      const cp = ch.codePointAt(0) ?? 0;
      if (cp === 0x0a) paras.push([]);
      else paras[paras.length - 1]!.push({ cp, run });
    }
  });
  const boldOf = (run: number) => runs[run]!.bold;
  const lines: Line[] = [];
  let ordinal = 0;
  for (const para of paras) {
    let cur: { cp: number; g: Glyph; run: number }[] = [];
    let width = 0;
    let breakAt = -1;
    const flush = (items: { cp: number; g: Glyph; run: number }[]) => {
      // 行尾的空格不算宽度
      let end = items.length;
      while (end > 0 && items[end - 1]!.cp === 0x20) end--;
      const glyphs: Placed[] = [];
      let x = 0;
      let above = 0;
      let below = 0;
      for (const it of items.slice(0, end)) {
        glyphs.push({ g: it.g, x, run: it.run, ordinal: ordinal++ });
        x += advanceOf(it.g, boldOf(it.run));
        above = Math.max(above, it.g.above);
        below = Math.max(below, it.g.below);
      }
      // 空行按原版的常见高度（7 + 1）
      if (above === 0 && below === 0) {
        above = 7 * SUB;
        below = 1 * SUB;
      }
      lines.push({ glyphs, width: x, above, below });
    };
    for (const { cp, run } of para) {
      const g = source.glyph(cp);
      if (!g) {
        onMissing(cp);
        continue;
      }
      const adv = advanceOf(g, boldOf(run));
      if (maxWidth > 0 && width + adv > maxWidth && cur.length > 0 && cp !== 0x20) {
        if (isCjk(cp) || breakAt < 0) {
          flush(cur);
          cur = [];
          width = 0;
          breakAt = -1;
        } else {
          const head = cur.slice(0, breakAt);
          const tail = cur.slice(breakAt + 1);
          flush(head);
          cur = tail;
          width = tail.reduce((n, i) => n + advanceOf(i.g, boldOf(i.run)), 0);
          breakAt = -1;
        }
      }
      if (cp === 0x20) breakAt = cur.length;
      else if (isCjk(cp)) breakAt = -1;
      cur.push({ cp, g, run });
      width += adv;
    }
    flush(cur);
  }
  return lines;
}

/** 一行里斜体、非斜体的分界（贴图的子像素横坐标，含 pad），textGeometry 按它分别错切 */
export interface ItalicSpan {
  x0: number;
  x1: number;
  italic: boolean;
}

/** 栅格化后的一段文字 */
export interface RasterText {
  /** 内容框（不含阴影、描边的外扩），子像素 */
  width: number;
  height: number;
  /** 贴图四周为阴影、描边、下划线外扩留的边（子像素） */
  pad: number;
  /** RGBA8（sRGB，直通 alpha），第一行是顶部；尺寸 (width + 2 pad) × (height + 2 pad) */
  pixels: Uint8Array;
  /** 每一行在内容框里的基线位置和上下边界（子像素，从内容框顶部算），斜体错切用 */
  lines: { baseline: number; top: number; bottom: number }[];
  /** 每一行的斜体分段（整行同一种时只有一段 [0, 贴图宽)）；没有时按 textGeometry 的 italic 参数整段处理 */
  italics?: ItalicSpan[][];
}

type Rgb = [number, number, number];

export function parseRgb(color: string): Rgb {
  const m = /^#?([0-9a-fA-F]{6})/.exec(color);
  const v = m ? Number.parseInt(m[1]!, 16) : 0xffffff;
  return [(v >> 16) & 255, (v >> 8) & 255, v & 255];
}

/** 排好的版：画一次（或乱码字每刻重画一次）都用它 */
export interface LaidText {
  lines: Line[];
  width: number;
  height: number;
  pad: number;
  /** 每行在贴图里的起点（子像素，含 pad 和对齐） */
  x0: number[];
  layout: { baseline: number; top: number; bottom: number }[];
  italics: ItalicSpan[][];
}

/** 排版：断行、行高、对齐、每行的斜体分段。italic 是整段的斜体（空行用） */
export function layoutText(runs: readonly Run[], source: GlyphSource, maxWidthPx: number, align: 'left' | 'center' | 'right', onMissing: (cp: number) => void, italic: boolean): LaidText {
  const lines = layoutLines(runs, source, maxWidthPx * SUB, onMissing);
  const width = Math.max(1, ...lines.map((l) => l.width));
  // 行距：每行高度加 1 字体像素的间隔（游戏的行高 9 = 8 + 1）
  const height = Math.max(1, lines.reduce((n, l) => n + l.above + l.below, 0) + Math.max(0, lines.length - 1) * SUB);
  const pad = 2 * SUB;
  const W = width + 2 * pad;
  const layout: { baseline: number; top: number; bottom: number }[] = [];
  let top = 0;
  for (const l of lines) {
    layout.push({ baseline: top + l.above, top, bottom: top + l.above + l.below });
    top += l.above + l.below + SUB;
  }
  const x0 = lines.map((line) => pad + (align === 'left' ? 0 : align === 'center' ? Math.floor((width - line.width) / 2 / SUB) * SUB : width - line.width));
  const italics = lines.map((line, i) => {
    const first = line.glyphs[0];
    const spans: ItalicSpan[] = [{ x0: 0, x1: W, italic: first ? runs[first.run]!.italic : italic }];
    for (const p of line.glyphs) {
      const it = runs[p.run]!.italic;
      const last = spans[spans.length - 1]!;
      if (it === last.italic) continue;
      const bx = x0[i]! + p.x;
      last.x1 = bx;
      spans.push({ x0: bx, x1: W, italic: it });
    }
    return spans;
  });
  return { lines, width, height, pad, x0, layout, italics };
}

/**
 * 按排好的版画像素。正文颜色按字形所在的段；阴影颜色按游戏取那一段正文各通道的 1/4（向下取整）；有描边时不画阴影
 * （发光告示牌的做法）。字形和效果线都画进 alpha 遮罩（同时记下这个像素的颜色），再按“正文盖在阴影或描边上”合成。
 * pick 给乱码字换字形（同前进宽度）。
 */
export function paintText(laid: LaidText, runs: readonly Run[], style: ResolvedStyle, pick?: (p: Placed) => Glyph): Uint8Array {
  const { lines, width, height, pad, layout, x0 } = laid;
  const W = width + 2 * pad;
  const H = height + 2 * pad;
  const colors = runs.map((r) => parseRgb(r.color));
  const shadows = colors.map((c): Rgb => [c[0] >> 2, c[1] >> 2, c[2] >> 2]);

  // 把全部字形（含粗体的第二遍、效果线）按每字形 k × offset 的偏移画进遮罩，颜色记进 rgb
  const paint = (mask: Uint8Array, rgb: Uint8Array, kx: number, ky: number, colorOf: (run: number) => Rgb) => {
    lines.forEach((line, i) => {
      const baseline = pad + layout[i]!.baseline;
      for (const p of line.glyphs) {
        const run = runs[p.run]!;
        const g = pick && run.obfuscated ? pick(p) : p.g;
        const c = colorOf(p.run);
        const ox = x0[i]! + p.x + kx * g.offset;
        const oy = baseline + ky * g.offset;
        const passes = run.bold ? 2 : 1;
        for (let pass = 0; pass < passes; pass++) {
          const bx = ox + g.dx + pass * g.offset;
          for (let y = 0; y < g.h; y++) {
            const py = oy + g.dy + y;
            if (py < 0 || py >= H) continue;
            for (let xx = 0; xx < g.w; xx++) {
              const px = bx + xx;
              if (px < 0 || px >= W) continue;
              const a = g.alpha(xx, y);
              const k = py * W + px;
              if (a > mask[k]!) {
                mask[k] = a;
                rgb[k * 3] = c[0];
                rgb[k * 3 + 1] = c[1];
                rgb[k * 3 + 2] = c[2];
              }
            }
          }
        }
        // 效果线（游戏的 Effect）：从字形左边 1 个字体像素到前进宽度末尾；删除线在基线上方 3.5–2.5，下划线在基线下方 1–2
        const adv = advanceOf(p.g, run.bold);
        const fill = (y0: number, y1: number) => {
          for (let py = Math.max(0, y0); py < Math.min(H, y1); py++)
            for (let px = Math.max(0, ox - SUB); px < Math.min(W, ox + adv); px++) {
              const k = py * W + px;
              mask[k] = 255;
              rgb[k * 3] = c[0];
              rgb[k * 3 + 1] = c[1];
              rgb[k * 3 + 2] = c[2];
            }
        };
        const ey = baseline + ky * SUB;
        if (run.strikethrough) fill(ey - 3.5 * SUB, ey - 2.5 * SUB);
        if (run.underline) fill(ey + 1 * SUB, ey + 2 * SUB);
      }
    });
  };

  const main = new Uint8Array(W * H);
  const mainRgb = new Uint8Array(W * H * 3);
  paint(main, mainRgb, 0, 0, (run) => colors[run]!);
  let under: Uint8Array | null = null;
  let underRgb: Uint8Array | null = null;
  if (style.outline) {
    under = new Uint8Array(W * H);
    underRgb = new Uint8Array(W * H * 3);
    const outline = parseRgb(style.outline);
    for (const [dx, dy] of outlineOffsets(style)) paint(under, underRgb, dx, dy, () => outline);
  } else if (style.shadow) {
    under = new Uint8Array(W * H);
    underRgb = new Uint8Array(W * H * 3);
    paint(under, underRgb, 1, 1, (run) => shadows[run]!);
  }

  const pixels = new Uint8Array(W * H * 4);
  for (let i = 0; i < W * H; i++) {
    const am = main[i]! / 255;
    const au = under ? under[i]! / 255 : 0;
    const a = am + au * (1 - am);
    if (a <= 0) continue;
    const o = i * 4;
    for (let c = 0; c < 3; c++) pixels[o + c] = Math.round((mainRgb[i * 3 + c]! * am + (underRgb ? underRgb[i * 3 + c]! : 0) * au * (1 - am)) / a);
    pixels[o + 3] = Math.round(a * 255);
  }
  return pixels;
}

/** 栅格化一段文字（字符串或排版用的段）。color 是整段的正文颜色 */
export function rasterizeText(
  text: string | readonly Run[],
  source: GlyphSource,
  maxWidthPx: number,
  align: 'left' | 'center' | 'right',
  onMissing: (cp: number) => void,
  style: ResolvedStyle = { bold: false, italic: false, underline: false, strikethrough: false, shadow: false, outline: null },
  color = '#FFFFFF',
): RasterText {
  const runs = typeof text === 'string' ? textRuns(text, style, color) : text;
  const laid = layoutText(runs, source, maxWidthPx, align, onMissing, style.italic);
  return { width: laid.width, height: laid.height, pad: laid.pad, pixels: paintText(laid, runs, style), lines: laid.layout, italics: laid.italics };
}

/**
 * 斜体的错切：游戏把字形四边形的顶边右移 1 − 0.25 × 上沿、底边右移 1 − 0.25 × 下沿（相对行的 y，ascii 的格子顶在 y 处、基线在 y + 7）。
 * 换成相对基线：右移量 = −0.75 − 0.25 × (相对基线的 y)，字体像素，y 向下。
 */
export const italicShift = (yFromBaseline: number): number => -0.75 - 0.25 * yFromBaseline;

/**
 * 把栅格好的文字做成网格：没有斜体时一个四边形；有斜体时每行一个按 italicShift 错切的四边形（行之间在间隔正中分界）。
 * 一行里斜体、非斜体混排时，这一行在两种字形的分界处切开，只有斜体的那几块错切（分界上伸过去的阴影、下划线跟着邻块）。
 * 原点：水平方向按 align（内容框的左边、中点、右边），垂直方向在内容框的中线。
 */
export function textGeometry(raster: RasterText, unit: number, align: 'left' | 'center' | 'right', italic: boolean): THREE.BufferGeometry {
  const W = raster.width + 2 * raster.pad;
  const H = raster.height + 2 * raster.pad;
  const pos: number[] = [];
  const uv: number[] = [];
  const index: number[] = [];
  for (const r of textRegions(raster, unit, align, italic)) {
    const base = pos.length / 3;
    // 左上、左下、右下、右上
    const corners: [number, number][] = [
      [r.x0, r.y0],
      [r.x0, r.y1],
      [r.x1, r.y1],
      [r.x1, r.y0],
    ];
    for (const [sx, sy] of corners) {
      const [x, y] = r.at(sx, sy);
      pos.push(x, y, 0);
      // 贴图第一行是顶部（makeDataTexture 在 CPU 上翻过，v = 1 是顶部）
      uv.push(sx / W, 1 - sy / H);
    }
    index.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geometry.setIndex(index);
  return geometry;
}

/** 上面说的那几块四边形：贴图里的子像素范围，和子像素的角在设计单位里的位置 */
function textRegions(raster: RasterText, unit: number, align: 'left' | 'center' | 'right', italic: boolean): SolidRegion[] {
  const { width, height, pad } = raster;
  const W = width + 2 * pad;
  const H = height + 2 * pad;
  const u = unit / SUB; // 每个子像素的设计单位
  const cx = align === 'left' ? 0 : align === 'center' ? -width / 2 : -width;
  // 内容框左上角在 (cx·u, height·u/2)，贴图左上角再往外 pad
  const X = (sx: number) => (cx - pad + sx) * u;
  const Y = (sy: number) => (height / 2 + pad - sy) * u;
  const italics = raster.italics ?? raster.lines.map((): ItalicSpan[] => [{ x0: 0, x1: W, italic }]);
  const anyItalic = italics.some((l) => l.some((s) => s.italic));
  const bands: { y0: number; y1: number; baseline: number; spans: ItalicSpan[] }[] = [];
  if (!anyItalic) bands.push({ y0: 0, y1: H, baseline: 0, spans: [{ x0: 0, x1: W, italic: false }] });
  else {
    raster.lines.forEach((l, i) => {
      const next = raster.lines[i + 1];
      const y0 = i === 0 ? 0 : bands[i - 1]!.y1;
      const y1 = next ? pad + Math.round((l.bottom + next.top) / 2) : H;
      bands.push({ y0, y1, baseline: pad + l.baseline, spans: italics[i] ?? [{ x0: 0, x1: W, italic: true }] });
    });
  }
  return bands.flatMap((b) =>
    b.spans.map((s) => {
      const shift = (sy: number) => (s.italic ? italicShift((sy - b.baseline) / SUB) * unit : 0);
      return { x0: s.x0, x1: s.x1, y0: b.y0, y1: b.y1, at: (sx: number, sy: number) => [X(sx) + shift(sy), Y(sy)] as const };
    }),
  );
}

/** 文字对象的公共部分：一张贴图、一个网格，不透明度改材质 */
/**
 * crisp 文字（ctx.text.create 的 crisp）：按所在输出像素的中心取样。引擎在 2×2 超采样的目标里渲染再平均，字边落在半个输出像素上时
 * （奇数界面缩放下的 Unifont、半个字体像素的阴影和粗体、位置不在整像素上）会平均成半透明；游戏每个屏幕像素只取一次样，边是硬的。
 * 这里用 UV 的屏幕导数把每个子样本的 UV 挪到它所在输出像素的中心，一个输出像素的子样本取同一个 texel，平均后仍是硬边。
 * 中心正好落在 texel 的分界上时往右、往下（GL 的 −y）偏 1/64 个子像素，取右边、下边的那个（同光栅化的左上规则），结果不随浮点误差跳。
 * 只换取样位置，贴图、几何、缓存都不变。
 */
export function makeCrisp(text: TextObject): void {
  text.object.traverse((o) => {
    if (!(o instanceof THREE.Mesh) || !(o.material instanceof THREE.MeshBasicMaterial)) return;
    const material = o.material;
    material.onBeforeCompile = (shader) => {
      shader.uniforms.uAllayOutputPixel = outputPixelUniform;
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nuniform float uAllayOutputPixel;')
        .replace(
          '#include <map_fragment>',
          [
            '#ifdef USE_MAP',
            '\tvec2 allayCenter = (floor(gl_FragCoord.xy / uAllayOutputPixel) + 0.5) * uAllayOutputPixel + vec2(1.0, -1.0) / 64.0;',
            '\tvec2 allayD = allayCenter - gl_FragCoord.xy;',
            '\tvec4 sampledDiffuseColor = texture2D( map, vMapUv + dFdx( vMapUv ) * allayD.x + dFdy( vMapUv ) * allayD.y );',
            '\tdiffuseColor *= sampledDiffuseColor;',
            '#endif',
          ].join('\n'),
        );
    };
    material.customProgramCacheKey = () => 'allay-text-crisp';
    material.needsUpdate = true;
  });
}

export function textObjectFrom(tex: THREE.Texture, geometry: THREE.BufferGeometry, width: number, height: number): TextObject {
  const material = new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false });
  const group = new THREE.Group();
  group.add(new THREE.Mesh(geometry, material));
  return {
    object: group,
    width,
    height,
    setOpacity(a) {
      material.opacity = Math.min(1, Math.max(0, Number.isFinite(a) ? a : 0));
    },
  };
}

/** 位图文字的公共参数检查。text 是字符串时原样（截到上限）；是分段数组时为空串，由 textRuns 处理 */
export function readTextOptions(opts: TextOptions): { text: string; size: number; align: 'left' | 'center' | 'right'; maxWidthPx: number; color: string } {
  if (typeof opts !== 'object' || opts === null) throw new TypeError('text options must be an object');
  const text = Array.isArray(opts.text) ? '' : String(opts.text ?? '').slice(0, MAX_TEXT_LENGTH);
  const size = Number(opts.size);
  if (!Number.isFinite(size) || size <= 0) throw new RangeError('text size must be a positive number');
  const align = opts.align === 'center' || opts.align === 'right' ? opts.align : 'left';
  const maxWidthPx = opts.maxWidth !== undefined && Number.isFinite(opts.maxWidth) && opts.maxWidth > 0 ? Math.floor(opts.maxWidth / size) : 0;
  const color = typeof opts.color === 'string' && /^#[0-9a-fA-F]{6}/.test(opts.color) ? opts.color.slice(0, 7) : '#FFFFFF';
  return { text, size, align, maxWidthPx, color };
}

/** 排版，并照 text.create 的规矩报“没有字体”“缺字形”的警告 */
function layoutWithWarnings(runs: readonly Run[], source: GlyphSource, maxWidthPx: number, align: 'left' | 'center' | 'right', italic: boolean, warn: Warn): LaidText {
  if (!source.hasAny) warn('no font is available (no vanilla layer, resource pack font or fallback font); text is not drawn');
  const missing = new Set<number>();
  const laid = layoutText(runs, source, maxWidthPx, align, (cp) => missing.add(cp), italic);
  if (missing.size > 0 && source.hasAny) {
    const list = [...missing].slice(0, 8).map((cp) => `U+${cp.toString(16).toUpperCase().padStart(4, '0')}`).join(', ');
    warn(`text: ${missing.size} character(s) have no glyph in any font (${list})`);
  }
  return laid;
}

/**
 * ctx.text.rasterize(opts)（04-templates.md 4.5），位图字体：和 text.create 同一套排版，只画正文（粗体、删除线算墨，下划线在内容框下面、不在结果里，
 * 阴影、描边不算，斜体不错切，乱码字按原字形）。内容框切成格子：cells = 1 时一格一个字体像素（它的 2 × 2 个子像素里
 * 至少一半有墨才算有墨），cells = 2 时一格半个字体像素（一个子像素，alpha ≥ 128 算有墨）
 */
export function rasterizeInk(opts: TextOptions, source: GlyphSource, warn: Warn, style: ResolvedStyle, cells: 1 | 2): TextBitmap {
  const { maxWidthPx, align, color } = readTextOptions(opts);
  const runs = textRuns(opts.text, style, color);
  const laid = layoutWithWarnings(runs, source, maxWidthPx, align, style.italic, warn);
  const pixels = paintText(laid, runs, { ...style, shadow: false, outline: null });
  const W = laid.width + 2 * laid.pad;
  const step = SUB / cells;
  const w = Math.ceil(laid.width / step);
  const h = Math.ceil(laid.height / step);
  const data = new Uint8Array(w * h);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      let inked = 0;
      for (let dy = 0; dy < step; dy++)
        for (let dx = 0; dx < step; dx++) {
          const sx = laid.pad + x * step + dx;
          const sy = laid.pad + y * step + dy;
          if (sx < laid.pad + laid.width && sy < laid.pad + laid.height && pixels[(sy * W + sx) * 4 + 3]! >= 128) inked++;
        }
      if (inked * 2 >= step * step) data[y * w + x] = 1;
    }
  return { width: w, height: h, data };
}

/** 乱码字每个游戏刻换一次（同 .mcmeta 动画的取整和容差） */
const tickOf = (t: number) => Math.floor(t * 20 + 1e-9);

/** 乱码字的候选：可见 ASCII（0x21–0x7E）里按前进宽度分组，每个字形来源算一次 */
const obfuscationPools = new WeakMap<GlyphSource, Map<number, Glyph[]>>();
function obfuscationPool(source: GlyphSource): Map<number, Glyph[]> {
  let pool = obfuscationPools.get(source);
  if (!pool) {
    pool = new Map();
    for (let cp = 0x21; cp <= 0x7e; cp++) {
      const g = source.glyph(cp);
      if (!g) continue;
      const list = pool.get(g.advance);
      if (list) list.push(g);
      else pool.set(g.advance, [g]);
    }
    obfuscationPools.set(source, pool);
  }
  return pool;
}

function mix32(a: number): number {
  a = Math.imul(a ^ (a >>> 16), 0x7feb352d);
  a = Math.imul(a ^ (a >>> 15), 0x846ca68b);
  return (a ^ (a >>> 16)) >>> 0;
}

/** 第 tick 刻的乱码字：同前进宽度的字形里按 (种子, 刻, 字形序号) 挑一个，t 的纯函数 */
export function obfuscationPicker(source: GlyphSource, seed: number, tick: number): (p: Placed) => Glyph {
  const pool = obfuscationPool(source);
  const s = mix32(Math.floor(Number.isFinite(seed) ? seed : 0) >>> 0);
  return (p) => {
    const list = pool.get(p.g.advance);
    if (!list || list.length === 0) return p.g;
    return list[mix32(mix32(s ^ (tick >>> 0)) ^ p.ordinal) % list.length]!;
  };
}

/** 文字随 t 变的部分（乱码字）：tickers 由引擎在每个子帧、update(t) 之前调用 */
export interface TextEnv {
  /** 模板实例的种子（同 ctx.random） */
  seed: number;
  tickers: ((t: number) => void)[];
}

/** ctx.text.create(opts)（04-templates.md 4.5），位图字体。owned 收集这段文字自己的贴图，模板实例销毁时一起释放 */
export function createText(opts: TextOptions, source: GlyphSource, warn: Warn, owned: THREE.Texture[], style?: ResolvedStyle, env?: TextEnv, pixelScale = 1): TextObject {
  const { size, align, maxWidthPx, color } = readTextOptions(opts);
  const st = style ?? resolveStyle(opts).style;
  const runs = textRuns(opts.text, st, color);

  const laid = layoutWithWarnings(runs, source, maxWidthPx, align, st.italic, warn);
  const depth = readTextDepth(opts.depth);
  const obfuscated = runs.some((r) => r.obfuscated);
  if (depth !== null && obfuscated) throw new TypeError('text with depth cannot have obfuscated spans');
  if (st.titleStyle) {
    const W = laid.width + 2 * laid.pad, H = laid.height + 2 * laid.pad;
    const pixels = paintText(laid, runs, { ...st, outline: null, shadow: false }, obfuscated ? obfuscationPicker(source, env?.seed ?? 0, 0) : undefined);
    const k = titleResolution(W / SUB, H / SUB, Math.max(1, size * pixelScale), st.titleStyle, st.outlineWidth ?? 1);
    return titleObject(scaleNearest({ data: pixels, W, H }, k / SUB), k, size, align, color, st, owned);
  }
  if (st.outline && st.outlineWidth) return strokedBitmapText(laid, runs, st, size, align, pixelScale, owned, source, env?.seed ?? 0, depth);
  const seed = env?.seed ?? 0;
  const W = laid.width + 2 * laid.pad;
  const H = laid.height + 2 * laid.pad;
  const raster: RasterText = { width: laid.width, height: laid.height, pad: laid.pad, pixels: new Uint8Array(0), lines: laid.layout, italics: laid.italics };
  if (depth !== null) return solidTextObject(paintText(laid, runs, { ...st, shadow: false }), W, H, textRegions(raster, size, align, st.italic), depth * size, (laid.width / SUB) * size, (laid.height / SUB) * size, owned);
  const tex = makeDataTexture(W, H, paintText(laid, runs, st, obfuscated ? obfuscationPicker(source, seed, 0) : undefined));
  // 文字一律最近邻，缩小也不平滑（2.8“像素对齐，不做平滑”）
  tex.minFilter = THREE.NearestFilter;
  tex.generateMipmaps = false;
  owned.push(tex);
  if (obfuscated && env) {
    let shown = 0;
    env.tickers.push((t) => {
      const tick = tickOf(t);
      if (!Number.isFinite(tick) || tick === shown) return;
      shown = tick;
      flipRowsInto((tex.image as { data: Uint8Array }).data, paintText(laid, runs, st, obfuscationPicker(source, seed, tick)), W, H);
      tex.needsUpdate = true;
    });
  }
  const geometry = textGeometry(raster, size, align, st.italic);
  return textObjectFrom(tex, geometry, (laid.width / SUB) * size, (laid.height / SUB) * size);
}

/** 贴图边长上限（粗描边按输出像素画，太大时整体缩） */
const MAX_STROKE_SIDE = 4096;

/** 倾斜只影响字面，不影响图层的旋转。给了宽度上限时长标题自动缩小，仍然只占一个文字对象。 */
export function titleObject(fill: Rgba, k: number, size: number, align: 'left' | 'center' | 'right', color: string, style: ResolvedStyle, owned: THREE.Texture[]): TextObject {
  const title = style.titleStyle!;
  const img = titleRgba(fill, k, parseRgb(color), parseRgb(style.outline ?? '#000000'), style.outline ? style.outlineWidth ?? 1 : 0, title);
  const shear = Math.tan((title.slant * Math.PI) / 180);
  const full = img.W + img.H * Math.abs(shear);
  const unit = Math.min(size / k, (title.fit ?? Infinity) / full);
  const width = full * unit, height = img.H * unit;
  const geometry = new THREE.PlaneGeometry(img.W * unit, height);
  geometry.applyMatrix4(new THREE.Matrix4().set(1, shear, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1));
  geometry.translate(align === 'center' ? 0 : align === 'left' ? width / 2 : -width / 2, 0, 0);
  const tex = makeDataTexture(img.W, img.H, img.data);
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = false;
  owned.push(tex);
  return textObjectFrom(tex, geometry, width, height);
}

/**
 * 粗描边的位图文字（TextOptions.outlineWidth）：正文按字体像素画好后最近邻放大到输出像素（像素感不变），
 * 再用 stroke-text.ts 画一圈连续、圆滑的描边；贴图线性取样。不画阴影；斜体不错切；乱码字取第 0 刻的字形、不随时间变。
 */
function strokedBitmapText(laid: LaidText, runs: readonly Run[], st: ResolvedStyle, size: number, align: 'left' | 'center' | 'right', pixelScale: number, owned: THREE.Texture[], source: GlyphSource, seed: number, depth: number | null): TextObject {
  const W = laid.width + 2 * laid.pad;
  const H = laid.height + 2 * laid.pad;
  const obfuscated = runs.some((r) => r.obfuscated);
  const fill = paintText(laid, runs, { ...st, outline: null, shadow: false }, obfuscated ? obfuscationPicker(source, seed, 0) : undefined);
  const ps = Number.isFinite(pixelScale) && pixelScale > 0 ? pixelScale : 1;
  // 每个字体像素的输出像素数
  let k = Math.max(0.25, size * ps);
  const side = (Math.max(W, H) / SUB) * k + 2 * strokeMargin(st.outlineWidth! * k);
  if (side > MAX_STROKE_SIDE) k *= MAX_STROKE_SIDE / side;
  const scaled = scaleNearest({ data: fill, W, H }, k / SUB);
  const stroked = strokeRgba(scaled, parseRgb(st.outline!), st.outlineWidth! * k);
  const m = (stroked.W - scaled.W) / 2;
  // 每个贴图像素的设计单位（横向按放大后的实际宽度算，纵向同）
  const upp = ((W / SUB) * size) / scaled.W;
  const w = (laid.width / SUB) * size;
  const h = (laid.height / SUB) * size;
  const padU = (laid.pad / SUB) * size + m * upp;
  const gw = stroked.W * upp;
  const gh = stroked.H * upp;
  const x0 = align === 'left' ? 0 : align === 'center' ? -w / 2 : -w;
  if (depth !== null) return solidTextObject(stroked.data, stroked.W, stroked.H, [{ x0: 0, y0: 0, x1: stroked.W, y1: stroked.H, at: (x, y) => [x0 - padU + x * upp, h / 2 + padU - y * upp] }], depth * size, w, h, owned, true);
  const tex = makeDataTexture(stroked.W, stroked.H, stroked.data);
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = false;
  owned.push(tex);
  const geometry = new THREE.PlaneGeometry(gw, gh);
  geometry.translate(x0 - padU + gw / 2, h / 2 + padU - gh / 2, 0);
  return textObjectFrom(tex, geometry, w, h);
}
