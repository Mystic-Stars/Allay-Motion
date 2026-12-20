import { lerpKeys } from '../../_lib/src/ref-track';

export const SEG = { inStart: 1, inEnd: 108, outStart: 380, outEnd: 425 };
export const clamp = (x: number) => Math.max(0, Math.min(1, x));
export const DUST = { count: 13, travel: 77, color: '#F9E882', size: 2.7 };
export function unveiling(f: number, lift: number) {
  const width = lerpKeys([[2, 0], [3, 1.4], [5, 4], [7, 10], [10, 22], [12, 36], [15, 70], [19, 140], [21, 176], [24, 222], [27, 258], [30, 288], [33, 312], [36, 332], [40, 354], [45, 376], [50, 393], [59, 416],
    [72, 435], [90, 446], [202, 446], [216, 462], [222, 478], [228, 506], [232, 540], [234, 567], [237, 614], [240, 640], [249, 640]], f);
  const drop = lerpKeys([[379, 0], [380, 1], [382, 5], [384, 12], [386, 22], [388, 37], [389, 46],
    [390, 58], [391, 72], [392, 87], [393, 104], [394, 124], [395, 145], [396, 168], [397, 194],
    [398, 225], [399, 238], [400, 257], [401, 276], [402, 292], [403, 306], [404, 318],
    [405, 329], [406, 339], [407, 346], [408, 354], [409, 359], [410, 365]], f);
  const progress = clamp((f - 219) / 27);
  const exposed = clamp(progress + (lift - 60) * 0.007 * Math.sin(progress * Math.PI));
  const height = lerpKeys([[12, 252], [24, 261], [36, 266], [50, 268], [202, 268], [216, 275], [222, 283], [228, 296],
    [232, 312], [234, 325], [237, 347], [240, 360], [249, 360]], f);
  const yaw = lerpKeys([[219, 0], [229, .21], [232, .83], [237, 1.5], [244, 2.03], [254, 2.78], [272, Math.PI]], f);
  return { width, drop, exposed, edge: 125 - exposed * 250, height, yaw,
    scale: lerpKeys([[219, .1], [229, .45], [237, .59], [245, .68], [253, .76], [272, .89], [288, .96]], f) };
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

// 两把钥匙的柄朝外。移出时跟随面板扩张，文字晚于钥匙出现。
export function keyAt(f: number, right: boolean, width: number) {
  const zoom = clamp((width - 446) / 211);
  const spread = 1 + 1.56 * zoom + .71 * clamp((f - 237) / 12);
  const angle = lerpKeys([[22, .33], [40, .16], [72, .24], [108, .26], [180, .245], [222, .24], [237, .44]], f);
  const drift = lerpKeys([[24, 21], [40, 10], [72, 0]], f);
  const x = (right ? 127 : -130) * spread + (right ? -drift : drift);
  return { x, angle: right ? angle : -angle, note: clamp((f - 36 - (right ? 2 : 0)) / 17) };
}
