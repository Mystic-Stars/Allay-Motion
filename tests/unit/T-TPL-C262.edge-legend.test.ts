import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { applyPreset, sanitizeParams, TemplateManifestSchema } from '../../packages/template-sdk/src/index';
import { refDurations, refFrameAt, timeAtRef } from '../../packages/templates/_lib/src/ref-track';
import { overlayWindows } from '../../packages/templates/_lib/src/timing';
import { SEG, contour, inscriptionAt, plaque, shaftProjection, space } from '../../packages/templates/edge-legend/src/layout';

import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import type { SetupContext } from '../../packages/template-sdk/src/index';
import template, { inscriptionFont } from '../../packages/templates/edge-legend/src/index';
import { tridentPhaseAtTime } from '../../packages/templates/edge-legend/src/finish';

it('T-TPL-C262-8 默认三叉戟使用一个原版立体模型并保持竖直，倒拖后仍居中', async () => {
  const resolve = createRequire(new URL('../../packages/engine/package.json', import.meta.url)).resolve;
  const THREE = await import(new URL('./three.module.js', pathToFileURL(resolve('three'))).href) as SetupContext['THREE'];
  const params = applyPreset(manifest.params!, manifest.presets![0]!, { locale: 'en' });
  expect(params.item).toBe('minecraft:trident');
  expect(params.name).toHaveLength(10);
  expect(params.epithet).toHaveLength(10);
  expect(inscriptionAt(0, 9, 10).y).toBeCloseTo(64.8);
  expect(inscriptionAt(1, 9, 10).y).toBeCloseTo(61.65);
  const scene = new THREE.Scene();
  const object = new THREE.Mesh(new THREE.PlaneGeometry(), new THREE.MeshBasicMaterial({ map: new THREE.Texture() }));
  const views: string[] = [];
  const instance = await template.setup({
    THREE, scene, stage: { width: 640, height: 360, aspect: 16 / 9, fps: 60 },
    params: { ...params, item: 'minecraft:trident' },
    resources: {
      texture: async (id: string) => id.includes('font/') ? null : new THREE.Texture(),
      item: async (id: string) => ({ kind: 'item', single({ view }: { view: string }) { views.push(`${id}/${view}`); return object; } }),
    },
      text: { create: () => ({ object: new THREE.Group(), width: 8, setOpacity: () => {} }) }, audio: { cue: () => {} },
  } as unknown as SetupContext);
  try {
    expect(views).toEqual(['minecraft:trident/model']);
    expect(object.material.customProgramCacheKey()).toContain('edge-legend-trident');
    expect(object.parent!.rotation.z).toBeCloseTo(0);
    const exhibit = object.parent!.parent!;
    for (const f of [165, 249, 15, 16, 165]) {
      instance.update(f / 60);
      expect(exhibit.visible).toBe(f === 16 || f === 165);
      expect(exhibit.scale.x).toBeCloseTo(plaque(f, 14).show);
    }
  } finally { instance.dispose?.(); }
});

it('T-TPL-C262-9 扫光相位由模板时间驱动，30/60 fps 同一时刻一致，范围外关闭', async () => {
  const shaftY = .42;
  expect(tridentPhaseAtTime(11 / 30, shaftY)).toBeCloseTo(tridentPhaseAtTime(22 / 60, shaftY));
  expect(tridentPhaseAtTime(0, shaftY)).not.toBe(tridentPhaseAtTime(11 / 30, shaftY));
  const activeFrames = Array.from({ length: 256 }, (_, frame) => frame >= 8 && frame <= 21 ? 1 : 0);
  expect(activeFrames.filter(Boolean)).toHaveLength(14);
  expect(activeFrames[0]).toBe(0);
  expect(activeFrames[22]).toBe(0);
});

it('T-TPL-C262-5 缺符文图集回退默认链，保留字重和手选字体', async () => {
  const font = { family: 'minecraft:alt', bold: true, shadow: false };
  for (const size of [0, 16, 129, 128, 256]) {
    const ctx = { resources: { texture: async () => size ? { image: { width: size, height: size } } : null } };
    expect(await inscriptionFont(ctx, font)).toEqual({ ...font, family: [128, 256].includes(size) ? font.family : 'minecraft:default' });
    const manual = { ...font, family: 'embedded:default' };
    expect(await inscriptionFont(ctx, manual)).toEqual(manual);
  }
});

const manifest = TemplateManifestSchema.parse(JSON.parse(readFileSync(new URL('../../packages/templates/edge-legend/manifest.json', import.meta.url), 'utf8')));

it('T-TPL-C262-1 最大角度时四角仍在安全区', () => {
  for (let f = 7; f <= 249; f++) expect(space(f, 30)).toBeLessThan(121);
  expect(plaque(125, 14)).toMatchObject({ width: 135, height: 200 });
  expect(plaque(183, 14)).toMatchObject({ width: 127, height: 186 });
  expect(plaque(165, 30).width).toBe(132);
});

