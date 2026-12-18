import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { applyPreset, defaultParams, parseManifest, sanitizeParams } from '../../packages/template-sdk/src/index';
import { overlayWindows } from '../../packages/templates/_lib/src/timing';
import { refFrameAt, timeAtRef } from '../../packages/templates/_lib/src/ref-track';
import { hangingAt, suspension, SEG } from '../../packages/templates/suspended-letterboard/src/layout';

const parsed = parseManifest(JSON.parse(readFileSync(join(import.meta.dirname, '../../packages/templates/suspended-letterboard/manifest.json'), 'utf8')));
if (!parsed.ok) throw new Error(JSON.stringify(parsed));
const { params = [], presets = [] } = parsed.manifest;
const d = defaultParams(params, { locale: 'en' });
const win = overlayWindows(60, Number(d.inDuration), Number(d.hold), Number(d.outDuration));

describe('T-TPL-C193 悬挂字牌', () => {
  it('T-TPL-C193-1 衰减摆动与过冲不移动两处悬点', () => {
    for (const side of [-1, 1]) for (const f of [30, 35, 44, 60, 160]) {
      const pose = hangingAt(f, 56, 9);
      const link = suspension(pose, 360, side);
      expect(link.x - link.dx / 2).toBeCloseTo(side * 113.4);
      expect(link.y + link.dy / 2).toBeCloseTo(0);
      expect(link.x + link.dx / 2).toBeCloseTo(pose.x + side * 113.4 * pose.scale);
    }
  });
  it('T-TPL-C193-2 静挂时绳末仍接在板上，缩短绳长只抬高挂板', () => {
    const a = hangingAt(160, 56, 0), b = hangingAt(160, 32, 0);
    expect(a.x).toBe(b.x);
    expect(a.top - b.top).toBeCloseTo(12);
    const link = suspension(b, 360, 1);
    expect(link.y - link.dy / 2).toBeCloseTo(-b.top - 2);
  });
  it('T-TPL-C193-3 中英文预设通过清单校验，第二组参数生效', () => {
    for (const locale of ['zh-CN', 'en'] as const) {
      const takes = presets.map((p) => applyPreset(params, p, { locale }));
      for (const take of takes) expect(sanitizeParams(params, take)).toEqual(take);
      expect(takes[1]).toMatchObject({ swing: 0, rope: 32 });
    }
  });
  it('T-TPL-C193-4 默认帧号、变速与跳帧后的事件边界可重现', () => {
    expect(win.duration * 60).toBeCloseTo(622);
    const alt = overlayWindows(30, 0.6, 2, 0.9);
    for (const key of [12, 27, 35, 44, 612, 620]) for (const f of [key - 1, key, key + 1, key]) {
      expect(refFrameAt(f / 60, win, SEG)).toBeCloseTo(f);
      expect(refFrameAt(timeAtRef(f, alt, SEG), alt, SEG)).toBeCloseTo(f);
    }
    const edge = (f: number) => {
      const pose = hangingAt(f, 56, 0);
      return Math.round(pose.top + pose.scale * 77);
    };
    expect([12, 27, 35, 36, 44, 46, 612, 619, 620, 35].map(edge)).toEqual([2, 89, 122, 122, 94, 94, 80, 14, -8, 122]);
  });
});
