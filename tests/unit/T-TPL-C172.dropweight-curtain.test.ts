import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { defaultParams, parseManifest, sanitizeParams } from '../../packages/template-sdk/src/index';
import { refDurations, refFrameAt, timeAtRef } from '../../packages/templates/_lib/src/ref-track';
import { transitionWindows } from '../../packages/templates/_lib/src/timing';
import { CUT, SEG, RAIN, DROP_SIZE, dropY, heroY } from '../../packages/templates/dropweight-curtain/src/layout';

const parsed = parseManifest(JSON.parse(readFileSync(new URL('../../packages/templates/dropweight-curtain/manifest.json', import.meta.url), 'utf8')));
if (!parsed.ok) throw new Error(JSON.stringify(parsed));
const manifest = parsed.manifest;
const defs = manifest.params!;

describe('T-TPL-C172 坠物压幕', () => {
  it('T-TPL-C172-5 默认透明，满幕实底开关与颜色可独立设置', () => {
    const defaults = defaultParams(defs, { locale: 'en' });
    expect(defaults).toMatchObject({ solidBackdrop: false, backdropColor: '#200202' });
    const custom = { ...defaults, solidBackdrop: true, backdropColor: '#12AB34' };
    expect(sanitizeParams(defs, custom)).toEqual(custom);
  });
  it('T-TPL-C172-3 双语默认参数、时间段与第二套预设均合法', () => {
    expect(manifest.category).toBe('transition');
    for (const locale of ['zh-CN', 'en'] as const) {
      const p = defaultParams(defs, { locale });
      expect(p).toMatchObject(refDurations(SEG));
      for (const preset of manifest.presets!) {
        const values = { ...p, ...preset.params };
        expect(sanitizeParams(defs, values)).toEqual(values);
      }
    }
    expect(manifest.presets![1]!.params).toEqual({'impactLine': 0.83});
  });
  it('T-TPL-C172-4 不同帧率下，三段独立伸缩，剪辑点前后一帧仍处于满幕段', () => {
    for (const fps of [24, 30, 60]) {
      const win = transitionWindows(fps, 0.2, 0.11, 2.4, (CUT - SEG.inEnd) / (SEG.outStart - SEG.inEnd));
      expect(timeAtRef(CUT, win, SEG)).toBeCloseTo(win.cutTime);
      expect(refFrameAt(win.cutTime - 1 / fps, win, SEG)).toBeGreaterThanOrEqual(SEG.inEnd - 1e-6);
      expect(refFrameAt(win.cutTime + 1 / fps, win, SEG)).toBeLessThanOrEqual(SEG.outStart + 1e-6);
    }
  });
  it('T-TPL-C172-6 十六颗小心分别加减速，出画后不在边界停留', () => {
    expect(DROP_SIZE).toBe(90);
    expect(RAIN).toHaveLength(16);
    const first = RAIN[0]!;
    expect(dropY(first, 7)).toBeCloseTo(-39.7);
    expect(dropY(first, 15.5)).toBeCloseTo(194.8);
    for (const drop of RAIN) {
      for (let f = 7; f <= 68; f++) expect(dropY(drop, f + .25)).toBeGreaterThan(dropY(drop, f));
      expect(dropY(drop, 68)).toBeGreaterThan(360 + DROP_SIZE * Math.SQRT1_2);
    }
    const visible = RAIN.filter(drop => Math.abs(dropY(drop, 36) - 180) < 220);
    expect(visible.map(drop => [drop.x, dropY(drop, 36), drop.angle])).toEqual([
      [500, 244.6, 21], [322.8, 173.5, 11], [113.4, 138.2, -29],
    ]);
  });
  it('T-TPL-C172-7 大心从顶边露出，经过第 73 帧的峰值后减速退场', () => {
    expect(heroY(59)).toBe(-285);
    expect(heroY(68)).toBeCloseTo(44.5);
    expect(heroY(72)).toBeCloseTo(198.7);
    expect(heroY(CUT)).toBeCloseTo(236.9);
    expect(heroY(75)).toBeCloseTo(310.8);
    expect(heroY(87)).toBeCloseTo(643.7);
    expect(heroY(88)).toBeGreaterThan(648);
    for (let f = 59; f < 89; f++) expect(heroY(f + 1)).toBeGreaterThan(heroY(f));
  });
});
