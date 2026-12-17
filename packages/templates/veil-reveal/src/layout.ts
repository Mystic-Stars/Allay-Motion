import { lerpKeys } from '../../_lib/src/ref-track';

export const SEG = { inStart: 1, inEnd: 108, outStart: 380, outEnd: 425 };
export const clamp = (x: number) => Math.max(0, Math.min(1, x));
export const DUST = { count: 13, travel: 77, color: '#F9E882', size: 2.7 };
export function unveiling(f: number, lift: number) {
  const width = lerpKeys([[3, 0], [12, 36], [15, 72], [19, 140], [21, 176], [24, 220], [36, 332], [48, 388],
    [72, 435], [108, 446], [202, 446], [216, 462], [222, 478], [228, 506], [232, 540], [234, 567], [237, 614], [240, 654], [249, 657]], f);
  const drop = lerpKeys([[380, 0], [389, 46], [398, 225], [407, 346], [410, 369]], f);
  const progress = clamp((f - 219) / 27);
  const exposed = clamp(progress + (lift - 60) * 0.007 * Math.sin(progress * Math.PI));
  const height = lerpKeys([[12, 252], [24, 261], [72, 268], [202, 268], [216, 275], [222, 283], [228, 296],
    [232, 312], [234, 325], [237, 347], [240, 369], [249, 376]], f);
  const yaw = lerpKeys([[219, 0], [229, .21], [232, .83], [237, 1.5], [244, 2.03], [254, 2.78], [272, Math.PI]], f);
  return { width, drop, exposed, edge: 125 - exposed * 250, height, yaw,
    scale: lerpKeys([[219, .1], [229, .45], [237, .8], [253, 1.05], [272, 1]], f) };
}
export function covered(y: number, f: number, lift: number) { return y < unveiling(f, lift).edge; }

export function neonAt(f: number, key: string, index: number, count: number) {
  const progress = index / Math.max(1, count - 1);
  const label = key === 'label', unknown = key === 'unknown';
  const start = label ? 12 + progress * 24 : unknown ? 61 : key === 'name' ? 230 + progress * 17 : 241 + progress * 12;
  const age = f - start;
  const fade = label ? clamp((234 - f) / 12) : unknown ? clamp((225 - f) / 8) : 1;
  const power = fade * clamp(age / (label ? 8 : 24)) * (label ? .91 : unknown ? .68 : .74);
  const motion = clamp(age / 23);
  const lift = label ? 3 * Math.sin(f * .08 + progress * 5) : 3 * (1 - motion);
  return { power, lift, angle: (1 - motion) * (progress - .5) * .15 };
}
