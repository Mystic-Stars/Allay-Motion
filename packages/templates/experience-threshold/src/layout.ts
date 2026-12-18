import { lerpKeys, type Keys } from '../../_lib/src/ref-track';

export const SEG = { inStart: 1, inEnd: 49, outStart: 200, outEnd: 238 };
// 原片 30，按 640 × 360 的中心行测量。条身展开与徽章长大的速度不同。
const EDGE: Keys = [[3, 159], [4, 161], [6, 189], [8, 226], [10, 260], [12, 288], [14, 312], [16, 332], [18, 349], [20, 364], [22, 377], [25, 394], [35, 434], [45, 458], [55, 472], [65, 479], [75, 481]];
const BADGE: Keys = [[5, 0], [8, 8], [10, 14], [12, 18], [14, 22], [16, 24], [20, 26], [25, 28], [35, 30]];
const TIP: Keys = [[49, 189], [55, 209], [65, 243], [75, 271], [85, 299], [95, 327], [105, 357], [115, 383], [125, 407], [135, 431], [145, 449], [155, 463], [165, 471], [175, 475]];
const SPAN: Keys = [[200, 352], [203, 350], [206, 347], [209, 342], [212, 336], [215, 327], [218, 316], [221, 302], [224, 285], [227, 264], [230, 234], [233, 200], [236, 150], [237, 116], [238, 70], [239, 0]];

export function barAt(f: number) {
  return {
    scale: lerpKeys(SPAN, f) / 352,
    edge: lerpKeys(EDGE, f) - 159,
    radius: lerpKeys(BADGE, f),
    progress: (lerpKeys(TIP, f) - 189) / 286,
    tilt: lerpKeys([[7, -0.66], [13, -0.26], [20, -0.1], [32, 0.025], [45, 0]], f),
  };
}

export interface Experience { level: number; carry: number; gain: number; unit: number }
export function xpAt(f: number, { level, carry, gain, unit }: Experience) {
  const total = carry + Math.floor(gain * barAt(f).progress + 1e-7);
  return { level: level + Math.floor(total / unit), remainder: total % unit };
}

// 从填充曲线反求升级时刻，供不同输出帧率的声音和读数共同使用。
export function crossings({ carry, gain, unit }: Experience) {
  const frames: number[] = [];
  const inverse: Keys = TIP.map(([f, x]) => [x, f]);
  for (let i = unit - carry % unit; i <= gain; i += unit) {
    frames.push(lerpKeys(inverse, 189 + i * 286 / gain));
  }
  return frames;
}
