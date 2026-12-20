import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { applyPreset, defaultParams, parseManifest, sanitizeParams } from '../../packages/template-sdk/src/index';
import { noteAt, NOTE_SEG, popAt } from '../../packages/templates/_lib/src/note-heading';
import { refFrameAt, timeAtRef } from '../../packages/templates/_lib/src/ref-track';
import { overlayWindows } from '../../packages/templates/_lib/src/timing';
import { arrowAt, dashAt, headAt, pointOn, route } from '../../packages/templates/callout-direction/src/layout';

const parsed = parseManifest(JSON.parse(readFileSync(join(import.meta.dirname, '../../packages/templates/callout-direction/manifest.json'), 'utf8')));
if (!parsed.ok) throw new Error(JSON.stringify(parsed));
const { params = [], presets = [] } = parsed.manifest;
const d = defaultParams(params, { locale: 'en' });

describe('T-TPL-C144 指向路牌', () => {
  it('T-TPL-C144-1 四角与贴近文字的目标保持原坐标，起点碰框，弧线不穿过文字', () => {
    for (const [w, h] of [[640, 440], [440, 440], [440, 782]] as const) {
      for (const x of [0.05, 0.1, 0.35, 0.9, 0.95]) for (const y of [0.05, 0.1, 0.9, 0.95]) {
        const path = route(w, h, 263, 184, x, y, 50);
        expect(path.inside).toBe(false);
        expect(pointOn(path, 1)).toEqual({ x: w * x, y: h * y });
        const a = pointOn(path, 0);
        expect(Math.min(Math.abs(a.x - path.x), Math.abs(a.x - path.x - 263), Math.abs(a.y - path.y), Math.abs(a.y - path.y - 115))).toBeCloseTo(0);
        expect(Math.hypot(a.x - path.end.x, a.y - path.end.y)).toBeGreaterThanOrEqual(17.999);
        for (let i = 1; i <= 20; i++) {
          const q = pointOn(path, i / 20);
          expect(q.x <= path.x || q.x >= path.x + 263 || q.y <= path.y || q.y >= path.y + 115).toBe(true);
        }
      }
    }
  });
  it('T-TPL-C144-2 牌内箭头从标题下方开始，换边只移动牌子，不反排字序', () => {
    const path = route(640, 360, 263, 184, Number(d.targetX), Number(d.targetY), 24);
    expect(path.inside).toBe(true);
    expect(path.start.x).toBeCloseTo(100, 0);
    expect(path.start.y).toBeCloseTo(112, 0);
    expect(path.end.x).toBeCloseTo(36, 0);
    expect(path.end.y).toBeCloseTo(168, 0);
    for (let i = 0; i <= 20; i++) expect(pointOn(path, i / 20).y).toBeGreaterThan(111);
    expect(popAt(7, 0, 9)).toBeGreaterThan(popAt(7, 1, 9));
  });
  it('T-TPL-C144-3 左下预设移动真实终点，退场时同步淡出', () => {
    for (const locale of ['zh-CN', 'en'] as const) {
      const takes = presets.map((p) => applyPreset(params, p, { locale }));
      for (const take of takes) expect(sanitizeParams(params, take)).toEqual(take);
      expect(takes[1]).toMatchObject({ targetX: 0.18, targetY: 0.78 });
      const path = route(640, 440, 263, 184, Number(takes[1]!.targetX), Number(takes[1]!.targetY), 24);
      expect(pointOn(path, arrowAt(300).progress)).toEqual({ x: 640 * 0.18, y: 440 * 0.78 });
      expect(noteAt(599).fade).toBe(0);
    }
  });
  it('T-TPL-C144-4 箭镞晚于虚线，跳时可复现进场和淡出边界', () => {
    const win = overlayWindows(60, Number(d.inDuration), Number(d.hold), Number(d.outDuration));
    expect(win.duration * 60).toBeCloseTo(599);
    expect(arrowAt(12).progress).toBeGreaterThan(0);
    expect(arrowAt(14).tip).toBe(0);
    expect(arrowAt(15).tip).toBeGreaterThan(0);
    expect(arrowAt(19).tip).toBeCloseTo(1, 12);
    for (const f of [10, 11, 12, 18, 19, 20, 69, 70, 71, 578, 579, 595, 11]) {
      expect(refFrameAt(f / 60, win, NOTE_SEG)).toBeCloseTo(f);
      expect(refFrameAt(timeAtRef(f, win, NOTE_SEG), win, NOTE_SEG)).toBeCloseTo(f);
    }
  });
});

it('T-TPL-C144-5 箭镞在弯道中段淡入，三截虚线向前移，终点固定', () => {
  const path = route(640, 360, 263, 184, .056, .467, 24);
  expect(headAt(path, 14).opacity).toBe(0);
  const first = headAt(path, 15);
  expect(first.opacity).toBeCloseTo(.16);
  expect(first.head.x).toBeCloseTo(78, 0);
  expect(first.head.y).toBeCloseTo(155, 0);
  expect(headAt(path, 19).opacity).toBe(1);
  const parts = [0, 1, 2].map(i => dashAt(90, i, 3, true));
  for (let i = 0; i < 3; i++) {
    for (let f = 1; f <= 80; f++) {
      const prev = dashAt(f - 1, i, 3, true);
      const next = dashAt(f, i, 3, true);
      expect(next.start).toBeGreaterThanOrEqual(prev.start);
      expect(next.end).toBeGreaterThanOrEqual(prev.end);
      expect(next.start).toBeLessThanOrEqual(next.end);
    }
  }
  expect(parts[0]!.start).toBe(0);
  expect(parts[0]!.end).toBeLessThan(parts[1]!.start);
  expect(parts[1]!.end).toBeLessThan(parts[2]!.start);
  expect(parts[2]!.end).toBe(1);
  expect(pointOn(path, parts[1]!.end).x).toBeCloseTo(67, 0);
  expect(headAt(path, 90).head).toEqual(path.end);
  expect(headAt(path, 15)).toEqual(first);
});
