import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { expect, it } from 'vitest';
import type { SetupContext } from '../../packages/template-sdk/src/index';
import template from '../../packages/templates/relic-label/src/index';
import { applyPreset, sanitizeParams, TemplateManifestSchema } from '../../packages/template-sdk/src/index';
import { refDurations, refFrameAt, timeAtRef } from '../../packages/templates/_lib/src/ref-track';
import { overlayWindows } from '../../packages/templates/_lib/src/timing';
import { SEG, bulletAt, headingCount, opening, labelAt, labelWidth, serialScale, exhibitScale, lineLayout, typing } from '../../packages/templates/relic-label/src/layout';

const manifest = TemplateManifestSchema.parse(JSON.parse(readFileSync(new URL('../../packages/templates/relic-label/manifest.json', import.meta.url), 'utf8')));

it('T-TPL-C223-1 空来历省掉项目符号', () => {
  expect(labelAt(150, ' ').showOrigin).toBe(false);
  expect(labelAt(150, '来源').showOrigin).toBe(true);
  expect(labelWidth(false, 45, 60)).toBe(241);
  expect(labelWidth(true, 112, 60)).toBe(171);
  expect(labelWidth(true, 45, 150)).toBe(198);
  expect(labelWidth(true, 500, 20)).toBe(241);
  expect(typing(35, 2)).toBe(0);
  expect(typing(90, 0)).toBeCloseTo(40 / 47);
  expect(typing(90, 2)).toBeCloseTo(25 / 67);
  expect(typing(126, 2)).toBeLessThan(1);
  expect(typing(133, 2)).toBe(1);
  expect(labelAt(27, 'A')).toMatchObject({ shift: 73, lift: 28 });
  expect(780 - opening(27)).toBe(120);
  expect(600 - opening(217)).toBe(200);
  expect(600 - opening(223)).toBeGreaterThan(360);
});

it('T-TPL-C223-6 展签先于展品进入，按灰框左缘和中线半亮度定位', () => {
  expect(labelAt(17, 'A').itemVisible).toBe(false);
  expect(labelAt(18, 'A').itemVisible).toBe(true);
  for (const [f, left] of [[16, 621], [21, 540], [25, 460], [32, 402], [45, 368], [55, 363]] as const) {
    expect(363 + labelAt(f, 'A').shift).toBe(left);
  }
  for (const [f, edge] of [[208, 12], [210, 37], [212, 68], [216, 164], [218, 241], [222, 354]] as const) {
    expect(600 - opening(f)).toBe(edge);
  }
});

it('T-TPL-C223-7 方点先亮，七行文字分别在实测帧号起笔', () => {
  const base = applyPreset(manifest.params!, manifest.presets![0]!, { locale: 'en' });
  for (const [i, key, start, rows] of [
    [0, 'origin', 27, [36, 83]], [1, 'note2', 39, [45, 84]], [2, 'note3', 54, [62, 94, 126]],
  ] as const) {
    expect(bulletAt(start - 1, i)).toBe(0);
    expect(bulletAt(start, i)).toBeGreaterThan(0);
    expect(bulletAt(start + 3, i)).toBe(1);
    const lines = String(base[key]).split('\n');
    const total = lines.join('').length;
    const count = (f: number) => Math.floor(typing(f, i) * total + 1e-6);
    rows.forEach((f, j) => {
      const offset = lines.slice(0, j).join('').length;
      expect(count(f - 1)).toBeLessThanOrEqual(offset);
      expect(count(f)).toBeGreaterThan(offset);
    });
    for (let f = 1; f <= 134; f++) expect(count(f)).toBeGreaterThanOrEqual(count(f - 1));
    expect(count(134)).toBe(total);
  }
});

it('T-TPL-C223-8 小标题逐字停顿并在 f59 补全', () => {
  for (const [i, f] of [20, 28, 32, 36, 42, 45, 50, 59].entries()) {
    expect(headingCount(f - 1, 8)).toBe(i);
    expect(headingCount(f, 8)).toBe(i + 1);
  }
  expect(headingCount(59, 17)).toBe(17);
  expect(headingCount(59, 0)).toBe(0);
});

