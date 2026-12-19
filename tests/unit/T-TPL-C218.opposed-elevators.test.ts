import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { describe, expect, it } from 'vitest';
import { frameCount } from '../../packages/engine/src/frames';
import { applyPreset, defaultParams, parseManifest, sanitizeParams, type SetupContext } from '../../packages/template-sdk/src/index';
import template from '../../packages/templates/opposed-elevators/src/index';
import { flight, layout, SEG, SIDE, SLOTS } from '../../packages/templates/opposed-elevators/src/layout';
import { refDurations, refFrameAt } from '../../packages/templates/_lib/src/ref-track';
import { overlayWindows } from '../../packages/templates/_lib/src/timing';

const parsed = parseManifest(JSON.parse(readFileSync(new URL('../../packages/templates/opposed-elevators/manifest.json', import.meta.url), 'utf8')));
if (!parsed.ok) throw new Error(JSON.stringify(parsed));
const manifest = parsed.manifest;
const defs = manifest.params ?? [];
const defaults = defaultParams(defs, { locale: 'en' });
const win = overlayWindows(60, Number(defaults.inDuration), Number(defaults.hold), Number(defaults.outDuration));

const resolve = createRequire(new URL('../../packages/engine/package.json', import.meta.url)).resolve;
const THREE = await import(new URL('./three.module.js', pathToFileURL(resolve('three'))).href) as SetupContext['THREE'];

describe('C218 对向升降', () => {
  it('双语参数和预设合法，默认 147 帧含首末端点', () => {
    expect(manifest.id).toBe('allay.builtin.opposed-elevators');
    expect(manifest.category).toBe('overlay');
    for (const locale of ['zh-CN', 'en'] as const) {
      const values = defaultParams(defs, { locale });
      expect(sanitizeParams(defs, values)).toEqual(values);
      for (const preset of manifest.presets ?? []) {
        expect(applyPreset(defs, preset, { locale })).toMatchObject(preset.params);
      }
    }
    expect(defaults).toMatchObject(refDurations(SEG));
    expect(frameCount(win.duration, 60)).toBe(147);
    for (let n = 1; n < 146; n++) expect(refFrameAt(n / 60, win, SEG)).toBeCloseTo(n, 8);
  });

  it('T-TPL-C218-1 三件等尺寸在画外起落，在第 52、62、72 帧依次摆正', () => {
    expect(SIDE * 3).toBe(400);
    expect(SLOTS.map((s) => s.x * 3)).toEqual([504, 960, 1432]);
    for (const [i, peak] of [52, 62, 72].entries()) {
      const pose = (n: number) => flight(refFrameAt(n / 60, win, SEG) - SLOTS[i]!.delay)!;
      expect(pose(peak - 1).y).toBeGreaterThan(180);
      expect(pose(peak).y).toBeCloseTo(180, 6);
      expect(pose(peak).tilt).toBeCloseTo(0, 6);
      expect(pose(peak + 1).y).toBeGreaterThan(180);
      expect(pose(peak + 1).tilt).toBeGreaterThan(0);
    }
    expect(flight(5)!.y).toBeGreaterThan(360);
    expect(flight(20)!.y).toBeCloseTo(233.3, 0);
    expect(flight(117)!.y).toBeCloseTo(396.6, 1);
  });

  it('T-TPL-C218-2 三种画幅下，外件在展示时完整入画', () => {
    for (const [width, height] of [[1920, 1080], [1080, 1920], [1080, 1080]] as const) {
      for (const scale of [0.2, 1, 1.5]) {
        const { unit, side } = layout(width, height, scale);
        for (const slot of SLOTS) expect(Math.abs(slot.x - 320) * unit + side * 0.6).toBeLessThan(width / 2);
      }
    }
  });

  it('T-TPL-C218-3/4 实例按原片时刻触发提示音、转动钻石并可逆取帧，极限时长首尾透明', async () => {
    for (const duration of [null, 0.2, 3]) {
      const scene = new THREE.Scene();
      const cues: number[] = [];
      const pivots: InstanceType<typeof THREE.Scene>[] = [];
      const ids: string[] = [];
      const instance = await template.setup({
        THREE, scene,
        params: duration ? { ...defaults, inDuration: duration, hold: duration === 3 ? 12 : duration, outDuration: duration } : defaults,
        stage: { width: 640, height: 360, pixelScale: 1 / 3, fps: 60 },
        resources: { item: async (id: string) => {
          ids.push(id);
          return { kind: 'item', single: () => new THREE.Group() };
        } },
        compositions: { create() {
          const surface = new THREE.Scene();
          pivots.push(surface);
          return { scene: surface, object: new THREE.Group(), setEffects() {}, dispose() {} };
        } },
        audio: { cue(_id: string, time: number) { cues.push(time * 60); } },
      } as unknown as SetupContext);
      expect(instance.cutTime).toBeNull();
      expect(ids).toEqual(['minecraft:gold_ingot', 'minecraft:diamond', 'minecraft:iron_ingot']);
      for (const t of [0, 0.5 / 60, instance.duration - 0.5 / 60, instance.duration]) {
        instance.update(t);
        expect(scene.children.every((child) => !child.visible)).toBe(true);
      }
      if (!duration) {
        expect(cues.map(Math.round)).toEqual([4, 15, 24]);
        const at = (n: number) => {
          instance.update(n / 60);
          const gem = pivots[1]!.children[0]!;
          return [scene.children[1]!.position.y, gem.rotation.z, gem.scale.x];
        };
        const samples = [61, 62, 63].map(at);
        expect(at(30)[1]).toBeCloseTo(11.7 * Math.PI / 180, 2);
        expect(at(106)[0]).toBeCloseTo(-52.68, 1);
        expect([61, 62, 63].map(at)).toEqual(samples);
        expect(at(62)[2]).toBeCloseTo(400 / 3);
        // 最后可见帧按画面下沿量取。随后模型仍在移动，不能靠提前隐藏模拟出画。
        for (const [slot, last] of [118, 128, 138].entries()) {
          const layer = scene.children[slot]!;
          const pivot = pivots[slot]!.children[0]!;
          for (const [delta, center, angle] of [[-1, 396.6, 30.3], [0, 410.4, 31.6], [1, 427.4, 33]] as const) {
            instance.update((last + delta) / 60);
            expect(layer.visible).toBe(true);
            expect(180 - layer.position.y).toBeCloseTo(center, 5);
            expect(-pivot.rotation.z * 180 / Math.PI).toBeCloseTo(angle, 5);
            expect(pivot.scale.x).toBeCloseTo(400 / 3, 6);
          }
          instance.update((last + 7) / 60);
          expect(layer.visible).toBe(false);
          instance.update(last / 60);
          expect(layer.visible).toBe(true);
          expect(180 - layer.position.y).toBeCloseTo(410.4, 5);
        }
      }
      instance.dispose?.();
    }
  });
});
