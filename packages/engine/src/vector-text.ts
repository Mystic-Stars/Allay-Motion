// 用户导入的矢量字体（TTF、OTF、WOFF、WOFF2）的文字：字体文件已由 resources.ts 用 FontFace 注册进 Worker，
// 这里用 OffscreenCanvas 的 2D 上下文按输出分辨率栅格化，带抗锯齿（矢量字没有“像素”可对齐）。
// 结果只取决于文字、样式和输出分辨率：同一台机器上预览和导出走同一份代码。分辨率不同时（预览比导出小）字形的抗锯齿会略有不同。
//
// 尺寸约定：一个 em 等于 10 个字体像素（大写字母约 7 个字体像素高，和游戏字体的字号接近），行高取字体自己的上升 + 下降。
// 样式：粗体、斜体交给 CSS 字体描述（字体文件里没有对应字重时浏览器合成）；阴影、描边偏移 1 个字体像素；下划线、删除线自己画。
import type { TextBitmap, TextObject, TextOptions } from '@allay/template-sdk';
import * as THREE from 'three';
import { makeDataTexture, type Warn } from './resources';
import { readTextDepth, solidTextObject } from './solid-text';
import { strokeRgba } from './stroke-text';
import { outlineOffsets, parseRgb, readTextOptions, textRuns, titleObject, type ResolvedStyle, type Run } from './text';
import { titleResolution } from './title-raster';

/** 一个 em 等于多少字体像素 */
export const VECTOR_EM = 10;
/** 贴图边长上限 */
const MAX_SIDE = 4096;

function isCjk(cp: number): boolean {
  return (cp >= 0x2e80 && cp <= 0x9fff) || (cp >= 0xac00 && cp <= 0xd7af) || (cp >= 0xf900 && cp <= 0xfaff) || (cp >= 0xff00 && cp <= 0xffef) || (cp >= 0x20000 && cp <= 0x3134f);
}

/** 断行：同位图文字的规则（空格处断，中日韩逐字断），宽度用 measureText 量 */
function wrap(text: string, maxWidth: number, measure: (s: string) => number): string[] {
  const out: string[] = [];
  for (const para of text.split('\n')) {
    if (maxWidth <= 0) {
      out.push(para);
      continue;
    }
    const chars = Array.from(para);
    let line = '';
    let lastSpace = -1;
    for (const ch of chars) {
      const next = line + ch;
      if (line !== '' && ch !== ' ' && measure(next) > maxWidth) {
        const cp = ch.codePointAt(0) ?? 0;
        if (isCjk(cp) || lastSpace < 0) {
          out.push(line.trimEnd());
          line = ch;
        } else {
          out.push(line.slice(0, lastSpace).trimEnd());
          line = line.slice(lastSpace + 1) + ch;
        }
        lastSpace = -1;
        continue;
      }
      if (ch === ' ') lastSpace = line.length;
      line = next;
    }
    out.push(line.trimEnd());
  }
  return out;
}

export interface VectorTextEnv {
  /** 输出短边像素 / 1080（StageInfo.pixelScale） */
  pixelScale: number;
}

/** 一行里同一段的一块（矢量字体按块换字体、颜色） */
interface Piece {
  text: string;
  run: number;
}

/**
 * 分段文字的断行：规则同 wrap（空格处断，中日韩逐字断），宽度按各字所在段的字体逐字量出来相加（不算段内的字距调整）。
 * 返回每行的块，行尾的空格去掉
 */
function wrapRuns(runs: readonly Run[], maxWidth: number, measure: (s: string, run: number) => number): Piece[][] {
  const paras: { ch: string; run: number }[][] = [[]];
  runs.forEach((r, run) => {
    for (const ch of r.text) {
      if (ch === '\n') paras.push([]);
      else paras[paras.length - 1]!.push({ ch, run });
    }
  });
  const out: Piece[][] = [];
  const emit = (items: { ch: string; run: number }[]) => {
    let end = items.length;
    while (end > 0 && items[end - 1]!.ch === ' ') end--;
    const pieces: Piece[] = [];
    for (const it of items.slice(0, end)) {
      const last = pieces[pieces.length - 1];
      if (last && last.run === it.run) last.text += it.ch;
      else pieces.push({ text: it.ch, run: it.run });
    }
    out.push(pieces);
  };
  for (const para of paras) {
    let cur: { ch: string; run: number; w: number }[] = [];
    let width = 0;
    let lastSpace = -1;
    for (const { ch, run } of para) {
      const w = measure(ch, run);
      if (maxWidth > 0 && cur.length > 0 && ch !== ' ' && width + w > maxWidth) {
        const cp = ch.codePointAt(0) ?? 0;
        if (isCjk(cp) || lastSpace < 0) {
          emit(cur);
          cur = [];
        } else {
          emit(cur.slice(0, lastSpace));
          cur = cur.slice(lastSpace + 1);
        }
        width = cur.reduce((n, i) => n + i.w, 0);
        lastSpace = -1;
      }
      if (ch === ' ') lastSpace = cur.length;
      cur.push({ ch, run, w });
      width += w;
    }
    emit(cur);
  }
  return out;
}

