// C183 整物放大窗 allay.builtin.specimen-loupe 的验收测试（docs/templates/specimen-loupe.md）。
// 画面本身由 test:engine 的 T-TPL-3、4、5 检查；这里测 manifest 和每格按参考片帧号的节奏。
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { describe, expect, it } from 'vitest';
import type { SetupContext } from '../../packages/template-sdk/src/index';
import template from '../../packages/templates/specimen-loupe/src/index';
import { timeAtRef } from '../../packages/templates/_lib/src/ref-track';
import { overlayWindows } from '../../packages/templates/_lib/src/timing';
import { cellScale, COLS, onFrame, outFrame, ROWS, SEG, TINTS } from '../../packages/templates/specimen-loupe/src/layout';
import { applyPreset, defaultParams, parseManifest, sanitizeParams, type ParamValue } from '../../packages/template-sdk/src/index';

const manifest = (() => {
  const r = parseManifest(JSON.parse(readFileSync(join(import.meta.dirname, '../../packages/templates/specimen-loupe/manifest.json'), 'utf8')));
  if (!r.ok) throw new Error(`manifest invalid: ${JSON.stringify(r)}`);
  return r.manifest;
})();
const defs = manifest.params ?? [];
const ALLOWED_SOUNDS = new Set<ParamValue>([null, 'minecraft:entity.item.pickup']);
const win = overlayWindows(60, 2.55, 2.8, 0.883);
const at = (f: number) => timeAtRef(f, win, SEG);

describe('T-TPL-C183 整物放大窗', () => {
  it('manifest 合法：默认参数能装载；28 格各有颜色', () => {
    expect(manifest.id).toBe('allay.builtin.specimen-loupe');
    for (const locale of ['zh-CN', 'en'] as const) {
      const d = defaultParams(defs, { locale });
      expect(sanitizeParams(defs, d)).toEqual(d);
    }
    expect(ALLOWED_SOUNDS.has(defaultParams(defs, { locale: 'en' }).sound!)).toBe(true);
    expect(TINTS).toHaveLength(COLS * ROWS);
  });

  it('T-TPL-C183-1 依次冒出：第 0 个在第 3 帧、第 27 个在第 137 帧；每个 6 帧长满、第 8–12 帧 1.07 倍', () => {
    expect(onFrame(0)).toBe(3);
    expect(onFrame(27)).toBeCloseTo(137, 0);
    expect(cellScale(at(2), win, 0, 0.07)).toBe(0);
    expect(cellScale(at(9), win, 0, 0.07)).toBeCloseTo(1, 6);
    expect(cellScale(at(13), win, 0, 0.07)).toBeCloseTo(1.07, 6);
    expect(cellScale(at(100), win, 27, 0.07)).toBe(0);
    expect(cellScale(at(200), win, 27, 0.07)).toBe(1);
    expect(cellScale(at(13), win, 0, 0)).toBe(1);
  });

  it('T-TPL-C183-2 依次退出：第 k 个从第 321 + k 帧起先胀到 1.07 倍，24 帧后收没', () => {
    expect(outFrame(5)).toBe(326);
    expect(cellScale(at(331), win, 0, 0.07)).toBeCloseTo(1.07, 6);
    expect(cellScale(at(345.5), win, 0, 0.07)).toBe(0);
    expect(cellScale(at(345.5), win, 27, 0.07)).toBe(1);
    expect(cellScale(at(353), win, 27, 0.07)).toBeCloseTo(1.07, 6);
  });

  it('T-TPL-C183-3 两个预设：原色只关染色，没有未知键', () => {
    const presets = manifest.presets ?? [];
    expect(presets.map((x) => x.key)).toEqual(['standard', 'plain']);
    const keys = new Set(defs.map((x) => x.key));
    for (const x of presets) for (const k of Object.keys(x.params)) expect(keys.has(k)).toBe(true);
    expect(applyPreset(defs, presets[1]!, { locale: 'en' }).tint).toBe(false);
  });

  it('T-TPL-C183-4 首末全空（时长改变也成立）', () => {
    for (const [i, h, o] of [[2.55, 2.8, 0.883], [0.5, 0.2, 0.2], [6, 12, 3]] as const) {
      const w = overlayWindows(60, i, h, o);
      for (let n = 0; n < COLS * ROWS; n++) {
        expect(cellScale(0, w, n, 0.07)).toBe(0);
        expect(cellScale(w.duration, w, n, 0.07)).toBe(0);
      }
    }
  });

  it('T-TPL-C183-5 每个材质组独立染色，附魔层和原材质贴图不被覆盖', async () => {
    const resolve = createRequire(new URL('../../packages/engine/package.json', import.meta.url)).resolve;
    const THREE = (await import(pathToFileURL(resolve('three')).href)) as SetupContext['THREE'];
    const scene = new THREE.Scene();
    const maps = [new THREE.Texture(), new THREE.Texture()];
    const source: [
      InstanceType<typeof THREE.MeshBasicMaterial>,
      InstanceType<typeof THREE.MeshBasicMaterial>,
      InstanceType<typeof THREE.ShaderMaterial>,
    ] = [
      new THREE.MeshBasicMaterial({ map: maps[0], transparent: true }),
      new THREE.MeshBasicMaterial({ map: maps[1], transparent: true }),
      new THREE.ShaderMaterial(),
    ];
    const models: InstanceType<typeof THREE.Mesh>[] = [];
    const instance = await template.setup({
      THREE,
      scene,
      stage: { width: 1920, height: 1080, fps: 60 },
      params: defaultParams(defs, { locale: 'en' }),
      audio: { cue() {} },
      resources: {
        item: async () => ({
          kind: 'item',
          single() {
            const model = new THREE.Mesh(new THREE.BoxGeometry(), source);
            models.push(model);
            return model;
          },
        }),
      },
    } as unknown as SetupContext);

    expect(models).toHaveLength(COLS * ROWS);
    const first = models[0]!.material;
    expect(Array.isArray(first)).toBe(true);
    if (!Array.isArray(first)) throw new Error('测试物品没有材质组');
    expect(first).toHaveLength(3);
    expect(first[0]).toBeInstanceOf(THREE.ShaderMaterial);
    expect(first[1]).toBeInstanceOf(THREE.ShaderMaterial);
    expect(first[2]).toBe(source[2]);
    expect((first[0] as InstanceType<typeof THREE.ShaderMaterial>).uniforms.map?.value).toBe(maps[0]);
    expect((first[1] as InstanceType<typeof THREE.ShaderMaterial>).uniforms.map?.value).toBe(maps[1]);
    expect(first[0]).not.toBe(source[0]);
    expect(first[1]).not.toBe(source[1]);

    const tintMaterials = models.map(model => {
      if (!Array.isArray(model.material)) throw new Error('测试物品材质组丢失');
      return model.material.slice(0, 2);
    });
    expect(new Set(tintMaterials.flat()).size).toBe(COLS * ROWS * 2);
    expect(source[0].map).toBe(maps[0]);
    expect(source[1].map).toBe(maps[1]);
    instance.dispose?.();
    for (const m of source) m.dispose();
    for (const map of maps) map.dispose();
  });
});
