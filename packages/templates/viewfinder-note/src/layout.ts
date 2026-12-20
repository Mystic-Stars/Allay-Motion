// C318，参考片 155，坐标按 640 × 360 量取。
import { lerpKeys } from '../../_lib/src/ref-track';

export const SEG = { inStart: 1, inEnd: 36, outStart: 489, outEnd: 515 };
export const CUES = [13];
export function pose(f: number) {
  // 按 y=25–68 的最右暗像素量到第 37 帧，坐标取右侧开区间。
  const edges = [-60, 6, 59, 106, 144, 175, 201, 223, 243, 259, 274, 286, 298, 308, 317, 325,
    332, 338, 344, 349, 354, 358, 361, 364, 367, 369, 371, 373, 374, 375, 376, 377];
  const phase = Math.max(0, Math.min(edges.length - 1, f - 6));
  const i = Math.floor(phase);
  const right = edges[i]! + ((edges[i + 1] ?? edges[i]!) - edges[i]!) * (phase - i);
  // 在黑描边上量一次覆盖率，在白字上量两层叠加后的覆盖率。
  const alpha = lerpKeys([
    [489, 1], [490, 0.94], [491, 0.86], [492, 0.785], [493, 0.704], [494, 0.628],
    [495, 0.545], [496, 0.465], [497, 0.388], [498, 0.31], [499, 0.233],
    [500, 0.15], [501, 0.073], [502, 0],
  ], f);
  return { right, alpha, inkAlpha: alpha * (2 - alpha), visible: right > 0 && alpha > 0 };
}

// 单行过长时优先在空格处断行，显式换行则按输入保留。
export function noteLines(text: string) {
  const [first = '', ...rest] = text.split('\n');
  if (rest.length) return [first, rest.join(' ')];
  const glyphs = Array.from(first);
  if (glyphs.length <= 16) return [first];
  const middle = Math.ceil(glyphs.length / 2);
  const space = glyphs.lastIndexOf(' ', middle + 2);
  const index = space >= middle - 3 ? space : middle;
  return [glyphs.slice(0, index).join(''), glyphs.slice(index).join('').trimStart()];
}

// 外轮廓按输出帧定位，字面在运动方向上取曝光区间。关快门时只画当前字面。
export function noteSample(f: number, frame: number, blur: boolean) {
  const n = Math.round(frame * 1e8) / 1e8;
  const center = pose(n);
  const shift = blur ? pose(f).right - center.right : 0;
  const exposure = blur && Math.abs(shift) > 1e-7
    ? (pose(n + 0.25).right - pose(n - 0.25).right) / 2
    : 0;
  return { ...center, shift, exposure };
}
