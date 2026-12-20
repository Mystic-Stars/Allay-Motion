import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { defaultParams, parseManifest, sanitizeParams } from '../../packages/template-sdk/src/index';
import { refDurations, refFrameAt, timeAtRef } from '../../packages/templates/_lib/src/ref-track';
import { transitionWindows } from '../../packages/templates/_lib/src/timing';
import { CUT, SEG, ICON_SIZE, backing, conveyor } from '../../packages/templates/conveyor-sweep/src/layout';

const parsed = parseManifest(JSON.parse(readFileSync(new URL('../../packages/templates/conveyor-sweep/manifest.json', import.meta.url), 'utf8')));
if (!parsed.ok) throw new Error(JSON.stringify(parsed));
const manifest = parsed.manifest;
const defs = manifest.params!;

describe('T-TPL-C229 列阵传送幕', () => {
  it('T-TPL-C229-5 默认透明，满幕实底开关与颜色可独立设置', () => {
    const defaults = defaultParams(defs, { locale: 'en' });
    expect(defaults).toMatchObject({ solidBackdrop: false, backdropColor: '#D99722' });
    const custom = { ...defaults, solidBackdrop: true, backdropColor: '#12AB34' };
    expect(sanitizeParams(defs, custom)).toEqual(custom);
  });
  it('T-TPL-C229-3 双语默认参数、时间段与第二套预设均合法', () => {
    expect(manifest.category).toBe('transition');
    for (const locale of ['zh-CN', 'en'] as const) {
      const p = defaultParams(defs, { locale });
      expect(p).toMatchObject(refDurations(SEG));
      for (const preset of manifest.presets!) {
        const values = { ...p, ...preset.params };
        expect(sanitizeParams(defs, values)).toEqual(values);
      }
    }
    expect(manifest.presets![1]!.params).toEqual({'lanes': 2, 'pitch': 80});
  });
  it('T-TPL-C229-4 不同帧率下，三段独立伸缩，剪辑点前后一帧仍处于满幕段', () => {
    for (const fps of [24, 30, 60]) {
      const win = transitionWindows(fps, 0.2, 0.11, 2.4, (CUT - SEG.inEnd) / (SEG.outStart - SEG.inEnd));
      expect(timeAtRef(CUT, win, SEG)).toBeCloseTo(win.cutTime);
      expect(refFrameAt(win.cutTime - 1 / fps, win, SEG)).toBeGreaterThanOrEqual(SEG.inEnd - 1e-6);
      expect(refFrameAt(win.cutTime + 1 / fps, win, SEG)).toBeLessThanOrEqual(SEG.outStart + 1e-6);
    }
  });
  it('T-TPL-C229-1/2 多行按舞台分高，每行错半个槽',()=>{
    for(const lanes of [2,4,8]) {
      const lead=conveyor(63,0,0,80,lanes);
      for(let i=1;i<lanes;i++){
        const pos=conveyor(63,0,i,80,lanes);
        expect(pos.x-lead.x).toBe((i%2)*40);
        expect(pos.y).toBeLessThan(360);
        expect(pos.y-lead.y).toBeCloseTo(i*360/lanes,0);
      }
    }
  });
  it('相邻槽错开 2 帧，第二道错半格，顶部停留后落回', () => {
    expect(conveyor(20,0,0,84).y).toBeCloseTo(89.94);
    expect(conveyor(20,7,0,84).y).toBeCloseTo(262.19);
    expect(conveyor(63,0,1,80).x-conveyor(63,0,0,80).x).toBe(40);
    expect(conveyor(63,0,0,80).y).toBeLessThan(0);
    expect(conveyor(108,7,0,84).y).toBeCloseTo(98.19);
    expect(conveyor(121,7,0,84).y).toBeCloseTo(244.81);
    expect(conveyor(127,7,0,84).y).toBeGreaterThan(400);
  });
  it('T-TPL-C229-6 八列的高光边界、顶部折返点与下落时刻', () => {
    for (let column = 0; column < 8; column++) {
      const at = (f: number) => conveyor(f + 2 * column, column, 0, 84);
      expect(at(20).x).toBeCloseTo(33.33 + column * 84);
      expect(at(20).y - ICON_SIZE * 5 / 16).toBeCloseTo(53.13, 1);
      expect(at(20).y + ICON_SIZE * 5 / 16).toBeCloseTo(126.75, 1);
      expect(at(38).y).toBeCloseTo(10.69);
      expect(at(55).y).toBeCloseTo(-8.51);
      expect(at(108).y).toBeCloseTo(263.38);
      expect(at(112).y).toBeCloseTo(371.06);
      for (let f = 2; f < 55; f++) expect(at(f).y).toBeGreaterThan(at(f + 1).y);
      for (let f = 55; f < 113; f++) expect(at(f).y).toBeLessThan(at(f + 1).y);
    }
  });
});

it('T-TPL-C229-7 八枚金锭走完原轨迹，空尾补至 f147，不平移剪辑或滑落声', () => {
  const p = defaultParams(defs, { locale: 'en' });
  const win = transitionWindows(60, Number(p.inDuration), Number(p.hold), Number(p.outDuration));
  expect(Math.round(win.duration * 60) + 1).toBe(148);
  expect(win.cutTime * 60).toBeCloseTo(63, 10);
  for (let f = 1; f <= 146; f++) {
    expect(refFrameAt(f / 60, win, SEG)).toBeCloseTo(f, 10);
    if (f >= 128) {
      expect(backing(f)).toBe(1);
      for (let j = 0; j < 8; j++) expect(conveyor(f, j, 0, 84).y - ICON_SIZE / 2).toBeGreaterThan(360);
    }
  }
  for (const f of [19, 63, 121, 127]) expect(timeAtRef(f, win, SEG) * 60).toBeCloseTo(f, 10);
  for (const f of [62, 63, 64]) expect(backing(f)).toBe(0);
  // 最后一枚仅在 f127 快门前半段掠过右下角。
  const top = (f: number) => conveyor(f, 7, 0, 84).y - ICON_SIZE * 6 / 16;
  expect(top(127 - 7 / 32)).toBeLessThan(360);
  expect(top(127)).toBeGreaterThan(360);
});
