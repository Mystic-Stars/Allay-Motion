import type { SetupContext } from '@allay/template-sdk';
import { createGui, fontOf, num, str } from '../../_lib/src/gui-kit';
import { gridPosition, panelTrack, PANEL_GROW } from '../../_lib/src/nine-grid';
import { recipeInk } from '../../_lib/src/recipe-grid';

// f、宽度、左上原点下的中心坐标、顶边两点高差。开合时逐帧量，停留时取四边拟合后的转折点。
export const panelAt = panelTrack([
  [2, 0, 318, 191, 0], [3, 39, 318.2, 190.7, .1], [4, 71.7, 318.4, 190.3, -.07],
  [5, 105.2, 318.6, 189.9, -.13], [6, 135.4, 318.9, 189.6, -.21], [7, 161.6, 319.3, 189.2, -.34],
  [8, 184, 319.7, 188.8, -.48], [9, 204, 320.1, 188.4, -.54], [10, 221.4, 320.5, 188, -.64],
  [11, 237.1, 320.9, 187.6, -.82], [12, 251.1, 321.4, 187.1, -.94], [13, 263.8, 321.8, 186.6, -1.13],
  [14, 275.4, 322.2, 186.2, -1.38], [16, 295.8, 323.1, 185.2, -1.65], [18, 313, 323.9, 184.1, -1.93],
  [20, 327.6, 324.7, 183.1, -2.18], [23, 345.7, 325.6, 181.7, -2.43], [26, 360.1, 326.4, 180.3, -2.77],
  [29, 372.1, 327.1, 179, -3.4], [32, 381.7, 327.5, 178.1, -3.63], [36, 391.2, 327.5, 177.3, -3.72],
  [39, 396, 326.9, 177.2, -3.41], [42, 400, 326.2, 177.7, -3.15], [45, 402.5, 325.2, 178.5, -2.82],
  [48, 403.7, 324, 179.4, -2.46], [50, 404, 323.2, 180, -2.26], [54, 404, 321.4, 181.1, -2.06],
  [60, 404, 318.6, 182.5, -2.36], [66, 404, 316, 183.2, -2.63], [70, 404, 314.4, 183.2, -2.31],
  [74, 404, 313, 182.9, -1.59], [78, 404, 311.6, 182.2, -.36], [82, 404, 310.4, 181.2, 1.05],
  [86, 404, 309.4, 180, 2.4], [90, 404, 308.6, 178.7, 3.59], [94, 404, 307.9, 177.4, 3.62],
  [98, 404, 307.2, 176.3, 3], [102, 404, 306.6, 175.4, 2.04], [106, 404, 306, 174.9, 1.08],
  [110, 404, 305.5, 174.9, .24], [114, 404, 305.5, 175, -.1], [122, 404, 305.7, 175.9, .3],
  [126, 404, 306.1, 176.4, .28], [130, 404, 306.7, 177.1, -.22], [138, 404, 308.3, 178.2, -2.05],
  [142, 404, 309.2, 178.6, -2.81], [146, 404, 310.2, 178.9, -3.32], [150, 404, 311.1, 178.9, -3.2],
  [154, 404, 312, 178.7, -2.84], [162, 404, 313, 177.5, -2.03], [166, 404, 313.1, 176.9, -1.75],
  [170, 404, 313.1, 176.9, -1.44], [174, 404, 313.1, 177.4, -1.19], [182, 404, 313.2, 179.1, -1.07],
  [185, 403.5, 313.5, 179.9, -1.04], [188, 402.3, 313.9, 180.7, -1.09], [191, 400, 314.4, 181.4, -.99],
  [194, 396.2, 315.1, 182, -.79], [197, 390.9, 315.8, 182.5, -.65], [200, 383.7, 316.8, 182.9, -.5],
  [203, 374.5, 317.8, 183.1, -.15], [206, 363, 318.9, 183, .09], [209, 348.3, 320, 182.8, .38],
  [212, 330.1, 321.2, 182.4, .83], [214, 315.3, 322.1, 182, 1.24], [216, 298, 322.9, 181.5, 1.78],
  [218, 277.7, 323.7, 180.9, 1.94], [219, 266, 324.2, 180.5, 2.11], [220, 253.1, 324.6, 180.1, 2.11],
  [221, 238.9, 325, 179.7, 2.16], [222, 223, 325.4, 179.3, 2.1], [223, 205.2, 325.8, 178.9, 1.95],
  [224, 185, 326.2, 178.5, 1.71], [225, 161.8, 326.6, 178.2, 1.63], [226, 134.9, 327, 178, 1.43],
  [227, 103.9, 327.5, 177.7, 1.07], [228, 69.7, 327.9, 177.6, .61], [229, 37.4, 328.5, 177.7, .45],
  [230, 0, 328.5, 177.7, 0],
]);

