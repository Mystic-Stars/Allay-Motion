// T-TPL-C197 物品背光片。用输出帧时刻取样，确保端点计数与实际播放一致。
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { describe, expect, it, vi } from 'vitest';
import { frameCount } from '../../packages/engine/src/frames';
import { applyPreset, defaultParams, parseManifest, sanitizeParams, type SetupContext } from '../../packages/template-sdk/src/index';
import { overlayWindows } from '../../packages/templates/_lib/src/timing';
import template from '../../packages/templates/halo-backplate/src/index';
import { appearAt, DISC_DIAMETER, exitAt, itemAt, poseAt } from '../../packages/templates/halo-backplate/src/layout';

const path = new URL('../../packages/templates/halo-backplate/manifest.json', import.meta.url);
const parsed = parseManifest(JSON.parse(readFileSync(path, 'utf8')));
if (!parsed.ok) throw new Error(JSON.stringify(parsed));
const manifest = parsed.manifest;
const defs = manifest.params!;
const defaults = defaultParams(defs, { locale: 'en' });
const win = overlayWindows(60, Number(defaults.inDuration), Number(defaults.hold), Number(defaults.outDuration));
const resolve = createRequire(new URL('../../packages/engine/package.json', import.meta.url)).resolve;
const THREE = await import(pathToFileURL(resolve('three')).href) as SetupContext['THREE'];

