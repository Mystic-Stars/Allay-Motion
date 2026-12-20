import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { defaultParams, parseManifest, sanitizeParams } from '../../packages/template-sdk/src/index';
import { refDurations, refFrameAt, timeAtRef } from '../../packages/templates/_lib/src/ref-track';
import { overlayWindows } from '../../packages/templates/_lib/src/timing';
import { SEG, pose, exitScale, badgeSize, bevel, glass } from '../../packages/templates/guild-foundry/src/layout';

const parsed = parseManifest(JSON.parse(readFileSync(new URL('../../packages/templates/guild-foundry/manifest.json', import.meta.url), 'utf8')));
if (!parsed.ok) throw new Error(JSON.stringify(parsed));
const manifest = parsed.manifest;
const defs = manifest.params!;

describe('T-TPL-C145 公会铸牌', () => {
  it('T-TPL-C145-3 双语默认参数、时间段与第二套预设均合法', () => {
    expect(manifest.category).toBe('title');
    for (const locale of ['zh-CN', 'en'] as const) {
      const p = defaultParams(defs, { locale });
      expect(p).toMatchObject({ ...refDurations(SEG), guild:'UNBROKEN', tagline:'OFFICIAL', suffix:'RUN', badge:'' });
      for (const preset of manifest.presets!) {
        const values = { ...p, ...preset.params };
        expect(sanitizeParams(defs, values)).toEqual(values);
      }
    }
    expect(manifest.presets![1]!.params).toEqual({'depth': 3});
  });
  it('T-TPL-C145-4 默认时间轴的事件和前后帧可按原片帧号逆向定位', () => {
    const d = refDurations(SEG);
    const win = overlayWindows(60, d.inDuration, d.hold, d.outDuration);
    for (const event of [11, 16, 18, 20, 25, 26, 29, 35, 40, 47, 55, 90, 155, 171, 173, 176].reverse()) {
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
  it('T-TPL-C145-1/2 徽记默认留空，用户图按长边缩放至标语左侧',()=>{
    expect(badgeSize(256,64)).toEqual({width:22,height:5.5});
    expect(badgeSize(64,128)).toEqual({width:11,height:22});
  });
  it('主行上沿收窄，增加厚度不让背面向两侧漂移', () => {
    for(const center of [-215,215]){
      const {slope,back}=bevel(center);
      expect(Math.abs(center+slope*32.5)).toBeLessThan(Math.abs(center));
      for(const depth of [2,9,22])expect(-.79*depth*slope-depth*back).toBeCloseTo(0);
    }
    expect(pose(0,1,8).active).toBe(true);
    expect(pose(0,2,8).active).toBe(false);
    expect(pose(18,7,8).active).toBe(true);
  });
  it('蓝字先后从暗面下露出，在第 24 至 29 帧分别回弹',()=>{
    for (const i of [0,1,2]) {
      expect(glass(15+i*2,i,3).visible).toBe(false);
      expect(glass(16+i*2,i,3).visible).toBe(true);
      expect(glass(55,i,3).top).toBe(218);
      expect(glass(90,i,3)).toEqual(glass(55,i,3));
    }
    expect(glass(24,0,3).top).toBe(237);
    expect(glass(26,1,3).top).toBe(237);
    expect(glass(29,2,3).top).toBe(237);
    expect(glass(25,0,1)).toEqual(glass(25,1,3));
    expect(180+(glass(155,0,3).top+53-180)*exitScale(155)).toBeCloseTo(280.1);
  });
  it('逐帧轨迹、标语逐字显露、阅读段和收尾余量', () => {
    expect(pose(25,0,8).caption).toBe(0);
    expect(pose(26,0,8).caption).toBeGreaterThan(0);
    expect(pose(46,7,8).caption).toBe(0);
    expect(pose(47,7,8).caption).toBeGreaterThan(0);
    expect(pose(55,7,8)).toEqual(pose(138,7,8));
    expect(exitScale(155)).toBe(1.1);
    expect(exitScale(173)).toBe(.61);
    expect(exitScale(SEG.outEnd)).toBe(0);
  });
});

it('T-TPL-C145-5 首帧余量不后移翻字、蓝字和收尾', () => {
  const d = refDurations(SEG);
  const w = overlayWindows(60, d.inDuration, d.hold, d.outDuration);
  expect(w.duration * 60).toBeCloseTo(179);
  for (const frame of [1, 11, 16, 18, 20, 26, 47, 155, 173, 176, 177]) {
    expect(refFrameAt(frame / 60, w, SEG)).toBeCloseTo(frame, 8);
  }
  expect(pose(3, 2, 8).unfold).toBeCloseTo(371 - 490 / 16 - 320);
  expect(exitScale(177)).toBeCloseTo(.07);
  expect(exitScale(178)).toBe(0);
});
