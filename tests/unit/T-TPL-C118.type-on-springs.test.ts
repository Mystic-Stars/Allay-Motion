import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { defaultParams, parseManifest, sanitizeParams } from '../../packages/template-sdk/src/index';
import { refDurations, refFrameAt, timeAtRef } from '../../packages/templates/_lib/src/ref-track';
import { overlayWindows } from '../../packages/templates/_lib/src/timing';
import { BASELINE, foot, launch, SEG, pose, exitScale, titleFrame } from '../../packages/templates/type-on-springs/src/layout';

const parsed = parseManifest(JSON.parse(readFileSync(new URL('../../packages/templates/type-on-springs/manifest.json', import.meta.url), 'utf8')));
if (!parsed.ok) throw new Error(JSON.stringify(parsed));
const manifest = parsed.manifest;
const defs = manifest.params!;

describe('T-TPL-C118 字块弹簧', () => {
  it('T-TPL-C118-3 双语默认参数、时间段与第二套预设均合法', () => {
    expect(manifest.category).toBe('title');
    for (const locale of ['zh-CN', 'en'] as const) {
      const p = defaultParams(defs, { locale });
      expect(p).toMatchObject(refDurations(SEG));
      for (const preset of manifest.presets!) {
        const values = { ...p, ...preset.params };
        expect(sanitizeParams(defs, values)).toEqual(values);
      }
    }
    expect(manifest.presets![1]!.params).toEqual({'stagger': 0, 'bounce': 38});
  });
  it('T-TPL-C118-4 默认时间轴的事件和前后帧可按原片帧号逆向定位', () => {
    const d = refDurations(SEG);
    const win = overlayWindows(60, d.inDuration, d.hold, d.outDuration);
    for (const event of [3, 14, 31, 55, 119].reverse()) {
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
    expect(pose(11,0,7,.05,28).spring).toBeGreaterThan(1.3);
    expect(pose(11,6,7,.05,28).spring).toBe(0);
    expect(pose(11,6,7,0,38)).toEqual(pose(11,0,7,0,38));
    expect(exitScale(SEG.outEnd)).toBe(0);
  });
  it('T-TPL-C118-1 连同背面轮廓始终落在同一底线',()=>{
    for(const f of [1,6,11,15,20,25,46]){
      const a=pose(f,0,7,.067,28);
      expect(a.y-foot*a.spring).toBeCloseTo(-foot);
    }
  });
  it('T-TPL-C118-2 零振幅仍错开出现且没有过冲或回缩',()=>{
    expect(pose(6,1,7,.067,0).spring).toBeLessThan(1);
    for(let f=6;f<50;f++)expect(pose(f,0,7,.067,0).spring).toBe(1);
  });
});

describe('T-TPL-C118 实拍对齐', () => {
  const p = defaultParams(defs, { locale: 'en' });
  const win = overlayWindows(60, Number(p.inDuration), Number(p.hold), Number(p.outDuration));
  it('T-TPL-C118-5 含时长终点 129 帧，原片帧号和输出帧号一一对应，f127 已收空', () => {
    expect(Math.ceil(win.duration * 60 - 1e-6) + 1).toBe(129);
    for (let f = 0; f < 129; f++) {
      const frame = refFrameAt(f / 60, win, SEG);
      expect(frame).toBeCloseTo(f, 8);
      for (const sub of [-.49, 0, .49]) {
        expect(titleFrame((f + sub) / 60, win.duration, 60, frame)).toBe(f >= 1 && f <= 126);
      }
    }
    expect(timeAtRef(3, win, SEG) * 60).toBeCloseTo(3, 8);
  });

  it('T-TPL-C118-6 六个可见字的首拍、上冲和收口宽度，空格占拍', () => {
    const at = (f: number, index: number) => pose(f, index, 7, Number(p.stagger), Number(p.bounce));
    for (const [i, f] of [[0, 1], [1, 3], [2, 7], [3, 12], [4, 16], [6, 25]] as const) {
      expect(at(f - 1, i).spring).toBe(0);
      expect(at(f, i).spring).toBeGreaterThan(0);
      expect(at(f + 1, i).spring).toBeGreaterThan(at(f, i).spring);
    }
    expect(launch(39, 40, .12)).toBe(26);
    expect(at(12, 0).spring).toBeGreaterThan(at(11, 0).spring);
    expect(at(12, 0).spring).toBeGreaterThan(at(13, 0).spring);
    expect(at(26, 0).spring).toBeLessThan(1);
    expect(at(80, 6)).toEqual({ spring: 1, breadth: 1, y: 0 });
    expect(BASELINE).toBe(210);
    expect([123, 124, 125, 126, 127].map(f => Math.round(340 * exitScale(f)))).toEqual([193, 147, 84, 38, 0]);
  });
});
