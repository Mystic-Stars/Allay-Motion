import { panelTrack } from '../../_lib/src/nine-grid';
import { lerpKeys } from '../../_lib/src/ref-track';

export const SEG = { inStart: 1, inEnd: 16, outStart: 155, outEnd: 186 };
export const ARRIVALS = [4, 8, 13, 15, 17, 19, 22, 25, 28];

// 纸面局部坐标。第 90 帧标题从 x≈242 起笔，比九格左缘再靠左约 16 像素。
export const GRID = { left: -63.5, top: -51.5, pitch: 41.5 };
export const HEADING = { x: -80, y: -71.5, size: 2.3 };

export function cellCenter(i: number) {
  return {
    x: GRID.left + (i % 3 + .5) * GRID.pitch,
    y: GRID.top + (Math.floor(i / 3) + .5) * GRID.pitch,
  };
}

// 按纸面中线量宽，缺口处用相邻两列的上下缘平均估计倾角。
const track = panelTrack([
  [2, 0, 320, 180, 0], [3, 63, 321, 178, 0], [4, 116, 321.5, 176, 0], [5, 157, 322, 175, 1],
  [6, 177, 322, 174.5, 1.5], [7, 189, 322, 174.5, 1], [8, 197, 322, 174.5, 0.5], [10, 205, 322, 174, 0.5],
  [13, 206, 321.5, 174, 1], [23, 205, 322, 173.5, 1], [28, 201, 322, 173.5, 0.5], [31, 195, 322, 174, 0.5],
  [40, 191, 322, 173.5, 0.5], [70, 190, 321.5, 173.5, 0], [90, 188, 321.5, 173, 0.5], [110, 187, 321, 173, 0.5],
  [135, 185, 321, 173.5, 1], [155, 183, 321, 173.5, 1.5], [165, 176, 320.5, 173.5, 1.5], [170, 165, 320, 174, 1.5],
  [175, 149, 320, 174.5, 1.5], [178, 135, 320, 175, 1], [180, 123, 320, 175.5, 1], [182, 108, 319.5, 175.5, 1],
  [184, 90, 319.5, 176.5, 1], [185, 78, 319.5, 176.5, 1], [186, 65, 320, 177, 0.5],
]);

export function paperAt(f: number, frame: number) {
  const pose = track(f);
  return { ...pose, scale: pose.scale * 404 / 190, visible: frame >= 3 - 1e-6 && frame < 187 - 1e-6 };
}

export function blockAt(f: number, frame: number, start: number) {
  if (frame + 1e-6 < start) return 0;
  return lerpKeys([[0, 0.29], [1, 0.55], [2, 0.73], [3, 0.86], [4, 0.94], [6, 1]], f - start);
}

// F90 九格外形约 34×36，原 GUI 模型在同一位置约 31×33。
// 纸面的漫反射主要补侧面。使用线性顶点色，白色顶面不再加亮。
export const BLOCK_SIZE = 37.2;
export function paperLight(linear: number) {
  return Math.pow(Math.max(0, linear), .58);
}
