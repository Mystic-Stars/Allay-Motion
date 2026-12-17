import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { applyPreset, defaultParams, parseManifest, sanitizeParams } from '../../packages/template-sdk/src/index';
import { parseUnifontOtf } from '../../packages/assets/src/index';
import { EMBEDDED_UNIFONT_FILE } from '../../apps/desktop/src/main/resources/fonts';
import { embeddedGlyphSource, rasterizeText } from '../../packages/engine/src/text';
import { overlayWindows } from '../../packages/templates/_lib/src/timing';
import { refFrameAt, timeAtRef } from '../../packages/templates/_lib/src/ref-track';
import { captionAt, captionFit, SEG } from '../../packages/templates/plain-game-caption/src/layout';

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
