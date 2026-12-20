import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { applyPreset, defaultParams, parseManifest, sanitizeParams } from '../../packages/template-sdk/src/index';
import { overlayWindows } from '../../packages/templates/_lib/src/timing';
import { refFrameAt, timeAtRef } from '../../packages/templates/_lib/src/ref-track';
import { letterLight, letterOpacity, trackingAt, SEG } from '../../packages/templates/tracking-tab/src/layout';

const parsed = parseManifest(JSON.parse(readFileSync(join(import.meta.dirname, '../../packages/templates/tracking-tab/manifest.json'), 'utf8')));
if (!parsed.ok) throw new Error(JSON.stringify(parsed));
const { params = [], presets = [] } = parsed.manifest;
const d = defaultParams(params, { locale: 'en' });
const win = overlayWindows(60, Number(d.inDuration), Number(d.hold), Number(d.outDuration));

describe('T-TPL-C281 指针名签', () => {
  it('T-TPL-C281-1 行程为零时尖端和名签始终静止', () => {
    for (const f of [12, 30, 60, 110, 200, 500]) {
      expect(trackingAt(f, f - 5, 0)).toMatchObject({ x: 206, y: 140, lagX: 0, lagY: 0, curl: 0 });
    }
  });
  it('T-TPL-C281-2 倒播只重算滞后位置，不改变当前箭头尖端', () => {
    const a = trackingAt(60, 55, 80);
    expect(a).toMatchObject({ x: 172, y: 196 });
    expect(trackingAt(200, 195, 80).y).toBe(243);
    expect(trackingAt(60, 55, 80)).toEqual(a);
    expect(trackingAt(60, 60, 80)).toMatchObject({ x: a.x, y: a.y, lagY: 0 });
    expect(a.lagY).toBeLessThan(0);
  });
  it('T-TPL-C281-3 中英文预设通过清单校验，第二组参数生效', () => {
    for (const locale of ['zh-CN', 'en'] as const) {
      const takes = presets.map((p) => applyPreset(params, p, { locale }));
      for (const take of takes) expect(sanitizeParams(params, take)).toEqual(take);
      expect(takes[1]).toMatchObject({ travel: 0, lag: 0 });
    }
  });
  it('T-TPL-C281-4 默认帧号、变速与跳帧后的事件边界可重现', () => {
    expect(win.duration * 60).toBeCloseTo(524);
    const alt = overlayWindows(30, 0.6, 2, 0.9);
    for (const key of [12, 29, 60, 70, 180, 472]) for (const f of [key - 1, key, key + 1, key]) {
      expect(refFrameAt(f / 60, win, SEG)).toBeCloseTo(f);
      expect(refFrameAt(timeAtRef(f, alt, SEG), alt, SEG)).toBeCloseTo(f);
    }
    expect(letterOpacity(8, 0, 7)).toBeGreaterThan(0);
    expect(letterOpacity(8, 6, 7)).toBe(0);
    expect([29, 470, 490, 524].map((f) => trackingAt(f, f, 80).red)).toEqual([1, 1, 0.515, 0]);
  });
  it('T-TPL-C281-5 先出三角再接箭杆，淡出分别控制遮盖与字面亮度', () => {
    const at = (f: number) => trackingAt(f, f - 4.8, 80);
    expect(at(41).curl).toBe(0);
    expect(at(42).curl).toBeGreaterThan(0);
    expect(at(60).angle).toBeCloseTo(107 * Math.PI / 180);
    expect(Math.abs(at(60).lagY)).toBeLessThan(1);
    expect(at(12).coverage).toBeCloseTo(.535);
    expect(at(500).coverage).toBeCloseTo(.525);
    expect(at(500).red).toBeLessThan(at(500).coverage);
    expect(letterLight(500)).toBeCloseTo(.143);
    expect(letterOpacity(1, 0, 7)).toBeGreaterThan(0);
    expect(at(523)).toMatchObject({ alpha: 0, coverage: 0, red: 0 });
    expect(letterOpacity(523, 0, 7)).toBe(0);
  });
});
