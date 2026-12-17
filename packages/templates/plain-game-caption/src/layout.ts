import { lerpKeys, type Keys } from '../../_lib/src/ref-track';

export const SEG = { inStart: 1, inEnd: 52, outStart: 197, outEnd: 266 };
const TITLE: Keys = [[0, 0], [4, 0.07], [10, 0.178], [20, 0.42], [30, 0.656], [40, 0.859], [46, 0.949], [52, 1]];
const DETAIL: Keys = [[22, 0], [28, 0.08], [36, 0.195], [44, 0.36], [52, 0.535], [60, 0.72], [70, 0.93], [80, 1]];
const EXIT: Keys = [[197, 1], [202, 0.967], [207, 0.93], [212, 0.872], [217, 0.819], [222, 0.739], [227, 0.678], [232, 0.604], [237, 0.516], [242, 0.436], [247, 0.357], [252, 0.291], [257, 0.204], [262, 0.146], [266, 0.093], [267, 0]];
export function captionAt(f: number) {
  const fade = lerpKeys(EXIT, f);
  return { title: lerpKeys(TITLE, f) * fade, detail: lerpKeys(DETAIL, f) * fade };
}
export const captionFit = (width: number, height: number, stageWidth: number, stageHeight: number, scale: number) =>
  Math.min(scale * 3, stageWidth * 0.82 / Math.max(width, 1), stageHeight * 0.85 / Math.max(height, 1));
