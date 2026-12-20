import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import type { SetupContext, TextOptions } from '../../packages/template-sdk/src/index';
import template from '../../packages/templates/difficulty-focus/src/index';
import { describe, expect, it } from 'vitest';
import { applyPreset, defaultParams, parseManifest, sanitizeParams } from '../../packages/template-sdk/src/index';
import { refFrameAt, timeAtRef } from '../../packages/templates/_lib/src/ref-track';
import { overlayWindows } from '../../packages/templates/_lib/src/timing';
import { focusAt, focusCaption, SEG, SOUNDS, stateAt } from '../../packages/templates/difficulty-focus/src/layout';

const parsed = parseManifest(JSON.parse(readFileSync(new URL('../../packages/templates/difficulty-focus/manifest.json', import.meta.url), 'utf8')));
if (!parsed.ok) throw new Error(JSON.stringify(parsed));
const { params = [], presets = [] } = parsed.manifest;
const d = defaultParams(params, { locale: 'en' });
const win = overlayWindows(60, Number(d.inDuration), Number(d.hold), Number(d.outDuration));

describe('T-TPL-C158 难度焦点', () => {
  it('T-TPL-C158-1 亮框不依赖字色，早于改字', () => {
    expect([55, 56, 57, 98, 99, 100, 56].map((f) => stateAt(f).hover)).toEqual([false, true, true, true, false, false, true]);
    expect(d.option2).toBe('Easy');
    expect(d.option3).toBe('Hardcore');
  });
  it('T-TPL-C158-2 单按钮撤框换字，指针随按压缩小，之后淡出', () => {
    expect(stateAt(98)).toEqual({ hover: true, changed: false });
    expect(stateAt(99)).toEqual({ hover: false, changed: true });
    expect(focusAt(99).width).toBeLessThan(focusAt(98).width);
    expect(focusAt(99).pointer.scale).toBeLessThan(focusAt(100).pointer.scale);
    expect(focusAt(105).pointer.alpha).toBeCloseTo(0.22);
    expect(focusAt(108).pointer.alpha).toBe(0);
    expect(SOUNDS).toEqual([4, 100, 162]);
  });
  it('T-TPL-C158-3 末档聚焦加粗轮廓，不压缩文字', () => {
    for (const locale of ['zh-CN', 'en'] as const) {
      const takes = presets.map((p) => applyPreset(params, p, { locale }));
      for (const take of takes) expect(sanitizeParams(params, take)).toEqual(take);
      expect(takes[1]).toMatchObject({ focus: 3, lineWidth: 5 });
      expect(takes[2]).toMatchObject({ showCursor: false, sound: null, moveSound: null });
    }
  });
  it('T-TPL-C158-4 文字晚于底板出现，缩放过冲，跳时复现事件相邻帧', () => {
    expect(win.duration * 60).toBeCloseTo(176);
    expect(focusAt(4).width).toBeGreaterThan(0);
    expect(focusAt(4).label).toBe(0);
    expect(focusAt(5).label).toBeGreaterThan(0);
    expect(focusAt(18).width).toBeGreaterThan(focusAt(38).width);
    const alt = overlayWindows(30, 0.8, 3, 0.2);
    for (const f of [47, 48, 49, 55, 56, 57, 98, 99, 100, 107, 108, 109, 99]) {
      expect(refFrameAt(f / 60, win, SEG)).toBeCloseTo(f);
      expect(refFrameAt(timeAtRef(f, alt, SEG), alt, SEG)).toBeCloseTo(f);
    }
  });
  it('T-TPL-C158-5 双语下四处投影显式开启，逐个关闭后不影响其他段落', () => {
    const keys = ['font', 'option1Font', 'option2Font', 'option3Font'];
    for (const locale of ['zh-CN', 'en'] as const) {
      const initial = defaultParams(params, { locale });
      for (const key of keys) {
        expect(initial[key]).toMatchObject({ family: 'embedded:default', shadow: true });
        const custom = sanitizeParams(params, { ...initial, [key]: { family: 'embedded:default', shadow: false } });
        for (const other of keys) expect(custom[other]).toMatchObject({ shadow: key !== other });
      }
    }
  });
  it('T-TPL-C158-6 清洗后的投影传到实际绘字调用，换字及末帧可乱序复现', async () => {
    const resolve = createRequire(new URL('../../packages/engine/package.json', import.meta.url)).resolve;
    const THREE = await import(new URL('./three.module.js', pathToFileURL(resolve('three'))).href) as SetupContext['THREE'];
    for (const shadow of [true, false]) {
      const scene = new THREE.Scene();
      const runs: { options: TextOptions; group: InstanceType<typeof THREE.Group> }[] = [];
      const cleaned = sanitizeParams(params, shadow ? d : { ...d, option2Font: { family: 'embedded:default', shadow } });
      const instance = await template.setup({
        THREE, scene, params: cleaned, stage: { width: 1920, height: 1080, fps: 60, pixelScale: 1 / 3 },
        resources: { texture: async () => null },
        text: { create(options: TextOptions) {
          const group = new THREE.Group();
          runs.push({ options, group });
          return { object: group, width: 24 * options.size, height: 8 * options.size, setOpacity() {} };
        } },
        audio: { cue() {} },
      } as unknown as SetupContext);
      try {
        expect(runs.map(r => r.options.text)).toEqual(['Difficulty:', 'Easy', 'Difficulty:', 'Hardcore']);
        for (const [i, run] of runs.entries()) {
          expect(run.options.font).toMatchObject({ family: 'embedded:default', shadow: i === 1 ? shadow : true });
          expect(run.options.size).toBe(15);
        }
        const visible = (frame: number) => {
          instance.update(frame / 60);
          const seen: string[] = [];
          scene.traverseVisible(obj => {
            for (const run of runs) if (obj === run.group) seen.push(String(run.options.text));
          });
          return seen;
        };
        for (const f of [88, 98.22, 99, 131, 98, 98.78, 88]) {
          expect(visible(f)).toEqual(['Difficulty:', f < 98.5 ? 'Easy' : 'Hardcore']);
        }
        expect(instance.duration * 60).toBeCloseTo(176, 9);
        for (const f of [0, .49, 175.51, 176]) {
          visible(f);
          expect(scene.children.some(o => o.visible)).toBe(false);
        }
        for (const f of [174, 175, 175.22, 1]) {
          visible(f);
          expect(scene.children.some(o => o.visible)).toBe(true);
        }
      } finally { instance.dispose?.(); }
    }
  });
  it('T-TPL-C158-7 按钮与字面独立过冲，原片第 175 帧仍有 43 像素宽的按钮', () => {
    expect(focusCaption(47, 24, 8)).toEqual({ left: -37.5, option: 13.5, fit: 1 });
    expect(focusCaption(47, 48, 8)).toEqual({ left: -49.5, option: 1.5, fit: 1 });
    expect(focusCaption(147, 150, 8).fit).toBeLessThan(.35);
    expect(focusCaption(0, 24, 8).left).toBe(focusCaption(0, 24, 8).option);
    expect(focusAt(80).width).toBeCloseTo(430.6);
    expect(focusAt(88).label).toBeCloseTo(272);
    expect(focusAt(99).width).toBeCloseTo(295.3);
    expect([47, 48, 107, 108].map(f => focusAt(f).pointer.alpha > 0)).toEqual([false, true, true, false]);
    expect([0, 174, 175, 176].map(f => focusAt(f).width)).toEqual([0, 91, 43, 0]);
    for (let frame = 0; frame <= 176; ++frame) {
      expect(refFrameAt(frame / 60, win, SEG)).toBeCloseTo(frame, 8);
    }
  });
});
