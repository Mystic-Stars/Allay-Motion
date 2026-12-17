// P07 格子件（_lib/src/slot-row.ts）的单元测试：像素画格框拆成的矩形、错开的帧数、整行放不下时的缩放。
import { describe, expect, it } from 'vitest';
import { bevelRects, rowFit, rowStagger, slotX, type BevelFrame } from '../../packages/templates/_lib/src/slot-row';

const frame: BevelFrame = { size: 10, outline: '#000000', round: true, rings: [{ w: 1, tl: '#FFFFFF', br: '#555555' }], fill: '#8B8B8B' };

describe('T-TPL-SLOTROW 一行物品格', () => {
  it('格框：描边四条 + 每圈四条 + 底色 + 切角四个像素；最后画的切角像素盖在斜面上', () => {
    const rects = bevelRects(frame);
    expect(rects).toHaveLength(4 + 4 + 1 + 4);
    expect(rects.at(-1)).toEqual({ x: 8, y: 8, w: 1, h: 1, color: '#000000' });
    expect(rects.find((r) => r.color === '#8B8B8B')).toEqual({ x: 2, y: 2, w: 6, h: 6, color: '#8B8B8B' });
    // 不切角时没有补的像素，描边四条贯通
    const square = bevelRects({ ...frame, round: false });
    expect(square).toHaveLength(9);
    expect(square[0]).toEqual({ x: 0, y: 0, w: 10, h: 1, color: '#000000' });
  });

  it('错开：五格 4 帧；首末格总错开 16 帧；一格时不错开', () => {
    expect(rowStagger(5)).toBe(4);
    expect(rowStagger(8) * 7).toBeCloseTo(16, 9);
    expect(rowStagger(1)).toBe(0);
  });

  it('整行：五格放得下不缩放、以 957 为中心；八格超过安全宽时等比缩小', () => {
    expect(rowFit(5, 274, 1920)).toBe(1);
    expect((slotX(0, 5, 1) + slotX(4, 5, 1)) / 2).toBeCloseTo(-3, 9);
    const s = rowFit(8, 274, 1920);
    expect(s).toBeLessThan(1);
    expect((7 * 319.5 + 274) * s).toBeCloseTo(1920 * 0.94, 6);
  });
});