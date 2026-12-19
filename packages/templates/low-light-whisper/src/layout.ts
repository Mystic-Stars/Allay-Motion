// C195，参考片 179，60 fps。0 和 419 是 overlayWindows 留出的首末帧。
export const SEG = { inStart: 1, inEnd: 38, outStart: 401, outEnd: 418 };
export const CUES = [15] as const;

function ramp(f: number, a: number, b: number) {
  const t = Math.min(1, Math.max(0, (f - a) / (b - a)));
  return t * t * (3 - 2 * t);
}
const pulse = (f: number, center: number, width: number) => 1 - ramp(Math.abs(f - center), 0, width);

/** 短句保持设计字号，长句缩小到安全宽度。空行不占字框。 */
export function lineWidth(measured: number, targetHeight = 80, inkHeight = 80) {
  return Math.min(540, targetHeight * measured / Math.max(1, inkHeight));
}

export function sample(frame: number, width = 0) {
  // 分段变速后 timeAtRef 的反算可能把第 2 帧变为 2.0000000000000004。
  // 仅消掉整数附近的浮点尾差，快门子帧仍连续采样。
  const whole = Math.round(frame);
  const f = Math.abs(frame - whole) < 1e-9 ? whole : frame;
  const rise = ramp(f, 2, 15);
  const tear = pulse(f, 9, 6) - pulse(f, 22, 6) + pulse(f, 407, 5);
  const fade = 1 - ramp(f, 402, 413);
  // 最窄画幅可用 640，放大峰值在两侧各留 30 给斜出的笔锋。
  const overshoot = Math.min(.17, 580 / Math.max(1, width) - 1);
  // 读帧中只有底带边缘在变。坐标随参考帧连续平移，拖动或拉伸停留段不会积累误差。
  return { rise, tear, scale: 1 + overshoot * pulse(f, 20, 15), fade, drift: f / 48 };
}
