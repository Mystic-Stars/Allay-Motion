import { describe, expect, it } from 'vitest';
import { fitPreview } from '../../apps/desktop/src/renderer/features/preview/fit';

// 镜头路径窗浮在预览面板左下角，占左边 200 像素：不管面板多大、画幅是什么，都不能盖到画面（T-ANIM-81 的几何部分）。
const RESERVE = 200;
/** 画面在面板里的左边缘：留白以内居中（和 PreviewViewport 的 padding + 居中一致），右留白 30 */
const frameLeft = (areaW: number, f: { left: number; cssWidth: number }) => f.left + (areaW - f.left - 30 - f.cssWidth) / 2;

describe('T-ANIM-81 预览画面避开镜头路径窗', () => {
  const areas: [number, number][] = [[824, 540], [514, 420], [514, 340], [1400, 900], [700, 1000]];
  const outputs: [number, number][] = [[1920, 1080], [216, 216], [1080, 1920]];
  for (const [w, h] of areas) for (const [ow, oh] of outputs) {
    it(`面板 ${w}×${h}、画幅 ${ow}×${oh}`, () => {
      const open = fitPreview(w, h, ow, oh, 1, RESERVE)!;
      expect(frameLeft(w, open)).toBeGreaterThanOrEqual(RESERVE);
      expect(frameLeft(w, open) + open.cssWidth).toBeLessThanOrEqual(w - 30);
      expect(Math.abs(open.cssWidth / open.cssHeight - ow / oh)).toBeLessThan(0.02);
      const closed = fitPreview(w, h, ow, oh, 1)!;
      expect(closed.left).toBe(30);
      // 左边本来就空得下时画面不动
      if (frameLeft(w, closed) >= RESERVE) expect(open).toEqual(closed);
    });
  }

  it('没有要让的东西时和原来一样居中、留白不变', () => {
    expect(fitPreview(824, 540, 1920, 1080, 1)).toEqual({ cssWidth: 764, cssHeight: 429, pixelWidth: 764, pixelHeight: 430, left: 30 });
  });

  it('面板小到放不下时不给尺寸', () => {
    expect(fitPreview(50, 400, 1920, 1080, 1)).toBeNull();
    expect(fitPreview(500, 100, 1920, 1080, 1)).toBeNull();
  });
});
