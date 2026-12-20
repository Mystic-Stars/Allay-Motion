import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { defaultParams, parseManifest, sanitizeParams } from '../../packages/template-sdk/src/index';
import { refDurations, refFrameAt, timeAtRef } from '../../packages/templates/_lib/src/ref-track';
import { overlayWindows } from '../../packages/templates/_lib/src/timing';
import { SEG, pageVisible, pose, pinLabels, pinDrop, pinAlpha, contact } from '../../packages/templates/pinboard-places/src/layout';

import { paperDepth, terrainShade } from '../../packages/templates/pinboard-places/src/paper';

const parsed = parseManifest(JSON.parse(readFileSync(new URL('../../packages/templates/pinboard-places/manifest.json', import.meta.url), 'utf8')));
if (!parsed.ok) throw new Error(JSON.stringify(parsed));
const manifest = parsed.manifest;
const defs = manifest.params!;

describe('T-TPL-C272 地点图钉板', () => {
  it('T-TPL-C272-3 双语默认参数、时间段与第二套预设均合法', () => {
    expect(manifest.category).toBe('overlay');
    for (const locale of ['zh-CN', 'en'] as const) {
      const p = defaultParams(defs, { locale });
      expect(p).toMatchObject(refDurations(SEG));
      expect(p.count).toBe(5);
      const centers = [[188.6,128.2],[318.6,64.9],[452,133.3],[233.5,268.2],[403.5,268.2]];
      const pins = centers.map(([x, y], i) => {
        expect(p['name' + (i + 1)]).toBe(`POINT ${i + 1}`);
        const px = (Number(p['x' + (i + 1)]) - .5) * 470;
        const py = (Number(p['y' + (i + 1)]) - .5) * 289;
        expect(Math.abs(px + 320 - x!)).toBeLessThan(.25);
        expect(Math.abs(py + 180 - y!)).toBeLessThan(.15);
        return { x: px, y: py };
      });
      expect(pinLabels(pins)).toEqual(pins.map(({ x, y }) => ({ x, y: y - 19 })));
      for (const preset of manifest.presets!) {
        const values = { ...p, ...preset.params };
        expect(sanitizeParams(defs, values)).toEqual(values);
      }
    }
    expect(manifest.presets![1]!.params).toEqual({'count': 2, 'x1': 0.5, 'x2': 0.5, 'y1': 0.5, 'y2': 0.5});
  });
  it('T-TPL-C272-4 默认时间轴的事件和前后帧可按原片帧号逆向定位', () => {
    const d = refDurations(SEG);
    const win = overlayWindows(60, d.inDuration, d.hold, d.outDuration);
    expect(win.duration * 60).toBeCloseTo(265, 9);
    expect(1 + Math.round(win.duration * 60)).toBe(266);
    expect(SEG.inStart).toBe(1);
    expect(SEG.outEnd).toBe(264);
    for (const event of [57, 61, 65, 69, 73].reverse()) {
      for (const frame of [event + 1, event - 1, event]) {
        const index = frame + 1 - SEG.inStart;
        expect(timeAtRef(frame, win, SEG) * 60).toBeCloseTo(index);
        expect(refFrameAt(index / 60, win, SEG)).toBeCloseTo(frame);
      }
    }
  });
  it('改变时长后仍按原片节拍换算', () => {
    const win = overlayWindows(30, 0.35, 2, 0.25);
    for (const frame of [SEG.inStart, SEG.inEnd, (SEG.inEnd + SEG.outStart) / 2, SEG.outStart, SEG.outEnd]) {
      expect(refFrameAt(timeAtRef(frame, win, SEG), win, SEG)).toBeCloseTo(frame);
    }
  });
  it('按参考帧逐段定位，逆向跳帧不改变关键位置',()=>{
    expect(pose(13).y).toBe(132);
    expect(pose(50).y).toBe(0);
    expect(pose(256).y).toBe(85);
    expect(pose(262).y).toBe(276);
    for (const [i, f] of [57, 61, 65, 69, 73].entries()) {
      expect(contact(i)).toBe(f);
      expect(pose(f - 1).count).toBe(i);
      expect(pose(f).count).toBe(i + 1);
      expect(pinAlpha(f - 12, i)).toBe(0);
      expect(pinAlpha(f, i)).toBe(.49);
      expect(pinAlpha(f + 28, i)).toBe(1);
    }
  });
  it('T-TPL-C272-1/2 五个同点名称在阅读区内独立排布，不挪动地标',()=>{
    const centered = pinLabels(Array.from({length: 5}, () => ({x:0, y:0})));
    expect(centered.some(p => p.x < 0)).toBe(true);
    expect(centered.some(p => p.x > 0)).toBe(true);
    expect(new Set(centered.map(p => p.y)).size).toBeGreaterThanOrEqual(3);
    const points=Array.from({length:5},()=>({x:170,y:95}));
    const labels=pinLabels(points);
    expect(new Set(labels.map(p=>p.y)).size).toBeGreaterThanOrEqual(3);
    for(const [i,p] of labels.entries()){
      expect(pinDrop(contact(i), i)).toBe(-8.3);
      expect(pinDrop(contact(i) + 36, i)).toBeCloseTo(0, 10);
      expect(Math.abs(p.x)).toBeLessThanOrEqual(188);
      expect(Math.abs(p.y)).toBeLessThanOrEqual(131);
      expect(points[i]).toEqual({x:170,y:95});
      for(const q of labels.slice(i+1)) expect(Math.abs(p.x-q.x)>=99||Math.abs(p.y-q.y)>=21).toBe(true);
    }
  });
});

it('T-TPL-C272-5 第 1 帧露纸边，末两帧全空，四边缺口各自定位', () => {
  expect([0, 1, 263, 264, 265].map(pageVisible)).toEqual([false, true, true, false, false]);
  expect(pose(1).y + 13).toBe(356);
  expect(pose(263).y + 13).toBe(350);
  expect([55, 56, 66, 67].map(x => paperDepth(0, x))).toEqual([5, 10, 10, 5]);
  expect([327, 348, 379, 399].map(x => paperDepth(1, x))).toEqual([5, 5, 5, 5]);
  expect([84, 88, 126].map(y => paperDepth(2, y))).toEqual([10, 5, 0]);
  expect([265, 297].map(y => paperDepth(3, y))).toEqual([6, 0]);
  expect(terrainShade(139, 120, 48, 69, 53)).toEqual([56, 68, 55]);
  expect(terrainShade(317, 188, 203, 181, 143)).toEqual([203, 181, 143]);
});
