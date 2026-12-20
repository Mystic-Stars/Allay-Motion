import { lerpKeys, type Keys } from '../../_lib/src/ref-track';

export const SEG = { inStart: 1, inEnd: 52, outStart: 194, outEnd: 213 };
const WIDTH: Keys = [[0, 275], [12, 300], [20, 318], [32, 344], [40, 358], [52, 376], [60, 386], [80, 405], [100, 419], [120, 428], [140, 435], [160, 439], [180, 443]];
const OPACITY: Keys = [[3, 0], [4, 0.005], [5, 0.016], [6, 0.031], [8, 0.081], [10, 0.152], [12, 0.241], [16, 0.447], [20, 0.607], [28, 0.779], [40, 0.907], [52, 0.975], [65, 0.991], [85, 1], [180, 1], [194, 0.991], [198, 0.953], [202, 0.88], [204, 0.805], [206, 0.685], [208, 0.456], [209, 0.28], [210, 0.112], [211, 0]];
export const matAt = (f: number) => ({ scale: lerpKeys(WIDTH, f) / 443, alpha: lerpKeys(OPACITY, f) });
export function matBox(w: number, h: number, padding: number, radius: number, outline = 0) {
  const inset = padding + outline;
  return { width: w + 2 * inset, height: h + 2 * inset, radius: Math.min(radius, inset + Math.min(w, h) / 2) };
}

// 字与底已经在同一张透明层上叠好，只对合成做一次淡入淡出。
// 第 211 帧字面已不可辨认，仍可测到 2.4% 的底垫覆盖。
export function matLayers(f: number) {
  const { scale, alpha } = matAt(f);
  const opacity = f > 210 ? lerpKeys([[210, 0.112], [211, 0.032], [212, 0]], f) : alpha;
  return { scale, opacity, ink: alpha > 0, paper: 0.75 };
}

// 原片两个单词间隔各比普通游戏空格多约一个字形像素，底垫仍按原始行宽量。
export function wordLayout(widths: readonly number[], size: number) {
  const gaps = Math.max(0, widths.length - 1);
  const width = widths.reduce((a, b) => a + b, 0) + gaps * 4 * size;
  const extra = Math.min(size, 8 / Math.max(1, gaps));
  let left = -(width + gaps * extra) / 2;
  const centers = widths.map(w => {
    const center = left + w / 2;
    left += w + 4 * size + extra;
    return center;
  });
  return { width, centers };
}