/** 画在画布上的矢量文字：RGBA（第一行是顶部）、画布尺寸，内容框的字体像素尺寸，四周的 pad，每字体像素的画布像素数 k */
export interface VectorPaint {
  data: Uint8Array;
  W: number;
  H: number;
  width: number;
  height: number;
  pad: number;
  k: number;
  size: number;
  align: 'left' | 'center' | 'right';
}

/**
 * 把矢量文字画到画布上。kOf 由 size 给出每个字体像素的画布像素数（贴图太大时再按上限缩）；
 * mainOnly 时只画正文（不画阴影、描边），取字形像素用。没有 2D 画布时为 null
 */
function paintVector(opts: TextOptions, css: string, style: ResolvedStyle, kOf: (size: number) => number, warn: Warn, mainOnly: boolean): VectorPaint | null {
  const { text, size, align, maxWidthPx, color } = readTextOptions(opts);
  const runs = Array.isArray(opts.text) ? textRuns(opts.text, style, color) : textRuns(text, style, color);
  let k = kOf(size);
  const runFont = (run: Run, scale: number) => `${run.italic ? 'italic ' : ''}${run.bold ? 'bold ' : ''}${VECTOR_EM * scale}px ${css}`;
  const fontCss = (scale: number) => `${style.italic ? 'italic ' : ''}${style.bold ? 'bold ' : ''}${VECTOR_EM * scale}px ${css}`;

  const probe = new OffscreenCanvas(1, 1).getContext('2d');
  if (!probe) {
    warn('text: no 2D canvas in this worker; text is not drawn');
    return null;
  }
  probe.font = fontCss(1);
  // 字符串：整行一块（和以前一样整行量宽度）；分段：按段切块
  const lines: Piece[][] = Array.isArray(opts.text)
    ? wrapRuns(runs, maxWidthPx, (s, run) => {
        probe.font = runFont(runs[run]!, 1);
        return probe.measureText(s).width;
      })
    : wrap(text, maxWidthPx, (s) => probe.measureText(s).width).map((line) => [{ text: line, run: 0 }]);
  probe.font = fontCss(1);
  const m = probe.measureText('Hg国');
  const ascent = Math.ceil(m.fontBoundingBoxAscent || VECTOR_EM * 0.8);
  const descent = Math.ceil(m.fontBoundingBoxDescent || VECTOR_EM * 0.2);
  const lineH = ascent + descent;
  const pieceWidths = lines.map((line) =>
    line.map((p) => {
      probe.font = runFont(runs[p.run]!, 1);
      return probe.measureText(p.text).width;
    }),
  );
  const widths = pieceWidths.map((ws) => ws.reduce((n, w) => n + w, 0));
  const width = Math.max(1, Math.ceil(Math.max(0, ...widths)));
  const height = Math.max(1, lines.length * lineH + Math.max(0, lines.length - 1));
  const pad = 2;
  const side = Math.max(width, height) + 2 * pad;
  if (style.titleStyle) k = titleResolution(width + 2 * pad, height + 2 * pad, k, style.titleStyle, style.outlineWidth ?? 1);
  if (side * k > MAX_SIDE) k = MAX_SIDE / side;

  const W = Math.max(1, Math.ceil((width + 2 * pad) * k));
  const H = Math.max(1, Math.ceil((height + 2 * pad) * k));
  const canvas = new OffscreenCanvas(W, H);
  const g = canvas.getContext('2d');
  if (!g) {
    warn('text: no 2D canvas in this worker; text is not drawn');
    return null;
  }
  g.font = fontCss(k);
  g.textBaseline = 'alphabetic';
  const rgbOf = (c: string) => Number.parseInt(/^#([0-9a-fA-F]{6})/.exec(c)?.[1] ?? 'FFFFFF', 16);
  const draw = (fill: (run: number) => string, ox: number, oy: number) => {
    lines.forEach((line, i) => {
      const lx = align === 'left' ? 0 : align === 'center' ? (width - widths[i]!) / 2 : width - widths[i]!;
      let x = (pad + lx + ox) * k;
      const base = (pad + i * (lineH + 1) + ascent + oy) * k;
      line.forEach((p, j) => {
        const run = runs[p.run]!;
        g.font = runFont(run, k);
        g.fillStyle = fill(p.run);
        g.fillText(p.text, x, base);
        const lw = pieceWidths[i]![j]! * k;
        if (run.strikethrough) g.fillRect(x, base - Math.round(ascent * 0.3 * k), lw, Math.max(1, k));
        if (run.underline) g.fillRect(x, base + k, lw, Math.max(1, k));
        x += lw;
      });
    });
  };
  const outline = mainOnly ? null : style.outline;
  if (outline) {
    for (const [dx, dy] of outlineOffsets(style)) draw(() => outline, dx, dy);
  } else if (style.shadow && !mainOnly) {
    draw((run) => {
      const v = rgbOf(runs[run]!.color);
      return `rgb(${((v >> 16) & 255) >> 2}, ${((v >> 8) & 255) >> 2}, ${(v & 255) >> 2})`;
    }, 1, 1);
  }
  draw((run) => `#${(/^#([0-9a-fA-F]{6})/.exec(runs[run]!.color)?.[1] ?? 'FFFFFF')}`, 0, 0);

  const img = g.getImageData(0, 0, W, H);
  return { data: new Uint8Array(img.data.buffer, img.data.byteOffset, img.data.byteLength), W, H, width, height, pad, k, size, align };
}

/** ctx.text.create(opts)，矢量字体。分段时各段换颜色、粗细、斜体和效果线；乱码字（§k）不做，照原样画 */
export function createVectorText(opts: TextOptions, css: string /* CSS 的 font-family 值 */, style: ResolvedStyle, env: VectorTextEnv, warn: Warn, owned: THREE.Texture[]): TextObject {
  // 粗描边（outlineWidth）：只画正文，再按输出像素加一圈连续的描边（stroke-text.ts）
  const thick = !!(style.titleStyle || (style.outline && style.outlineWidth));
  // 立体字的边是像素的边，镜头又可能凑近看：画细一倍。落影由灯投，不画
  const depth = readTextDepth(opts.depth);
  const fine = depth === null ? 1 : 2;
  const p = paintVector(opts, css, depth === null ? style : { ...style, shadow: false }, (size) => Math.max(0.25, size * fine * (Number.isFinite(env.pixelScale) && env.pixelScale > 0 ? env.pixelScale : 1)), warn, thick);
  if (!p) return emptyText();
  const { width, height, k, size, align } = p;
  if (style.titleStyle) return titleObject(p, k, size, align, opts.color ?? '#FFFFFF', style, owned);
  const stroked = thick ? strokeRgba({ data: p.data, W: p.W, H: p.H }, parseRgb(style.outline!), style.outlineWidth! * k) : null;
  const W = stroked ? stroked.W : p.W;
  const H = stroked ? stroked.H : p.H;
  // 描边伸出的部分按字体像素并进 pad
  const pad = p.pad + (stroked ? (stroked.W - p.W) / 2 / k : 0);
  const w = width * size;
  const h = height * size;
  const gw = (W / k) * size;
  const gh = (H / k) * size;
  const x0 = align === 'left' ? 0 : align === 'center' ? -w / 2 : -w;
  const pixels = stroked ? stroked.data : p.data;
  if (depth !== null) return solidTextObject(pixels, W, H, [{ x0: 0, y0: 0, x1: W, y1: H, at: (x, y) => [x0 + (x / k - pad) * size, h / 2 - (y / k - pad) * size] }], depth * size, w, h, owned, true);
  const tex = makeDataTexture(W, H, pixels);
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = false;
  owned.push(tex);
  const geometry = new THREE.PlaneGeometry(gw, gh);
  // 贴图左上角在内容框左上角再往外 pad
  geometry.translate(x0 - pad * size + gw / 2, h / 2 + pad * size - gh / 2, 0);
  const material = new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false });
  const group = new THREE.Group();
  group.add(new THREE.Mesh(geometry, material));
  return {
    object: group,
    width: w,
    height: h,
    setOpacity(a) {
      material.opacity = Math.min(1, Math.max(0, Number.isFinite(a) ? a : 0));
    },
  };
}

function emptyText(): TextObject {
  return { object: new THREE.Group(), width: 0, height: 0, setOpacity: () => undefined };
}

/**
 * ctx.text.rasterize(opts)，矢量字体：按每个字体像素 cells 个画布像素画正文（不画阴影、描边），
 * 内容框里 alpha ≥ 128 的格子算有墨。太大时按贴图上限缩（格子就比要求的少）
 */
export function rasterizeVectorInk(opts: TextOptions, css: string, style: ResolvedStyle, cells: 1 | 2, warn: Warn): TextBitmap {
  const p = paintVector(opts, css, style, () => cells, warn, true);
  if (!p) return { width: 0, height: 0, data: new Uint8Array(0) };
  const w = Math.max(1, Math.ceil(p.width * p.k));
  const h = Math.max(1, Math.ceil(p.height * p.k));
  const ox = Math.round(p.pad * p.k);
  const data = new Uint8Array(w * h);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const px = ox + x;
      const py = ox + y;
      if (px < p.W && py < p.H && p.data[(py * p.W + px) * 4 + 3]! >= 128) data[y * w + x] = 1;
    }
  return { width: w, height: h, data };
}
