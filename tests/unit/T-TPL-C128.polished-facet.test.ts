// T-TPL-C128 抛光棱面。用输出帧时刻取样，确保端点计数与实际播放一致。
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { describe, expect, it, vi } from 'vitest';
import { frameCount } from '../../packages/engine/src/frames';
import { applyPreset, defaultParams, parseManifest, sanitizeParams, type SetupContext } from '../../packages/template-sdk/src/index';
import { overlayWindows } from '../../packages/templates/_lib/src/timing';
import { lerpKeys, refDurations, refFrameAt, timeAtRef } from '../../packages/templates/_lib/src/ref-track';
import template from '../../packages/templates/polished-facet/src/index';
import { appearAt, exitAt, poseAt, SEG } from '../../packages/templates/polished-facet/src/layout';

const path = new URL('../../packages/templates/polished-facet/manifest.json', import.meta.url);
const parsed = parseManifest(JSON.parse(readFileSync(path, 'utf8')));
if (!parsed.ok) throw new Error(JSON.stringify(parsed));
const manifest = parsed.manifest;
const defs = manifest.params!;
const defaults = defaultParams(defs, { locale: 'en' });
const win = overlayWindows(60, Number(defaults.inDuration), Number(defaults.hold), Number(defaults.outDuration));
const resolve = createRequire(new URL('../../packages/engine/package.json', import.meta.url)).resolve;
const THREE = await import(pathToFileURL(resolve('three')).href) as SetupContext['THREE'];

describe('T-TPL-C128 抛光棱面', () => {
  it('双语默认参数和预设都可装载，首尾均计入时长', () => {
    expect(manifest.id).toBe('allay.builtin.polished-facet');
    expect(manifest.category).toBe('overlay');
    expect(defaults).toMatchObject({ inDuration: 90 / 60, hold: 90 / 60, outDuration: 77 / 60 });
    for (const locale of ['zh-CN', 'en'] as const) {
      const values = defaultParams(defs, { locale });
      expect(sanitizeParams(defs, values)).toEqual(values);
      expect(values.sound).toBe('minecraft:entity.item.pickup');
    }
    const keys = new Set(defs.map(d => d.key));
    for (const preset of manifest.presets!) {
      for (const key of Object.keys(preset.params)) expect(keys.has(key)).toBe(true);
    }
    expect(frameCount(win.duration, 60)).toBe(258);
  });

  it('T-TPL-C128-1 羽尖出入画、两次过侧面、冲高和稳定外框', () => {
    const pose = (n: number, bounce = 0.139) => poseAt(n / 60, win, 360, bounce);
    expect(pose(21).visible).toBe(false);
    expect(pose(22).visible).toBe(true);
    expect(pose(30).y + pose(30).height / 2).toBeCloseTo(180 - 309, 6);
    expect(pose(38).yaw).toBeLessThan(-90);
    expect(pose(39).yaw).toBeGreaterThan(-90);
    expect(pose(53).tilt).toBeCloseTo(54.1);
    expect(pose(68).width / pose(68, 0).width).toBeCloseTo(1.139, 6);
    expect(pose(150)).toMatchObject({ width: 106, height: 138, x: 3, y: 3 });
    expect(pose(150).tilt).toBeCloseTo(31.1, 6);
    for (const [n, yaw, top] of [[38, -91, 237], [39, -89, 229], [225, 89, 165], [226, 91, 171], [241, 146, 353]] as const) {
      const p = pose(n);
      expect(p.yaw).toBeCloseTo(yaw, 6);
      expect(180 - p.y - p.height / 2).toBeCloseTo(top, 6);
    }
    expect(pose(225).yaw).toBeLessThan(90);
    expect(pose(226).yaw).toBeGreaterThan(90);
    expect(pose(241).visible).toBe(true);
    expect(pose(242).visible).toBe(false);
    expect(appearAt(win)).toBeCloseTo(22 / 60, 9);
    expect(exitAt(win)).toBeCloseTo(237 / 60, 9);
    expect(poseAt(150 / 60, win, 1920, 0.139).y).toBeCloseTo(16);
  });

  it('T-TPL-C128-2 三段独立伸缩，折线端点钳制，首末子帧全空', () => {
    expect(refDurations(SEG)).toEqual({ inDuration: 1.5, hold: 1.5, outDuration: 77 / 60 });
    for (const w of [win, overlayWindows(24, 0.2, 0.2, 0.2), overlayWindows(60, 3, 12, 3)]) {
      for (const f of [22, 50, 90, 135, 180, 225, 241]) {
        expect(refFrameAt(timeAtRef(f, w, SEG), w, SEG)).toBeCloseTo(f, 6);
      }
      for (const t of [0, w.in.start, w.out.end, w.duration]) {
        expect(poseAt(t, w, 1080, 0.139).visible).toBe(false);
      }
    }
    for (const x of [-5, 5, 50]) expect(lerpKeys([[0, 1], [10, 3]], x)).toBe(Math.min(3, Math.max(1, 1 + x / 5)));
  });

  it('T-TPL-C128-3 默认使用染色羽毛，弱棱长转和原色预设独立生效', () => {
    expect(defaults.item).toBe('minecraft:feather');
    const presets = manifest.presets!;
    expect(presets.map(p => p.key)).toEqual(['standard', 'matte', 'feather']);
    expect(applyPreset(defs, presets[1]!, { locale: 'en' })).toMatchObject({ turn: 90, rim: 0.15 });
    expect(applyPreset(defs, presets[2]!, { locale: 'en' })).toMatchObject({ item: 'minecraft:feather', tint: false });
  });

  it('T-TPL-C128-4 关棱光仍有实体侧壁，开灯只在两份模型相减的边缘提亮，跳帧复现', async () => {
    for (const rimLight of [false, true]) {
      const layer = () => ({
        object: new THREE.Group(), scene: new THREE.Scene(), setMatte: vi.fn(),
        setOpacity: vi.fn(), setEffects: vi.fn(), dispose: vi.fn(),
      });
      const layers: ReturnType<typeof layer>[] = [];
      const single = vi.fn(() => new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.9, 1 / 16), new THREE.MeshBasicMaterial()));
      const cue = vi.fn();
      const instance = await template.setup({
        THREE, params: { ...defaults, rimLight }, stage: { width: 1920, height: 1080, fps: 60 },
        scene: new THREE.Scene(), audio: { cue },
        resources: { item: async () => ({ kind: 'item', single }) },
        compositions: { create() { const next = layer(); layers.push(next); return next; } },
      } as unknown as SetupContext);
      expect(single).toHaveBeenCalledWith({ view: 'model' });
      expect(layers).toHaveLength(rimLight ? 4 : 2);
      if (rimLight) expect(layers[2]!.setMatte).toHaveBeenCalledWith(layers[3], 'alphaInverted');
      expect(cue.mock.calls.map(call => Math.round(Number(call[1]) * 60))).toEqual([22, 237]);
      const sample = (n: number) => {
        instance.update(n / 60);
        const fit = layers[1]!.scene.children[0]!;
        const turn = fit.children[0]!.children[0]!;
        expect(turn.children[0]!.scale.z).toBe(2);
        return [turn.rotation.y, fit.scale.x, fit.scale.y, layers[0]!.object.position.y];
      };
      const values = [37, 38, 39, 224, 225, 226].map(sample);
      sample(150);
      expect([37, 38, 39, 224, 225, 226].map(sample)).toEqual(values);
      instance.dispose?.();
      for (const l of layers) expect(l.dispose).toHaveBeenCalledOnce();
    }
  });
});
