import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { describe, expect, it, vi } from 'vitest';
import { computeStage } from '../../packages/engine/src/stage';
import type { SetupContext } from '../../packages/template-sdk/src/index';
import template from '../../packages/templates/plain-tick/src/index';
import { applyPreset, defaultParams, parseManifest, sanitizeParams } from '../../packages/template-sdk/src/index';
import { labelStart } from '../../packages/templates/_lib/src/count-label';
import { frameTime } from '../../packages/templates/_lib/src/digit-slots';
import { refFrameAt, timeAtRef } from '../../packages/templates/_lib/src/ref-track';
import { overlayWindows } from '../../packages/templates/_lib/src/timing';
import { opacityAt, SEG, tickAt, TICKS } from '../../packages/templates/plain-tick/src/layout';

const parsed = parseManifest(JSON.parse(readFileSync(join(import.meta.dirname, '../../packages/templates/plain-tick/manifest.json'), 'utf8')));
if (!parsed.ok) throw new Error(JSON.stringify(parsed));
const { params = [], presets = [] } = parsed.manifest;
const defaults = defaultParams(params, { locale: 'en' });
const win = overlayWindows(60, Number(defaults.inDuration), Number(defaults.hold), Number(defaults.outDuration));
const frame = (n: number) => refFrameAt(frameTime(n / 60, 60), win, SEG);
const value = (n: number) => tickAt(frame(n), Number(defaults.start), Number(defaults.end));

describe('T-TPL-C313 素面计数', () => {
  it('T-TPL-C313-5 先合成再淡出，回跳时没有底板透字或透明度残留', async () => {
    const { resolve } = createRequire(new URL('../../packages/engine/package.json', import.meta.url));
    const THREE = await import(new URL('./three.module.js', pathToFileURL(resolve('three'))).href) as SetupContext['THREE'];
    const scene = new THREE.Scene();
    const handle = { enabled: true };
    const post = vi.fn<SetupContext['post']>(() => handle);
    const setOpacity = vi.fn<(value: number) => void>();
    const create = vi.fn<SetupContext['text']['create']>(() => ({ object: new THREE.Group(), width: 150, height: 175, setOpacity }));
    const instance = await template.setup({
      THREE, scene, post, stage: computeStage({ width: 640, height: 360, fps: 60 }),
      params: { ...defaults, unit: 'u' }, text: { create }, audio: { cue: vi.fn() },
    } as unknown as SetupContext);
    expect(post).toHaveBeenCalledTimes(1);
    const opacity = post.mock.calls[0]![1]!.groupOpacity!;
    const root = scene.children[0]!;
    const panel = root.children[0];
    if (!(panel instanceof THREE.Mesh) || !(panel.material instanceof THREE.MeshBasicMaterial)) throw new Error('缺少底板');
    for (const n of [0, 5, 10, 120, 135, 140, 145, 147, 135, 120, 5]) {
      instance.update(n / 60);
      const a = opacityAt(frame(n));
      expect(root.visible).toBe(a > 0);
      expect(handle.enabled).toBe(a > 0 && a < 1);
      expect(opacity.value).toBeCloseTo(a, 6);
      expect(panel.material.opacity).toBeCloseTo(163 / 255, 6);
    }
    expect(setOpacity.mock.calls.length).toBeGreaterThan(0);
    expect(setOpacity.mock.calls.every(([a]) => a === 1)).toBe(true);
    instance.dispose?.();
  });

  it('T-TPL-C313-1 起终值相同，全程读数不跳', () => {
    expect(new Set(Array.from({ length: 148 }, (_, i) => tickAt(frame(i), 99, 99)))).toEqual(new Set([99]));
  });

  it('T-TPL-C313-2 跨 9 到 10 时保持指定边或中点', () => {
    const values = [20, 21].map((f) => tickAt(frame(f), 9, 15));
    expect(values).toEqual([9, 10]);
    for (const v of values) {
      const width = String(v).length * 150;
      expect(labelStart(300, 300 - width, 'left')).toBe(-150);
      expect(labelStart(300, 300 - width, 'center') + width / 2).toBe(0);
      expect(labelStart(300, 300 - width, 'right') + width).toBe(150);
    }
  });

  it('T-TPL-C313-3 双语预设的单位、对齐和倒数', () => {
    expect(presets.map((p) => p.key)).toEqual(['standard', 'descending']);
    for (const locale of ['zh-CN', 'en'] as const) {
      const takes = presets.map((p) => applyPreset(params, p, { locale }));
      for (const take of takes) expect(sanitizeParams(params, take)).toEqual(take);
      expect(takes[1]).toMatchObject({ start: 15, end: 3, align: 'right', unit: locale === 'en' ? 'units' : '个' });
      expect(takes.map((p) => [51, 87].map((f) => tickAt(frame(f), Number(p.start), Number(p.end))))).toEqual([[50, 100], [9, 3]]);
    }
  });

  it('T-TPL-C313-4 原片 55 逐帧读数，跳时和子帧稳定，首尾透明', () => {
    expect(Array.from({ length: 72 }, (_, i) => value(15 + i))).toEqual([
      0, 1, 3, 4, 6, 7, 8, 10, 11, 13, 14, 15, 17, 18, 19, 21, 22, 24, 25, 26, 28, 29, 31, 32,
      33, 35, 36, 38, 39, 40, 42, 43, 44, 46, 47, 49, 50, 51, 53, 54, 56, 57, 58, 60, 61, 63, 64, 65,
      67, 68, 69, 71, 72, 74, 75, 76, 78, 79, 81, 82, 83, 85, 86, 88, 89, 90, 92, 93, 94, 96, 97, 99,
    ]);
    expect([86, 87, 88, 15, 87].map(value)).toEqual([99, 100, 100, 0, 100]);
    const changed = overlayWindows(24, 0.6, 2, 0.5);
    for (const f of TICKS) {
      expect(value(f - 0.49)).toBe(value(f + 0.49));
      expect(tickAt(refFrameAt(timeAtRef(f, changed, SEG), changed, SEG), 0, 100)).toBe(value(f));
    }
    expect(win.duration * 60).toBeCloseTo(147);
    expect([0, 1, 10, 128, 145, 147].map((n) => opacityAt(frame(n)).toFixed(3))).toEqual(['0.000', '0.047', '1.000', '1.000', '0.105', '0.000']);
  });
});
