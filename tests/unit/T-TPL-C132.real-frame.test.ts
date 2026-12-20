import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { expect, it, vi } from 'vitest';
import type { SetupContext } from '../../packages/template-sdk/src/index';
import { overlayWindows } from '../../packages/templates/_lib/src/timing';
import { bookLightAt, itemFinish } from '../../packages/templates/floating-five/src/finish';
import template from '../../packages/templates/floating-five/src/index';
import { rowPose } from '../../packages/templates/floating-five/src/layout';

const resolve = createRequire(new URL('../../packages/engine/package.json', import.meta.url)).resolve;
const THREE = await import(pathToFileURL(resolve('three')).href) as SetupContext['THREE'];

it('T-TPL-C132-5 亮带越过书面后退场，单独校准书影和宝石，不改替换物颜色', () => {
  expect(bookLightAt(20).x).toBeLessThan(0);
  expect(bookLightAt(35).y).toBeGreaterThan(0);
  expect(bookLightAt(58).y).toBeLessThan(0);
  expect(bookLightAt(74).x).toBeGreaterThan(0);
  for (const f of [13, 38, 46, 65, 84, 99]) expect(bookLightAt(f).intensity).toBeLessThan(bookLightAt(54).intensity);
  expect(itemFinish('minecraft:enchanted_book', 0.5).shadow).toBeCloseTo(0.27);
  expect(itemFinish('minecraft:enchanted_book', 0).shadow).toBe(0);
  expect(itemFinish('minecraft:diamond', 0.5).hue).toBeCloseTo(-5.8);
  expect(itemFinish('minecraft:diamond_sword', 0.5)).toEqual({ shadow: 0.5 });
});

it('T-TPL-C132-6 龙息盖过钻石与绿宝石，书在 f104 加速离场，f105 全空', async () => {
  const win = overlayWindows(60, 23 / 60, 12 / 60, 90 / 60);
  const pose = (f: number) => rowPose(0, f / 60, win, 9, 48);
  expect(pose(1).x).toBeCloseTo(147.396);
  expect(pose(103)).toMatchObject({ x: 377, y: 392 });
  expect(pose(104)).toMatchObject({ x: 385, y: 412.5 });
  expect(pose(104).f).toBe(104);
  expect(pose(103.75).y).toBeCloseTo(407.375, 9);
  expect(pose(104.25).y).toBeCloseTo(420.875, 9);
  expect(pose(105).scale).toBe(0);
  const layers = Array.from({ length: 5 }, () => ({
    object: new THREE.Group(), scene: new THREE.Scene(), setEffects: vi.fn(), dispose: vi.fn(),
  }));
  let index = 0;
  const instance = await template.setup({
    THREE, params: {}, stage: { width: 1920, height: 1080, fps: 60 }, scene: new THREE.Scene(),
    resources: { item: async () => ({ kind: 'item', single: () => new THREE.Group() }) },
    compositions: { create: () => layers[index++]! },
  } as unknown as SetupContext);
  const sample = (frame: number) => {
    instance.update(frame / 60);
    return layers.map(({ object }) => object.visible ? object.renderOrder : 0);
  };
  expect(sample(75)).toEqual([1, 2, 3, 4, 5]);
  expect(sample(104)).toEqual([1, 0, 0, 0, 0]);
  expect(sample(105)).toEqual([0, 0, 0, 0, 0]);
  expect(sample(77)).toEqual([1, 2, 3, 4, 5]);
  expect(sample(0)).toEqual([0, 0, 0, 0, 0]);
  instance.dispose?.();
  for (const layer of layers) expect(layer.dispose).toHaveBeenCalledOnce();
});
