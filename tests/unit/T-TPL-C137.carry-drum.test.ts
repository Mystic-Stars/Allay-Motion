import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import type { SetupContext } from '../../packages/template-sdk/src/index';
import { frameCount } from '../../packages/engine/src/frames';
import template from '../../packages/templates/carry-drum/src/index';
import { describe, expect, it } from 'vitest';
import { applyPreset, defaultParams, parseManifest, sanitizeParams } from '../../packages/template-sdk/src/index';
import { frameTime } from '../../packages/templates/_lib/src/digit-slots';
import { refFrameAt, timeAtRef } from '../../packages/templates/_lib/src/ref-track';
import { overlayWindows } from '../../packages/templates/_lib/src/timing';
import { digitPoseAt, haloAt, panelLayout, poseAt, readingAt, revealAt, SEG } from '../../packages/templates/carry-drum/src/layout';

const { resolve } = createRequire(new URL('../../packages/engine/package.json', import.meta.url));
const THREE = await import(pathToFileURL(resolve('three')).href) as SetupContext['THREE'];
const parsed = parseManifest(JSON.parse(readFileSync(join(import.meta.dirname, '../../packages/templates/carry-drum/manifest.json'), 'utf8')));
if (!parsed.ok) throw new Error(JSON.stringify(parsed));
const { params = [], presets = [] } = parsed.manifest;
const defaults = defaultParams(params, { locale: 'en' });
const win = overlayWindows(60, Number(defaults.inDuration), Number(defaults.hold), Number(defaults.outDuration));
const linear = (p: number) => p;
const frame = (n: number) => refFrameAt(frameTime(n / 60, 60), win, SEG);
const sequence = (a: number, b: number) => Array.from({ length: 144 }, (_, n) => readingAt(frame(n), a, b, linear));

