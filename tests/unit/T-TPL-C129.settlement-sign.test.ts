import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { defaultParams, parseManifest, sanitizeParams } from '../../packages/template-sdk/src/index';
import { refDurations, refFrameAt, timeAtRef } from '../../packages/templates/_lib/src/ref-track';
import { overlayWindows } from '../../packages/templates/_lib/src/timing';
import { lintel, signRows, SEG, pose, exitScale } from '../../packages/templates/settlement-sign/src/layout';

const parsed = parseManifest(JSON.parse(readFileSync(new URL('../../packages/templates/settlement-sign/manifest.json', import.meta.url), 'utf8')));
if (!parsed.ok) throw new Error(JSON.stringify(parsed));
const manifest = parsed.manifest;
const defs = manifest.params!;

describe('T-TPL-C129 聚落门楣', () => {
  it('T-TPL-C129-3 双语默认参数、时间段与第二套预设均合法', () => {
    expect(manifest.category).toBe('title');
    for (const locale of ['zh-CN', 'en'] as const) {
      const p = defaultParams(defs, { locale });
      expect(p).toMatchObject(refDurations(SEG));
      for (const preset of manifest.presets!) {
        const values = { ...p, ...preset.params };
        expect(sanitizeParams(defs, values)).toEqual(values);
      }
    }
    expect(manifest.presets![1]!.params).toEqual({'postWidth': 14});
  });
  it('T-TPL-C129-4 默认时间轴的事件和前后帧可按原片帧号逆向定位', () => {
    const d = refDurations(SEG);
    const win = overlayWindows(60, d.inDuration, d.hold, d.outDuration);
    for (const event of [12, 22, 41, 105, 119].reverse()) {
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
  it('逐帧轨迹、阅读段和收尾余量', () => {
    expect(pose(16,0,5).width).toBe(1.08);
    expect(pose(25,0,5).lower).toBe(1.27);
    expect(pose(60,4,5).tilt).toBe(0);
    expect(exitScale(SEG.outEnd)).toBe(0);
  });
  it('T-TPL-C129-1 长名先缩字再按字素分行，保留组合字',()=>{
    for(const width of [12,24,45]) {
      const beam=lintel(width);
      expect(beam.outer-beam.inner).toBe(width);
      expect(beam.inner).toBeGreaterThan(152/2+4);
      expect(beam.cap*1.08).toBeLessThan(180);
    }
    expect(signRows('汉'.repeat(16))).toHaveLength(1);
    const name='é'.repeat(19);
    expect(signRows(name)).toEqual(['é'.repeat(10),'é'.repeat(9)]);
    expect(signRows('汉'.repeat(40))).toEqual(['汉'.repeat(20),'汉'.repeat(20)]);
  });
});
