// 025 入画 allay.builtin.painting-zoom 的验收测试（docs/template-catalog.md 第 2 节、docs/templates/painting-zoom.md）。
// 画面本身（首末帧透明、剪辑点不透明、三种画幅）由 test:engine 的 T-TPL-3、4、5 检查；这里测 manifest 和纯函数。
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { applyPreset, defaultParams, localizePresetParams, parseManifest, sameValue, sanitizeParams, type ParamDef } from '../../packages/template-sdk/src/index';
import { blockUnit, cameraPose, COVER, farPlane, IMAGE_SHAPES, MAX_ZOOM, PAINTING_NAMES, PAINTINGS, PLACE_AT, project, PULL, PUSH, seg, stageDistance, startZoom, WALL_IN, WALL_OUT } from '../../packages/templates/painting-zoom/src/layout';

const manifest = (() => {
  const r = parseManifest(JSON.parse(readFileSync(join(import.meta.dirname, '../../packages/templates/painting-zoom/manifest.json'), 'utf8')));
  if (!r.ok) throw new Error(`manifest invalid: ${JSON.stringify(r)}`);
  return r.manifest;
})();
const defs = manifest.params ?? [];
const def = (key: string): ParamDef => defs.find((p) => p.key === key)!;
const range = (key: string): [number, number] => {
  const p = def(key);
  if (p.type !== 'duration') throw new Error(key);
  return [p.min, p.max];
};
const STAGES = [
  [1920, 1080],
  [1080, 1920],
  [1080, 1080],
] as const;
const SHAPES: readonly (readonly number[])[] = [...Object.values(PAINTINGS), ...Object.values(IMAGE_SHAPES)];

