import { lerpKeys } from '../../_lib/src/ref-track';

// 参考片 128，60 fps，左上角为原点，按 640 × 360 量。
export const SEG = { inStart: 1, inEnd: 54, outStart: 242, outEnd: 264 };

export const pageVisible = (frame: number) => frame >= 1 - 1e-6 && frame < 264 - 1e-6;

const rise = [
  [0,350],[1,343],[2,337],[3,328],[4,317],[5,301],[6,279],[7,254],[8,228],[9,203],
  [10,182],[11,163],[12,147],[13,132],[14,120],[15,109],[16,99],[17,90],[18,82],
  [19,75],[20,68],[21,62],[22,56],[23,51],[24,46],[25,42],[26,38],[27,34],[28,31],
  [29,28],[30,25],[31,22],[32,20],[33,17],[34,15],[35,13],[36,12],[37,10],[38,9],
  [39,7],[40,6],[41,5],[42,4],[43,3],[44,3],[45,2],[46,1],[49,1],[50,0],[242,0],
  [243,1],[244,2],[245,4],[246,7],[247,10],[248,14],[249,19],[250,24],[251,31],
  [252,38],[253,48],[254,58],[255,71],[256,85],[257,101],[258,121],[259,146],
  [260,176],[261,219],[262,276],[263,337],[264,355],
] as const;

// 彩色针芯第一次覆盖静止中心。针帽、针芯和字盒作为整体从上方滑入。
export const contact = (index: number) => 57 + 4 * index;
export function pose(f: number) {
  return { y: lerpKeys(rise, f), count: Math.max(0, Math.min(5, 1 + Math.floor((f - contact(0)) / 4))) };
}
import type { Point } from '../../_lib/src/label-slots';

// 密集点左右分栏，首选同一标记上方，靠边时向页内展开。步长给最大字盒留半行空白。
export function pinLabels(pins: readonly Point[]) {
  const slots: Point[] = [];
  for (const pin of pins) {
    const dense = pins.some(other => other !== pin && Math.abs(other.x - pin.x) < 58 && Math.abs(other.y - pin.y) < 24);
    const anchor = Math.min(188, Math.max(-188, pin.x));
    const above = pin.y - 19;
    if (!dense && Math.abs(above) <= 135 &&
        !pins.some(other => other !== pin && Math.abs(other.x - anchor) < 58 && Math.abs(other.y - above) < 22) &&
        !slots.some(other => Math.abs(other.x - anchor) < 99 && Math.abs(other.y - above) < 21)) {
      slots.push({ x: anchor, y: above });
      continue;
    }
    const center = Math.min(124, Math.max(-124, pin.x));
    const columns = dense ? [center - 64, center + 64, anchor] : [anchor];
    columns.push(-188, -63, 63, 188);
    let score = Infinity;
    let best = { x: anchor, y: 0 };
    for (let row = -5; row <= 5; row++) {
      const y = row * 23;
      for (const [index, x] of columns.entries()) {
        if (slots.some(p => Math.abs(p.x - x) < 99 && Math.abs(p.y - y) < 21)) continue;
        if (pins.some(p => Math.abs(p.x - x) < 58 && Math.abs(p.y - y) < 21)) continue;
        const distance = (y - pin.y + 24) ** 2 + (dense && index < 2 ? 0 : (x - pin.x) ** 2 + (dense ? 1600 : 0));
        if (distance < score) {
          best = { x, y };
          score = distance;
        }
      }
    }
    slots.push(best);
  }
  return slots;
}

export function pinDrop(frame: number, index: number) {
  return lerpKeys([
    [-12,-16],[-7,-14.5],[-4,-12.4],[-2,-10.3],[0,-8.3],[2,-6.6],[4,-5.3],
    [6,-4.2],[8,-3.3],[11,-2.4],[15,-1.6],[19,-1],[24,-.6],[30,-.35],[36,0],
  ], frame - contact(index));
}

export function pinAlpha(frame: number, index: number) {
  return lerpKeys([
    [-12,0],[-9,.02],[-6,.09],[-4,.18],[-2,.32],[0,.49],[2,.62],[4,.71],
    [6,.78],[8,.84],[11,.9],[15,.95],[20,.98],[28,1],
  ], frame - contact(index));
}
