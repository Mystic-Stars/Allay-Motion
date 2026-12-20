import { lerpKeys } from '../../_lib/src/ref-track';

export const SEG = { inStart: 1, inEnd: 102, outStart: 183, outEnd: 255 };
export const clamp = (x: number) => Math.max(0, Math.min(1, x));
// 引擎平面物品的纹理从下向上存放。用每个可见格的四角计算旋转后的投影范围。
export function contour(image: unknown, angle: number, flipY: boolean, tilt: number) {
  const c = Math.cos(angle), s = Math.sin(angle);
  let left = Infinity, right = -Infinity, bottom = Infinity, top = -Infinity;
  if (image && typeof image === 'object' && 'data' in image && image.data instanceof Uint8Array
      && 'width' in image && typeof image.width === 'number' && 'height' in image && typeof image.height === 'number') {
    const { data, width, height } = image;
    const dx = (Math.abs(c) / width + Math.abs(s) / height) / 2;
    const dy = (Math.abs(s) / width + Math.abs(c) / height) / 2;
    for (let i = 0; i < width * height; i++) {
      if (!data[i * 4 + 3]) continue;
      const u = (i % width + 0.5) / width - 0.5;
      const v = ((Math.floor(i / width) + 0.5) / height - 0.5) * (flipY ? -1 : 1);
      const x = c * u - s * v, y = s * u + c * v;
      left = Math.min(left, x - dx); right = Math.max(right, x + dx);
      bottom = Math.min(bottom, y - dy); top = Math.max(top, y + dy);
    }
  }
  // 无可读贴图的方块和问号按整个格子的对角线预留空间。
  if (top < bottom) { left = bottom = -Math.SQRT1_2; right = top = Math.SQRT1_2; }
  const drift = 78 * Math.sin(tilt * Math.PI / 900);
  const size = Math.min(144, (58 - 2 * drift) / (right - left), 130 / (top - bottom));
  return { size, x: -(left + right) * size / 2, y: 9 - (top + bottom) * size / 2,
    halfWidth: (right - left) * size / 2, halfHeight: (top - bottom) * size / 2 };
}
// 原版三叉戟是按对角线挤出的物品。先在柄轴坐标测墨迹，再把轴对到印章上方。
export function shaftProjection(image: unknown, flipY: boolean, tilt: number) {
  const angle = Math.PI / 4;
  const b = contour(image, angle, flipY, 0);
  const scale = Math.min(77 / b.halfHeight, 29 / b.halfWidth);
  return { angle, lean: tilt * Math.PI / 360, size: b.size * scale, x: b.x * scale,
    y: (b.y - 9) * scale, halfWidth: b.halfWidth * scale, halfHeight: b.halfHeight * scale };
}
export function plaque(f: number, tilt: number) {
  // 青边在 f112–148 略微越过停留尺寸，退场前已在回缩。扣掉转角带来的横向投影。
  const width = lerpKeys([[6, 0], [7, 20], [10, 34], [14, 51], [21, 68], [28, 83], [35, 93], [49, 109],
    [65, 120], [82, 127], [100, 131], [112, 135], [145, 135], [165, 132], [183, 127], [200, 118], [211, 107],
    [219, 98], [229, 82], [235, 69], [241, 51], [244, 38], [247, 25], [250, 0]], f);
  const height = lerpKeys([[6, 0], [7, 5], [10, 13], [14, 27], [21, 54], [28, 78], [35, 99], [49, 134],
    [65, 161], [82, 181], [100, 194], [112, 198], [125, 200], [140, 200], [165, 195], [183, 186], [200, 171],
    [211, 156], [219, 142], [229, 119], [235, 99], [241, 73], [244, 55], [247, 36], [250, 0]], f);
  // 牌左边向下偏右，世界坐标的 Z 旋转为正。f125、165 的上缘向右下倾斜。
  const angle = tilt * Math.PI / 180 * lerpKeys([[7,.11],[28,.148],[49,.16],[82,.14],[125,.105],[165,.098],[211,.066],[248,.04]],f);
  const cx = lerpKeys([[7, 319], [11, 318.5], [21, 317], [35, 316], [49, 315], [90, 315], [100, 314], [190, 314], [211, 315], [235, 317], [248, 319]], f);
  const cy = lerpKeys([[7, 181], [23, 181.5], [49, 182], [110, 182], [165, 183], [200, 182.5], [241, 181.5], [249, 180]], f);
  const show = lerpKeys([[15, 0], [16, .08], [18, .36], [21, .73], [25, 1], [230, 1], [245, .76], [248, .12], [249, 0]], f);
  return { width, height, cx, cy, show, angle, textX: 37, textAngle: 0, sweep: clamp((f - 8) / 13) };
}

export function inscriptionAt(side: number, index: number, count: number) {
  // f187 下半列可区分两对交替的折笔、三点和末尾横笔。右列比左列稍短。
  const gap = Math.min(18, (side ? 137 : 144) / Math.max(1, count));
  const y = gap * (index - (count - 1) / 2);
  const t = clamp(.5 + (side ? -y : y) / (gap * Math.max(1, count - 1)));
  const red = Math.round(57 + 198 * t);
  const blue = Math.round(227 + 28 * Math.min(1, t * 2.5));
  const color = `#${red.toString(16)}ff${blue.toString(16)}`;
  const start = (side ? 23 : 18) + Math.abs(index - Math.floor(count / 2)) * 1.6;
  return { y, gap, color, start };
}
export function space(f: number, tilt: number) {
  const p = plaque(f, tilt);
  return Math.hypot(p.width / 2, p.height / 2);
}