it('T-TPL-C262-2 刻字层不跟随牌面翻转，顶部留白', () => {
  for (const tilt of [0, 14, 30]) { const p = plaque(165, tilt);
  expect(p.textAngle).toBe(0);
  const data = new Uint8Array(16 * 16 * 4);
  for (let i = 2; i <= 14; i++) data[4 * (i * 16 + i) + 3] = 255;
  const bounds = contour({ data, width: 16, height: 16 }, Math.PI / 4, false, tilt);
  expect(bounds.halfHeight).toBeCloseTo(65);
  expect(bounds.halfWidth + 78 * Math.sin(tilt * Math.PI / 900)).toBeLessThan(p.textX - 6);
  expect(contour(null, 0, false, tilt).halfWidth).toBeLessThan(p.textX - 6);
  expect(plaque(21, tilt).sweep).toBe(1);
  }
});

it('T-TPL-C262-6 展牌先伸展，内层在第十六帧开始显现', () => {
  expect(plaque(10, 14).cx).toBeCloseTo(318.625);
  expect(plaque(15, 14).show).toBe(0);
  expect(plaque(16, 14).show).toBeGreaterThan(0);
  expect(plaque(165, 14)).toMatchObject({ cx: 314, cy: 183, show: 1 });
  expect(plaque(249, 14).show).toBe(0);
});

it('T-TPL-C262-7 刻字从两列中部错时显现，亮度渐变方向相反', () => {
  expect(inscriptionAt(0, 4, 8).start).toBe(18);
  expect(inscriptionAt(1, 4, 8).start).toBe(23);
  expect(inscriptionAt(0, 0, 8)).toMatchObject({ color: '#39ffe3', y: -63 });
  expect(inscriptionAt(1, 0, 8).color).toBe('#ffffff');
  expect(inscriptionAt(0, 7, 8).color).toBe('#ffffff');
  expect(inscriptionAt(1, 7, 8).color).toBe('#39ffe3');
  expect(inscriptionAt(1, 39, 40).y).toBeLessThan(72);
});

it('T-TPL-C262-3 中英文预设与原片分段时长', () => {
  for (const locale of ['zh-CN', 'en']) {
    const [standard, alternate] = manifest.presets!.map(p => applyPreset(manifest.params!, p, { locale }));
    expect(standard).toMatchObject({ ...refDurations(SEG), motionBlur: true });
    expect(alternate).toMatchObject({'tilt': 0});
    expect(sanitizeParams(manifest.params!, alternate!, { locale })).toEqual(alternate);
  }
});

it('T-TPL-C262-4 调时后分界和声音事件仍能逆向定位', () => {
  const win = overlayWindows(30, 0.37, 4.2, 0.9);
  for (const f of [SEG.inStart, SEG.inEnd, SEG.outStart, SEG.outEnd, 2, 9, 20, 21, 22, 249]) {
    expect(refFrameAt(timeAtRef(f, win, SEG), win, SEG)).toBeCloseTo(f);
  }
});

it('T-TPL-C262-10 斜向物品按柄轴投影，刻字和印章两侧留空', () => {
  const data = new Uint8Array(16 * 16 * 4);
  for (let j = 1; j < 15; j++) data[4 * (j * 16 + j) + 3] = 255;
  const shaft = shaftProjection({ data, width: 16, height: 16 }, false, 14);
  expect(shaft.angle).toBeCloseTo(Math.PI / 4);
  expect(shaft.lean).toBeCloseTo(7 * Math.PI / 180);
  expect(shaft.halfHeight).toBeCloseTo(77);
  expect(shaft.halfWidth).toBeLessThan(29);
  expect(shaft.y).toBeCloseTo(0);
  expect(shaftProjection({ data, width: 16, height: 16 }, false, 0).lean).toBe(0);
  expect(shaft.halfHeight * 2).toBeGreaterThan(3 * contour(null, 0, false, 14).halfHeight * 2);
});

it('T-TPL-C262-11 资源栈返回多层组时，读子网格贴图并按柄轴展开展品', async () => {
  const resolve = createRequire(new URL('../../packages/engine/package.json', import.meta.url)).resolve;
  const THREE = await import(new URL('./three.module.js', pathToFileURL(resolve('three'))).href) as SetupContext['THREE'];
  const pixels = new Uint8Array(16 * 16 * 4);
  for (let i = 1; i < 15; ++i) pixels[(i * 17) * 4 + 3] = 255;
  const texture = new THREE.DataTexture(pixels, 16, 16);
  const group = new THREE.Group();
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(), new THREE.MeshBasicMaterial({ map: texture }));
  group.add(mesh);
  const scene = new THREE.Scene();
  const params = applyPreset(manifest.params!, manifest.presets![0]!, { locale: 'en' });
  const instance = await template.setup({
    THREE, scene, stage: { width: 640, height: 360, aspect: 16 / 9, fps: 60 }, params,
    resources: { texture: async () => null, item: async () => ({ kind: 'item', single: () => group }) },
    text: { create: () => ({ object: new THREE.Group(), width: 8, setOpacity: () => {} }) }, audio: { cue: () => {} },
  } as unknown as SetupContext);
  try {
    const item = group.parent!;
    expect(item.rotation.z).toBeCloseTo(Math.PI / 4);
    expect(item.scale.x).toBeGreaterThan(110);
    expect(item.parent!.rotation.z).toBeCloseTo(7 * Math.PI / 180);
    const exhibit = item.parent!.parent!;
    for (const f of [165, 15.2, 16, 249, 165]) {
      instance.update(f / 60);
      expect(exhibit.visible).toBe(f === 165 || f === 16);
    }
  } finally {
    instance.dispose?.();
    mesh.geometry.dispose();
    mesh.material.dispose();
    texture.dispose();
  }
});
