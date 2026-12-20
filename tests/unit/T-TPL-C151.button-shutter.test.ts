import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { defaultParams, parseManifest, sanitizeParams } from '../../packages/template-sdk/src/index';
import { refDurations, refFrameAt, timeAtRef } from '../../packages/templates/_lib/src/ref-track';
import { transitionWindows } from '../../packages/templates/_lib/src/timing';
import { CUT, SEG, buttonPose, controlPlacement } from '../../packages/templates/button-shutter/src/layout';
import { HAND, HAND_UNIT, KEY, KEY_UNIT, SHADOW_STEPS, shadowAtlas, controlMask } from '../../packages/templates/button-shutter/src/shapes';

const parsed = parseManifest(JSON.parse(readFileSync(new URL('../../packages/templates/button-shutter/manifest.json', import.meta.url), 'utf8')));
if (!parsed.ok) throw new Error(JSON.stringify(parsed));
const manifest = parsed.manifest;
const defs = manifest.params!;

describe('T-TPL-C151 按键合幕', () => {
  it('T-TPL-C151-5 默认透明，满幕实底开关与颜色可独立设置', () => {
    const defaults = defaultParams(defs, { locale: 'en' });
    expect(defaults).toMatchObject({ solidBackdrop: false, backdropColor: '#929292' });
    const custom = { ...defaults, solidBackdrop: true, backdropColor: '#12AB34' };
    expect(sanitizeParams(defs, custom)).toEqual(custom);
  });
  it('T-TPL-C151-1 按下前未满幕，默认不显示文字，可另填目标', () => {
    expect(buttonPose(64.49).pressed).toBe(false);
    expect(buttonPose(64.49).sweep).toBeLessThan(1);
    expect(buttonPose(66).pressed).toBe(true);
    expect(buttonPose(66).sweep).toBe(1);
    expect(defaultParams(defs, { locale: 'zh-CN' }).target).toBe('');
    expect(defaultParams(defs, { locale: 'en' }).target).toBe('');
    expect(sanitizeParams(defs, { target: 'Depart' }).target).toBe('Depart');
    expect(sanitizeParams(defs, { target: '' }).target).toBe('');
  });
  it('T-TPL-C151-3 双语默认参数、时间段与第二套预设均合法', () => {
    expect(manifest.category).toBe('transition');
    for (const locale of ['zh-CN', 'en'] as const) {
      const p = defaultParams(defs, { locale });
      expect(p).toMatchObject(refDurations(SEG));
      for (const preset of manifest.presets!) {
        const values = { ...p, ...preset.params };
        expect(sanitizeParams(defs, values)).toEqual(values);
      }
    }
    expect(manifest.presets![1]!.params).toEqual({'keyGap': 28});
  });
  it('T-TPL-C151-4 不同帧率下，三段独立伸缩，剪辑点前后一帧仍处于满幕段', () => {
    for (const fps of [24, 30, 60]) {
      const win = transitionWindows(fps, 0.2, 0.11, 2.4, (CUT - SEG.inEnd) / (SEG.outStart - SEG.inEnd));
      expect(timeAtRef(CUT, win, SEG)).toBeCloseTo(win.cutTime);
      expect(refFrameAt(win.cutTime - 1 / fps, win, SEG)).toBeGreaterThanOrEqual(SEG.inEnd - 1e-6);
      expect(refFrameAt(win.cutTime + 1 / fps, win, SEG)).toBeLessThanOrEqual(SEG.outStart + 1e-6);
    }
  });
  it('T-TPL-C151-6 按键弹出和手形下压时，剪影外五像素的投影仍保持相近浓度', () => {
    for (const [rows, unit, scales] of [[KEY, KEY_UNIT, [.5, 1]], [HAND, HAND_UNIT, [.8, 1]]] as const) {
      const { width, height, pixels, pad } = shadowAtlas(rows, unit);
      const alpha = (scale: number, distance: number) => {
        const layer = Math.round(scale * SHADOW_STEPS);
        const x = pad + Math.floor((rows === KEY ? 11 : 17) * unit * scale + distance);
        const y = pad + Math.floor((rows === KEY ? 8.5 : 12.5) * unit * scale);
        return pixels[4 * (((layer + 1) * height - 1 - y) * width + x) + 3]!;
      };
      expect(alpha(0, 0)).toBe(0);
      for (const scale of scales) {
        expect(alpha(scale, 5)).toBeGreaterThan(30);
        expect(alpha(scale, 5)).toBeLessThan(55);
        expect(alpha(scale, 11)).toBeLessThan(8);
      }
    }
  });
  it('T-TPL-C151-7 下压跨越第 64 帧曝光，腕部在第 70 帧到达最高处再回弹', () => {
    const wrist = (f: number) => buttonPose(f).tipY + 22 * HAND_UNIT * buttonPose(f).hand;
    expect(wrist(63.75) - wrist(64.25)).toBeGreaterThan(5);
    for (const frame of [76, 69, 73, 67, 71, 68]) expect(wrist(frame)).toBeGreaterThan(wrist(70));
    expect(wrist(68)).toBeCloseTo(232.86, 1);
    expect(wrist(76)).toBeCloseTo(236.7, 0);
  });
  it('第 19 帧停稳，第 65–78 帧按亮，手指缩到八成后复位', () => {
    expect(buttonPose(19).scale).toBe(1);
    expect(buttonPose(40).tipY).toBe(176.25);
    expect(buttonPose(20)).toMatchObject({ tipX: 17.67, tipY: 243.16, hand: .635, angle: .138 });
    expect(buttonPose(38).angle).toBe(0);
    expect(buttonPose(CUT).tipY).toBeCloseTo(177.51);
    expect(buttonPose(123).alpha).toBeCloseTo(1 / 12);
    expect(buttonPose(124).alpha).toBe(0);
    expect([64,65,78,79].map(f => buttonPose(f).pressed)).toEqual([false,true,true,false]);
    expect(buttonPose(CUT).hand).toBeCloseTo(0.8);
    expect(buttonPose(82).hand).toBe(1);
    expect(buttonPose(123).scale).toBe(0);
  });
  it('T-TPL-C151-8 轮廓与键面按覆盖率分通道，手指白芯、指缝和透明外圈不重叠', () => {
    for (const hand of [false, true]) {
      const mask = controlMask(hand);
      const rows = hand ? HAND : KEY;
      expect(mask.width).toBe(hand ? 19 : 13);
      expect(mask.height).toBe(rows.length + 2);
      const cell = (x: number, y: number) => {
        const offset = 4 * ((y + 1) * mask.width + x + 1);
        return Array.from(mask.pixels.slice(offset, offset + 4));
      };
      for (let y = -1; y < mask.height - 1; ++y) {
        for (let x = -1; x < mask.width - 1; ++x) {
          const glyph = rows[y]?.[x];
          const filled = glyph && glyph !== ' ';
          const rgba = cell(x, y);
          expect(rgba.reduce((total, c) => total + c, 0)).toBe(filled ? 255 : 0);
          if (hand && filled) expect(rgba[glyph === '#' ? 0 : 1]).toBe(255);
        }
      }
      if (!hand) {
        expect(cell(0, 8)).toEqual([255, 0, 0, 0]);
        expect(cell(1, 8)).toEqual([0, 255, 0, 0]);
        expect(cell(2, 9)).toEqual([0, 0, 255, 0]);
        expect(cell(9, 8)).toEqual([0, 0, 0, 255]);
        expect(cell(10, 8)).toEqual([255, 0, 0, 0]);
      }
    }
  });
  it('T-TPL-C151-9 首尾整段曝光无残影，实拍指尖锚点、按亮和淡出与按键独立', () => {
    for (const offset of [-.49, 0, .49]) {
      expect(buttonPose(1 + offset).scale).toBe(0);
      expect(buttonPose(123 + offset).scale).toBe(0);
      expect(buttonPose(123 + offset).alpha).toBeGreaterThan(0);
      expect(buttonPose(124 + offset).alpha).toBe(0);
      for (const f of [64, 65, 78, 79]) expect(buttonPose(f + offset).pressed).toBe(f === 65 || f === 78);
    }
    const rest = controlPlacement(267, buttonPose(40));
    expect(320 + rest.left).toBeCloseTo(52.945, 3);
    expect(320 + rest.right + rest.tipX).toBeCloseTo(586.13, 2);
    expect(180 + rest.tipY).toBeCloseTo(176.115, 3);
    expect(180 + controlPlacement(267, buttonPose(68)).tipY).toBeCloseTo(177.23, 2);
    expect(controlPlacement(255, buttonPose(40)).tipX).toBe(rest.tipX);
    expect(buttonPose(117).alpha).toBeCloseTo(7 / 12, 8);
  });
});
