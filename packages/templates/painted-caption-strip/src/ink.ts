import type { TextBitmap } from '@allay/template-sdk';

// 参考字幕采用半格字距和不同的字面宽度。这里只记排版度量，笔画由所选字体提供。
const metrics: Readonly<Record<string, readonly [number, number]>> = {
  Y: [5, 6], T: [5, 6], C: [5.5, 6],
  o: [4, 4.5], u: [4, 4.5], r: [3.5, 4.5], s: [3.5, 5],
  t: [2.5, 5.5], m: [7, 4.5], e: [4, 4.5], x: [5, 5],
};

export function lettering(text: string, source: TextBitmap, game: boolean) {
  let left = source.width;
  let top = source.height;
  let right = 0;
  let bottom = 0;
  for (let i = 0; i < source.data.length; i++) {
    if (!source.data[i]) continue;
    const x = i % source.width;
    const y = Math.floor(i / source.width);
    left = Math.min(x, left);
    top = Math.min(y, top);
    right = Math.max(x + 1, right);
    bottom = Math.max(y + 1, bottom);
  }
  const actualW = right - left;
  const actualH = bottom - top;
  if (actualH <= 0) return { width: 2, height: 0, pixels: new Uint8Array(0) };
  const [width, height] = (game && metrics[text]) || [actualW / 2, actualH / 2];
  const w = width * 2;
  const h = height * 2;
  const pixels = new Uint8Array(w * h);
  // 改变字腔宽度时保留两端竖笔和上下横笔各一格，避免圆字的外侧变细。
  function axis(i: number, target: number, actual: number) {
    if (Math.min(target, actual) <= 4) return Math.floor((i + .5) * actual / target);
    if (i < 2) return i;
    if (i >= target - 2) return i + actual - target;
    return 2 + Math.floor((i - 1.5) * (actual - 4) / (target - 4));
  }
  const wide = game && text === 'm' && actualW >= 8 && w > actualW;
  const middle = Math.floor(actualH / 2);
  for (let y = 0; y < h; y++) {
    // t 的横笔在上部。保留顶端两半格，避免下移到小写字腹。
    let row = axis(y, h, actualH);
    if (game && text === 't' && y >= 2 && y < h - 2) row = Math.min(actualH - 3, row + 1);
    for (let x = 0; x < w; x++) {
      // 拉宽 m 时只拉伸字腔，中竖仍为一格。向下延长已有中竖，不在空墨迹上添笔。
      const central = Math.abs(x + .5 - w / 2) < 1;
      const col = !wide ? axis(x, w, actualW)
        : central ? Math.floor(actualW / 2) - (x < w / 2 ? 1 : 0)
        : x < w / 2 ? Math.min(x, Math.floor(actualW / 2) - 2)
        : Math.max(actualW - w + x, Math.floor(actualW / 2) + 1);
      const at = (v: number) => source.data[(top + v) * source.width + left + col]!;
      const extend = wide && central && middle > 0 && row > middle && at(middle) && at(middle - 1);
      pixels[y * w + x] = extend || at(row) ? 255 : 0;
    }
  }
  return { width, height, pixels };
}

/** 将字面和低频投影放在两个通道。墨迹外侧补空白，采样不串到相邻字。 */
export function coverage({ width, height, pixels }: ReturnType<typeof lettering>) {
  const pad = 6;
  const w = 2 * width + 2 * pad;
  const h = 2 * height + 2 * pad;
  const rgba = new Uint8Array(w * h * 4);
  const weights = Array.from({ length: 2 * pad + 1 }, (_, i) => Math.exp(-((i - pad) ** 2) / 10.5));
  const total = weights.reduce((sum, v) => sum + v, 0);
  const horizontal = new Float32Array(w * h);
  for (let y = 0; y < height * 2; y++) {
    for (let x = 0; x < width * 2; x++) {
      const value = pixels[y * width * 2 + x]!;
      if (!value) continue;
      const offset = (y + pad) * w + x;
      rgba[4 * (offset + pad)] = value;
      for (let k = 0; k < weights.length; k++) {
        horizontal[offset + k] = horizontal[offset + k]! + value * weights[k]! / total;
      }
    }
  }
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let sum = 0;
      for (let k = 0; k < weights.length; k++) {
        sum += (horizontal[(y + k - pad) * w + x] ?? 0) * weights[k]!;
      }
      rgba[4 * (y * w + x) + 1] = Math.round(sum / total);
    }
  }
  return { w, h, rgba };
}
