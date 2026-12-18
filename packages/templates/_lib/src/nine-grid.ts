import type { SetupContext } from '@allay/template-sdk';
import { createGui, fontOf, num, str } from './gui-kit';
import { recipeClock, recipeInk, recipePiece } from './recipe-grid';
import { lerpKeys, type RefSegments } from './ref-track';

// 横屏按参考片 199 第 98 帧和 201 第 82–84 帧量格子上沿。外框和竖屏布局不随之移动。
export function gridPosition(i: number, vertical: boolean) {
  if (i === 9) return vertical ? { x: 0, y: 144 } : { x: 141, y: 8.5 };
  return { x: (vertical ? -55 : -145) + i % 3 * 55, y: (vertical ? -129 : -38) + Math.floor(i / 3) * 55 };
}

// 五列分别是参考帧、面板宽度、中心 x、中心 y、顶边两采样点的高差。
export function panelTrack(rows: readonly (readonly number[])[]) {
  const column = (i: number) => rows.map((r) => [r[0]!, r[i]!] as const);
  const width = column(1), cx = column(2), cy = column(3), slope = column(4);
  return (f: number) => {
    const w = lerpKeys(width, f);
    return { scale: w / 404, x: lerpKeys(cx, f) - 320, y: lerpKeys(cy, f) - 180, angle: -Math.atan2(lerpKeys(slope, f), Math.max(1, 0.78 * w)) };
  };
}

/** 九格面板右、下沿相对左右上下对称时外扩多少（界面单位）。C130、C131 原片各 22 个可见时刻量灰面（G≥110，640×360）：外扩后四边偏差中位数 0 */
export const PANEL_GROW = { right: 5, bottom: 6 } as const;

export function nineGrid(ctx: SetupContext) {
  const { params, stage } = ctx;
  const vertical = stage.height > stage.width;
  const fit = Math.min(num(params.scale, 1) * 3, stage.width / (vertical ? 272 : 472), stage.height / (vertical ? 526 : 294));
  const gui = createGui(ctx, 1);
  const panel = gui.quads(70, null, -65);
  const { rect, slot, arrow } = recipeInk(panel);
  // 外框四边：左、上沿和格子的相对位置按原片；右、下沿比左右对称时各外扩 PANEL_GROW（原片同时刻量灰面边界，右 5、下 6 像素 / 640 × 360）
  const w = vertical ? 112 : 202, h = vertical ? 206 : 118;
  const L = -w, T = -h, R = w + PANEL_GROW.right, B = h + PANEL_GROW.bottom;
  const W = R - L, H = B - T;
  rect(L + 3, T - 3, W - 6, H + 6, '#090909');
  rect(L - 3, T + 3, W + 6, H - 6, '#090909');
  rect(L, T + 4, W, H - 8, '#FFFFFF');
  rect(L + 3, T, W - 6, H - 4, '#FFFFFF');
  rect(L + 6, T + 6, W - 6, H - 10, '#585858');
  rect(L + 6, B - 6, W - 10, 6, '#585858');
  rect(L + 6, T + 6, W - 12, H - 12, '#C5C5C5');
  const positions = Array.from({ length: 10 }, (_, i) => gridPosition(i, vertical));
  positions.forEach(({ x, y }, i) => slot(x, y, i === 9 ? 88 : 55, i === 9 ? 3.7 : 3.2, '#8B8B8B'));
  arrow(vertical ? 0 : 38, vertical ? 53 : 7, 2.58, vertical, '#8B8B8B');
  panel.commit();
  const heading = str(params.heading, '').trim();
  if (heading) {
    const label = ctx.text.create({ text: heading, size: 2.43, color: '#3F3F3F', font: fontOf(params.headingFont), align: 'left' });
    label.object.scale.setScalar(Math.min(1, 166 / Math.max(1, label.width)));
    gui.put(label.object, positions[0]!.x - (vertical ? 26 : 25), positions[0]!.y - (vertical ? 45 : 44), 1);
  }
  return {
    gui, positions,
    draw(p: { x: number; y: number; angle: number; scale: number }, visible: boolean) {
      gui.root.visible = visible && p.scale > 0;
      gui.root.position.set(p.x * fit, -p.y * fit, 0);
      gui.root.rotation.z = p.angle;
      gui.root.scale.setScalar(fit * p.scale);
    },
    dispose() { panel.dispose(); },
  };
}

