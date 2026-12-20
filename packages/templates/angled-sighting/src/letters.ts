import type { FontStyle, SetupContext } from '@allay/template-sdk';
import { CAPTION_HEIGHT, MAIN_HEIGHT } from './layout';

// 留给斜切、柔焦和外发光的空白。纹理只在 setup 从当前字体产生。
const PADDING = 8;
const DENSITY = 4;

type Bitmap = ReturnType<SetupContext['text']['rasterize']>;

function inkBounds(glyph: Bitmap) {
  let left = glyph.width;
  let top = glyph.height;
  let right = 0;
  let bottom = 0;
  for (let i = 0; i < glyph.data.length; i++) {
    if (!glyph.data[i]) continue;
    const x = i % glyph.width;
    const y = Math.floor(i / glyph.width);
    left = Math.min(left, x);
    top = Math.min(top, y);
    right = Math.max(right, x + 1);
    bottom = Math.max(bottom, y + 1);
  }
  return { left, top, width: right - left, height: bottom - top };
}

// 主标题以粗竖画为单位排字，I 只占一根竖画的宽度。题眉用等宽字位和较大的字距。
function advanceWidth(char: string, ratio: number, small: boolean, game: boolean) {
  if (!game || !/^[A-Z0-9]$/.test(char)) {
    return Math.max(1, ratio * (small ? 9.1 : 26));
  }
  if (small) return 6.5;
  if (char === 'I') return 6;
  if (char === 'T') return 18.6;
  if (char === 'N') return 18.3;
  return 17.3;
}

// 七行位图的横画与竖画等粗，上、中、下三道横画约为 6.5、7、8.5 像素。
const rowEdges = [0.215, 0.28, 0.34, 0.57, 0.645, 0.72, 1];

// 有的资源栈把中横放在第三行。测量各行墨迹，在排版时把中横映到 34%–57% 字高。
// 只改采样位置，保留字体本身的笔画；小字按七行等高取样。
export function middleRow(coverage: readonly number[]) {
  const middle = coverage[3]!;
  if (coverage[2]! > middle && coverage[2]! > coverage[1]!) return 2;
  if (coverage[4]! > middle && coverage[4]! > coverage[5]!) return 4;
  return 3;
}

function sourceRow(v: number, height: number, project: boolean, middle: number) {
  if (!project) return Math.floor(v * height);
  const row = rowEdges.findIndex(edge => v < edge);
  const source = row === 3 ? middle : row === middle ? (middle < 3 ? 1 : 5) : row;
  return Math.floor((source + 0.5) * height / 7);
}

export function letterStrip(ctx: SetupContext, text: string, font: FontStyle, small: boolean) {
  const { THREE } = ctx;
  const game = font.family === 'minecraft:default';
  const height = small ? CAPTION_HEIGHT : MAIN_HEIGHT;
  const spacing = small ? 7.5 : 5.05;
  const pieces = [];
  let cursor = 0;
  for (const char of text.trim()) {
    if (/\s/.test(char)) {
      cursor += small ? 10 : 14;
      continue;
    }
    const glyph = ctx.text.rasterize({ text: char, font, size: 3, cells: 2 });
    const bounds = inkBounds(glyph);
    if (bounds.width <= 0 || bounds.height <= 0) continue;
    const width = advanceWidth(char, bounds.width / bounds.height, small, game);
    pieces.push({ char, glyph, bounds, width, x: cursor });
    cursor += width + spacing;
  }
  const natural = Math.max(0, cursor - spacing);
  const fit = Math.min(1, 510 / Math.max(1, natural));
  const width = natural * fit;
  const columns = Math.ceil((width + 2 * PADDING) * DENSITY);
  const rows = Math.ceil((height + 2 * PADDING) * DENSITY);
  const data = new Uint8Array(columns * rows);
  for (const piece of pieces) {
    const { char, glyph, bounds } = piece;
    const start = piece.x * fit;
    const span = piece.width * fit;
    const first = Math.round((PADDING + start) * DENSITY);
    const end = Math.round((PADDING + start + span) * DENSITY);
    const narrow = game && !small && char === 'I';
    const project = !small && game && bounds.height === 14 && /^[A-Z0-9]$/.test(char);
    const middle = project && /^[HEFS]$/.test(char)
      ? middleRow(Array.from({ length: 7 }, (_, r) => {
        const offset = (bounds.top + 2 * r + 1) * glyph.width + bounds.left;
        let weight = 0;
        for (let x = 0; x < bounds.width; x++) if (glyph.data[offset + x]) weight++;
        return weight;
      }))
      : 3;
    for (let y = 0; y < height * DENSITY; y++) {
      const v = (y + 0.5) / (height * DENSITY);
      const row = bounds.top + sourceRow(v, bounds.height, project, middle);
      const shift = font.italic ? Math.round((0.5 - v) * height * DENSITY * 0.23) : 0;
      const target = (PADDING * DENSITY + y) * columns + shift;
      for (let x = first; x < end; x++) {
        const u = narrow ? 0.5 : (x + 0.5 - first) / (end - first);
        const column = bounds.left + Math.floor(u * bounds.width);
        if (glyph.data[row * glyph.width + column]) data[target + x] = 255;
      }
    }
  }
  const texture = new THREE.DataTexture(data, columns, rows, THREE.RedFormat);
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.needsUpdate = true;
  return { width, texture };
}
