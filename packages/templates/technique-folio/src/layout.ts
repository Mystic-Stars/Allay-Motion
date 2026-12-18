import { lerpKeys } from '../../_lib/src/ref-track';

export const SEG = { inStart: 1, inEnd: 102, outStart: 367, outEnd: 423 };
export const clamp = (x: number) => Math.max(0, Math.min(1, x));
// 半格扩笔。保留字内孔洞及相邻笔画之间最后一列空隙，不能把下一行的开头接到行尾。
export function titleInk(data: Uint8Array, width: number) {
  return data.map((ink, i) => {
    const x = i % width;
    const extend = x > 0 && data[i - 1] && (x === width - 1 || !data[i + 1]);
    return ink || extend ? 255 : 0;
  });
}
// 相邻反光间隔约 92。上沿向右、下沿向左，每 105 帧回到同一位置。
export function trayPhase(f: number) {
  const cycle = (f - 90) / 105;
  return 92 * (cycle - Math.floor(cycle));
}

export function folio(f: number, selected: number) {
  // y195 附近的最左点。左侧展品挡住交点时，用上下扫描线的曲率反推。
  const edge = lerpKeys([
    [5, 685], [6, 618], [7, 552], [8, 488], [9, 428], [10, 374], [11, 324], [12, 281], [13, 243], [14, 210],
    [15, 180], [16, 155], [17, 132], [18, 110], [19, 92], [20, 76], [21, 61], [22, 48], [23, 37], [24, 27],
    [25, 18], [26, 9], [27, 2], [28, -5], [30, -15], [32, -22], [33, -27], [34, -31],
    [367, -29], [369, -25], [373, -18], [376, -11], [378, -6], [380, 0], [382, 6], [386, 22], [390, 42],
    [392, 53], [394, 66], [396, 80], [398, 96], [400, 113], [402, 133], [404, 154], [406, 178], [408, 204],
    [410, 235], [412, 269], [414, 309], [415, 330], [416, 354], [417, 381], [418, 410], [419, 440], [420, 475],
    [421, 511], [422, 552], [423, 595], [424, 650],
  ], f);
  const bend = lerpKeys([[-30, 26], [0, 27], [42, 28], [110, 32], [180, 35], [243, 39], [309, 45],
    [374, 49], [428, 57], [475, 66], [511, 73], [552, 84], [595, 100], [618, 112]], edge);
  const shift = lerpKeys([[6, 108], [10, 62], [13, 38], [18, 15], [23, 4], [28, 0], [378, 0],
    [396, 8], [410, 32], [420, 77], [423, 99]], f);
  const active = f < 65 ? 0 : f < 84 ? 1 : selected - 1;
  const zoom = lerpKeys([[6, 0], [18, 0.65], [23, 0.76], [29, 0.83], [36, 0.89], [48, 0.95], [68, 1]], f);
  const itemZoom = lerpKeys([[14, 0], [18, 0.46], [23, 0.58], [29, 0.72], [36, 0.84], [48, 0.93], [68, 1]], f);
  return { edge, bend, shift, active, open: edge < 640, zoom, itemZoom };
}
// 首段和标题同时开始，后续段落错开。行内按字素推进，不缩放整个段落。
export function reveal(f: number, i: number) {
  return lerpKeys([
    [[9, 0], [18, 0.65], [26, 1]],
    [[12, 0], [18, 0.53], [26, 1]],
    [[43, 0], [48, 0.27], [62, 1]],
    [[66, 0], [76, 0.79], [83, 1]],
    [[89, 0], [102, 0.94], [105, 1]],
  ][i + 1]! as [number, number][], f);
}
export function paragraph(f: number, i: number, selected: number, focus: boolean) {
  const page = folio(f, selected);
  return page.open && (!focus || page.active === i) ? reveal(f, i) : 0;
}
