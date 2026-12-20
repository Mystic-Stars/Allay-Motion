import type { TextBitmap } from '@allay/template-sdk';

// 只给像素大写字加厚。按当前字体的墨迹扩展，数字、汉字和自选向量字体照原布局。
export function titleInk(source: TextBitmap, letter: string): TextBitmap {
  if (!/^[A-Z]$/.test(letter) || !source.width || !source.height) return source;
  const wide = /[MW]/.test(letter);
  const dx = wide ? 2 : 3;
  const stretch = wide ? 1.3 : 1;
  const dy = 3;
  const width = Math.ceil(source.width * stretch) + dx;
  const height = source.height + dy;
  const data = new Uint8Array(width * height);
  for (let y = 0; y < source.height; y++) {
    for (let x = 0; x < source.width; x++) {
      if (!source.data[y * source.width + x]) continue;
      for (let k = 0; k <= dy; k++) {
        const start = (y + k) * width + Math.round(x * stretch);
        data.fill(1, start, start + dx + 1);
      }
    }
  }
  return { width, height, data };
}
