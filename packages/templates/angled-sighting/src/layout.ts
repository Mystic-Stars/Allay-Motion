import { lerpKeys } from '../../_lib/src/ref-track';

// 首尾快门窗各占一帧，工程的第 247 帧也是末端点。
export const SEG = { inStart: 1, inEnd: 55, outStart: 224, outEnd: 246 };
export const CUES = [16, 24, 32, 55, 243] as const;
export const MAIN_WIDTH = 282.15;
export const MAIN_HEIGHT = 30.25;
export const CAPTION_HEIGHT = 9.25;

// 以第 160 帧为基准。标题下缘锁在 y≈81，上沿和题眉的缩放幅度不同。
const widthKeys = [
  [2, 0.787], [5, 0.798], [10, 0.825], [15, 0.842], [20, 0.854], [25, 0.865],
  [32, 0.883], [40, 0.901], [50, 0.92], [60, 0.938], [70, 0.953], [80, 0.965],
  [90, 0.975], [105, 0.985], [120, 0.992], [140, 0.997], [160, 1], [190, 1],
  [200, 0.994], [210, 0.985], [215, 0.977], [220, 0.967], [225, 0.955],
  [230, 0.94], [235, 0.919], [240, 0.896], [243, 0.88],
] as const;

const captionKeys = [
  [13, 0.784], [20, 0.811], [25, 0.833], [32, 0.852], [40, 0.875], [50, 0.898],
  [60, 0.921], [75, 0.945], [90, 0.966], [105, 0.978], [120, 0.987],
  [140, 0.995], [160, 1], [190, 1], [200, 0.993], [210, 0.975], [215, 0.961],
  [220, 0.944], [225, 0.922], [230, 0.895], [235, 0.862], [238, 0.84],
] as const;

const heightKeys = [
  [2, 0.875], [10, 0.898], [15, 0.913], [25, 0.923], [40, 0.944], [60, 0.968],
  [80, 0.984], [105, 0.993], [140, 1], [185, 1], [210, 0.994], [240, 0.987],
] as const;

const radiusKeys = [
  [11, 0], [12, 3], [15, 10], [17, 25], [20, 35], [25, 50], [32, 61], [40, 77],
  [50, 89], [60, 95], [75, 109], [90, 120], [105, 124], [140, 127], [160, 128],
] as const;

export function sample(f: number) {
  return {
    title: f >= 2.5 && f < 242.5,
    caption: f >= 12.5 && f < 237.5,
    rule: f >= 11.5 && f < 240.5,
    width: lerpKeys(widthKeys, f),
    captionWidth: lerpKeys(captionKeys, f),
    height: lerpKeys(heightKeys, f),
    radius: lerpKeys(radiusKeys, f),
  };
}

// 正负倾角绕同一分隔线中心转动，长句按上方可用空间统一下移。
export function anchorY(tilt: number, width: number, captionWidth: number) {
  const angle = Math.abs(tilt) * Math.PI / 180;
  const reach = Math.max(width * 0.57, captionWidth * 0.53);
  return Math.max(44, 23 + reach * Math.sin(angle));
}
