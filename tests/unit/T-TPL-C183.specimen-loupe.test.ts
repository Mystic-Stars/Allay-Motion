// T-TPL-C183 整物放大窗。用输出帧时刻取样，确保端点计数与实际播放一致。
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { describe, expect, it, vi } from 'vitest';
import { frameCount } from '../../packages/engine/src/frames';
import { applyPreset, defaultParams, parseManifest, sanitizeParams, type SetupContext } from '../../packages/template-sdk/src/index';
import { overlayWindows } from '../../packages/templates/_lib/src/timing';
import template from '../../packages/templates/specimen-loupe/src/index';
import { cellScale, COLS, GRADES, onFrame, outFrame, popTime, ROWS, shrinkTime } from '../../packages/templates/specimen-loupe/src/layout';

const path = new URL('../../packages/templates/specimen-loupe/manifest.json', import.meta.url);
const parsed = parseManifest(JSON.parse(readFileSync(path, 'utf8')));
if (!parsed.ok) throw new Error(JSON.stringify(parsed));
const manifest = parsed.manifest;
const defs = manifest.params!;
const defaults = defaultParams(defs, { locale: 'en' });
const win = overlayWindows(60, Number(defaults.inDuration), Number(defaults.hold), Number(defaults.outDuration));
const resolve = createRequire(new URL('../../packages/engine/package.json', import.meta.url)).resolve;
const THREE = await import(pathToFileURL(resolve('three')).href) as SetupContext['THREE'];

