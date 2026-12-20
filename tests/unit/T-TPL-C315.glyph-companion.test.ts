import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { applyPreset, defaultParams, parseManifest, sanitizeParams } from '../../packages/template-sdk/src/index';
import { overlayWindows } from '../../packages/templates/_lib/src/timing';
import { refFrameAt, timeAtRef } from '../../packages/templates/_lib/src/ref-track';
import { bottomAt, captionBox, ICON_SIZE, LETTER_SIZE, SEG, WORD_SPACE } from '../../packages/templates/glyph-companion/src/layout';

const parsed = parseManifest(JSON.parse(readFileSync(join(import.meta.dirname, '../../packages/templates/glyph-companion/manifest.json'), 'utf8')));
if (!parsed.ok) throw new Error(JSON.stringify(parsed));
const { params = [], presets = [] } = parsed.manifest;
const d = defaultParams(params, { locale: 'en' });
const win = overlayWindows(60, Number(d.inDuration), Number(d.hold), Number(d.outDuration));

describe('T-TPL-C315 图文同行', () => {
  it('T-TPL-C315-1 字宽不影响图标尺寸与锚点', () => {
    const short = captionBox(40, 10), long = captionBox(500, 10);
    expect(long.iconX).toBe(short.iconX);
    expect(long.size).toBe(short.size);
    expect(long.width - short.width).toBe(460);
  });
  it('T-TPL-C315-2 空文字不留间距，图标居中', () => {
    expect(captionBox(0, 22)).toEqual(captionBox(0, 4));
    const box = captionBox(0, 10);
    expect(box.iconX).toBe(box.width / 2);
    expect(captionBox(100, 22).x - captionBox(100, 10).x).toBe(12);
  });
  it('T-TPL-C315-3 中英文预设通过清单校验，第二组参数生效', () => {
    for (const locale of ['zh-CN', 'en'] as const) {
      const takes = presets.map((p) => applyPreset(params, p, { locale }));
      for (const take of takes) expect(sanitizeParams(params, take)).toEqual(take);
      expect(takes[1]).toMatchObject({ gap: 22 });
    }
  });
  it('T-TPL-C315-4 默认帧号、变速与跳帧后的事件边界可重现', () => {
    expect(win.duration * 60).toBeCloseTo(389);
    const alt = overlayWindows(30, 0.6, 2, 0.9);
    for (const key of [7, 15, 26, 357, 381, 382]) for (const f of [key - 1, key, key + 1, key]) {
      expect(refFrameAt(f / 60, win, SEG)).toBeCloseTo(f);
      expect(refFrameAt(timeAtRef(f, alt, SEG), alt, SEG)).toBeCloseTo(f);
    }
    expect([6, 7, 8, 15, 26, 357, 380, 381, 382, 383, 7].map(bottomAt)).toEqual([-1, 10, 18, 42, 52, 52, 15, 8, 1, -8, 10]);
  });
});

it('T-TPL-C315-5 定格两词分别从 x56、186 起，底板保持 x4 至 x267', () => {
  const first = 34 * LETTER_SIZE;
  const box = captionBox(first + WORD_SPACE + 22 * LETTER_SIZE, 10);
  expect(box.width).toBe(264);
  expect(4 + box.x).toBe(56);
  expect(4 + box.x + first + WORD_SPACE).toBe(186);
  expect(4 + box.iconX).toBe(28);
  expect(ICON_SIZE * 12 / 16).toBe(24);
  expect([9, 12, 17, 358, 369, 374, 379].map(bottomAt)).toEqual([23.38, 35.24, 45.32, 51.21, 44.31, 36.46, 20.46]);
});