// 本卡的凹槽比公共工单深，行距比列距略大。竖版沿用公共版式。
export function cellCenter(i: number, vertical: boolean) {
  const p = gridPosition(i, vertical);
  if (vertical) return p;
  if (i === 9) return { x: p.x + .35, y: p.y + .05 };
  return { x: p.x - .45, y: p.y + .42 + .19 * Math.floor(i / 3) };
}

export function tracingGrid(ctx: SetupContext) {
  const { params, stage } = ctx;
  const vertical = stage.height > stage.width;
  const fit = Math.min(num(params.scale, 1) * 3, stage.width / (vertical ? 272 : 472), stage.height / (vertical ? 526 : 294));
  const gui = createGui(ctx, 1);
  const panel = gui.quads(70, null, -65);
  const { rect, arrow } = recipeInk(panel);
  const l = vertical ? -112 : -202, t = vertical ? -206 : -118;
  const w = -2 * l + PANEL_GROW.right, h = -2 * t + PANEL_GROW.bottom;
  rect(l + 3, t - 3, w - 6, h + 6, '#050505');
  rect(l - 3, t + 3, w + 6, h - 6, '#050505');
  rect(l, t + 3, w, h - 6, '#FFFFFF');
  rect(l + 3, t, w - 6, h, '#FFFFFF');
  rect(l + 6, t + 6, w - 6, h - 9, '#565656');
  rect(l + 6, t + h - 6, w - 9, 6, '#565656');
  rect(l + 6, t + 6, w - 12, h - 12, '#C5C5C5');
  const positions = Array.from({ length: 10 }, (_, i) => cellCenter(i, vertical));
  positions.forEach(({ x, y }, i) => {
    const width = i === 9 ? 88 : 55, height = i === 9 ? 88 : 55.19;
    const edge = i === 9 ? 3.6 : 3.35;
    const left = x - width / 2, top = y - height / 2;
    rect(left, top, width, height, '#8B8B8B');
    rect(left, top, width - edge, edge, '#373737');
    rect(left, top, edge, height - edge, '#373737');
    rect(left + edge, top + height - edge, width - edge, edge, '#FFFFFF');
    rect(left + width - edge, top + edge, edge, height - edge, '#FFFFFF');
  });
  arrow(vertical ? 0 : 37.25, vertical ? 53 : 7, 2.57, vertical, '#8B8B8B');
  panel.commit();
  const heading = str(params.heading, '').trim();
  if (heading) {
    const text = ctx.text.create({ text: heading, size: 2.43, color: '#363636', font: fontOf(params.headingFont), align: 'left' });
    const scale = Math.min(1, 166 / Math.max(1, text.width));
    text.object.scale.set(scale * .989, scale * 1.04, 1);
    gui.put(text.object, positions[0]!.x - (vertical ? 26 : 24.9), positions[0]!.y - (vertical ? 45 : 44.25), 1);
  }
  return {
    gui, positions,
    draw(p: ReturnType<typeof panelAt>, visible: boolean) {
      gui.root.visible = visible && p.scale > 0;
      gui.root.position.set(p.x * fit, -p.y * fit, 0);
      gui.root.rotation.z = p.angle;
      gui.root.scale.setScalar(fit * p.scale);
    },
    dispose() { panel.dispose(); },
  };
}
