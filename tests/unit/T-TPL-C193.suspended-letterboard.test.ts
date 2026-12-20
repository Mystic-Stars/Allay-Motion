import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { applyPreset, defaultParams, parseManifest, sanitizeParams } from '../../packages/template-sdk/src/index';
import { frameCount } from '../../packages/engine/src/frames';
import { overlayWindows } from '../../packages/templates/_lib/src/timing';
import { refFrameAt, timeAtRef } from '../../packages/templates/_lib/src/ref-track';
import { lengthenTail } from '../../packages/templates/suspended-letterboard/src/label';
import { BOARD, hangingAt, suspension, SEG } from '../../packages/templates/suspended-letterboard/src/layout';

const parsed = parseManifest(JSON.parse(readFileSync(join(import.meta.dirname, '../../packages/templates/suspended-letterboard/manifest.json'), 'utf8')));
if (!parsed.ok) throw new Error(JSON.stringify(parsed));
const { params = [], presets = [] } = parsed.manifest;
const d = defaultParams(params, { locale: 'en' });
const win = overlayWindows(60, Number(d.inDuration), Number(d.hold), Number(d.outDuration));

describe('T-TPL-C193 悬挂字牌', () => {
  it('T-TPL-C193-1 衰减摆动与过冲不移动两处悬点', () => {
    for (const side of [-1, 1]) for (const f of [30, 35, 44, 60, 160]) {
      const pose = hangingAt(f, 56, 9);
      const link = suspension(pose, BOARD.width, side);
      const anchor = 0.65 + side * 114.2;
      const still = suspension(hangingAt(f, 56, 0), BOARD.width, side);
      expect((link.x - link.dx / 2 - pose.drift) / pose.scale).toBeCloseTo(anchor);
      expect(link.x - link.dx / 2).toBeCloseTo(still.x);
      expect(link.y + link.dy / 2).toBeCloseTo(0);
      expect(link.x + link.dx / 2).toBeCloseTo(pose.x + anchor * pose.scale);
    }
  });
  it('T-TPL-C193-2 静挂时绳末仍接在板上，缩短绳长只抬高挂板', () => {
    const a = hangingAt(160, 56, 0), b = hangingAt(160, 32, 0);
    expect(a.x).toBe(b.x);
    expect(a.top - b.top).toBeCloseTo(12);
    const link = suspension(b, 360, 1);
    expect(link.y - link.dy / 2).toBeCloseTo(-b.top - 1);
  });
  it('T-TPL-C193-3 中英文预设通过清单校验，第二组参数生效', () => {
    for (const locale of ['zh-CN', 'en'] as const) {
      expect(defaultParams(params, { locale })).toMatchObject({ line: '100 Players', font: { family: 'minecraft:default' } });
      const takes = presets.map((p) => applyPreset(params, p, { locale }));
      for (const take of takes) expect(sanitizeParams(params, take)).toEqual(take);
      expect(takes[1]).toMatchObject({ swing: 0, rope: 32 });
    }
  });
  it('T-TPL-C193-4 默认帧号、变速与跳帧后的事件边界可重现', () => {
    expect(win.duration * 60).toBeCloseTo(622);
    expect(frameCount(win.duration, 60)).toBe(623);
    const alt = overlayWindows(30, 0.6, 2, 0.9);
    for (const key of [12, 27, 35, 44, 612, 620]) for (const f of [key - 1, key, key + 1, key]) {
      expect(refFrameAt(f / 60, win, SEG)).toBeCloseTo(f);
      expect(refFrameAt(timeAtRef(f, alt, SEG), alt, SEG)).toBeCloseTo(f);
    }
    const edge = (f: number) => {
      const pose = hangingAt(f, 56, 0);
      return Math.round((pose.top + pose.scale * BOARD.height) * 10) / 10;
    };
    expect([12, 27, 34, 35, 36, 44, 45, 46, 55, 311, 612, 619, 620, 35].map(edge))
      .toEqual([1.7, 89.3, 120.4, 122, 121.3, 94.2, 93.3, 93.7, 107.8, 101.3, 79.9, 13.8, -21, 122]);
    for (const [f, left, right] of [[26, 132.74, 504.99], [35, 145.02, 495.43], [45, 140.02, 505.32],
      [311, 139.26, 499.7], [380, 139.49, 499.8], [612, 138.56, 498.74]] as const) {
      const { x, scale } = hangingAt(f, 56, 0);
      expect(Math.abs(320 + x - BOARD.width * scale / 2 - left)).toBeLessThan(0.4);
      expect(Math.abs(320 + x + BOARD.width * scale / 2 - right)).toBeLessThan(0.4);
    }
  });
});

it('T-TPL-C193-5 延伸下伸笔画时保留字形的分叉和末笔，不改资源位图', () => {
  const raw = { width: 6, height: 8, data: Uint8Array.from({ length: 48 }, (_, i) => i) };
  const result = lengthenTail(raw);
  expect(result.height).toBe(9);
  expect(result.data.slice(0, 30)).toEqual(raw.data.slice(0, 30));
  expect(result.data.slice(30, 36)).toEqual(raw.data.slice(24, 30));
  expect(result.data.slice(36)).toEqual(raw.data.slice(30));
  expect(raw.data).toHaveLength(48);
  expect(lengthenTail(result)).toBe(result);
  const custom = { ...raw, width: 8 };
  expect(lengthenTail(custom)).toBe(custom);
});
