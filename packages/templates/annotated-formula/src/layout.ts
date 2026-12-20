import { lerpKeys } from '../../_lib/src/ref-track';
import { annotatedSheetAt, formulaPosition } from '../../_lib/src/nine-grid';

export const SEG = { inStart: 1, inEnd: 28, outStart: 299, outEnd: 323 };

// 说明框比槽位下落得慢。以独立中心轨迹抵消父节点位移，避免末段被槽位带出画面。
export function noteLift(f: number) {
  if (f <= 299) return 0;
  const travel = lerpKeys([
    [299, 0], [300, 1], [301, 4], [302, 12], [303, 26], [304, 48], [305, 80],
    [306, 121], [307, 164], [308, 204], [309, 247], [310, 292],
  ], f);
  return annotatedSheetAt(f).y - travel;
}

// 位置用成品槽的局部坐标，y 向上。原料格放大后，说明框和引线须一起抵消父级缩放。
export function annotationPose(f: number, vertical: boolean, p: ReturnType<typeof noteAt>, lift: number) {
  const unit = 1 / p.zoom;
  // 槽还在左移，展开早段消去尚未走完的位移；引线出现前补偿已归零。
  const correction = lerpKeys([[158, 6.8], [159, 5.5], [160, 4.4], [162, 2], [165, 0]], f);
  const x = vertical ? 0 : (65 + p.offset - correction) * unit;
  const y = vertical ? -94 * unit : lift;
  const scale = vertical ? Math.max(0, 1 + p.offset / 240) * unit : unit;
  const startX = vertical ? 0 : 42 * unit;
  const startY = vertical ? -42 * unit : 0;
  // 横屏展开时左缘裁在距槽心 44 的位置。竖屏从框心向两侧展开，取上边缘。
  const dx = vertical ? 0 : Math.max(44 * unit, x) - startX;
  const dy = (vertical ? y + 37 * scale : y) - startY;
  return {
    x, y, scale, startX, startY, clipOffset: p.offset - correction, length: Math.hypot(dx, dy), angle: Math.atan2(dy, dx),
    opacity: p.note ? Math.min(1, Math.max(0, (f - 184) / 6)) : 0,
  };
}

export function noteAt(f: number, vertical: boolean, target: number, detail: string, frame = f) {
  const start = formulaPosition(target === 4 ? 9 : target - 1, vertical);
  const x = lerpKeys([
    [118, 134], [122, 129], [124, 121], [126, 104], [128, 81], [130, 49], [132, 21], [134, 0],
    [136, -16], [140, -40], [145, -59], [150, -71], [155, -81], [160, -87], [166, -91], [172, -93],
  ], f);
  const t = (134 - x) / 227;
  const right = lerpKeys([[157, 270], [158, 290], [159, 302], [160, 313], [162, 345], [165, 386], [167, 407], [170, 430], [176, 460], [182, 479], [190, 495], [200, 506], [210, 510]], f);
  const input = lerpKeys([[118, 1], [120, 0.96], [122, 0.82], [124, 0.52], [126, 0.33], [130, 0.14], [134, 0.04], [138, 0.009], [140, 0]], f);
  return {
    x: start.x + ((vertical ? 0 : -93) - start.x) * t,
    y: start.y + ((vertical ? -59 : 8) - start.y) * t,
    zoom: target === 4 ? 1 : 1 + t * (85 / 53.5 - 1),
    input,
    note: detail.trim().length > 0 && frame >= 158 - 1e-6,
    offset: right - 510,
  };
}

// 首尾低覆盖边在白格上测量。过渡帧两端的半帧位置限定快门横跨的区间。
export function paperTop(f: number) {
  return lerpKeys([
    [2.5, 385], [3, 368], [3.5, 352], [4, 334], [4.5, 310], [5, 281], [5.5, 253], [6, 225],
    [6.5, 201], [7, 179], [7.5, 160], [8, 145], [9, 117], [10, 95], [11, 76], [12, 61],
    [13, 49], [14, 37], [15, 28], [16, 20], [17, 13], [18, 7], [19, 2], [19.5, 0],
    [302.5, 0], [303, 9], [304, 31], [305, 63], [306, 104], [307, 148], [308, 187],
    [309, 220], [310, 248], [311, 271], [312, 291], [313, 308], [314, 321], [315, 334],
    [316, 344], [317, 354], [317.5, 358], [318, 362], [318.5, 366],
  ], f);
}

// 参考按显示亮度淡出，着色器混合使用线性光。
export function coverOpacity(input: number) {
  const gray = (v: number) => ((v / 255 + .055) / 1.055) ** 2.4;
  return (gray(197 - 149 * input) - gray(48)) / (gray(197) - gray(48));
}