describe('T-TPL-C183 整物放大窗', () => {
  it('双语默认参数和预设都可装载，首尾均计入时长', () => {
    expect(manifest.id).toBe('allay.builtin.specimen-loupe');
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
    expect(frameCount(win.duration, 60)).toBe(480);
  });

  const size = (frame: number, k: number) => cellScale(frame / 60, win, k, Number(defaults.overshoot));

  it('T-TPL-C183-1 每五帧出现一格，第 137 帧最后一个小点，28 格对齐各自峰值', () => {
    expect(defaults.item).toBe('minecraft:totem_of_undying');
    expect(GRADES).toHaveLength(COLS * ROWS);
    expect(onFrame(0)).toBe(3);
    expect(onFrame(27)).toBe(137);
    expect(size(2, 0)).toBe(0);
    expect(size(136, 27)).toBe(0);
    expect(size(137, 27)).toBeGreaterThan(0);
    for (let i = 0; i < 28; i++) {
      const start = 3 + 5 * i;
      expect(size(start + 3, i)).toBeCloseTo(0.521, 6);
      expect(size(start + 6, i)).toBeCloseTo(1, 6);
      expect(size(start + 10, i)).toBeCloseTo(1.085, 6);
      expect(size(start + 22, i)).toBeCloseTo(1, 6);
      expect(popTime(win, i)).toBeCloseTo((start + 4) / 60);
    }
    expect(cellScale(13 / 60, win, 0, 0)).toBe(1);
  });

  it('T-TPL-C183-2 收起时每帧错开一个，到第 372 帧后留空', () => {
    expect(outFrame(5)).toBe(326);
    for (let i = 0; i < 28; i++) {
      expect(size(330 + i, i)).toBeCloseTo(1.085, 6);
      expect(size(342 + i, i)).toBeCloseTo(0.731, 6);
      expect(size(344 + i, i)).toBeCloseTo(0.295, 6);
      expect(size(345 + i, i)).toBeCloseTo(0.073, 6);
      expect(size(346 + i, i)).toBe(0);
    }
    expect(shrinkTime(win, 6)).toBeCloseTo(369 / 60);
    for (let n = 373; n <= 479; n++) expect(size(n, 27)).toBe(0);
  });

  it('T-TPL-C183-3 两个预设及不同帧率的首尾透明余量', () => {
    const presets = manifest.presets!;
    expect(presets.map(p => p.key)).toEqual(['standard', 'plain']);
    expect(applyPreset(defs, presets[1]!, { locale: 'en' }).tint).toBe(false);
    for (const w of [win, overlayWindows(24, 0.5, 0.2, 0.2), overlayWindows(30, 6, 12, 3)]) {
      for (const t of [0, w.in.start, w.out.end, w.duration]) {
        for (let i = 0; i < 28; i++) expect(cellScale(t, w, i, 0.085)).toBe(0);
      }
    }
  });

  const makeLayer = () => ({
    scene: new THREE.Scene(), object: new THREE.Group(), setEffects: vi.fn(), dispose: vi.fn(),
  });

  async function setup(width: number, height: number, single: () => InstanceType<typeof THREE.Mesh>, tint = true) {
    const layers: ReturnType<typeof makeLayer>[] = [];
    const scene = new THREE.Scene();
    const cue = vi.fn();
    const clip = vi.fn(() => ({ setRect: vi.fn() }));
    const instance = await template.setup({
      THREE, scene, stage: { width, height, fps: 60 }, params: { ...defaults, tint },
      audio: { cue }, clip, resources: { item: async () => ({ kind: 'item', single }) },
      compositions: { create() { const layer = makeLayer(); layers.push(layer); return layer; } },
    } as unknown as SetupContext);
    return { layers, clip, instance, cue };
  }

  it('T-TPL-C183-4 量取三画幅末列位置、绿色眼部裁切和倒序重放', async () => {
    for (const [width, height] of [[1920, 1080], [1080, 1920], [1080, 1080]] as const) {
      const single = vi.fn(() => new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial()));
      const { layers, instance, clip, cue } = await setup(width, height, single);
      expect(single).toHaveBeenCalledWith({ view: 'gui' });
      expect(layers).toHaveLength(28);
      expect(clip).toHaveBeenCalledTimes(10);
      expect(cue).toHaveBeenCalledTimes(12);
      expect(cue.mock.calls[0]![1]).toBeCloseTo(7 / 60);
      expect(cue.mock.calls[11]![1]).toBeCloseTo(369 / 60);
      const unit = Math.min(width / 640, height / 360);
      const sample = (n: number) => {
        instance.update(n / 60);
        return layers.map(l => [l.object.visible, l.object.scale.x]);
      };
      const stable = sample(240);
      expect(stable.every(([visible, scale]) => visible && scale === 1)).toBe(true);
      const columns = [77.15, 160.5, 243.75, 323.75, 403.75, 483.75, 563.75];
      const rows = [50, 136.67, 223.33, 310];
      layers.forEach(({ object }, i) => {
        expect(object.position.x / unit + 320).toBeCloseTo(columns[i % 7]!, 2);
        expect(180 - object.position.y / unit).toBeCloseTo(rows[Math.floor(i / 7)]!, 2);
      });
      expect(layers[0]!.object.position.x / unit).toBeCloseTo(77.15 - 320);
      expect(layers[27]!.object.position.x / unit).toBeCloseTo(563.75 - 320);
      expect(layers[27]!.object.position.y / unit).toBeCloseTo(-130);
      expect(layers[27]!.scene.children[0]!.position.y).toBeCloseTo(2.5 * unit);
      expect(clip.mock.results[9]!.value.setRect).toHaveBeenCalledWith(
        (563.75 - 320) * unit + 12.5 * unit, -130 * unit + 12.5 * unit, 5 * unit, 10 * unit,
      );
      expect(sample(372).filter(row => row[0])).toHaveLength(1);
      expect(layers[27]!.object.visible).toBe(true);
      expect(sample(373).filter(row => row[0])).toHaveLength(0);
      expect(sample(240)).toEqual(stable);
      instance.dispose?.();
      for (const layer of layers) expect(layer.dispose).toHaveBeenCalledOnce();
    }
  });

  it('T-TPL-C183-5 原材质槽、贴图和附魔层完整保留，合成调色独立且可关闭', async () => {
    const maps = [new THREE.Texture(), new THREE.Texture()];
    const source = [
      new THREE.MeshBasicMaterial({ map: maps[0], transparent: true }),
      new THREE.MeshBasicMaterial({ map: maps[1], transparent: true }),
      new THREE.ShaderMaterial(),
    ];
    // 拷贝各槽引用，防止原数组被就地改写后与自身比较。
    const originalSlots = [...source];
    for (const tint of [true, false]) {
      const { layers, instance, clip } = await setup(1920, 1080, () => new THREE.Mesh(new THREE.BoxGeometry(), source), tint);
      expect(clip).not.toHaveBeenCalled();
      instance.update(240 / 60);
      layers.forEach((layer, i) => {
        const model = layer.scene.children[0] as InstanceType<typeof THREE.Mesh>;
        expect(model.material).toBe(source);
        expect(source).toHaveLength(3);
        expect(source[2]).toBeInstanceOf(THREE.ShaderMaterial);
        originalSlots.forEach((material, slot) => expect(source[slot]).toBe(material));
        const effects = layer.setEffects.mock.calls[0]![0];
        if (tint) {
          const [hue, saturation, brightness, contrast] = GRADES[i]!;
          expect(effects).toMatchObject({ hue, saturation, brightness, contrast });
        } else {
          expect(effects).not.toHaveProperty('hue');
        }
      });
      expect(new Set(layers.map(l => l.setEffects.mock.calls[0]![0])).size).toBe(28);
      expect((source[0] as InstanceType<typeof THREE.MeshBasicMaterial>).map).toBe(maps[0]);
      expect((source[1] as InstanceType<typeof THREE.MeshBasicMaterial>).map).toBe(maps[1]);
      instance.dispose?.();
    }
    for (const material of source) material.dispose();
    for (const map of maps) map.dispose();
  });
});
