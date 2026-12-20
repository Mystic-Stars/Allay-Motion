import { lerpKeys, type Keys } from '../../_lib/src/ref-track';

export const SEG = { inStart: 1, inEnd: 52, outStart: 197, outEnd: 266 };
const TITLE: Keys = [[0, 0], [1, 0.086], [4, 0.134], [10, 0.236], [20, 0.451], [30, 0.674], [36, 0.8], [40, 0.87], [46, 0.953], [52, 1]];
const DETAIL: Keys = [[22, 0], [28, 0.08], [36, 0.195], [44, 0.36], [52, 0.535], [60, 0.693], [70, 0.874], [75, 0.953], [80, 1]];
const EXIT: Keys = [[197, 1], [202, 0.967], [207, 0.93], [212, 0.872], [217, 0.819], [222, 0.739], [227, 0.678], [232, 0.604], [237, 0.516], [242, 0.454], [247, 0.378], [252, 0.31], [257, 0.246], [262, 0.185], [266, 0.14], [267, 0]];
export function captionAt(f: number) {
  const fade = lerpKeys(EXIT, f);
  return { title: lerpKeys(TITLE, f) * fade, detail: lerpKeys(DETAIL, f) * fade };
}
export const captionFit = (width: number, height: number, stageWidth: number, stageHeight: number, scale: number) =>
  Math.min(scale * 3, stageWidth * 0.82 / Math.max(width, 1), stageHeight * 0.85 / Math.max(height, 1));

// 资源字形的步进含末尾空列。压缩字距时只改空列，不挤扁笔画。空格单独按四格推进。
export function captionSpacing(advances: readonly number[], size: number, title: boolean) {
  const cell = size * (title ? 1.39 : .805);
  const gap = title ? 2 / 3 : .6;
  let pen = 0;
  const left = advances.map(advance => {
    const x = pen;
    pen += advance === 0 ? 4 : Math.max(gap, advance - 1 + gap);
    return x;
  });
  const width = Math.max(0, pen - gap) * cell;
  // 粗体笔画的光学中心略偏右，保留亚像素校正，随字号等比变化。
  const bearing = title ? size * .04 : 0;
  return { width, cell, x: left.map(pos => pos * cell - width / 2 - bearing) };
}
