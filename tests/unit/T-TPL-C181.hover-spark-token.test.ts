// T-TPL-C181 悬点拾光。用输出帧时刻取样，确保端点计数与实际播放一致。
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { describe, expect, it, vi } from 'vitest';
import { frameCount } from '../../packages/engine/src/frames';
import { applyPreset, defaultParams, parseManifest, sanitizeParams, type SetupContext } from '../../packages/template-sdk/src/index';
import { overlayWindows } from '../../packages/templates/_lib/src/timing';
import template from '../../packages/templates/hover-spark-token/src/index';
import { appearAt, exitAt, HEIGHT, poseAt, TILT } from '../../packages/templates/hover-spark-token/src/layout';

const path = new URL('../../packages/templates/hover-spark-token/manifest.json', import.meta.url);
const parsed = parseManifest(JSON.parse(readFileSync(path, 'utf8')));
if (!parsed.ok) throw new Error(JSON.stringify(parsed));
const manifest = parsed.manifest;
const defs = manifest.params!;
const defaults = defaultParams(defs, { locale: 'en' });
const win = overlayWindows(60, Number(defaults.inDuration), Number(defaults.hold), Number(defaults.outDuration));
const resolve = createRequire(new URL('../../packages/engine/package.json', import.meta.url)).resolve;
const THREE = await import(pathToFileURL(resolve('three')).href) as SetupContext['THREE'];

describe('T-TPL-C181 悬点拾光', () => {
  it('双语默认参数和预设都可装载，首尾均计入时长', () => {
    expect(manifest.id).toBe('allay.builtin.hover-spark-token');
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
    expect(frameCount(win.duration, 60)).toBe(380);
  });

  const pose = (n: number, bob = 1) => poseAt(n / 60, win, 360, Number(defaults.overshoot), bob);

  it('T-TPL-C181-1 按真实帧号检查弓梢外框、回弹、浮动和消失时刻', () => {
    expect(defaults.item).toBe('minecraft:bow');
    expect(appearAt(win)).toBeCloseTo(9 / 60, 8);
    expect(exitAt(win)).toBeCloseTo(358 / 60, 8);
    expect(TILT).toBeCloseTo(39.06);
    expect(pose(8).scale).toBe(0);
    for (const [n, height] of [[9, 2], [20, 59], [23, 112], [26, 176], [44, 246.5],
      [100, 237], [324, 237], [349, 179], [358, 92], [360, 50], [361, 0]] as const) {
      expect(pose(n).scale * HEIGHT).toBeCloseTo(height, 1);
    }
    expect(poseAt(44 / 60, win, 360, 0, 1).scale).toBe(1);
    expect(pose(44).scale).toBeGreaterThan(pose(43).scale);
    expect(pose(44).scale).toBeGreaterThan(pose(45).scale);
    for (const n of [47, 152, 256]) {
      expect(pose(n).y).toBeGreaterThan(pose(n - 1).y);
      expect(pose(n).y).toBeGreaterThan(pose(n + 1).y);
    }
    expect(pose(101).y).toBeCloseTo(-6.7, 5);
    expect(pose(205).y).toBeCloseTo(-6.7, 5);
    expect(pose(256, 0).y).toBe(pose(101, 0).y);
    for (const [n, y] of [[47, 6.2], [152, 6], [256, 5.9], [307, -6.7]] as const) {
      expect(pose(n).y).toBeCloseTo(y, 5);
      expect(pose(n, 0).y).toBeCloseTo(-0.4, 6);
    }
  });

  it('T-TPL-C181-2 扫光经过下梢、握把与上梢，关闭浮动不改光带的局部时序', () => {
    expect(pose(142).sheen).toBeUndefined();
    expect(pose(166).sheen).toBeCloseTo(-107);
    expect(pose(178).sheen).toBeCloseTo(-2);
    expect(pose(181, 0).sheen).toBeCloseTo(31);
    expect(pose(191).sheen).toBeCloseTo(121);
    expect(pose(200).sheen).toBeUndefined();
    for (let n = 145; n < 198; n++) expect(pose(n).sheen!).toBeLessThan(pose(n + 1).sheen!);
  });

  it('T-TPL-C181-3 原色弩预设及自定义时长的首尾余量', () => {
    const presets = manifest.presets!;
    expect(presets.map(p => p.key)).toEqual(['standard', 'crossbow']);
    expect(applyPreset(defs, presets[1]!, { locale: 'en' })).toMatchObject({ item: 'minecraft:crossbow', tint: false });
    for (const w of [win, overlayWindows(24, 0.2, 0.2, 0.2), overlayWindows(60, 3, 12, 3)]) {
      for (const t of [0, w.in.start, w.out.end, w.duration]) expect(poseAt(t, w, 1080, 0.04, 1).scale).toBe(0);
    }
  });

  it('T-TPL-C181-4 真模型轮廓限制扫光，三画幅回跳重现，关灯后保留悬浮', async () => {
    for (const [width, height] of [[1920, 1080], [1080, 1080], [1080, 1920]] as const) {
      for (const sheen of [true, false]) {
        const layer = () => ({ object: new THREE.Group(), scene: new THREE.Scene(),
          setMatte: vi.fn(), setEffects: vi.fn(), dispose: vi.fn() });
        const layers: ReturnType<typeof layer>[] = [];
        const scene = new THREE.Scene();
        const cue = vi.fn();
        const single = vi.fn(() => new THREE.Mesh(new THREE.BoxGeometry(0.8, 1, 1 / 16), new THREE.MeshBasicMaterial()));
        const instance = await template.setup({
          THREE, scene, stage: { width, height, fps: 60 }, params: { ...defaults, sheen, tint: sheen },
          audio: { cue }, resources: { item: async () => ({ kind: 'item', single }) },
          compositions: { create() { const entry = layer(); layers.push(entry); return entry; } },
        } as unknown as SetupContext);
        expect(single).toHaveBeenCalledWith({ view: 'model' });
        expect(cue.mock.calls.map(c => Math.round(Number(c[1]) * 60))).toEqual([9, 358]);
        expect(layers.length).toBe(sheen ? 3 : 1);
        if (sheen) expect(layers[2]!.setMatte).toHaveBeenCalledWith(layers[1], 'alpha');
        const root = scene.children[0]!;
        const sample = (n: number) => {
          instance.update(n / 60);
          const light = layers[2]?.scene.children[1];
          return [root.visible, root.position.y, root.scale.x, light?.visible, light?.position.y];
        };
        const peak = sample(181);
        expect(sample(101)[1]).not.toBe(sample(152)[1]);
        const unit = Math.min(height / 360, width / 236);
        expect(sample(101)[1]).toBeCloseTo(-6.7 * unit, 5);
        expect(sample(152)[1]).toBeCloseTo(6 * unit, 5);
        expect(sample(361)[0]).toBe(false);
        expect(sample(181)).toEqual(peak);
        if (sheen) {
          expect(peak[3]).toBe(true);
          expect(sample(166)[4]).toBeLessThan(0);
          expect(sample(191)[4]).toBeGreaterThan(0);
          expect(sample(200)[3]).toBe(false);
        }
        instance.dispose?.();
        for (const entry of layers) expect(entry.dispose).toHaveBeenCalledOnce();
      }
    }
  });
});
