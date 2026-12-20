import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { describe, expect, it, vi } from 'vitest';
import { frameCount } from '../../packages/engine/src/frames';
import type { SetupContext } from '../../packages/template-sdk/src/index';
import template from '../../packages/templates/stacking-tally/src/index';
import { applyPreset, defaultParams, parseManifest, sanitizeParams } from '../../packages/template-sdk/src/index';
import { frameTime } from '../../packages/templates/_lib/src/digit-slots';
import { refFrameAt, timeAtRef } from '../../packages/templates/_lib/src/ref-track';
import { overlayWindows } from '../../packages/templates/_lib/src/timing';
import { pickupFrames, poseAt, SEG, tallyAt, tallyVisible } from '../../packages/templates/stacking-tally/src/layout';

const { resolve } = createRequire(new URL('../../packages/engine/package.json', import.meta.url));
const THREE = await import(new URL('./three.module.js', pathToFileURL(resolve('three'))).href) as SetupContext['THREE'];
const parsed = parseManifest(JSON.parse(readFileSync(join(import.meta.dirname, '../../packages/templates/stacking-tally/manifest.json'), 'utf8')));
if (!parsed.ok) throw new Error(JSON.stringify(parsed));
const { params = [], presets = [] } = parsed.manifest;
const defaults = defaultParams(params, { locale: 'en' });
const win = overlayWindows(60, Number(defaults.inDuration), Number(defaults.hold), Number(defaults.outDuration));
const frame = (n: number) => refFrameAt(frameTime(n / 60, 60), win, SEG);
const value = (n: number) => tallyAt(frame(n), Number(defaults.start), Number(defaults.pieces));

