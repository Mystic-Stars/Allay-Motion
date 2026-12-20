import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { defaultParams, parseManifest, sanitizeParams } from '../../packages/template-sdk/src/index';
import { refDurations, refFrameAt, timeAtRef } from '../../packages/templates/_lib/src/ref-track';
import { overlayWindows } from '../../packages/templates/_lib/src/timing';
import { frameCount } from '../../packages/engine/src/frames';
import { SEG, pose, exitScale, goldPose, hinge, letterPose, sweepFrame } from '../../packages/templates/hinged-letterstage/src/layout';
import { slabLayout } from '../../packages/templates/hinged-letterstage/src/slabs';

const parsed = parseManifest(JSON.parse(readFileSync(new URL('../../packages/templates/hinged-letterstage/manifest.json', import.meta.url), 'utf8')));
if (!parsed.ok) throw new Error(JSON.stringify(parsed));
const manifest = parsed.manifest;
const defs = manifest.params!;

describe('T-TPL-C142 翻板字台', () => {
  it('T-TPL-C142-3 双语默认参数、时间段与第二套预设均合法', () => {
    expect(manifest.category).toBe('title');
    for (const locale of ['zh-CN', 'en'] as const) {
      const p = defaultParams(defs, { locale });
      expect(p).toMatchObject({ ...refDurations(SEG), headline: 'MINESHAFT', subtitle: 'CIVILISATION' });
      for (const preset of manifest.presets!) {
        const values = { ...p, ...preset.params };
        expect(sanitizeParams(defs, values)).toEqual(values);
      }
    }
    expect(manifest.presets![1]!.params).toEqual({'rebound': 0});
  });
  it('T-TPL-C142-4 默认时间轴的事件和前后帧可按原片帧号逆向定位', () => {
    const d = refDurations(SEG);
    const win = overlayWindows(60, d.inDuration, d.hold, d.outDuration);
    for (const event of [4, 7, 12, 18, 19, 26, 27, 37, 51, 144, 161, 171, 177].reverse()) {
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
  it('T-TPL-C142-1/2 中心先停，回弹开关不改变终态', () => {
    expect(hinge(52, 4, 9, 9).roll).toBeCloseTo(0, 8);
    expect(Math.abs(hinge(52, 8, 9, 9).roll)).toBeGreaterThan(.001);
    for (let i=0;i<9;i++) {
      expect(hinge(90,i,9,16)).toEqual(hinge(90,i,9,0));
      expect(hinge(90,i,9,16)).toMatchObject({pitch:0, yaw:0, roll:0, blend:1});
    }
    expect(pose(90).white).toBe(1);
  });
  it('第 12 帧右侧三字仍为独立翻板，左端比右端立起得早', () => {
    expect([6,7,8].map(i=>hinge(12,i,9,9).x)).toEqual([350,420,503]);
    expect(hinge(12,0,9,9).lift).toBeGreaterThan(hinge(12,8,9,9).lift);
    expect(hinge(12,0,9,9).pitch).toBeGreaterThan(hinge(12,8,9,9).pitch);
    expect(hinge(12,0,1,9)).toEqual(hinge(12,4,9,9));
    for (let i=1;i<9;i++) for (let f=4;f<=31;f+=.5) {
      expect(hinge(f,i,9,9).x).toBeGreaterThan(hinge(f,i-1,9,9).x);
    }
  });
  it('T-TPL-C142-5 第四到六帧右侧依次多一块，曝光内不产生大幅横拖', () => {
    for (const f of [4, 5, 6]) {
      for (const dt of [-7, -3, 0, 3, 7]) {
        const right = hinge(f + dt / 32, f + 1, 9, 9);
        expect(right.visible).toBe(true);
        expect(hinge(f + dt / 32, f + 2, 9, 9).visible).toBe(false);
        expect(Math.abs(right.x - hinge(f, f + 1, 9, 9).x)).toBeLessThan(1);
      }
    }
    for (let f = 3; f < 16; f += 1 / 32) expect(sweepFrame(f + 1 / 32)).toBeGreaterThanOrEqual(sweepFrame(f));
    expect(sweepFrame(27.125)).toBe(27.125);
  });
  it('T-TPL-C142-6 两行默认英文字面保留窄 I 和宽 M，各字间保留暗边', () => {
    for (const gold of [true, false]) {
      const row = slabLayout(gold);
      expect(row).toHaveLength(gold ? 12 : 9);
      expect(row[1]!.width).toBe(21);
      expect(row[0]!.width).toBe(gold ? 49 : 70);
      for (let i = 1; i < row.length; i++) {
        const left = row[i - 1]!, right = row[i]!;
        const gap = right.center - left.center - (left.width + right.width) / 2;
        expect(gap).toBeGreaterThan(2);
        expect(gap).toBeLessThan(6);
      }
    }
  });
  it('金字第 26 帧出现，37 帧达峰值，退场时单独测量两行宽度', () => {
    expect(pose(25).second).toBe(0);
    for (const [f,w] of [[26,82],[27,174],[29,360],[31,540],[37,604],[51,503],[90,552]] as const) {
      expect(pose(f).second*552).toBeCloseTo(w);
    }
    expect(exitScale(171)*552).toBeCloseTo(298);
    expect(pose(171).white*480).toBeCloseTo(254);
    expect(exitScale(177)).toBeGreaterThan(0);
    expect(exitScale(SEG.outEnd)).toBe(0);
  });
});

it('T-TPL-C142-7 首四帧留空，翻入、金字和提示音按零基原帧对齐，末帧透明', () => {
  const d = defaultParams(defs, { locale: 'en' });
  const win = overlayWindows(60, Number(d.inDuration), Number(d.hold), Number(d.outDuration));
  expect(frameCount(win.duration, 60)).toBe(180);
  for (let f = 0; f < 180; f++) expect(refFrameAt(f / 60, win, SEG)).toBeCloseTo(f, 8);
  for (const cue of [7, 27, 161]) expect(timeAtRef(cue, win, SEG) * 60).toBeCloseTo(cue, 8);
  for (const f of [0, 1, 2, 3 + 7 / 32]) {
    for (let i = 0; i < 9; i++) expect(letterPose(f, i, 9, 0, 9).visible).toBe(false);
  }
  expect(letterPose(4, 5, 9, 0, 9).visible).toBe(true);
  expect(letterPose(4, 6, 9, 0, 9).visible).toBe(false);
  expect(goldPose(25 + 7 / 32).visible).toBe(false);
  expect(goldPose(26).visible).toBe(true);
  const gold = goldPose(90);
  expect(180 - gold.y - 31 * gold.height).toBeCloseTo(184.232);
  expect(180 - gold.y + 31 * gold.height).toBeCloseTo(247.968);
  expect(goldPose(177).visible).toBe(true);
  expect(goldPose(179).visible).toBe(false);
  expect(letterPose(179, 0, 9, -198, 9).scale).toBe(0);
});
