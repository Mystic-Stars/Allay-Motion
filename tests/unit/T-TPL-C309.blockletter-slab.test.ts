import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { defaultParams, parseManifest, sanitizeParams } from '../../packages/template-sdk/src/index';
import { refDurations, refFrameAt, timeAtRef } from '../../packages/templates/_lib/src/ref-track';
import { frameCount } from '../../packages/engine/src/frames';
import { overlayWindows } from '../../packages/templates/_lib/src/timing';
import { SEG, pose, exitScale, faceAngle } from '../../packages/templates/blockletter-slab/src/layout';

const parsed = parseManifest(JSON.parse(readFileSync(new URL('../../packages/templates/blockletter-slab/manifest.json', import.meta.url), 'utf8')));
if (!parsed.ok) throw new Error(JSON.stringify(parsed));
const manifest = parsed.manifest;
const defs = manifest.params!;

describe('T-TPL-C309 厚体字坯', () => {
  it('T-TPL-C309-3 双语默认参数、时间段与第二套预设均合法', () => {
    expect(manifest.category).toBe('title');
    for (const locale of ['zh-CN', 'en'] as const) {
      const p = defaultParams(defs, { locale });
      expect(p).toMatchObject(refDurations(SEG));
      for (const preset of manifest.presets!) {
        const values = { ...p, ...preset.params };
        expect(sanitizeParams(defs, values)).toEqual(values);
      }
    }
    expect(manifest.presets![1]!.params).toEqual({'depth': 5, 'tilt': 4});
  });
  it('T-TPL-C309-4 默认时间轴的事件和前后帧可按原片帧号逆向定位', () => {
    const d = refDurations(SEG);
    const win = overlayWindows(60, d.inDuration, d.hold, d.outDuration);
    for (const event of [8, 24, 31, 57, 223].reverse()) {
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
  it('T-TPL-C309-1/4 挤出先成形，倾角回正，末段全部字一起收薄',()=>{
    expect(pose(8,0,1).depth).toBeLessThan(pose(12,0,1).depth);
    expect(faceAngle(31,10)).toBeCloseTo(-Math.PI/18);
    expect(Math.abs(faceAngle(56,22))).toBe(0);
    expect(Math.abs(faceAngle(31,0))).toBe(0);
    for(const f of [223,199,217,223]){
      expect(pose(f,0,7).depth).toBe(pose(f,6,7).depth);
    }
    expect(pose(223,0,7).depth).toBeLessThan(pose(217,0,7).depth);
  });
  it('逐帧轨迹、阅读段和收尾余量', () => {
    expect(pose(8,0,7).size).toBeGreaterThan(.9);
    expect(pose(8,0,7).height).toBeCloseTo(.7);
    expect(pose(24,6,7).height).toBeCloseTo(.7);
    expect(pose(12,0,7).height).toBe(1);
    expect(pose(8,0,7).opacity).toBeCloseTo(.12);
    expect(pose(23,6,7).opacity).toBe(0);
    expect(pose(24,6,7).opacity).toBeGreaterThan(0);
    expect(pose(43,6,7).y).toBe(-5);
    expect(pose(57,6,7).y).toBe(0);
    expect(exitScale(SEG.outEnd)).toBe(0);
  });
});

it('T-TPL-C309-5 默认 231 帧，七字同排，首字和末字按原帧起跳，尾部保留空场', () => {
  const p = defaultParams(defs, { locale: 'en' });
  expect(String(p.line)).toHaveLength(7);
  expect(String(p.line).endsWith('?')).toBe(true);
  const win = overlayWindows(60, Number(p.inDuration), Number(p.hold), Number(p.outDuration));
  expect(frameCount(win.duration, 60)).toBe(231);
  for (const f of [1, 7, 8, 12, 24, 31, 43, 199, 223, 227, 228, 229]) {
    expect(refFrameAt(f / 60, win, SEG)).toBeCloseTo(f, 9);
    expect(timeAtRef(f, win, SEG) * 60).toBeCloseTo(f, 9);
  }
  for (const [f, w] of [[210, 323], [215, 300], [221, 235], [223, 194], [225, 131], [226, 88], [227, 50]] as const) {
    expect(Math.abs(exitScale(f) * 340 - w)).toBeLessThan(1);
  }
  expect([228, 229, 230].map(exitScale)).toEqual([0, 0, 0]);
});

it('T-TPL-C309-6 首字先露淡影，其余字位不会一起提前出现', () => {
  expect(pose(2, 0, 7).opacity).toBe(0);
  expect(pose(6, 0, 7).opacity).toBeCloseTo(.047, 6);
  expect(pose(7, 0, 7).opacity).toBeCloseTo(.081, 6);
  for (let i = 1; i < 7; i++) expect(pose(7, i, 7).opacity).toBe(0);
});
