import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { defaultParams, parseManifest, sanitizeParams } from '../../packages/template-sdk/src/index';
import { refDurations, refFrameAt, timeAtRef } from '../../packages/templates/_lib/src/ref-track';
import { transitionWindows } from '../../packages/templates/_lib/src/timing';
import { CELL_SIZE, CUT, SEG, frontPosition, stair } from '../../packages/templates/single-block-slider/src/layout';

const parsed = parseManifest(JSON.parse(readFileSync(new URL('../../packages/templates/single-block-slider/manifest.json', import.meta.url), 'utf8')));
if (!parsed.ok) throw new Error(JSON.stringify(parsed));
const manifest = parsed.manifest;
const defs = manifest.params!;

describe('T-TPL-C320 方砖侧推', () => {
  it('T-TPL-C320-6 默认 59 帧保留两端空场，剪辑点、方块和音效同帧对齐', () => {
    const p = defaultParams(defs, { locale: 'en' });
    const win = transitionWindows(60, Number(p.inDuration), Number(p.hold), Number(p.outDuration));
    expect(Math.ceil(win.duration * 60 - 1e-6) + 1).toBe(59);
    expect(win.cutTime * 60).toBeCloseTo(37, 8);
    for (let f = 1; f <= 57; f++) {
      expect(refFrameAt(f / 60, win, SEG)).toBeCloseTo(f, 8);
    }
    expect(timeAtRef(43, win, SEG) * 60).toBeCloseTo(43, 8);
    expect(stair(refFrameAt(4 / 60, win, SEG)).front).toBeLessThan(0);
    expect(stair(refFrameAt(5 / 60, win, SEG)).front).toBeGreaterThan(0);
    expect(stair(refFrameAt(51 / 60, win, SEG)).front - 3 * CELL_SIZE).toBeLessThan(640);
    expect(stair(refFrameAt(52 / 60, win, SEG)).front - 3 * CELL_SIZE).toBeGreaterThan(640);
  });
  it('T-TPL-C320-5 默认透明，满幕实底开关与颜色可独立设置', () => {
    const defaults = defaultParams(defs, { locale: 'en' });
    expect(defaults).toMatchObject({ solidBackdrop: false, backdropColor: '#79553C', motionBlur: false, block: 'minecraft:dirt', dirtLighting: true });
    const custom = { ...defaults, solidBackdrop: true, backdropColor: '#12AB34', motionBlur: true, dirtLighting: false };
    expect(sanitizeParams(defs, custom)).toEqual(custom);
  });
  it('T-TPL-C320-3 双语默认参数、时间段与第二套预设均合法', () => {
    expect(manifest.category).toBe('transition');
    for (const locale of ['zh-CN', 'en'] as const) {
      const p = defaultParams(defs, { locale });
      expect(p).toMatchObject(refDurations(SEG));
      for (const preset of manifest.presets!) {
        const values = { ...p, ...preset.params };
        expect(sanitizeParams(defs, values)).toEqual(values);
      }
    }
    expect(manifest.presets![1]!.params).toEqual({'direction': 'right', 'depth': 40});
  });
  it('T-TPL-C320-4 不同帧率下，三段独立伸缩，剪辑点前后一帧仍处于满幕段', () => {
    for (const fps of [24, 30, 60]) {
      const win = transitionWindows(fps, 0.2, 0.11, 2.4, (CUT - SEG.inEnd) / (SEG.outStart - SEG.inEnd));
      expect(timeAtRef(CUT, win, SEG)).toBeCloseTo(win.cutTime);
      expect(refFrameAt(win.cutTime - 1 / fps, win, SEG)).toBeGreaterThanOrEqual(SEG.inEnd - 1e-6);
      expect(refFrameAt(win.cutTime + 1 / fps, win, SEG)).toBeLessThanOrEqual(SEG.outStart + 1e-6);
    }
  });
  it('T-TPL-C320-1 三排六条边按实际格距配准，顶部最后离开', () => {
    expect(stair(5).front).toBeCloseTo(.51);
    expect(stair(21).front).toBeCloseTo(114.33);
    expect(stair(22).front - CELL_SIZE).toBeCloseTo(6.43);
    expect(stair(29).front).toBeCloseTo(245.1);
    for (const [frame, left, inner, right, front] of [
      [37,104.15,224.67,345.36,465.98], [41,264.43,384.98,505.65,626.25],
    ] as const) {
      const x = stair(frame).front;
      for (const [i, edge] of [front, right, inner, left].entries()) {
        expect(Math.abs(x - i * CELL_SIZE - edge)).toBeLessThan(.1);
      }
    }
    expect(stair(51).front - 3 * CELL_SIZE).toBeCloseTo(636.96);
    for (let f = 4; f < 52; f++) expect(stair(f + 1).front).toBeGreaterThan(stair(f).front);
    expect(stair(37).wipe).toBe(0);
  });
  it('T-TPL-C320-2 竖、横、方画面都给最末一格留足退场距离', () => {
    for (const [width, height] of [[640,360],[360,640],[360,360]] as const) {
      const unit = CELL_SIZE * height / 360;
      expect(frontPosition(stair(4).front, width, unit)).toBeLessThan(-width / 2);
      expect(frontPosition(stair(52).front, width, unit) - 3 * unit).toBeGreaterThan(width / 2);
    }
  });
});
