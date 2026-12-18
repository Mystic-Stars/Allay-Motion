import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { applyPreset, defaultParams, parseManifest, sanitizeParams } from '../../packages/template-sdk/src/index';
import { refFrameAt, timeAtRef } from '../../packages/templates/_lib/src/ref-track';
import { overlayWindows } from '../../packages/templates/_lib/src/timing';
import { crashAt, stockAt, SEG } from '../../packages/templates/market-dip/src/layout';

const parsed = parseManifest(JSON.parse(readFileSync(join(import.meta.dirname, '../../packages/templates/market-dip/manifest.json'), 'utf8')));
if (!parsed.ok) throw new Error(JSON.stringify(parsed));
const { params = [], presets = [] } = parsed.manifest;
const defaults = defaultParams(params, { locale: 'en' });
const win = overlayWindows(60, Number(defaults.inDuration), Number(defaults.hold), Number(defaults.outDuration));
const frame = (f: number) => refFrameAt(f / 60, win, SEG);
function takes() {
  for (const locale of ['zh-CN', 'en'] as const) {
    for (const preset of presets) {
      const result = applyPreset(params, preset, { locale });
      expect(sanitizeParams(params, result)).toEqual(result);
    }
  }
  return presets.map((p) => applyPreset(params, p, { locale: 'en' }));
}

describe('T-TPL-C266 库存跌幅图', () => {
  it('T-TPL-C266-1 谷值和峰谷差按同一组库存计算', () => {
    expect(stockAt(130, [70, 92, 24, 38])).toMatchObject({ amount: 24, drop: 68, edge: 2 });
    expect(stockAt(130, [0, 1, 8, 0]).drop).toBe(0);
  });
  it('T-TPL-C266-2 水平库存和零库存都有有限高度', () => {
    expect(stockAt(55, [0, 0, 0, 0]).heights).toEqual([0, 0, 0, 0]);
    expect(stockAt(55, [40, 40, 40, 40]).heights).toEqual([1, 1, 1, 1]);
  });
  it('T-TPL-C266-3 水平预设从头到尾保持四十', () => {
    const p = takes()[1]!;
    expect(p).toMatchObject({ stock: true, open: 40, peak: 40, trough: 40, close: 40 });
    for (const f of [10, 70, 130, 190]) expect(stockAt(frame(f), [Number(p.open), Number(p.peak), Number(p.trough), Number(p.close)]).amount).toBe(40);
  });
  it('T-TPL-C266-4 读数和折线分别到达终点，可来回拖动', () => {
    expect([90, 100, 150, 160, 220, 150].map((f) => crashAt(frame(f), 15122).amount)).toEqual([4847, 7097, 13850, 14278, 15122, 13850]);
    expect(crashAt(160, 15122).edge).toBe(640);
    const read = (f: number) => crashAt(frame(f), 15122).amount;
    expect(Array.from({ length: 12 }, (_, i) => read(i + 84))).toEqual([3835, 3987, 4145, 4310, 4482, 4661, 4847, 5041, 5243, 5452, 5669, 5892]);
    expect([112, 113, 114, 214, 215, 216, 217, 113].map(read)).toEqual([9899, 10093, 10279, 15120, 15121, 15122, 15122, 10093]);
    expect([129, 130, 131, 190, 129].map((f) => stockAt(frame(f), [70, 92, 24, 38]).amount)).toEqual([25, 24, 24, 38, 25]);
  });
  it('T-TPL-C266 默认帧数与变速后的事件映射', () => {
    expect(win.duration * 60).toBeCloseTo(299);
    const changed = overlayWindows(30, 0.43, 2.1, 0.65);
    for (const f of [SEG.inEnd, SEG.outStart, 15, SEG.outEnd, 15]) {
      expect(refFrameAt(timeAtRef(f, changed, SEG), changed, SEG)).toBeCloseTo(f);
    }
  });
});