describe('T-TPL-C025 入画', () => {
  it('T-TPL-C025-1 manifest 合法，默认参数清洗后不变；转场、分组 items、三段时间线；默认的音效是挂画', () => {
    expect(manifest.id).toBe('allay.builtin.painting-zoom');
    expect(manifest.category).toBe('transition');
    expect(manifest.tags?.[0]).toBe('items');
    const d = defaultParams(defs, { locale: 'zh-CN' });
    expect(sanitizeParams(defs, d)).toEqual(d);
    expect(manifest.timeline?.segments.map((s) => s.param)).toEqual(['inDuration', 'hold', 'outDuration']);
    const [i, h, o] = [range('inDuration'), range('hold'), range('outDuration')];
    expect(i[0] + h[0] + o[0]).toBeGreaterThanOrEqual(0.1);
    expect(i[1] + h[1] + o[1]).toBeLessThanOrEqual(30);
    expect(d.sound).toBe('minecraft:entity.painting.place');
    expect(d.wall).toBe('minecraft:oak_planks');
    expect(d.image).toBe('');
  });

  it('T-TPL-C025-2 每个自带预设都能载入：值经过清洗后不变', () => {
    expect(manifest.presets?.length).toBeGreaterThanOrEqual(2);
    for (const preset of manifest.presets ?? []) {
      for (const locale of ['zh-CN', 'en']) {
        const applied = applyPreset(defs, preset, { locale });
        for (const [k, v] of Object.entries(localizePresetParams(defs, preset.params, locale))) expect(sameValue(applied[k], v), `${preset.key}.${k} ${locale}`).toBe(true);
      }
    }
  });

  it('T-TPL-C025-3 画的选项和尺寸表一致（尺寸对照过 26.1.2 的 painting_variant）；图片画框的选项也一致', () => {
    for (const key of ['painting', 'paintingOut']) {
      const p = def(key);
      expect(p.type === 'enum' && p.options.map((o) => o.value)).toEqual(PAINTING_NAMES);
    }
    const shape = def('imageShape');
    expect(shape.type === 'enum' && shape.options.map((o) => o.value)).toEqual(Object.keys(IMAGE_SHAPES));
    expect(PAINTINGS.kebab).toEqual([1, 1]);
    expect(PAINTINGS.wanderer).toEqual([1, 2]);
    expect(PAINTINGS.skeleton).toEqual([4, 3]);
    expect(PAINTINGS.pointer).toEqual([4, 4]);
  });

  it('T-TPL-C025-4 剪辑点：三种画幅、每种画、任意视角，相机正对画、画的四个角都在画面外（画盖满画面）', () => {
    for (const [W, H] of STAGES) {
      for (const size of SHAPES) {
        const B = blockUnit(W, H, size);
        const w = size[0]! * B;
        const h = size[1]! * B;
        for (const fov of [20, 40, 70]) {
          const D0 = stageDistance(H, fov);
          const pose = cameraPose(1, D0, 5, 1);
          expect(pose).toEqual({ x: 0, y: 0, z: D0 });
          const [x, y] = project(pose, D0, w / 2, h / 2);
          expect(x).toBeGreaterThanOrEqual((W / 2) * COVER - 1e-6);
          expect(y).toBeGreaterThanOrEqual((H / 2) * COVER - 1e-6);
          const [x2, y2] = project(pose, D0, -w / 2, -h / 2);
          expect(x2).toBeLessThanOrEqual((-W / 2) * COVER + 1e-6);
          expect(y2).toBeLessThanOrEqual((-H / 2) * COVER + 1e-6);
        }
      }
    }
  });

  it('T-TPL-C025-5 起点：画占画面的比例照 startSize（远裁剪面放得下时），画在画面里；相机在远裁剪面以内', () => {
    for (const [W, H] of STAGES) {
      const fov = 40;
      const D0 = stageDistance(H, fov);
      for (const size of SHAPES) {
        const zoom = startZoom(W, H, size, 0.4);
        expect(zoom).toBeGreaterThanOrEqual(1);
        expect(zoom * D0).toBeLessThan(farPlane(D0, zoom, 0) / 1.5);
        const B = blockUnit(W, H, size);
        const pose = cameraPose(0, D0, zoom, 1);
        const corners = [
          [-1, -1],
          [1, -1],
          [1, 1],
          [-1, 1],
        ].map(([sx, sy]) => project(pose, D0, (sx! * size[0]! * B) / 2, (sy! * size[1]! * B) / 2));
        for (const [x, y] of corners) {
          expect(Math.abs(x)).toBeLessThan(W / 2);
          expect(Math.abs(y)).toBeLessThan(H / 2);
        }
        if (zoom < MAX_ZOOM) {
          const ratio = Math.max((size[0]! * B) / W, (size[1]! * B) / H) / zoom;
          expect(ratio).toBeCloseTo(0.4, 9);
        }
      }
    }
  });

  it('T-TPL-C025-6 各段：墙先淡入、画再挂上、然后推进；退出先拉远、再淡出；首末帧墙的不透明度为 0', () => {
    expect(WALL_IN[1]).toBeLessThan(PLACE_AT);
    expect(PLACE_AT).toBeLessThanOrEqual(PUSH[0]);
    expect(PUSH[1]).toBe(1);
    expect(PULL[0]).toBe(0);
    expect(WALL_OUT[1]).toBe(1);
    expect(seg(0, WALL_IN)).toBe(0);
    expect(1 - seg(1, WALL_OUT)).toBe(0);
    expect(seg(1, WALL_IN)).toBe(1);
    expect(seg(0, WALL_OUT)).toBe(0);
    // 推进时距离单调变小
    let prev = Infinity;
    for (let k = 0; k <= 20; k++) {
      const z = cameraPose(k / 20, 1000, 4, 1).z;
      expect(z).toBeLessThan(prev);
      prev = z;
    }
    // 退出偏到另一边
    expect(cameraPose(0, 1000, 4, -1).x).toBeLessThan(0);
    expect(cameraPose(0, 1000, 4, 1).x).toBeGreaterThan(0);
  });
});
