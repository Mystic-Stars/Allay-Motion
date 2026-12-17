import { lerpKeys } from '../../_lib/src/ref-track';

export const SEG = { inStart: 1, inEnd: 26, outStart: 357, outEnd: 388 };
// 164 号在画面上缘裁切，记录下缘，不能从可见高度反推缩放。
export function bottomAt(f: number) {
  return lerpKeys([
    [6, -1], [7, 10], [8, 18], [9, 24], [10, 28], [11, 32], [12, 35], [13, 38],
    [14, 40], [15, 42], [16, 44], [17, 45], [18, 47], [20, 49], [23, 51], [26, 52],
    [357, 52], [360, 51], [364, 49], [367, 46], [369, 45], [370, 43], [372, 40],
    [374, 37], [375, 34], [376, 32], [377, 29], [378, 25], [379, 21], [380, 15],
    [381, 8], [382, 1], [383, -8],
  ], f);
}
export function captionBox(textWidth: number, gap: number) {
  const size = 36;
  const x = 6 + size + (textWidth ? gap + 4 : 0);
  return { size, x, iconX: 6 + size / 2, width: x + textWidth + (textWidth ? 2 : 6) };
}