describe('T-TPL-C137 进位滚轮', () => {
  it('T-TPL-C137-1 98 到 105 经过 99 和 100，前缀按最大位数排一次', () => {
    const values = sequence(98, 105);
    expect([...new Set(values)]).toEqual([98, 99, 100, 101, 102, 103, 104, 105]);
    const box = panelLayout(425, 175, 128);
    expect(box.prefixX + 128 + 36).toBe(box.digitsX - 425 / 2);
    expect(panelLayout(425, 175, 0)).toMatchObject({ width: 627.5, height: 290.5, digitsX: 0 });
  });

  it('T-TPL-C137-2 倒数单调且精确，相同端点保持不变', () => {
    const down = sequence(103, 97);
    expect(down.every((n, i) => i === 0 || n <= down[i - 1]!)).toBe(true);
    expect(down.at(-1)).toBe(97);
    expect(new Set(sequence(7, 7))).toEqual(new Set([7]));
    expect(readingAt(86, 0, 9999, linear)).toBe(9999);
  });

  it('T-TPL-C137-3 双语预设可加载，借位和跨百预设读数不同', () => {
    expect(presets.map((p) => p.key)).toEqual(['standard', 'borrow-down', 'cross-hundred']);
    for (const locale of ['zh-CN', 'en'] as const) {
      const takes = presets.map((p) => applyPreset(params, p, { locale }));
      for (const take of takes) expect(sanitizeParams(params, take)).toEqual(take);
      expect(takes.map((p) => [p.start, p.end])).toEqual([[0, 100], [103, 97], [98, 105]]);
      expect(takes[1]?.prefix).toBe(locale === 'en' ? 'Found' : '收集');
    }
  });

  it('T-TPL-C137-4 逐位换字，子帧和回跳不改变指定帧的读数', () => {
    const state = (n: number) => readingAt(frame(n), Number(defaults.start), Number(defaults.end), linear);
    const events = [8, 43, 52, 60, 69, 78, 86];
    expect(events.map((f) => [state(f - 1), state(f), state(f + 1)])).toEqual([
      [9, 10, 11], [49, 50, 51], [59, 61, 62], [69, 70, 71], [79, 80, 81], [89, 91, 92], [99, 100, 100],
    ]);
    for (const f of events.reverse()) {
      expect(state(f - 0.49)).toBe(state(f + 0.49));
      expect(timeAtRef(frame(f), win, SEG)).toBeCloseTo(f / 60);
    }
    expect(revealAt(8, 1)).toBeLessThan(revealAt(8, 0));
    expect(revealAt(18, 1)).toBeGreaterThan(1);
    expect([1, 2, 3, 5, 10, 17, 25, 39].map((f) => Number((poseAt(frame(f)).y / -3).toFixed(2)))).toEqual([70.5, 64.5, 58.5, 49, 30.5, 15, 5.4, 0]);
    expect([2, 3, 4].map((f) => poseAt(f).alpha)).toEqual([0.11, 0.18, 0.247]);
    expect([7, 8, 9, 18, 29].map((f) => revealAt(f, 1))).toEqual([0, 0.25, 0.41, 1.1, 1]);
    expect(poseAt(143).alpha).toBe(1);
    expect(poseAt(146).alpha).toBeCloseTo(0.643);
    expect(poseAt(148).alpha).toBeGreaterThan(0);
    for (const f of [0, 149, 162]) expect(poseAt(f).alpha).toBe(0);
    expect(frameCount(win.duration, 60)).toBe(163);
    expect(win.duration * 60).toBeCloseTo(162, 8);
  });

  it('T-TPL-C137-5 进位时数字和底板整体换字，首尾快门透明', async () => {
    for (const [width, height] of [[1920, 1080], [1080, 1920], [1080, 1080]] as const) {
      const scene = new THREE.Scene();
      const instance = await template.setup({
        THREE, scene, params: { ...defaults, sound: null }, stage: { width, height, fps: 60 },
        ease: { from: () => linear },
        text: { rasterize: () => ({ width: 5, height: 7, data: new Uint8Array(35).fill(1) }) },
      } as unknown as SetupContext);
      const root = scene.children[0]!;
      const panel = root.children[0];
      if (!(panel instanceof THREE.Mesh) || !(panel.material instanceof THREE.ShaderMaterial)) throw new Error('缺少计数牌');
      const uniforms = panel.material.uniforms;
      for (const n of [0, 0.49, 149, 162, 85, 86, 148, 2, 85, 86]) {
        instance.update(n / 60);
        expect(root.visible).toBe(n >= 2 && n < 149);
        if (!root.visible) continue;
        const places = Number(uniforms.places!.value);
        const digits = uniforms.digits!.value as Float32Array;
        expect(Array.from(digits.slice(0, places)).join('')).toBe(n === 2 ? '3' : n === 85 ? '99' : '100');
        expect(uniforms.fade!.value).toBeCloseTo(n === 2 ? 0.11 : n === 148 ? 0.346 : 1, 3);
        expect(root.position.y).toBeCloseTo(n === 2 ? -193.5 : 0);
        expect(root.position.x).toBeCloseTo(2.7);
        expect(uniforms.haloFade!.value).toBeCloseTo(haloAt(n), 3);
        const offsets = uniforms.offsets!.value as Float32Array;
        for (let i = 0; i < places; i++) {
          const pos = digitPoseAt(n, i);
          expect(offsets[2 * i]).toBeCloseTo(pos.x, 3);
          expect(offsets[2 * i + 1]).toBeCloseTo(pos.y, 3);
        }
      }
      instance.dispose?.();
    }
  });

  it('T-TPL-C137-6 弹入支点跟随字格，外晕在 f149 与底板一起消失', () => {
    expect(digitPoseAt(8, 1)).toEqual({ size: 0.25, x: 9, y: 27.9 });
    expect(digitPoseAt(18, 1).y).toBeCloseTo(-2.7, 6);
    for (const i of [0, 1, 2]) expect(digitPoseAt(86, i)).toEqual({ size: 1, x: 0, y: 0.9 });
    expect([85, 86, 143, 145, 149, 162].map(haloAt)).toEqual([1, 1.04, 1.04, 0.9, 0, 0]);
    expect(haloAt(145)).toBeGreaterThan(poseAt(145).alpha);
  });
});
