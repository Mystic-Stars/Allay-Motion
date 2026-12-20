import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { defaultParams, parseManifest, sanitizeParams } from '../../packages/template-sdk/src/index';
import { refDurations, refFrameAt, timeAtRef } from '../../packages/templates/_lib/src/ref-track';
import { overlayWindows } from '../../packages/templates/_lib/src/timing';
import { frameCount } from '../../packages/engine/src/frames';
import { boardAt, pageAt, route, SEG, pose, flap } from '../../packages/templates/accordion-atlas/src/layout';

const parsed = parseManifest(JSON.parse(readFileSync(new URL('../../packages/templates/accordion-atlas/manifest.json', import.meta.url), 'utf8')));
if (!parsed.ok) throw new Error(JSON.stringify(parsed));
const manifest = parsed.manifest;
const defs = manifest.params!;

describe('T-TPL-C182 手风琴折图', () => {
  it('T-TPL-C182-3 双语默认参数、时间段与第二套预设均合法', () => {
    expect(manifest.category).toBe('overlay');
    for (const locale of ['zh-CN', 'en'] as const) {
      const p = defaultParams(defs, { locale });
      expect(p).toMatchObject(refDurations(SEG));
      expect(p.showRoute).toBe(false);
      for (const preset of manifest.presets!) {
        const values = { ...p, ...preset.params };
        expect(sanitizeParams(defs, values)).toEqual(values);
      }
    }
    expect(manifest.presets![1]!.params).toEqual({ folds: 2, showRoute: true });
  });
  it('T-TPL-C182-4 默认时间轴的事件和前后帧可按原片帧号逆向定位', () => {
    const d = refDurations(SEG);
    const win = overlayWindows(60, d.inDuration, d.hold, d.outDuration);
    for (const event of [35, 86, 98, 130, 239].reverse()) {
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
    expect(pose(28).wood).toBe(-46);
    expect(pose(32).wood + 180).toBe(341);
    expect(pose(239).wood + 180).toBe(299);
    expect(pose(247).wood + 180).toBe(235);
    expect(pose(210).phase).toBe(pose(75).phase);
    expect(flap(91).bottom).toEqual([230,143]);
    expect(pose(35).swing).toBeGreaterThan(0);
    expect(pose(46).swing).toBeLessThan(0);
    expect(pose(86).x).toBe(-125);
    expect(flap(86).top).toEqual([-53,-132]);
    expect(flap(91).inside).toEqual([0,-46]);
    expect(flap(105).top).toEqual(flap(105).bottom);
    expect(pose(232).y).toBe(-29);
    expect(pose(105).x).toBe(0);
    expect(pose(86).fold).toBeGreaterThan(.9);
    expect(pose(109).fold).toBe(0);
    expect(pose(250).y).toBeLessThan(-100);
  });
  it('T-TPL-C182-1 轴上和最远两角的路线连续且不超出绘制容量',()=>{
    for(const x of [-240,0,240])for(const y of [-132,132]){
      const path=route(x,y);
      expect(path.length+3).toBeLessThan(512);
      expect(path.at(-1)!.x).toBeCloseTo(x);
      expect(path.at(-1)!.y).toBeCloseTo(y);
      for(let i=1;i<path.length;i++){
        expect(Math.abs(path[i]!.x-path[i-1]!.x)).toBeLessThan(2);
        expect(Math.abs(path[i]!.y-path[i-1]!.y)).toBeLessThan(2);
      }
    }
  });
});

it('T-TPL-C182-5 284 帧含两端，原片留白不裁掉，三声及相邻帧保持原序号', () => {
  const params = defaultParams(defs, { locale: 'en' });
  const win = overlayWindows(60, Number(params.inDuration), Number(params.hold), Number(params.outDuration));
  expect(frameCount(win.duration, 60)).toBe(284);
  for (let n = 0; n < 284; n++) {
    const f = refFrameAt(n / 60, win, SEG);
    expect(f).toBeCloseTo(n, 9);
    expect(boardAt(f).visible).toBe(n >= 22 && n <= 257);
    expect(pageAt(f).visible).toBe(n >= 79 && n <= 257);
  }
  for (const n of [35, 98, 239]) expect(timeAtRef(n, win, SEG) * 60).toBeCloseTo(n, 9);
});

it('T-TPL-C182-6 板缝缩放与纸页投影分别取样，退出时一起上移', () => {
  expect(boardAt(35).seam).toBeCloseTo(39.2);
  expect(boardAt(42).seam).toBeCloseTo(-3.45);
  expect(boardAt(75).period / 4).toBeCloseTo(74.3375);
  expect(boardAt(134).period / 4).toBeCloseTo(57.675);
  expect(pageAt(91)).toMatchObject({ x: -38.04, y: 29, magnification: 1.0692, tilt: .096 });
  expect(pageAt(105).x).toBeCloseTo(-7.1);
  expect(pageAt(130)).toMatchObject({ x: 0, y: 5, magnification: 1, tilt: 0 });
  const baseline = boardAt(134).seam - pageAt(134).y;
  for (const n of [257, 250, 239, 232, 212, 134, 239]) {
    expect(boardAt(n).seam - pageAt(n).y).toBeCloseTo(baseline, 8);
  }
});
