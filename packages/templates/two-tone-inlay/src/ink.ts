import type { TextBitmap } from '@allay/template-sdk';

// 输入为每个字体像素 2×2 的公开墨迹。保留竖向留白，窄字、连字和空格都按实际宽度前进。
export function bounds(bitmap: TextBitmap) {
  const { width, height, data } = bitmap;
  let left = width;
  let top = height;
  let right = 0;
  let bottom = 0;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (!data[y * width + x]) continue;
      left = Math.min(left, x);
      top = Math.min(top, y);
      right = Math.max(right, x + 1);
      bottom = Math.max(bottom, y + 1);
    }
  }
  if (!bottom) return { left: 0, top: 0, width: Math.max(4, width - 2), height: 0 };
  return { left, top, width: right - left, height: bottom - top };
}

const SAMPLES = 8;
const PAD = 5;

// 横向滑动求和后转置，连做两次即完成一次二维盒式模糊。
function blur(src: Float32Array, dst: Float32Array, width: number, height: number, radius: number) {
  for (let row = 0; row < height; row++) {
    let sum = 0;
    const start = row * width;
    for (let x = -radius; x < width; x++) {
      if (x + radius < width) sum += src[start + x + radius]!;
      if (x > radius) sum -= src[start + x - radius - 1]!;
      if (x >= 0) dst[x * height + row] = sum / (2 * radius + 1);
    }
  }
}

/** 红通道是笔画的有符号距离，绿通道是柔影，蓝通道是上沿反光。只在 setup 建一次。 */
export function inkField(bitmap: TextBitmap, box: ReturnType<typeof bounds>) {
  const step = SAMPLES / 2;
  const pad = PAD * SAMPLES;
  const width = box.width * step + 2 * pad;
  const height = box.height * step + 2 * pad;
  const mask = new Float32Array(width * height);
  const distance = new Float32Array(width * height).fill(2);
  const rgba = new Uint8Array(width * height * 4);
  const ink = (x: number, y: number) =>
    x >= 0 && x < box.width && y >= 0 && y < box.height &&
    bitmap.data[(box.top + y) * bitmap.width + box.left + x] === 1;

  // 只扫笔画外露的线段。每个端点都有圆形距离场，旋转后角落的黑线宽度也一致。
  function edge(x: number, y: number, dx: number, dy: number) {
    const reach = SAMPLES * 2;
    for (let j = -reach; j < dy + reach; j++) {
      const v = Math.max(-j - .5, 0, j + .5 - dy);
      for (let i = -reach; i < dx + reach; i++) {
        const u = Math.max(-i - .5, 0, i + .5 - dx);
        const k = (y + j) * width + x + i;
        distance[k] = Math.min(distance[k]!, Math.sqrt(u * u + v * v) / SAMPLES);
      }
    }
  }
  for (let row = 0; row < box.height; row++) {
    for (let col = 0; col < box.width; col++) {
      if (!ink(col, row)) continue;
      const x = pad + col * step;
      const y = pad + row * step;
      if (!ink(col - 1, row)) edge(x, y, 0, step);
      if (!ink(col + 1, row)) edge(x + step, y, 0, step);
      if (!ink(col, row - 1)) edge(x, y, step, 0);
      if (!ink(col, row + 1)) edge(x, y + step, step, 0);
      for (let j = 0; j < step; j++) {
        const start = (y + j) * width + x;
        mask.fill(1, start, start + step);
      }
    }
  }
  for (let k = 0; k < mask.length; k++) {
    const signed = mask[k] ? distance[k]! : -distance[k]!;
    rgba[4 * k] = Math.round(127.5 + 63.5 * signed);
    if (mask[k]) {
      let rise = 0;
      while (rise < SAMPLES && mask[k - rise * width]) rise++;
      rgba[4 * k + 2] = Math.round(255 * Math.exp(-.53 * (rise - 1)));
    }
  }
  // 等所有上沿扫描完再外扩投影。原地边扫边改会把前一行的影子当作墨迹，抹掉亮边。
  for (let k = 0; k < mask.length; k++) {
    if (distance[k]! <= .3) mask[k] = 1;
  }
  const tmp = new Float32Array(mask.length);
  for (const radius of [12, 12, 13]) {
    blur(mask, tmp, width, height, radius);
    blur(tmp, mask, height, width, radius);
  }
  for (let k = 0; k < mask.length; k++) rgba[4 * k + 1] = Math.round(mask[k]! * 255);
  return { rgba, width, height, spanX: width / SAMPLES, spanY: height / SAMPLES };
}
