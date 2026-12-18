import { panelTrack } from '../../_lib/src/nine-grid';
import { lerpKeys } from '../../_lib/src/ref-track';

export const SEG = { inStart: 1, inEnd: 17, outStart: 160, outEnd: 235 };
export const ARRIVALS = [7, 11, 16, 18, 20, 22, 25, 28, 31];

const track = panelTrack([
  [6, 0, 323, 186, 0], [7, 57, 323, 178, 0], [8, 111, 323, 176, 1], [9, 144, 323, 175, 1],
  [10, 161, 322, 174, 1], [11, 172, 322, 173, 2], [12, 179, 322, 172, 2], [14, 185, 322, 172, 1],
  [16, 187, 322, 172, 1], [25, 187, 322, 170, 0], [30, 184, 322, 170, -1], [35, 177, 321, 170, -2],
  [40, 175, 321, 170, -3], [50, 173, 320, 170, -4], [70, 173, 318, 173, -4], [90, 171, 317, 176, -4],
  [100, 171, 317, 177, -2], [110, 170, 317, 176, 0], [130, 169, 318, 174, 3], [145, 167, 319, 172, 4],
  [160, 166, 321, 170, 4], [165, 165, 321, 170, 5], [170, 160, 321, 170, 4], [175, 154, 322, 171, 3],
  [180, 143, 322, 172, 3], [185, 127, 322, 173, 2], [190, 103, 322, 175, 1], [191, 98, 322, 175, 1],
]);

export function drawerAt(f: number, frame: number, drawer: boolean, right: boolean, travel: number) {
  const pose = track(f);
  const side = right ? 1 : -1;
  const dx = drawer ? side * travel * lerpKeys([[6, 1], [10, 0.33], [17, 0], [160, 0], [180, 0.3], [192, 1]], f) : 0;
  return {
    x: pose.x + dx, y: pose.y, angle: pose.angle, scale: pose.scale * 404 / 172,
    visible: frame >= 7 - 1e-6 && frame < 192 - 1e-6,
    handle: drawer ? side * 91 : 0,
    count: ARRIVALS.filter((start) => frame + 1e-6 >= start + (drawer ? 10 : 0)).length,
  };
}
