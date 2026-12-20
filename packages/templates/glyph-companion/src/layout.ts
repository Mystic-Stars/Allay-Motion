import { lerpKeys } from '../../_lib/src/ref-track';

export const SEG = { inStart: 1, inEnd: 26, outStart: 357, outEnd: 388 };
// 164 号在画面上缘裁切，记录下缘，不能从可见高度反推缩放。
export function bottomAt(f: number) {
  return lerpKeys([
    [6, -1], [7, 10], [8, 18], [9, 23.38], [10, 28.19], [11, 31.92], [12, 35.24], [13, 37.84],
    [14, 40.2], [15, 42], [16, 43.78], [17, 45.32], [18, 46.64], [20, 48.62], [22, 49.97], [25, 51.34], [26, 52],
    [357, 52], [358, 51.21], [360, 50.6], [362, 49.73], [364, 48.65], [367, 46.36], [369, 44.31], [370, 43.17], [372, 40.22],
    [374, 36.46], [375, 34.19], [376, 31.53], [377, 28.43], [378, 24.74], [379, 20.46], [380, 15],
    [381, 8], [382, 1], [383, -8],
  ], f);
}
export function captionBox(textWidth: number, gap: number) {
  const size = 36;
  const x = 6 + size + (textWidth ? gap : 0);
  return { size, x, iconX: 6 + size / 2, width: x + textWidth + (textWidth ? 5 : 6) };
}

// 正文格距为 3.5，词间只有 11 个设计像素。空格单独计宽，保留用户连续输入的间隔。
export const LETTER_SIZE = 3.5;
export const WORD_SPACE = 11;
export const ICON_SIZE = 32;
