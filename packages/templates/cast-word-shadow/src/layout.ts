import { lerpKeys } from '../../_lib/src/ref-track';

// 引擎单独保留 f0 与 f127。f1 起字，f126 仍有一行小字。
export const SEG = { inStart: 1, inEnd: 46, outStart: 108, outEnd: 126 };

export function exitScale(f: number) {
  return lerpKeys([
    [108, 1], [110, .993], [112, .981], [114, .956], [115, .938], [116, .92],
    [117, .899], [118, .869], [119, .833], [120, .789], [121, .732], [122, .658],
    [123, .562], [124, .427], [125, .245], [126, .103], [127, 0],
  ], f);
}

// 字面向略高于画心的一点收束。片尾仍保留近 6 像素黑边，不能把描边和字面等比压小。
export function castFrame(f: number) {
  const scale = exitScale(f);
  return {
    scale, x: 320 - 2 * scale,
    baseline: lerpKeys([[108, 196], [111, 196], [114, 195], [117, 194], [120, 191],
      [121, 190], [122, 188], [123, 186], [124, 183], [125, 178], [126, 175]], f),
    depth: lerpKeys([[108, 1], [114, .965], [117, .89], [120, .78], [123, .55],
      [124, .39], [125, .23], [126, .1]], f),
  };
}

export function pose(f: number, i: number, count: number) {
  const age = f - 24 * i / Math.max(1, count - 1);
  // 顶沿和底沿并非绕中心对称运动。先冲高，再在 f22 落到同一基线。
  const y = lerpKeys([[1, -60], [2, -49], [3, -38], [4, -27], [5, -17], [6, -9],
    [7, -3], [8, 3], [9, 6], [10, 9], [11, 12], [13, 11], [15, 9], [19, 4], [22, 0]], age);
  const bottom = lerpKeys([[1, 18], [2, 15], [3, 11], [4, 8], [5, 6], [6, 3], [7, 1],
    [8, -1], [10, -3], [13, -3], [17, -2], [21, 0]], age);
  const size = age < .5 ? 0 : (64 + y + bottom) / 64;
  // 左端先向左移，右端则在自己的起跳点附近展开，两端分别插值。
  const left = lerpKeys([[1, 55], [3, 54], [5, 51], [7, 47], [9, 42], [11, 36],
    [13, 30], [16, 22], [19, 15], [22, 8], [25, 3], [28, -1], [31, -2], [36, -2], [43, 0]], f);
  const right = lerpKeys([[1, -42], [4, -32], [7, -24], [10, -15], [13, -7], [16, -3],
    [19, 1], [22, 2], [25, 3], [31, 3], [35, 4], [41, 1], [46, 0]], f);
  return { y, size, bottom, left, right };
}

// 窄字和宽字使用各自的字面宽度，空格只占位，不占用起跳拍点。
export function letterSlots(chars: readonly string[]) {
  const widths = chars.map(c => /\s/u.test(c) ? 23 : /[MW]/u.test(c) ? 67 :
    /[I1!]/u.test(c) ? 21 : c === 'N' ? 54 : /[CJ]/u.test(c) ? 40 : c.codePointAt(0)! > 255 ? 63 : 47);
  const unit = 435 / (widths.reduce((a, b) => a + b, 0) + 2.25 * Math.max(0, chars.length - 1) || 1);
  let start = -215;
  return widths.map(value => {
    const width = value * unit;
    const center = start + width / 2;
    start += width + 2.25 * unit;
    return { center, width };
  });
}

// 斜视时前后两面共同占用字孔的高度，深度大于 15 后逐步压缩投影。
export function sideDepth(depth: number, slant: number) {
  const angle = slant * Math.PI / 180;
  const height = depth <= 15 ? depth * 1.52 : 22.8 + (depth - 15) * .23;
  return height * Math.cos(angle) / (.79 * Math.cos(angle) + Math.sin(angle));
}