describe('T-TPL-C197 物品背光片', () => {
  it('双语默认参数和预设都可装载，首尾均计入时长', () => {
    expect(manifest.id).toBe('allay.builtin.halo-backplate');
    expect(manifest.category).toBe('overlay');
    for (const locale of ['zh-CN', 'en'] as const) {
      const values = defaultParams(defs, { locale });
      expect(sanitizeParams(defs, values)).toEqual(values);
      expect(values.sound).toBe('minecraft:entity.item.pickup');
    }
    const keys = new Set(defs.map(d => d.key));
    for (const preset of manifest.presets!) {
      for (const key of Object.keys(preset.params)) expect(keys.has(key)).toBe(true);
    }
    expect(frameCount(win.duration, 60)).toBe(284);
  });

  const at = (n: number) => poseAt(n / 60, win, Number(defaults.overshoot));

  it('T-TPL-C197-1 圆片与弩错峰回弹，弩先收起，圆片最后消失', () => {
    expect(at(1).disc).toBe(0);
    expect(at(2).disc * DISC_DIAMETER).toBeCloseTo(21);
    expect(at(12).item).toBe(0);
    expect(at(13).item).toBeCloseTo(0.268);
    expect(at(19).disc).toBeLessThan(at(20).disc);
    expect(at(20).disc * DISC_DIAMETER).toBeCloseTo(216);
    expect(at(21).disc).toBeLessThan(at(20).disc);
    expect(at(24).item).toBeGreaterThan(at(24).disc);
    expect(at(25).item).toBeGreaterThan(at(24).item);
    expect(at(25).item).toBeGreaterThan(at(26).item);
    expect(at(30).disc * DISC_DIAMETER).toBeCloseTo(177.6);
    expect(at(34).item).toBeCloseTo(0.938);
    expect(at(39).disc * DISC_DIAMETER).toBeCloseTo(192);
    expect(at(120)).toMatchObject({ item: 1, disc: 1 });
    expect(at(245).item).toBeCloseTo(1.048);
    expect(at(268).item).toBeCloseTo(0.235);
    expect(at(269).item).toBe(0);
    expect(at(269).disc * DISC_DIAMETER).toBeCloseTo(108);
    expect(at(275).disc).toBeGreaterThan(0);
    expect(at(276).disc).toBe(0);
    expect(poseAt(20 / 60, win, 0).disc).toBe(1);
    expect(poseAt(25 / 60, win, 0).item).toBe(1);
    expect(appearAt(win)).toBeCloseTo(2 / 60, 8);
    expect(itemAt(win)).toBeCloseTo(13 / 60, 8);
    expect(exitAt(win)).toBeCloseTo(267 / 60, 8);
  });

  it('T-TPL-C197-2 底片颜色、绿色预设和真实物品默认值', () => {
    const presets = manifest.presets!;
    expect(presets.map(p => p.key)).toEqual(['standard', 'emerald']);
    expect(defaults).toMatchObject({
      topColor: '#8B0082', bottomColor: '#3C0C3C', rimColor: '#ED1FF2',
      item: 'minecraft:crossbow', textureStrength: 1,
    });
    expect(applyPreset(defs, presets[1]!, { locale: 'en' })).toMatchObject({
      topColor: '#1F9E3A', bottomColor: '#0C3B17', rimColor: '#5CFF7A',
    });
  });

  it('T-TPL-C197-3 时长与帧率改变后保留首尾透明余量，急速弹出和收起时边缘变软', () => {
    for (const w of [win, overlayWindows(24, 0.2, 0.2, 0.2), overlayWindows(30, 3, 12, 3)]) {
      for (const t of [0, w.in.start, w.out.end, w.duration]) {
        expect(poseAt(t, w, 0.157)).toMatchObject({ disc: 0, item: 0 });
      }
    }
    expect(at(13).softness).toBeGreaterThan(at(20).softness);
    expect(at(19).itemBlur).toBeGreaterThan(at(25).itemBlur);
    expect(at(270).softness).toBeGreaterThan(at(245).softness);
  });

  it('T-TPL-C197-4 实际场景的三画幅尺寸、物品模型、侧光遮罩和跳帧复现', async () => {
    for (const [width, height] of [[1920, 1080], [1080, 1920], [1080, 1080]] as const) {
      const layer = () => ({
        object: new THREE.Group(), scene: new THREE.Scene(), setEffects: vi.fn(),
        setMatte: vi.fn(), dispose: vi.fn(),
      });
      const layers: ReturnType<typeof layer>[] = [];
      const scene = new THREE.Scene();
      const single = vi.fn(() => new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial()));
      const cue = vi.fn();
      const instance = await template.setup({
        THREE, scene, stage: { width, height, fps: 60 }, params: defaults,
        audio: { cue }, resources: { item: async () => ({ kind: 'item', single }) },
        compositions: { create() { const next = layer(); layers.push(next); return next; } },
      } as unknown as SetupContext);
      expect(single).toHaveBeenCalledWith({ view: 'model' });
      expect(layers[1]!.setMatte).toHaveBeenCalledWith(layers[2], 'alpha');
      expect(cue.mock.calls.map(c => Math.round(Number(c[1]) * 60))).toEqual([2, 267]);
      const plate = scene.children[0] as InstanceType<typeof THREE.Mesh>;
      const root = scene.children[1]!;
      const uniforms = (plate.material as InstanceType<typeof THREE.ShaderMaterial>).uniforms;
      const sample = (n: number) => {
        instance.update(n / 60);
        return [plate.visible, plate.scale.x, root.visible, root.scale.x, uniforms.uRadius!.value];
      };
      const stable = sample(120);
      const fit = layers[0]!.scene.children[0]!;
      expect(fit.children[0]!.rotation.y).toBeCloseTo(27 * Math.PI / 180, 8);
      expect(layers[0]!.setEffects).toHaveBeenLastCalledWith(expect.objectContaining({
        saturation: -0.61, brightness: 0.131, contrast: 0.16,
      }));
      expect(stable[4]).toBeCloseTo(93.35, 6);
      expect(plate.scale.x * 2).toBeLessThan(Math.min(width, height));
      expect(sample(12)[2]).toBe(false);
      expect(sample(13)[2]).toBe(true);
      expect(sample(25)[3]).toBeCloseTo(1.172, 6);
      expect(sample(269)[2]).toBe(false);
      expect(sample(275)[0]).toBe(true);
      expect(sample(276)[0]).toBe(false);
      expect(sample(120)).toEqual(stable);
      instance.dispose?.();
      for (const entry of layers) expect(entry.dispose).toHaveBeenCalledOnce();
    }
  });

  it('T-TPL-C197-5 弩托在 f20 已能分清亮暗面，退出末段柔化不吞掉弓臂', () => {
    expect(at(18).itemBlur).toBeGreaterThan(at(20).itemBlur * 2);
    expect(at(20).itemBlur).toBeCloseTo(1.22, 6);
    expect(at(268).itemBlur).toBeLessThan(3.2);
    expect(at(265).itemBlur).toBeLessThan(at(265).softness);
    expect(at(120).x).toBeCloseTo(0, 8);
    expect(at(120).y).toBeCloseTo(0, 8);
    expect(at(12).y).toBeCloseTo(-0.61, 1);
    expect(at(275).x).toBeCloseTo(-1.84, 2);
  });
});