it('T-TPL-C223-2 名称与编号留在展品上下', () => {
  const p = labelAt(171, 'A');
  expect(p.itemY + 155 * serialScale(true) / Math.SQRT2).toBeLessThan(p.serialY - 8);
  expect(p.shift).toBe(0);
  expect(p.serialY - p.itemY).toBeGreaterThan(80);
});

it('T-TPL-C223-3 中英文预设与原片分段时长', () => {
  for (const locale of ['zh-CN', 'en']) {
    const [standard, alternate] = manifest.presets!.map(p => applyPreset(manifest.params!, p, { locale }));
    expect(standard).toMatchObject({ ...refDurations(SEG), motionBlur: true });
    expect(standard).toMatchObject({ name: 'MedBlade', origin: 'Built with Studio, the best editor\nfor creators.', lens: true });
    expect(alternate).toMatchObject({'serial': 708});
    expect(sanitizeParams(manifest.params!, alternate!, { locale })).toEqual(alternate);
  }
});

it('T-TPL-C223-4 调时后分界和声音事件仍能逆向定位', () => {
  const win = overlayWindows(30, 0.37, 4.2, 0.9);
  for (const f of [SEG.inStart, SEG.inEnd, SEG.outStart, SEG.outEnd, 9, 19, 221]) {
    expect(refFrameAt(timeAtRef(f, win, SEG), win, SEG)).toBeCloseTo(f);
  }
});

it('T-TPL-C223-5 编号引线随来历、模式与时间一起开关', async () => {
  const resolve = createRequire(new URL('../../packages/engine/package.json', import.meta.url)).resolve;
  const moduleUrl = new URL('./three.module.js', pathToFileURL(resolve('three')));
  const THREE = (await import(moduleUrl.href)) as SetupContext['THREE'];
  const base = applyPreset(manifest.params!, manifest.presets![0]!, { locale: 'en' });
  for (const [serial, origin, expected] of [[708, 'A', true], [708, ' ', false], [12, 'A', false]] as const) {
    const scene = new THREE.Scene();
    const instance = await template.setup({
      THREE, scene, stage: { width: 1920, height: 1080, aspect: 16 / 9, fps: 60 },
      params: { ...base, origin, serial }, audio: { cue: () => {} }, resources: { item: async () => null },
      text: { rasterize: () => ({ width: 24, height: 8, data: new Uint8Array(192) }), create: () => ({ object: new THREE.Group(), width: 24, height: 8, setOpacity: () => {} }) },
    } as unknown as SetupContext);
    for (const f of [35, 60, 171, 35]) {
      instance.update(f / 60);
      const alpha: number[] = [];
      scene.traverse(node => {
        if (!(node instanceof THREE.Mesh)) return;
        const colors = node.geometry.getAttribute('color');
        if (colors?.count === 48) for (const i of [9, 10, 11]) alpha.push(colors.getW(i * 4));
      });
      expect(alpha).toEqual(Array(3).fill(expected && f > 35 ? 1 : 0));
    }
    instance.dispose?.();
  }
});

it('T-TPL-C223-9 剑的光晕和物品等比跟随编号缩放，替换物不压缩', () => {
  expect(exhibitScale('minecraft:diamond_sword', false)).toEqual({ x: .95, y: .98 });
  expect(exhibitScale('minecraft:diamond_sword', true).y).toBeCloseTo(.98 * .61);
  expect(exhibitScale('minecraft:emerald', false)).toEqual({ x: 1, y: 1 });
  expect(lineLayout(0, 0)).toEqual({ x: 71.5, y: -58.8, width: 180 });
  expect(lineLayout(2, 1).x + lineLayout(2, 1).width).toBeCloseTo(255.55);
  expect(lineLayout(2, 2).y - lineLayout(2, 0).y).toBeCloseTo(22.4);
  for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) {
    const line = lineLayout(i, j);
    expect(line.x + line.width).toBeLessThan(270);
  }
});
