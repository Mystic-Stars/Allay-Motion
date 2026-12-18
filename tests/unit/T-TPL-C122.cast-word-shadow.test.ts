import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { defaultParams, parseManifest, sanitizeParams } from '../../packages/template-sdk/src/index';
import { refDurations, refFrameAt, timeAtRef } from '../../packages/templates/_lib/src/ref-track';
import { overlayWindows } from '../../packages/templates/_lib/src/timing';
import { SEG, pose, exitScale, sideDepth } from '../../packages/templates/cast-word-shadow/src/layout';

const parsed = parseManifest(JSON.parse(readFileSync(new URL('../../packages/templates/cast-word-shadow/manifest.json', import.meta.url), 'utf8')));
if (!parsed.ok) throw new Error(JSON.stringify(parsed));
const manifest = parsed.manifest;
const defs = manifest.params!;

describe('T-TPL-C122 侧铸浮字', () => {
  it('T-TPL-C122-3 双语默认参数、时间段与第二套预设均合法', () => {
    expect(manifest.category).toBe('title');
    for (const locale of ['zh-CN', 'en'] as const) {
      const p = defaultParams(defs, { locale });
      expect(p).toMatchObject(refDurations(SEG));
      for (const preset of manifest.presets!) {
        const values = { ...p, ...preset.params };
        expect(sanitizeParams(defs, values)).toEqual(values);
      }
    }
    expect(manifest.presets![1]!.params).toEqual({'depth': 5, 'slant': 6});
  });
  it('T-TPL-C122-4 默认时间轴的事件和前后帧可按原片帧号逆向定位', () => {
    const d = refDurations(SEG);
    const win = overlayWindows(60, d.inDuration, d.hold, d.outDuration);
    for (const event of [6, 21, 36, 108, 123].reverse()) {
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
  it('T-TPL-C122-1 极限深度下侧壁和描边仍给 O 字腔留空', () => {
    for (const deg of [0,14,28]) {
      const angle=deg*Math.PI/180;
      const projection=sideDepth(32,deg)*(.79*Math.cos(angle)+Math.sin(angle));
      expect(projection+6.8).toBeLessThan(66*5/7*Math.cos(angle));
      expect(sideDepth(2,deg)).toBeLessThan(sideDepth(15,deg));
      expect(sideDepth(15,deg)).toBeLessThan(sideDepth(32,deg));
    }
  });
  it('逐帧轨迹、阅读段和收尾余量', () => {
    expect(pose(11,0,9).y).toBe(12);
    expect(pose(21,8,9).size).toBe(0);
    expect(pose(46,8,9).size).toBe(1);
    expect(exitScale(SEG.outEnd)).toBe(0);
  });
});
