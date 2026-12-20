import type { SetupContext, TextBitmap } from '@allay/template-sdk';
import { fontOf, str } from '../../_lib/src/gui-kit';
import { lerpKeys, type Keys } from '../../_lib/src/ref-track';
import { MAIN, ROW_OFFSET } from './layout';

function bounds(bitmap: TextBitmap) {
  let left = bitmap.width;
  let top = bitmap.height;
  let right = -1;
  let bottom = -1;
  for (let y = 0; y < bitmap.height; y++) {
    for (let x = 0; x < bitmap.width; x++) {
      if (!bitmap.data[y * bitmap.width + x]) continue;
      left = Math.min(left, x);
      right = Math.max(right, x);
      top = Math.min(top, y);
      bottom = Math.max(bottom, y);
    }
  }
  return right < 0 ? null : { left, top, width: right - left + 1, height: bottom - top + 1 };
}

// 只把运行时排好的字放入图集。最后一行留给带成员名的主队签，空输入不产生黑条。
export function nameplates(ctx: SetupContext) {
  const { params, THREE } = ctx;
  const names = ROW_OFFSET.map((_, row) => str(params[row === MAIN ? 'team' : 'team' + (row + 1)], ''));
  const member = str(params.member, '');
  names.push([names[MAIN], member].filter(part => part?.trim()).join('  '));
  const width = 512;
  const height = 32;
  const bytes = new Uint8Array(width * height * names.length * 4);
  const font = fontOf(params.font);
  const widths = names.map((text, row) => {
    if (!text.trim()) return 0;
    const bitmap = ctx.text.rasterize({ text, size: 2, cells: 2, font });
    const ink = bounds(bitmap);
    if (!ink) return 0;
    for (let y = 0; y < height; y++) {
      const sy = ink.top + Math.floor((y + .5) * ink.height / height);
      for (let x = 0; x < width; x++) {
        const sx = ink.left + Math.floor((x + .5) * ink.width / width);
        if (bitmap.data[sy * bitmap.width + sx]) bytes[4 * ((row * height + y) * width + x)] = 255;
      }
    }
    if (/^TEAM [1-9]$/.test(text)) return 57.4;
    if (text === 'TEAM 10') return 68.3;
    if (text === 'MAIN TEAM') return 86.8;
    return Math.min(237, 13.5 * ink.width / ink.height);
  });
  const texture = new THREE.DataTexture(bytes, width, height * names.length, THREE.RGBAFormat);
  texture.needsUpdate = true;
  return { texture, widths };
}

const LETTERS = 14;
const SIZE = 64;
const GOLD: Keys = [[0, 0], [1, .23], [3, .66], [5, .93], [8, 1.07], [11, 1.05], [16, 1]];
const WHITE: Keys = [[0, 0], [1, .13], [3, .47], [5, .72], [7, .87], [11, 1.045], [14, 1.09], [20, 1]];
const UPPER_X = [285, 302.1, 318.5, 337.8, 355.3];
const LOWER_X = [255.6, 283.9, 314.1, 349.6, 383.7];

// 白字各有独立的上下摆幅。纵坐标按白色笔画上下沿的中点还原。
const BASELINES: readonly Keys[] = [
  [[13, 44], [40, 44], [64, 44], [85, 46], [106, 47], [135, 46], [155, 44], [170, 43.5], [185, 44]],
  [[17, 44], [35, 45.5], [56, 45], [80, 44.5], [110, 45], [155, 45.5], [180, 45.5]],
  [[21, 44], [36, 44.5], [60, 44], [85, 44.5], [112, 46], [143, 46], [175, 45.5]],
  [[26, 45], [42, 46], [62, 46], [94, 44.5], [136, 43.5], [180, 43.5]],
  [[30, 45], [44, 45.5], [67, 45], [96, 43], [115, 43], [145, 45], [166, 45.5], [182, 44.5]],
];
export function headingY(frame: number, index: number) {
  return lerpKeys(BASELINES[index]!, frame);
}

// 默认粗排中给挤在一起的横画重新留出字腔。换字体或文字时用原字面。
function blockStroke(letter: string, x: number, y: number) {
  const bar = y < .24 || y > .755;
  if (letter === 'A') return x < .415 || x > .585 || y < .233 || (y > .5 && y < .735);
  if (letter === 'E') return x < .423 || bar || (y > .376 && y < .61);
  if (letter === 'S') return bar || (y > .38 && y < .62) || (y < .5 ? x < .41 : x > .59);
  return null;
}