/** 两张满幅工单在相同的局部帧逐格上料。第 109 帧起有极小的成品轮廓。 */
export function formulaScale(f: number, frame: number, start: number, output = false) {
  if (frame + 1e-6 < start) return 0;
  return output
    ? lerpKeys([[0, 0.025], [1, 0.21], [2, 0.44], [3, 0.69], [4, 0.93], [6, 1.05], [10, 1]], f - start)
    : lerpKeys([[0, 0.18], [1, 0.37], [2, 0.6], [3, 0.79], [4, 0.95], [5, 1.03], [6, 1.055], [10, 1]], f - start);
}

// 原片高速段的纵向拖影接近一整帧。只扩大工单平移的采样范围，物品事件仍以中心帧为准。
export function sheetSample(f: number, frame: number, blur: boolean) {
  return blur ? frame + (f - frame) * 1.9 : f;
}

export function annotatedSheetAt(f: number) {
  const entry = f + 23;
  const top = entry < 54 ? lerpKeys([
    [26, 360], [27, 327], [28, 274], [29, 219], [30, 173], [31, 140], [32, 113], [33, 91], [34, 74],
    [35, 59], [36, 47], [37, 36], [38, 27], [39, 19], [40, 12], [41, 6], [42, 1], [43, 0],
  ], entry) : lerpKeys([
    [302, 0], [303, 8], [304, 34], [305, 61], [306, 114], [307, 141], [308, 194], [309, 221],
    [310, 248], [311, 274], [313, 307], [315, 333], [317, 354], [318, 360],
  ], f);
  const y = entry < 54 ? lerpKeys([
    [28, 476], [30, 336], [32, 246], [33, 206], [35, 145], [37, 101], [39, 69], [41, 45], [43, 27], [45, 15], [47, 7], [49, 2], [51, 0],
  ], entry) : lerpKeys([[299, 0], [300, 1], [301, 6], [302, 17], [303, 38], [304, 72], [305, 122], [306, 189], [307, 259], [310, 380]], f);
  return { top, y };
}

export function formulaPosition(i: number, vertical: boolean) {
  if (i === 9) return vertical ? { x: 0, y: 141 } : { x: 134, y: 8 };
  return { x: (vertical ? -53.5 : -144) + i % 3 * 53.5, y: (vertical ? -121 : -37) + Math.floor(i / 3) * 53.5 };
}

export function formulaEvents(ids: string[], annotated: boolean, numbers: boolean) {
  const delay = annotated ? 23 : 0;
  let count = 0;
  const slots = ids.map((id) => {
    if (!id.trim()) return { start: Infinity, digit: 0 };
    const start = 42 - delay + count * 7;
    count++;
    return { start, digit: numbers ? count : 0 };
  });
  return { slots, reveal: 109 - delay, delay };
}

interface FormulaPaper {
  // top 是当前子帧完全不透明的起始行，y 是格盘相对静止位置的位移，均按 360 高换算。
  draw(open: boolean, f: number, frame: number, step: number): { top: number; y: number };
  dispose(): void;
}

function annotatedPaper(ctx: SetupContext): FormulaPaper {
  const { stage } = ctx;
  const paper = createGui(ctx, 1);
  const back = paper.quads(1, null, -450);
  back.rect(0, -stage.width / 2, -stage.height / 2, stage.width, stage.height);
  back.color(0, '#C4C4C4');
  back.commit();
  return {
    draw(open, f, frame) {
      const offset = annotatedSheetAt(sheetSample(f, frame, ctx.params.motionBlur !== false));
      paper.root.visible = open;
      paper.root.position.y = -offset.top * stage.height / 360;
      return offset;
    },
    dispose() { back.dispose(); },
  };
}

type FormulaOptions = { target: number } | { paper: FormulaPaper; filled: number; numbers: boolean };

