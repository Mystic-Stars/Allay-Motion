import { lerpKeys } from '../../_lib/src/ref-track';

export const SEG = { inStart: 1, inEnd: 40, outStart: 182, outEnd: 208 };
export const REPLY = 155;
export function answerAt(f: number, reply: string) {
  if (f < REPLY - 1e-6) return 'pending';
  return reply === 'accept' || reply === 'decline' ? reply : 'pending';
}
export function slipAt(f: number) {
  return {
    x: lerpKeys([[0, -4], [8, -3], [183, -3], [200, -2]], f),
    bottom: lerpKeys([
      [0, 8], [2, 29], [4, 44], [6, 54], [8, 61], [10, 67], [12, 72], [14, 76], [16, 79], [18, 81],
      [20, 83], [25, 86], [30, 87], [182, 87], [188, 86], [190, 83], [192, 73], [194, 53], [196, 32],
      [198, 18], [200, 9], [202, 4], [203, 1], [204, -3],
    ], f),
    reveal: lerpKeys([[16, 0], [22, 0.3], [31, 0.75], [36, 1]], f),
  };
}

// 对比黄色文字的左右边缘，词间空格会让亮像素的右沿短暂停住。
export function messageAt(frame: number) {
  return lerpKeys([
    [17, 0], [18, .045], [19, .077], [20, .13], [21, .18], [22, .24],
    [23, .285], [24, .29], [25, .405], [26, .46], [27, .505], [28, .555],
    [29, .61], [30, .62], [31, .704], [32, .75], [33, .75],
    [34, .84], [35, .92], [36, .97], [37, 1],
  ], frame);
}

// 保留原来的外框锚点，逐帧补偿出场加速段的半像素偏移。
export function faceAt(f: number) {
  const p = slipAt(f);
  const bottom = p.bottom + lerpKeys([[0, 0], [182, 0], [187, 1], [188, 0], [191, 0],
    [193, 0], [195, -1], [197, -1], [198, 0], [202, 0], [203, .65], [204, 0]], f);
  return { bottom, x: p.x, reveal: messageAt(f) };
}