// 把窄位图字的笔画向两边加厚，字腔仍保留。粗字体、汉字保留自身字重。
function stamp(bitmap: TextBitmap, bytes: Uint8Array, slot: number, thicken: boolean, block: string) {
  const ink = bounds(bitmap);
  if (!ink) return;
  const coverage = bitmap.data.reduce((sum, pixel) => sum + pixel, 0) / (ink.width * ink.height);
  const weight = thicken ? Math.min(1, Math.max(0, (.76 - coverage) * 3.8)) : 0;
  const growX = Math.round(7 * weight);
  const growY = Math.round(4 * weight);
  const stride = SIZE * LETTERS;
  const x0 = (slot % LETTERS) * SIZE;
  const y0 = Math.floor(slot / LETTERS) * SIZE;
  for (let y = 0; y < SIZE; y++) {
    const sy = (y - growY + .5) * ink.height / (SIZE - 2 * growY);
    const first = Math.max(0, Math.floor(sy - growY * ink.height / (SIZE - 2 * growY)));
    const last = Math.min(ink.height - 1, Math.floor(sy + growY * ink.height / (SIZE - 2 * growY)));
    for (let x = 0; x < SIZE; x++) {
      const start = Math.max(0, Math.floor((x - 2 * growX + .5) * ink.width / (SIZE - 2 * growX)));
      const end = Math.min(ink.width - 1, Math.floor((x + .5) * ink.width / (SIZE - 2 * growX)));
      let on = false;
      for (let j = first; j <= last && !on; j++) {
        const row = (j + ink.top) * bitmap.width + ink.left;
        for (let i = start; i <= end; i++) {
          if (bitmap.data[row + i]) {
            on = true;
            break;
          }
        }
      }
      const display = blockStroke(block, (x + .5) / SIZE, (y + .5) / SIZE);
      if (display ?? on) bytes[4 * ((y0 + y) * stride + x0 + x)] = 255;
    }
  }
}

export function headings({ THREE, params, text }: SetupContext) {
  const bytes = new Uint8Array(LETTERS * SIZE * SIZE * 2 * 4);
  const poses = Array.from({ length: 2 * LETTERS }, () => new THREE.Vector4());
  const segmenter = new Intl.Segmenter('en', { granularity: 'grapheme' });
  const lines = ['headline', 'title'].map((key, line) => {
    const source = str(params[key], '');
    const glyphs = Array.from(segmenter.segment(source), part => part.segment).slice(0, LETTERS);
    const font = fontOf(params[key + 'Font']);
    const original = source === (line ? 'TEAMS' : 'EVENT');
    const step = Math.min(line ? 32 : 17.4, (line ? 206 : 158) / Math.max(1, glyphs.length));
    const height = Math.min(line ? 34.3 : 19, step * 1.24);
    const delay = (line ? 17.4 : 11.4) / Math.max(1, glyphs.length - 1);
    return glyphs.map((glyph, i) => {
      const index = line * LETTERS + i;
      const x = original ? (line ? LOWER_X : UPPER_X)[i]! : 320 + (i - (glyphs.length - 1) / 2) * step;
      const width = original ? (line ? (i === 3 ? 35.8 : 29.9) : (i === 3 ? 19.4 : 16.2)) : step * .92;
      if (glyph.trim()) {
        const bitmap = text.rasterize({ text: glyph, font, size: 2, cells: 2 });
        const display = original && font.family === 'minecraft:default' && !font.bold && !font.italic
          && !font.underline && !font.strikethrough && !font.outline && !font.shadow;
        stamp(bitmap, bytes, index, /^[A-Z0-9]$/.test(glyph) && !font.bold, display ? glyph : '');
      }
      return { x, width, height, original, i, pose: poses[index]!, start: (line ? 13 : 4) + i * delay, phase: i * 1.86 + line * .7 };
    });
  });
  const texture = new THREE.DataTexture(bytes, LETTERS * SIZE, SIZE * 2, THREE.RGBAFormat);
  texture.minFilter = THREE.LinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.needsUpdate = true;
  function update(frame: number) {
    for (let line = 0; line < lines.length; line++) {
      for (const letter of lines[line]!) {
        const pop = lerpKeys(line ? WHITE : GOLD, frame - letter.start);
        const wave = Math.sin(frame * .086 + letter.phase);
        const y = letter.original && line ? headingY(frame, letter.i)
          : (line ? 44.1 : 17.8) + wave * (line ? 1.35 : .68);
        letter.pose.set(letter.x, y, letter.width * pop, letter.height * pop);
      }
    }
  }
  return { texture, poses, update };
}
