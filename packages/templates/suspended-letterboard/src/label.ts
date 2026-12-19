import type { FontStyle, SetupContext } from '@allay/template-sdk';
import { textAtScale } from '../../_lib/src/gui-kit';

const lineHeight = 4.33;
const pad = 11;

// 在字体网格上做可分离高斯模糊。只在排版时计算，分辨率跟随字数。
function diffuse(field: Float32Array, width: number, height: number) {
  const weights = Array.from({ length: 2 * pad + 1 }, (_, i) => Math.exp(-0.5 * ((i - pad) / 3.4) ** 2));
  const sum = weights.reduce((a, b) => a + b);
  const buffer = new Float32Array(width * height);
  const pixels = new Uint8Array(width * height);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      let v = 0;
      for (let i = Math.max(-pad, -x); i <= Math.min(pad, width - 1 - x); i++) {
        v += field[y * width + x + i]! * weights[pad + i]!;
      }
      buffer[y * width + x] = v / sum;
    }
  }
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      let v = 0;
      for (let i = Math.max(-pad, -y); i <= Math.min(pad, height - 1 - y); i++) {
        v += buffer[(y + i) * width + x]! * weights[pad + i]!;
      }
      pixels[y * width + x] = Math.round(255 * v / sum);
    }
  }
  return pixels;
}

export function makeLabel(ctx: SetupContext, line: string, font: FontStyle) {
  const { THREE } = ctx;
  const group = new THREE.Group();
  const words = line.split(/( +)/).filter(Boolean).map((text) => {
    const opts = { text, font, size: 1 };
    const glyphs = textAtScale(ctx, opts, 3 * lineHeight);
    const ink = ctx.text.rasterize(opts);
    // 原片词距为五个字体像素，游戏空格的前进量为四个。
    const advance = text.startsWith(' ') ? 5 * text.length : glyphs.width;
    return { glyphs, ink, advance };
  });
  const units = words.reduce((s, word) => s + word.advance, 0);
  const rows = Math.max(8, ...words.map(({ ink }) => ink.height));
  // 没有游戏字形时系统字行高超过九格，拉宽到与方形字相近的字距。
  const step = font.family === 'minecraft:default' && rows > 9 ? 4.6 : 4.16;
  const width = Math.ceil(units) + 2 * pad;
  const height = rows + 2 * pad;
  const field = new Float32Array(width * height);
  let pen = 0;
  for (const { glyphs, ink, advance } of words) {
    glyphs.object.position.x = pen - units / 2;
    group.add(glyphs.object);
    for (let row = 0; row < ink.height; row++) {
      const start = (pad + row + Math.floor((rows - ink.height) / 2)) * width + pad + Math.round(pen);
      field.set(ink.data.subarray(row * ink.width, (row + 1) * ink.width), start);
    }
    pen += advance;
  }
  const glow = new THREE.DataTexture(diffuse(field, width, height), width, height, THREE.RedFormat);
  glow.magFilter = glow.minFilter = THREE.LinearFilter;
  glow.needsUpdate = true;
  const sy = Math.min(lineHeight, 49 / rows);
  group.scale.set(step, sy, 1);
  return {
    group, glow, width: units * step,
    center: new THREE.Vector2(0.55 + step / 2, -0.35),
    glowSize: new THREE.Vector2(width * step, height * sy),
  };
}