export async function formula(ctx: SetupContext, seg: RefSegments, options: FormulaOptions) {
  const { stage, params } = ctx;
  const clock = recipeClock(ctx, seg);
  const annotated = 'target' in options;
  const target = annotated ? options.target : 4;
  const filled = annotated ? 9 : options.filled;
  const numbers = annotated || options.numbers;
  const vertical = stage.height > stage.width;
  const fit = Math.min(num(params.scale, 1) * (annotated ? 3 : 3.31), stage.width / (vertical ? 253 : 425), stage.height / (vertical ? 492 : 258));
  const paper = annotated ? annotatedPaper(ctx) : options.paper;
  const gui = createGui(ctx, 1), result = createGui(ctx, 1);
  const input = gui.quads(target === 4 ? 56 : 61, null, -70);
  const { slot, arrow } = recipeInk(input);
  const positions = Array.from({ length: 10 }, (_, i) => formulaPosition(i, vertical));
  positions.slice(0, 9).forEach((p) => slot(p.x, p.y, 53.5, 3, '#898989'));
  arrow(vertical ? 0 : 33, vertical ? 52 : 7, 2.5, vertical, '#8A8A8A');
  input.commit();
  const heading = str(params.heading, '').trim();
  if (heading) {
    const text = ctx.text.create({ text: heading, size: 2.91, font: fontOf(params.headingFont), color: '#3E3E3E', align: 'left' });
    text.object.scale.setScalar(Math.min(1, 160 / Math.max(1, text.width)));
    gui.put(text.object, positions[0]!.x - 26, positions[0]!.y - 46, 1);
  }
  const keys = positions.slice(0, filled).map((_, i) => `${annotated ? 'part' : 'cell'}${i + 1}`);
  const { slots, reveal, delay } = formulaEvents(keys.map((key) => str(params[key], '')), annotated, numbers);
  // 被点名的原料独立于淡出层，整个配方阶段仍然留在自己的格子里。
  const focus = target === 4 ? 9 : target - 1;
  const anchor = positions[focus]!;
  const cells = await Promise.all(keys.map(async (key, i) => {
    const p = positions[i]!;
    const { digit, start } = slots[i]!;
    const selected = i === focus;
    const piece = await recipePiece(ctx, selected ? result : gui, key, selected ? 0 : p.x, selected ? 0 : p.y, 47, digit, 52);
    return { piece, start };
  }));
  const output = result.quads(5, null, -55);
  recipeInk(output).slot(0, 0, 85, 3.5, '#898989');
  output.commit();
  const product = positions[9]!;
  if (focus !== 9) {
    slot(product.x, product.y, 85, 3.5, '#898989');
    input.commit();
  }
  const made = await recipePiece(ctx, focus === 9 ? result : gui, 'result', focus === 9 ? 0 : product.x, focus === 9 ? 0 : product.y, 76, num(params.quantity, 64), 74);
  clock.cue(33 - delay, 'moveSound', 'moveVolume');
  for (const { piece, start } of cells) if (piece.present) clock.cue(start + 3, 'fillSound', 'fillVolume');
  if (made.present) clock.cue(reveal + 2);
  clock.cue(annotated ? 315 : 223, 'moveSound', 'moveVolume');
  return {
    clock, gui, result, vertical, positions,
    draw(sample: ReturnType<typeof clock.sample> & { step?: number }, x = anchor.x, y = anchor.y, zoom = 1) {
      const { f, frame, visible, step = 0 } = sample;
      const open = visible && frame >= (annotated ? 27 - delay : 26) - 1e-6 && frame < (annotated ? 318 : 224) - 1e-6;
      const offset = paper.draw(open, f, frame, step);
      gui.root.visible = result.root.visible = open;
      // 保证窄画幅或缩小时，工单不会比灰底先越过画框。
      const dy = Math.max(offset.y * stage.height / 360, -stage.height / 2 + offset.top * stage.height / 360 + fit * (vertical ? 188 : 98));
      gui.root.position.y = -dy;
      gui.root.scale.setScalar(fit);
      result.root.position.set(x * fit, -dy - y * fit, 175 * fit);
      result.root.scale.setScalar(fit * zoom);
      if (focus !== 9) output.object.scale.setScalar(53.5 / 85);
      for (const { piece, start } of cells) piece.pose(formulaScale(f, frame, start));
      made.pose(formulaScale(f, frame, reveal, true));
    },
    dispose() { paper.dispose(); input.dispose(); output.dispose(); },
  };
}
