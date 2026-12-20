import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { applyPreset, defaultParams, parseManifest, sanitizeParams } from '../../packages/template-sdk/src/index';
import { parseUnifontOtf } from '../../packages/assets/src/index';
import { EMBEDDED_UNIFONT_FILE } from '../../apps/desktop/src/main/resources/fonts';
import { embeddedGlyphSource, rasterizeText } from '../../packages/engine/src/text';
import { overlayWindows } from '../../packages/templates/_lib/src/timing';
import { refFrameAt, timeAtRef } from '../../packages/templates/_lib/src/ref-track';
import { captionAt, captionFit, captionSpacing, SEG } from '../../packages/templates/plain-game-caption/src/layout';

const root = join(import.meta.dirname, '../..');
const parsed = parseManifest(JSON.parse(readFileSync(join(root, 'packages/templates/plain-game-caption/manifest.json'), 'utf8')));
if (!parsed.ok) throw new Error(JSON.stringify(parsed));
const { params = [], presets = [] } = parsed.manifest;
const tables = parseUnifontOtf(new Uint8Array(readFileSync(join(root, 'resources', ...EMBEDDED_UNIFONT_FILE))));
const source = embeddedGlyphSource(null, { ...tables, kind: 'bdf', oversample: 2 }, false);
function draw(text: string, shadow: boolean) {
  const missing: number[] = [];
  const raster = rasterizeText(text, source, 0, 'center', (cp) => missing.push(cp), {
    bold: true, italic: false, underline: false, strikethrough: false, shadow, outline: null,
  });
  expect(missing).toEqual([]);
  return { width: raster.width, coverage: raster.pixels.filter((v, i) => i % 4 === 3 && v > 0).length };
}

describe('T-TPL-C332 朴素游戏字幕', () => {
  it('T-TPL-C332-1 不提供游戏字体时内嵌字体覆盖中英文标题和说明', () => {
    for (const locale of ['zh-CN', 'en'] as const) {
      const d = defaultParams(params, { locale });
      expect(d.font).toMatchObject({ family: 'embedded:default' });
      expect(d.descriptionFont).toMatchObject({ family: 'embedded:default' });
      expect(d.sound).toBeNull();
      for (const s of [d.line, d.description]) expect(draw(String(s), false).coverage).toBeGreaterThan(0);
    }
  });
  it('T-TPL-C332-2 关阴影减少覆盖，不影响排版和缩放', () => {
    const a = draw('Main Title', true), b = draw('Main Title', false);
    expect(a.width).toBe(b.width);
    expect(a.coverage).toBeGreaterThan(b.coverage);
    expect(captionFit(900, 50, 1080, 1920, 1) * 900).toBeCloseTo(885.6);
  });
  it('T-TPL-C332-3 无影预设使用小字号，单行预设没有说明', () => {
    for (const locale of ['zh-CN', 'en'] as const) {
      const takes = presets.map((p) => applyPreset(params, p, { locale }));
      for (const take of takes) expect(sanitizeParams(params, take)).toEqual(take);
      expect(takes[1]).toMatchObject({ shadow: false, size: 3 });
      expect(takes[2]?.description).toBe('');
    }
  });
  it('T-TPL-C332-4 说明延后亮起，停留稳定，共同淡出并清空末帧', () => {
    const d = defaultParams(params, { locale: 'en' });
    const win = overlayWindows(60, Number(d.inDuration), Number(d.hold), Number(d.outDuration));
    expect(win.duration * 60).toBeCloseTo(267);
    expect(captionAt(21).title).toBeGreaterThan(0);
    expect(captionAt(22).detail).toBe(0);
    expect(captionAt(23).detail).toBeGreaterThan(0);
    expect(captionAt(52)).toEqual({ title: 1, detail: 0.535 });
    expect(captionAt(80)).toEqual(captionAt(197));
    expect(captionAt(237).title).toBeCloseTo(0.516);
    expect(captionAt(240).title).toBe(captionAt(240).detail);
    expect(captionAt(267)).toEqual({ title: 0, detail: 0 });
    const alt = overlayWindows(30, 1.2, 4, 0.6);
    for (const f of [21, 22, 23, 79, 80, 81, 196, 197, 198, 266, 22]) expect(refFrameAt(timeAtRef(f, alt, SEG), alt, SEG)).toBeCloseTo(f);
  });
});

it('T-TPL-C332-5 按资源步进居中，两词间距与两行首末笔画独立校正', () => {
  const main = captionSpacing([7, 7, 3, 7, 0, 7, 3, 5, 4, 7], 4, true);
  const detail = captionSpacing([6, 6, 6, 6, 6, 2, 6, 4, 2, 6, 6], 4, false);
  expect(main.width).toBeCloseTo(279.85333, 4);
  expect(main.x.map(x => Math.round(x + 320))).toEqual([180, 217, 254, 269, 306, 328, 365, 380, 406, 426]);
  expect(detail.width).toBeCloseTo(164.22, 5);
  expect(detail.x.map(x => Math.round(x + 320))).toEqual([238, 256, 274, 292, 310, 328, 333, 351, 363, 368, 386]);
  expect(captionSpacing([7, 3], 8, true).width).toBeCloseTo(2 * captionSpacing([7, 3], 4, true).width);
  expect(captionAt(1).title).toBeCloseTo(.086, 5);
  expect(captionAt(70).detail).toBeCloseTo(.874, 5);
  expect(captionAt(266).title).toBeCloseTo(.14, 5);
});
