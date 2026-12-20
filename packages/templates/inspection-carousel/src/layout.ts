import { lerpKeys } from '../../_lib/src/ref-track';

export const SEG = { inStart: 1, inEnd: 44, outStart: 357, outEnd: 416 };
export const clamp = (v: number) => Math.max(0, Math.min(1, v));
// 卡框不随镜头推进。以 f306 为基准，f51 树冠和台阶各向画心偏约 5–7 单位。
export function sceneryScale(f: number) {
  return 1 + (f - 306) * 0.00019;
}

export function labelAt(x: number, focus: number, frame: number) {
  // 过格时旧名先暗下，新名稍后才到足亮。以各自卡片的位置换算，支持反复采样。
  const opacity = x > 0
    ? lerpKeys([[0, 1], [14, 0.75], [29, 0.43], [37.4, 0.29], [48, 0.12], [55, 0]], x)
    : lerpKeys([[0, 0], [0.1, 0.16], [0.246, 0.51], [0.45, 0.84], [0.65, 1]], focus);
  return opacity * clamp((frame - 17) / 4);
}

// 首卡字母随卡框下降，末尾数字从更低处追上。落差以屏幕像素测量，挂回卡片时再除以卡片缩放。
export function glyphAt(frame: number, fraction: number) {
  const age = frame - fraction * 9;
  const late = lerpKeys([[18, 66], [22, 53], [25, 41], [29, 29], [32, 18], [34, 13],
    [37, 9], [40, 5], [44, 2], [48, 1], [51, 0]], frame);
  const delay = lerpKeys([[0.2, 0], [0.4, 0.22], [0.6, 0.43], [1, 1]], fraction);
  return { drop: late * delay, opacity: clamp((age - 14) / 9) };
}

export function slideAt(f: number, stop: number, count: number) {
  const end = Math.min(stop, count) - 1;
  // 逐帧测三张卡外框中点。两次侧移都没有越过终点，点击声早于等大交叉。
  return lerpKeys([
    [100, 0], [105, 0.006], [110, 0.021], [115, 0.053], [119, 0.092], [122, 0.143],
    [124, 0.19], [126, 0.246], [128, 0.332], [130, 0.449], [132, 0.58], [134, 0.69],
    [136, 0.764], [138, 0.821], [140, 0.865], [142, 0.895], [145, 0.933], [150, 0.971],
    [155, 0.993], [160, 1], [171, 1], [175, 1.005], [180, 1.014], [185, 1.038],
    [190, 1.075], [193, 1.107], [196, 1.15], [198, 1.196], [200, 1.242], [202, 1.313],
    [204, 1.402], [206, 1.514], [208, 1.615], [210, 1.697], [212, 1.766], [214, 1.816],
    [216, 1.854], [218, 1.885], [221, 1.921], [225, 1.953], [230, 1.979], [235, 1.994], [240, 2],
  ], f) * end / 2;
}
export function cardAt(f: number, i: number, stop: number, count: number) {
  const slide = slideAt(f, stop, count);
  const d = slide - i;
  const focus = clamp(1 - Math.abs(d));
  const enter = lerpKeys([[13, 0.12], [24, 0.82], [26, 0.884], [28, 0.918], [30, 0.947], [32, 0.967], [34, 0.982], [38, 1]], f);
  const main = lerpKeys([[364, 1.46], [368, 1.41], [370, 1.35], [372, 1.25], [374, 1.02], [376, 0.91], [378, 0.89], [380, 0.96], [382, 1.08], [385, 1.14]], f);
  const scale = (1 + (main - 1) * focus) * enter * clamp(3 - Math.abs(d));
  const x = lerpKeys([[-3, -394], [-2, -270.5], [-1, -146.5], [0, 0], [1, 152], [2, 269], [3, 386]], d);
  const selected = i === Math.min(count - 1, Math.max(0, Math.round(slide)));
  return { x, focus, scale, selected };
}
export function opening(f: number) {
  if (f > 356 && f < 357) return 626;
  if (f >= 405 && f < 406) return 362 + (f - 405) * 6;
  return lerpKeys([[12, 0], [13, 175], [14, 187], [15, 202], [16, 217], [17, 237], [18, 257], [19, 281],
    [20, 305], [21, 332], [22, 361], [23, 390], [24, 420], [25, 448], [26, 474], [27, 499], [28, 523],
    [29, 544], [30, 562], [31, 579], [32, 593], [33, 607], [34, 618], [35, 626], [356, 626], [357, 0], [374, 0], [380, 35], [384, 102], [386, 156], [388, 203], [390, 239], [392, 265], [394, 289], [396, 307], [398, 322], [400, 334], [402, 346], [404, 357], [405, 362], [406, 0]], f);
}

// 按中心竖线和底边的交点联立求圆心，入场轨迹记的是从 y527 到弧顶的距离。
// 退场主动作结束后边角还剩两帧，沿最后的圆继续向外收，不重新揭开场景。
export function irisAt(f: number) {
  if (f <= 12) return 0;
  if (f < 13) return 115 + (f - 12) * 13;
  if (f < 357) return Math.max(0, opening(f) - 47);
  if (f < 405) return opening(f);
  return lerpKeys([[405, 362], [406, 364.3], [407, 366.2], [407.5, 368]], f);
}

export function frameStyle(focus: number) {
  return {
    edge: 0.53 + 0.47 * focus,
    face: 0.79 + 0.14 * focus,
    width: 1.006 + 0.002 * focus,
  };
}
