import type { SetupContext } from '@allay/template-sdk';
import { fontOf, str } from '../../_lib/src/gui-kit';
import { locations } from './layout';

// 题签的斜笔，坐标为 9 × 13 的字格。短笔与长笔分开描，端点自然收圆。
const strokes: Record<string, number[][]> = {
  S: [[7,3,6,1,4,1,2,2,2,4,3,5,6,7,7,9,6,11,4,12,2,11,1,9],[1,9,0,12]],
  a: [[6,6,4,6,2,7,1,10,2,12,4,11,6,7],[6,6,5,11,6,12,8,10]],
  m: [[0,9,1,6,2,6,2,12],[2,10,4,6,5,7,5,12],[5,10,7,6,8,7,8,12]],
  u: [[1,6,1,11,2,12,4,11,6,6],[6,6,5,11,6,12,8,10]],
  r: [[0,12,2,10,3,6,4,6,4,12,6,12],[4,8,6,6,7,8]],
  i: [[2,7,4,7,3,11,4,12,6,11],[4,4,4.5,4]],
  c: [[6,8,6,6,4,6,2,7,1,10,2,12,4,12,7,10]],
  o: [[6,7,4,6,2,7,1,10,2,12,4,12,6,10,6,7,7,8]],
  l: [[1,12,3,9,5,3,5,1,4,2,3,6,3,11,5,12,7,10]],
};

const width = 432, height = 256;
export function lettering(ctx: SetupContext) {
  const { params: p, THREE: T } = ctx;
  const data = new Uint8Array(width * height * 4);
  function dot(x: number, y: number, alpha: number) {
    const i = ((height - 1 - y) * width + x) * 4;
    data[i] = Math.max(data[i]!, Math.min(255, Math.round(255 * alpha)));
    data[i + 3] = 255;
  }
  // 每行存一段居中的文字蒙版。在卷口内按图集坐标取样，收卷时只裁掉被遮住的笔画。
  const font = fontOf(p.font);
  function label(text: string, row: number, maxWidth: number, size: number) {
    const bitmap = ctx.text.rasterize({ text, font, size: 1, cells: 2 });
    if (!bitmap.width || !bitmap.height) return 0;
    const scale = Math.min(size / 2, maxWidth / bitmap.width, (row === 24 ? 14 : 6.5) / bitmap.height);
    const w = Math.round(bitmap.width * scale * 3), h = Math.round(bitmap.height * scale * 3);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const u = Math.floor((x + .5) * bitmap.width / w);
      const v = Math.floor((y + .5) * bitmap.height / h);
      if (bitmap.data[v * bitmap.width + u]) dot(x + Math.floor((width - w) / 2), row + y - Math.floor(h / 2), 1);
    }
    return w / 3;
  }
  const title = str(p.region, '').trim();
  if (title === 'Samurai Scroll' && typeof font === 'object' && font.family === 'embedded:default' && !font.bold && !font.italic) {
    for (const [index, ch] of Array.from(title).entries()) {
      for (const path of strokes[ch] ?? []) for (let i = 2; i < path.length; i += 2) {
        const x = path[i - 2]!, y = path[i - 1]!;
        const dx = path[i]! - x, dy = path[i + 1]! - y;
        const n = Math.ceil(Math.hypot(dx, dy) * 5);
        for (let j = 0; j <= n; j++) {
          const v = y + dy * j / n;
          const cx = 29 + 27 * index + 3 * (x + dx * j / n + (6 - v) * .17);
          const cy = 5 + 3 * v;
          const weight = Math.abs(dy) > Math.abs(dx) ? 3.05 : 2.35;
          for (let a = -3; a <= 3; a++) for (let b = -3; b <= 3; b++) {
            const px = Math.round(cx) + a, py = Math.round(cy) + b;
            dot(px, py, Math.max(0, weight - Math.hypot(px - cx, py - cy)));
          }
        }
      }
    }
  } else if (title) label(title, 24, 132, 1.68);
  const signs = locations.map(([x, y, color], i) => {
    const w = label(str(p['name' + (i + 1)], ''), 64 + i * 24, 84, .69);
    return new T.Vector4(x - 319, y - 180, w ? w + 8 : 0, color);
  });
  const texture = new T.DataTexture(data, width, height, T.RGBAFormat);
  texture.needsUpdate = true;
  return { texture, signs, title: !!title };
}
