import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { defaultParams, parseManifest, sanitizeParams } from '../../packages/template-sdk/src/index';
import { refDurations, refFrameAt, timeAtRef } from '../../packages/templates/_lib/src/ref-track';
import { overlayWindows } from '../../packages/templates/_lib/src/timing';
import { frameCount, subframeTimes } from '../../packages/engine/src/frames';
import { blockRows, surface } from '../../packages/templates/settlement-sign/src/lettering';
import { lintel, signRows, SEG, pose, exitScale, CLEAR, exitLift, titleVisible, mottoPose, letterPosition } from '../../packages/templates/settlement-sign/src/layout';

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
    // 双端点计帧后，退出窗内沿 f120 尚有正文，下一帧才是原片的全透明终点。
    expect(SEG.outEnd).toBe(120);
    expect(exitScale(SEG.outEnd)).toBeCloseTo(.302, 8);
    expect(CLEAR).toBe(121);
    expect(exitScale(CLEAR)).toBe(0);
  });
  it('T-TPL-C129-5 首尾全快门透明，f1–120 逐帧双向对应，音效不晚一帧', () => {
    const p = defaultParams(defs, { locale: 'en' });
    expect(p).toMatchObject({ postWidth: 0, world: 'Inflow', motto: 'SMP' });
    const win = overlayWindows(60, Number(p.inDuration), Number(p.hold), Number(p.outDuration));
    expect(frameCount(win.duration, 60)).toBe(122);
    for (let i = 121; i >= 0; i--) {
      expect(refFrameAt(i / 60, win, SEG)).toBeCloseTo(i, 9);
      for (const t of subframeTimes(i / 60, 8, 360, 60, win.duration)) {
        expect(titleVisible(t, 60, win.duration)).toBe(i >= 1 && i <= 120);
      }
    }
    expect([12, 22, 119].map(f => Math.round(timeAtRef(f, win, SEG) * 60))).toEqual([12, 22, 119]);
    expect(exitLift(1)).toBe(0);
    expect(exitLift(0)).toBe(25);
    for (let i = 105; i <= CLEAR; i++) expect(exitScale(i)).toBeLessThan(exitScale(i - 1));
  });
  it('T-TPL-C129-6 前三个字同时展开，后三字错开三帧，金字依次下探', () => {
    for (const [i, first] of [1, 1, 1, 6, 9, 12].entries()) {
      expect(pose(first - 1, i, 6).size).toBe(0);
      expect(pose(first, i, 6).size).toBeGreaterThan(0);
      expect(pose(60, i, 6)).toMatchObject({ tilt: 0, flare: 0, size: 1, width: 1 });
    }
    expect(Math.abs(letterPosition(1, -139, .22) - letterPosition(1, -45, .22))).toBeLessThan(1);
    for (const [i, first] of [15, 18, 20].entries()) {
      expect(mottoPose(first - 1, i, 3).scale).toBe(0);
      expect(mottoPose(first, i, 3).scale).toBeGreaterThan(0);
      expect(mottoPose(60, i, 3)).toEqual({ scale: 1, x: 1, y: -55 });
    }
    expect(mottoPose(25, 0, 3).y).toBeLessThan(mottoPose(25, 2, 3).y);
  });
  it('T-TPL-C129-7 上下两行的背面相接，换字形样式回到资源栈', () => {
    const font = { family: 'embedded:default', bold: true };
    for (const ch of 'INFLOWSMP') {
      const rows = blockRows(ch, font)!;
      expect(rows).toHaveLength(5);
      expect(rows.every(row => row.length === rows[0]!.length)).toBe(true);
      expect(blockRows(ch, { ...font, bold: false })).toBeUndefined();
    }
    expect(blockRows('聚', font)).toBeUndefined();
    const front = surface(149.5, -31.5, 'main', false);
    const back = surface(149.5, -31.5, 'main', true);
    expect(back[0]).toBeLessThan(front[0]);
    expect(143.5 - back[1] + 5).toBe(202);
    expect(235 - surface(75, 20, 'motto', true)[1]).toBe(178);
    expect(235 - surface(75, -20, 'motto', false)[1]).toBe(255);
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
