import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { frameCount, frameTime, subframeTimes } from '../../packages/engine/src/frames';
import { defaultParams, parseManifest, sanitizeParams } from '../../packages/template-sdk/src/index';
import { refDurations, refFrameAt, timeAtRef } from '../../packages/templates/_lib/src/ref-track';
import { overlayWindows } from '../../packages/templates/_lib/src/timing';
import { SEG, bevelGain, highlight, pose } from '../../packages/templates/stepped-marquee/src/layout';
import { advance, gradientAt, lettering, letterTransform } from '../../packages/templates/stepped-marquee/src/lettering';

const parsed = parseManifest(JSON.parse(readFileSync(new URL('../../packages/templates/stepped-marquee/manifest.json', import.meta.url), 'utf8')));
if (!parsed.ok) throw new Error(JSON.stringify(parsed));
const manifest = parsed.manifest;
const defs = manifest.params!;

describe('T-TPL-C109 阶面题牌', () => {
  it('T-TPL-C109-3 双语默认参数、时间段与第二套预设均合法', () => {
    expect(manifest.category).toBe('title');
    for (const locale of ['zh-CN', 'en'] as const) {
      const p = defaultParams(defs, { locale });
      expect(p).toMatchObject({ ...refDurations(SEG), headline: 'HIGHLANDS', kicker: 'HARDCORE' });
      for (const preset of manifest.presets!) {
        const values = { ...p, ...preset.params };
        expect(sanitizeParams(defs, values)).toEqual(values);
      }
    }
    expect(manifest.presets![1]!.params).toEqual({'depth': 4});
  });
  it('T-TPL-C109-4 默认时间轴的事件和前后帧可按原片帧号逆向定位', () => {
    const d = refDurations(SEG);
    const win = overlayWindows(60, d.inDuration, d.hold, d.outDuration);
    for (const event of [16, 19, 27, 29, 35, 39, 49, 54, 59, 231, 233, 251, 255].reverse()) {
      for (const frame of [event + 1, event - 1, event]) {
        const index = frame + 1 - SEG.inStart;
        expect(timeAtRef(frame, win, SEG) * 60).toBeCloseTo(index);
        expect(refFrameAt(index / 60, win, SEG)).toBeCloseTo(frame);
      }
    }
  });
  it('T-TPL-C109-5 默认输出逐帧对应 0–258，空白帧不受快门污染', () => {
    const p = defaultParams(defs, { locale: 'en' });
    const win = overlayWindows(60, Number(p.inDuration), Number(p.hold), Number(p.outDuration));
    expect(frameCount(win.duration, 60)).toBe(259);
    expect(win.duration * 60).toBeCloseTo(258, 10);
    for (let i = 258; i >= 0; i--) {
      const frame = refFrameAt(frameTime(i, 60, win.duration), win, SEG);
      expect(frame).toBeCloseTo(i, 9);
      expect(timeAtRef(i, win, SEG) * 60).toBeCloseTo(i, 9);
    }
    for (const i of [0, 1, 2, 3, 256, 257, 258]) {
      const times = subframeTimes(i / 60, 8, 360, 60, win.duration);
      expect(times.every(t => !pose(refFrameAt(t, win, SEG)).visible)).toBe(true);
    }
    expect([5, 6, 7, 8].map(i => pose(i).headline.width)).toEqual([2.5, 5.5, 10, 15]);
    expect(pose(255).visible).toBe(true);
    for (const f of [18, 19]) {
      const samples = subframeTimes(f / 60, 8, 360, 60, win.duration);
      expect(samples.every(t => pose(refFrameAt(t, win, SEG)).showKicker === (f === 19))).toBe(true);
    }
  });
  it('T-TPL-C109-6 上下沿渐变、字距和逆向双行反光按实测方向变化', () => {
    expect([0, 4, 8].map(y => gradientAt(y, 8))).toEqual([0, .5, 1]);
    expect(advance('HIGHLANDS', 0, 6)).toBeGreaterThan(advance('HIGHLANDS', 3, 6));
    expect(advance('HARDCORE', 0, 6)).toBe(6);
    expect(highlight(26, false)).toBeLessThan(0);
    expect(highlight(100, false)).toBeCloseTo(307);
    expect(highlight(100, true)).toBeCloseTo(371);
    expect(highlight(120, true)).toBeCloseTo(225);
    expect(highlight(150, false)).toBeLessThan(0);
    for (let f = 86; f < 130; f++) {
      for (const lower of [false, true]) expect(highlight(f + 1, lower)).toBeLessThan(highlight(f, lower));
    }
    expect(bevelGain(26, true)).toBeLessThan(.13);
    expect(bevelGain(150, true)).toBe(1);
  });
  it('改变时长后仍按原片节拍换算', () => {
    const win = overlayWindows(30, 0.35, 2, 0.25);
    for (const frame of [SEG.inStart, SEG.inEnd, (SEG.inEnd + SEG.outStart) / 2, SEG.outStart, SEG.outEnd]) {
      expect(refFrameAt(timeAtRef(frame, win, SEG), win, SEG)).toBeCloseTo(frame);
    }
  });
  it('第 19 帧红字从左缘切入，第 29、39、49、59 帧交替回摆', () => {
    expect(pose(18).showKicker).toBe(false);
    expect(pose(19).showKicker).toBe(true);
    const start = pose(19).kicker;
    expect(start.x + start.width / 2).toBe(245);
    for (const [f,x,w] of [[29,475,248], [39,255,466], [49,336,247], [59,306,335], [88,314,311]] as const) {
      expect(pose(f).kicker).toEqual({x,y:211.5,width:w,height:48});
    }
    expect(pose(39).kicker.width).toBeGreaterThan(pose(38).kicker.width);
    expect(pose(39).kicker.width).toBeGreaterThan(pose(40).kicker.width);
  });
  it('上行先达到最高，再拉到最宽，前排高度不变', () => {
    const a = pose(25), b = pose(27);
    expect(a.headline.height).toBeGreaterThan(b.headline.height);
    expect(b.headline.width).toBeGreaterThan(a.headline.width);
    expect(b.headline.x - b.headline.width / 2).toBeCloseTo(30.5);
    expect(b.headline.y + b.headline.height / 2).toBe(188);
    expect(a.kicker.height).toBe(b.kicker.height);
  });
  it('默认方笔保留窄 I 和 O 孔，改字、换字体或改样式交给光栅接口', () => {
    const font = { family: 'embedded:default', bold: true };
    const top = lettering('HIGHLANDS', font)!;
    const bottom = lettering('HARDCORE', font)!;
    expect(top.map(g => g.w)).toEqual([6,2,5,6,5,5,6,5,5]);
    expect(bottom.map(g => g.w)).toEqual([6,5,5,5,5,5,5,5]);
    const [, a, r] = bottom;
    expect([a!.ink(2,4), a!.ink(2,5), a!.ink(2,6)]).toEqual([false,true,false]);
    expect([r!.ink(4,3), r!.ink(4,4), r!.ink(2,5)]).toEqual([false,true,false]);
    const o = bottom[5]!;
    expect([o.ink(1,3),o.ink(2,3),o.ink(3,3),o.ink(2,7),o.ink(2,8)]).toEqual([true,false,true,true,false]);
    expect(lettering('山谷', font)).toBeNull();
    for (const change of [{ family: 'minecraft:default' }, { bold: false }, { italic: true }, { underline: true }, { strikethrough: true }, { outline: '#ffffff' }]) {
      expect(lettering('HIGHLANDS', { ...font, ...change })).toBeNull();
    }
  });
  it('第 25–27 帧拉开字距时，后沿随实际字心向内收，左右对称且重采样一致', () => {
    for (const depth of [2,12,30]) {
      const samples = [25,26,27,26].map(f => {
        const { width, height } = pose(f).headline;
        const spacing = width / height;
        const rear = (center: number) => {
          const { x, slope, zSlope } = letterTransform(center, 42, spacing, depth);
          return (x - depth * (.91 * slope + zSlope)) / x;
        };
        expect(rear(12)).toBeCloseTo(rear(-12));
        expect(rear(12)).toBeCloseTo(1 - Math.min(.21, .0096 * depth));
        return letterTransform(12, 42, spacing, depth);
      });
      expect(samples[1]).toEqual(samples[3]);
      expect(samples[1]!.zSlope).toBeGreaterThan(samples[0]!.zSlope);
      expect(samples[2]!.zSlope).toBeGreaterThan(samples[1]!.zSlope);
    }
  });
  it('阅读段左右两端笔画的倾角与第 129 帧相符', () => {
    for (const [x, height, target] of [[-122,42,21.51],[-133,48,20.03]] as const) {
      const { slope } = letterTransform(x, height, 1, 12);
      expect(Math.abs(Math.atan(slope) * 180 / Math.PI - target)).toBeLessThan(1);
      expect(letterTransform(-x, height, 1, 12).slope).toBe(-slope);
    }
  });
  it('阅读段两行静止，退出前两行分别放大约 33% 和 10%', () => {
    const hold = pose(129), peak = pose(233);
    expect(hold).toEqual(pose(88));
    expect(hold).toEqual(pose(215));
    expect(peak.headline.width / hold.headline.width).toBeCloseTo(1.33, 2);
    expect(peak.kicker.width / hold.kicker.width).toBeCloseTo(1.10, 2);
    for (const key of ['headline', 'kicker'] as const) {
      expect(pose(255)[key].width).toBeGreaterThan(0);
      expect(pose(256)[key].width).toBe(0);
      for (let f = 256; f > 244; f -= .25) expect(pose(f)[key].width).toBeLessThan(pose(f - .25)[key].width);
    }
  });
});
