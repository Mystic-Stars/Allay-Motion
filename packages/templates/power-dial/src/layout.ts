import { lerpKeys } from '../../_lib/src/ref-track';

export const SEG = { inStart: 1, inEnd: 80, outStart: 255, outEnd: 345 };
export const CONFIRM = 176;
export const STEPS = [122, 129, 136, 143, 150, 157, 164];

export function route(count: number, from: number, to: number) {
  const start = Math.min(count, Math.max(1, from)) - 1;
  const end = Math.min(count, Math.max(1, to)) - 1;
  return { count, start, steps: (end - start + count) % count };
}

export function selectionAt(frame: number, path: ReturnType<typeof route>) {
  const steps = STEPS.filter((f) => f <= frame + 1e-6).length;
  return { index: (path.start + Math.round(steps * path.steps / 7)) % path.count, confirmed: frame >= CONFIRM - 1e-6 };
}

export function dialAt(f: number, path: ReturnType<typeof route>) {
  const width = lerpKeys([
    [14, 0], [15, 4], [17, 11], [19, 27], [21, 55], [23, 81], [25, 109], [29, 155], [33, 195], [37, 229], [41, 257], [45, 281],
    [49, 299], [55, 317], [60, 327], [65, 335], [75, 339], [90, 338], [255, 337], [265, 334], [270, 325], [275, 309], [280, 285],
    [285, 249], [290, 186], [291, 163], [292, 141], [293, 118], [294, 86], [295, 55], [296, 27], [297, 11], [298, 3], [299, 0],
  ], f);
  // 指针尖端越过正上方时角度继续增加，不能在 360° 处倒转。
  const degrees = lerpKeys([
    [90, 128], [100, 127], [110, 133], [114, 137], [118, 148], [120, 156], [122, 177], [124, 185], [126, 203], [128, 217],
    [130, 222], [132, 237], [134, 256], [136, 265], [138, 273], [140, 290], [142, 305], [144, 310], [146, 325], [148, 342],
    [150, 350], [152, 360], [154, 378], [156, 393], [158, 398], [160, 401], [162, 418], [164, 429], [166, 435], [170, 440], [175, 443],
  ], f);
  return {
    scale: width / 338,
    x: lerpKeys([[15, 3], [23, 8], [40, 4], [65, 1], [255, 1], [290, -1]], f),
    y: lerpKeys([[15, 0], [25, 1], [55, 0], [75, -.5]], f),
    pointer: lerpKeys([[79, 0], [80, 0.06], [82, 0.28], [85, 0.61], [90, 0.84], [94, 0.92], [104, 1]], f),
    angle: (path.start + (degrees - 135) * path.steps / 315) * 2 * Math.PI / path.count,
    strength: lerpKeys([[79, 0], [85, 0.31], [91, 0.87], [98, 1]], f),
    // 退到终点即熄灭，避免线性插值在第 198 帧留下非零的舍入尾数。
    flash: f >= 198 ? 0 : lerpKeys([[178, 0], [181, 1], [186, 0.78], [198, 0]], f),
  };
}

// 图标中心相对盘心的位置。左侧三枚在展开初期晚于右侧露出。
const badges = [[-1,-131],[92,-94],[130,1],[92,98],[1,130],[-91,93],[-130,4],[-92,-96]] as const;
export function badgeAt(f: number, i: number, count: number, labels: boolean) {
  const angle = i * 2 * Math.PI / count;
  const radius = (labels ? 119 : 127) / Math.cos(angle - Math.round(angle * 4 / Math.PI) * Math.PI / 4);
  const measured = count === 8 && !labels ? badges[i] : undefined;
  const reveal = measured && i >= 4 ? lerpKeys([[20, 0], [23, .27], [24, .49], [30, .87], [40, 1]], f) : 1;
  return {
    x: measured ? measured[0] : radius * Math.sin(angle),
    y: measured ? measured[1] : -radius * Math.cos(angle),
    reveal,
  };
}
