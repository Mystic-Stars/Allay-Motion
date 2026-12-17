import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { applyPreset, defaultParams, parseManifest, sanitizeParams } from '../../packages/template-sdk/src/index';
import { refFrameAt, timeAtRef } from '../../packages/templates/_lib/src/ref-track';
import { overlayWindows } from '../../packages/templates/_lib/src/timing';
import { detent, SEG, SETTLED, sliderAt } from '../../packages/templates/detent-slider/src/layout';

const parsed = parseManifest(JSON.parse(readFileSync(new URL('../../packages/templates/detent-slider/manifest.json', import.meta.url), 'utf8')));
if (!parsed.ok) throw new Error(JSON.stringify(parsed));
const { params = [], presets = [] } = parsed.manifest;
const d = defaultParams(params, { locale: 'en' });

describe('T-TPL-C238 档位滑钮', () => {
  it('T-TPL-C238-1 五档 68% 落在 75% 对应的第四格', () => {
    expect(detent(68, 5)).toEqual({ index: 3, percent: 75, x: 75 });
    expect(sliderAt(104, -141, 75).x).toBeCloseTo(75);
  });
  it('T-TPL-C238-2 两端刻度对齐，反向与同档不越界', () => {
    for (let steps = 2; steps <= 11; steps++) {
      expect(detent(0, steps)).toEqual({ index: 0, percent: 0, x: -141 });
      expect(detent(100, steps)).toEqual({ index: steps - 1, percent: 100, x: 147 });
    }
    expect(sliderAt(120, 147, -141).x).toBe(-141);
    expect(sliderAt(60, 3, 3).x).toBe(3);
  });
  it('T-TPL-C238-3 三档预设显示实际 50%，反向预设从右端出发', () => {
    for (const locale of ['zh-CN', 'en'] as const) {
      const takes = presets.map((p) => applyPreset(params, p, { locale }));
      for (const take of takes) expect(sanitizeParams(params, take)).toEqual(take);
      expect(takes[1]).toMatchObject({ steps: 3, target: 64, readout: true });
      expect(detent(64, 3).percent).toBe(50);
      expect(takes[2]).toMatchObject({ from: 100, target: 0 });
    }
  });
  it('T-TPL-C238-4 擦字、上抬、回摆和两处闪光可在变速后重取', () => {
    const win = overlayWindows(60, Number(d.inDuration), Number(d.hold), Number(d.outDuration));
    expect(win.duration * 60).toBeCloseTo(183);
    const alt = overlayWindows(30, 0.5, 3, 0.7);
    for (const f of [59, 60, 61, 62, 63, 70, 71, 72, 77, 78, 79, 103, 104, 105, 62]) {
      expect(refFrameAt(f / 60, win, SEG)).toBeCloseTo(f);
      expect(refFrameAt(timeAtRef(f, alt, SEG), alt, SEG)).toBeCloseTo(f);
    }
    const at = (f: number) => sliderAt(f, -141, 147);
    expect([60, 61, 62, 104].map((f) => at(f).x + 319)).toEqual([304, 324, 343, 466]);
    expect(at(62).lift).toBe(8);
    expect(at(59).angle * at(66).angle).toBeLessThan(0);
    expect(at(78)).toMatchObject({ flare: 1, glint: 0 });
    expect(at(83).glint).toBe(1);
  });
  it('T-TPL-C238-5 停留帧（第 104–154 帧）的全部画面输入不变，开关动态模糊逐字节相同', () => {
    // 参考片 425 第 117–153 帧逐帧差为 0（只剩编码噪点）。快门在这段里取到的每个子帧都必须画出同一张图
    const settled = sliderAt(SETTLED, -141, 147);
    for (let f = SETTLED; f <= SEG.outStart; f += 0.25) expect(sliderAt(f, -141, 147)).toEqual(settled);
    expect(settled).toMatchObject({ shine: SETTLED, flare: 0, glint: 0, lift: 0, angle: 0, scale: 1 });
    // 滑动期间光泽仍随帧流动
    expect(sliderAt(60, -141, 147).shine).toBe(60);
  });
});