describe('T-TPL-C152 拾物累加', () => {
  it('T-TPL-C152-1 原片默认到 64，任务稿的四个苹果到 6', () => {
    // 原片 112 从第 10 帧的 0 开始，第 42、43 帧均为 32。
    const expected = [...Array.from({ length: 33 }, (_, i) => i), ...Array.from({ length: 33 }, (_, i) => i + 32)];
    expect(Array.from({ length: 66 }, (_, i) => value(i + 10))).toEqual(expected);
    expect(value(104)).toBe(64);
    expect(tallyAt(75, 2, 4)).toBe(6);
    expect(tallyAt(75, 99, 99)).toBe(198);
  });

  it('T-TPL-C152-2 少量拾取和声音同步，倒拖回事件前恢复原值', () => {
    expect(pickupFrames(4)).toEqual([19, 35, 51, 67]);
    for (const [i, f] of pickupFrames(4).entries()) {
      expect([f - 1, f, f + 1, 100, f - 1].map((n) => tallyAt(frame(n), 2, 4))).toEqual([2 + i, 3 + i, 3 + i, 6, 2 + i]);
    }
    expect(pickupFrames(64)).toEqual(expect.arrayContaining([9, 16, 21, 26, 31, 36, 41, 46, 51, 56, 61, 66, 72, 75, 106]));
  });

  it('T-TPL-C152-3 双语预设加载，中段和末值随拾取数量变化', () => {
    expect(presets.map((p) => p.key)).toEqual(['standard', 'two-catches', 'four-apples']);
    for (const locale of ['zh-CN', 'en'] as const) {
      const takes = presets.map((p) => applyPreset(params, p, { locale }));
      for (const take of takes) expect(sanitizeParams(params, take)).toEqual(take);
      expect(takes[1]).toMatchObject({ start: 10, pieces: 2 });
      expect(takes[2]).toMatchObject({ item: 'minecraft:apple', start: 2, pieces: 4 });
      expect(takes.map((p) => [42, 75].map((f) => tallyAt(frame(f), Number(p.start), Number(p.pieces))))).toEqual([[32, 64], [11, 12], [4, 6]]);
    }
  });

  it('T-TPL-C152-4 六次收缩、漂移、提亮和换字均可跳时恢复', () => {
    for (const f of [19, 30, 39, 48, 56, 64]) {
      expect(poseAt(f).scale).toBeLessThan(Math.min(poseAt(f - 4).scale, poseAt(f + 4).scale));
    }
    expect(poseAt(32).y).toBeGreaterThan(poseAt(10).y);
    expect(poseAt(95).x).toBeLessThan(poseAt(32).x);
    expect(poseAt(59).light).toBeGreaterThan(poseAt(42).light);
    for (const f of [11, 20, 42, 43, 75].reverse()) {
      expect(value(f - 0.49)).toBe(value(f + 0.49));
      const changed = overlayWindows(30, 0.5, 3, 0.6);
      expect(refFrameAt(timeAtRef(f, changed, SEG), changed, SEG)).toBeCloseTo(f);
    }
    expect(win.duration * 60).toBeCloseTo(117);
    for (const n of [0, 109, 117]) expect(poseAt(frame(n)).scale).toBeCloseTo(0);
    expect(poseAt(frame(108)).scale).toBeGreaterThan(0);
  });

  it('T-TPL-C152-5 对齐弹入、六次回缩和第 59 帧亮度尖峰', () => {
    expect(frameCount(win.duration, 60)).toBe(118);
    expect(defaults).toMatchObject({ motionBlur: true, item: 'minecraft:emerald', font: { family: 'minecraft:default', shadow: true } });
    for (const [n, x, y, height] of [
      [5, 327.7, 177.9, 72], [10, 327.8, 175.8, 115.5], [25, 325.4, 170.6, 115.4],
      [48, 319.6, 173.1, 105.4], [64, 315.6, 180, 105.5], [107, 312.1, 187.9, 82],
    ] as const) {
      const p = poseAt(frame(n));
      expect(320 + p.x / 3).toBeCloseTo(x, 0);
      expect(180 - p.y / 3).toBeCloseTo(y, 0);
      expect(p.scale * 115).toBeCloseTo(height);
    }
    const topGreen = (n: number) => 110.025 * Math.pow(poseAt(frame(n)).greenGain / 1.39, 1 / 2.4) - 14.025;
    expect([10, 48, 58, 59, 60, 80, 103].map((n) => Math.round(topGreen(n)))).toEqual([96, 141, 200, 209, 198, 113, 96]);
  });

  it('T-TPL-C152-6 从模板入口回跳，读数、材质和投影不累积', async () => {
    const material = new THREE.MeshBasicMaterial();
    const gem = new THREE.Mesh(new THREE.BoxGeometry(), material);
    const effects = vi.fn();
    const layer = { scene: new THREE.Scene(), object: new THREE.Group(), setEffects: effects, dispose: vi.fn() };
    const single = vi.fn(() => gem);
    const instance = await template.setup({
      THREE, scene: new THREE.Scene(), params: { ...defaults, sound: null },
      stage: { width: 1080, height: 1920, fps: 60 },
      resources: { item: async () => ({ single }) },
      compositions: { create: () => layer },
      text: { create: ({ text }: { text: string }) => {
        const object = new THREE.Group();
        object.name = text;
        return { object, width: 63, setOpacity: vi.fn() };
      } },
    } as unknown as SetupContext);
    expect(single).toHaveBeenCalledWith({ view: 'gui' });
    expect(effects).toHaveBeenCalledWith(expect.objectContaining({ shadow: 0.55, shadowRadius: 47 }));
    expect(layer.scene.children[0]).toBe(gem);
    const glyphs = layer.scene.children[1]!.children;
    for (const n of [0, 10, 20, 42, 43, 59, 75, 117, 59, 10]) {
      instance.update(n / 60);
      expect(layer.object.visible).toBe(n > 0 && n < 109);
      if (!layer.object.visible) continue;
      expect(glyphs.filter((glyph) => glyph.visible).map((glyph) => glyph.name).join('')).toBe(`x${value(n)}`);
      expect(material.color.g).toBeCloseTo(poseAt(frame(n)).greenGain);
      expect(layer.object.position.y).toBeCloseTo(poseAt(frame(n)).y);
    }
    for (const t of [109 - .21875, 109, 109 + .21875, 108 + .21875, 109 - .21875]) {
      instance.update(t / 60);
      expect(layer.object.visible).toBe(Math.round(t) === 108);
    }
    instance.dispose?.();
    expect(layer.dispose).toHaveBeenCalledOnce();
    gem.geometry.dispose();
    material.dispose();
  });
});

it('T-TPL-C152-7 回缩轮廓、亮部色平衡和末次快门', () => {
  for (const [f, h] of [[38, 106.1], [45, 110.1], [46, 106.6], [57, 106.3], [62, 109.1]] as const) {
    const p = poseAt(frame(f));
    expect(Math.abs(p.scale * p.gemSize / 4 - h)).toBeLessThan(0.6);
  }
  expect(poseAt(59).redGain).toBeCloseTo(4.43);
  expect(poseAt(59).blueGain).toBeCloseTo(1.48);
  expect([108, 109, 117, 108].map((n) => tallyVisible(frame(n)))).toEqual([true, false, false, true]);
});
