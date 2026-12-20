// C310 原片 320，1280×720，60 fps。界面内为左上原点，光标在面板外独立运动。
import { lerpKeys } from '../../_lib/src/ref-track';

export const SEG = { inStart: 1, inEnd: 30, outStart: 209, outEnd: 243 };
export const EVENT = { material: 19, item: 52, offers: 56, hover: 109, release: 161, result: 162, reveal: 164 };
export const PANEL = { cx: 640, cy: 360, left: 237, right: 1043, top: 191, bottom: 529 };
export const SLOTS = { item: 314.5, material: 417.5, y: 452, size: 92.5 };
export const ROW = { left: 512, top: 228, width: 501.5, height: 88 };

// 在半尺寸图上量白色左边，灰底宽度随面板一起缩放。缩到零之后仍保留尾帧透明余量。
const LEFT = [
  [0, 320], [1, 317], [2, 314], [3, 311], [4, 306], [5, 299], [6, 290], [7, 278], [8, 260], [9, 234], [10, 199],
  [11, 163], [12, 139], [13, 125], [14, 115], [15, 109], [16, 105], [17, 103], [18, 101], [19, 101], [20, 102],
  [21, 104], [22, 107], [23, 110], [24, 113], [25, 115], [26, 116], [27, 117], [28, 118], [30, 119], [209, 119],
  [213, 120], [216, 122], [218, 124], [220, 127], [222, 131], [224, 136], [226, 142], [228, 149], [230, 158],
  [231, 164], [232, 170], [233, 177], [234, 185], [235, 194], [236, 204], [237, 216], [238, 231], [239, 249], [240, 271], [240.77, 320],
] as const;
export function scaleAt(f: number) {
  return (320 - lerpKeys(LEFT, f)) / 201;
}

export function cursorAt(f: number) {
  return {
    x: lerpKeys([[99, 650], [105, 642], [110, 643], [116, 648], [130, 653], [155, 653], [158, 655], [163, 655], [165, 653], [190, 653], [200, 659], [205, 667], [210, 680], [215, 696], [218, 709], [221, 726], [223, 736]], f),
    y: lerpKeys([[99, 630], [100, 605], [101, 586], [103, 555], [105, 533], [108, 507], [110, 495], [112, 484], [115, 472], [120, 460], [128, 453], [155, 453], [158, 457], [163, 457], [165, 453], [190, 453], [200, 460], [205, 469], [210, 486], [215, 509], [218, 532], [222, 568], [223, 581]], f),
    scale: lerpKeys([[99, 0], [100, 0.18], [103, 0.48], [106, 0.69], [110, 0.84], [115, 0.96], [128, 1], [155, 1], [158, 0.86], [163, 0.86], [165, 1], [190, 1], [200, 0.96], [205, 0.9], [210, 0.79], [215, 0.61], [218, 0.44], [220, 0.29], [222, 0.11], [223, 0]], f),
  };
}

// f162 扣料，f164 才出现第一小块成品。以胸甲青色区的面积平方根估计缩放。
const RESULT_SCALE = [
  [164, 0.28], [165, 0.58], [166, 0.73], [167, 0.83], [168, 0.91], [169, 0.99],
  [170, 1.03], [171, 1.05], [172, 1.08], [174, 1.12], [176, 1.12], [178, 1.11],
  [180, 1.05], [184, 0.98], [190, 1],
] as const;

export function badgePosition(index: number) {
  return { x: index === 2 ? 524 : 521, y: ROW.top + index * ROW.height + 9 };
}

export function stateAt(f: number, frame: number) {
  const tick = frame + 1e-6;
  const done = tick >= EVENT.result;
  const material = tick < EVENT.material || done ? 0 : lerpKeys([[19, 0.29], [20, 0.58], [21, 0.82], [22, 1], [24, 1.18], [26, 1.15], [29, 1.03], [33, 0.95], [40, 1]], f);
  const item = tick < EVENT.item || done ? 0 : lerpKeys([[52, 0.28], [53, 0.47], [55, 0.88], [57, 1.11], [59, 1.19], [61, 1.16], [65, 1.03], [69, 0.94], [71, 0.94], [80, 1]], f);
  const highlight = tick >= EVENT.hover && tick < EVENT.release;
  return {
    material, item, done,
    resultScale: tick >= EVENT.reveal ? lerpKeys(RESULT_SCALE, f) : 0,
    // f108 已有一帧过渡色，f109 才完全高亮。
    hoverOpacity: highlight ? 1 : tick >= EVENT.hover - 1 && tick < EVENT.hover ? 0.4 : 0,
    offers: tick >= EVENT.offers && !done,
    highlight,
    open: lerpKeys([[54, 0], [56, 0.06], [58, 0.23], [62, 0.49], [65, 0.69], [70, 1]], f),
    flip: lerpKeys([[56, 0], [60, 0.08], [66, 0.39], [72, 0.5]], f),
    cursor: cursorAt(f), scale: scaleAt(f),
  };
}

// 默认按原片收空三行。改短连接或填写自定义名称时，在收空的中行显示小票。
export function receipt(mode: string, effect: string, link: number) {
  const text = effect.trim();
  const show = mode === 'always' || (mode === 'auto' && (link !== 30 || (text !== 'Echo' && text !== '回声')));
  const width = text ? 108 + link * 2 : link;
  const offset = width / 2 + 12 + link + 28;
  return {
    show, text, width,
    ends: [
      { key: 'item', mark: '1', x: -offset, glint: false },
      { key: 'result', mark: '3', x: offset, glint: true },
    ],
  };
}
