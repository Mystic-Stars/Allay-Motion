import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { expect, it } from 'vitest';
import type { SetupContext } from '../../packages/template-sdk/src/index';
import template from '../../packages/templates/charm-seal/src/index';
import { applyPreset, sanitizeParams, TemplateManifestSchema } from '../../packages/template-sdk/src/index';
import { refDurations, refFrameAt, timeAtRef } from '../../packages/templates/_lib/src/ref-track';
import { overlayWindows } from '../../packages/templates/_lib/src/timing';
import { SEG, exposureAt, headingAt, identify, letterScale, rankFit, rowAt } from '../../packages/templates/charm-seal/src/layout';

const manifest = TemplateManifestSchema.parse(JSON.parse(readFileSync(new URL('../../packages/templates/charm-seal/manifest.json', import.meta.url), 'utf8')));

it('T-TPL-C231-1 第四角完成后才显示属性', () => {
  expect([15, 16, 17].map(f => identify(f).ready)).toEqual([false, true, true]);
  expect(rowAt(15, 0)).toBe(0);
  expect(rowAt(17, 0)).toBeGreaterThan(0);
  expect(rowAt(39, 1)).toBeCloseTo(0.45);
  expect(rowAt(48, 2)).toBe(0);
  expect(rowAt(73, 2)).toBe(1);
});

it('T-TPL-C231-8 开场环境光上下两区分别衰减，退幕时不再闪亮', () => {
  expect(exposureAt(21)).toEqual({ top: 1, floor: 1 });
  expect(exposureAt(54).top).toBeCloseTo(0.19, 12);
  expect(exposureAt(54).floor).toBeCloseTo(0.23, 12);
  for (let f = 8; f <= 73; f++) {
    expect(exposureAt(f).top).toBeLessThanOrEqual(exposureAt(f - 1).top);
    expect(exposureAt(f).floor).toBeLessThanOrEqual(exposureAt(f - 1).floor);
  }
  for (const f of [73, 225, 311, 341]) expect(exposureAt(f)).toEqual({ top: 0, floor: 0 });
});

it('T-TPL-C231-9 首行末字从 f25 起长，改变长度后仍按同一时间落稳', () => {
  for (const count of [1, 13, 40]) {
    for (let j = 0; j < count; j++) {
      const scale = (f: number) => letterScale(rowAt(f, 0), j, count);
      expect(scale(15)).toBe(0);
      expect(scale(30)).toBe(1);
      for (let f = 16; f <= 30; f++) expect(scale(f)).toBeGreaterThanOrEqual(scale(f - 1));
      if (j > 0 && j === count - 1) {
        expect(scale(24)).toBe(0);
        expect(scale(25)).toBeGreaterThan(0);
      }
    }
  }
  expect(letterScale(rowAt(21, 0), 9, 13)).toBeLessThan(0.1);
  expect(letterScale(rowAt(21, 0), 0, 13)).toBe(1);
});

it('T-TPL-C231-2 角标顺序独立于印色', () => {
  expect(identify(10).corners).toEqual([1, 1, 0, 0]);
  expect(identify(13).corners).toEqual([1, 1, 1, 0]);
  expect(identify(340).radius).toBe(60);
});

it('T-TPL-C231-3 中英文预设与原片分段时长', () => {
  for (const locale of ['zh-CN', 'en']) {
    const [standard, alternate] = manifest.presets!.map(p => applyPreset(manifest.params!, p, { locale }));
    expect(standard).toMatchObject({ ...refDurations(SEG), motionBlur: true });
    expect(alternate).toMatchObject({'seal': '#BE9275'});
    expect(sanitizeParams(manifest.params!, alternate!, { locale })).toEqual(alternate);
  }
});

it('T-TPL-C231-7 停留只拉长全屏段，退出的首个收缩帧不受停留时长影响', () => {
  for (const hold of [0.1, 238 / 60, 20]) {
    const win = overlayWindows(60, 73 / 60, hold, 38 / 60);
    expect(identify(refFrameAt(win.out.start, win, SEG)).radius).toBe(368);
    expect(identify(refFrameAt(win.out.start + 1 / 60, win, SEG)).radius).toBeCloseTo(366);
  }
});

it('T-TPL-C231-5 三种画幅中光带中心与展品的世界坐标一致', async () => {
  const resolve = createRequire(new URL('../../packages/engine/package.json', import.meta.url)).resolve;
  const THREE = await import(new URL('./three.module.js', pathToFileURL(resolve('three'))).href) as SetupContext['THREE'];
  // 默认入场物与第一行图标同名。为两个主物槽单独命名，避免依赖遍历顺序。
  const params = {
    ...applyPreset(manifest.params!, manifest.presets![0]!, { locale: 'en' }),
    intro: 'test:opening', item: 'test:exhibit',
  };
  for (const [width, height] of [[1920, 1080], [1080, 1920], [1080, 1080]] as const) {
    const scene = new THREE.Scene();
    const instance = await template.setup({
      THREE, scene, params, stage: { width, height, aspect: width / height, fps: 60 }, audio: { cue: () => {} },
      resources: { item: async (id: string) => ({ single() { const obj = new THREE.Group(); obj.name = id; return obj; } }) },
      text: { rasterize: () => ({ width: 12, height: 14, data: new Uint8Array(168) }), create: () => ({ object: new THREE.Group(), width: 12, height: 8, setOpacity: () => {} }) },
    } as unknown as SetupContext);
    for (const f of [16, 20.2, 20.8, 39, 225, 325, 16]) {
      instance.update(f / 60);
      scene.updateMatrixWorld(true);
      const centers: number[][] = [], halos: number[][] = [];
      scene.traverseVisible(node => {
        if (node.name === params.intro || node.name === params.item) {
          expect(node.name).toBe(Math.round(f) < 21 ? params.intro : params.item);
          centers.push([node.matrixWorld.elements[12]!, node.matrixWorld.elements[13]!]);
        }
        if (!(node instanceof THREE.Mesh) || !(node.material instanceof THREE.ShaderMaterial)) return;
        const { viewport, pose } = node.material.uniforms;
        if (viewport && pose) halos.push([pose.value.x * width / viewport.value.x, -pose.value.y * height / viewport.value.y]);
      });
      expect(centers).toHaveLength(1);
      expect(halos).toHaveLength(1);
      expect(centers[0]![0]).toBeCloseTo(halos[0]![0]!);
      expect(centers[0]![1]).toBeCloseTo(halos[0]![1]!);
    }
    instance.dispose?.();
  }
});

it('T-TPL-C231-10 两把剑各只创建一个立体模型，反光贴合前表面，属性图标仍用 GUI', async () => {
  const resolve = createRequire(new URL('../../packages/engine/package.json', import.meta.url)).resolve;
  const THREE = await import(new URL('./three.module.js', pathToFileURL(resolve('three'))).href) as SetupContext['THREE'];
  const scene = new THREE.Scene();
  const params = applyPreset(manifest.params!, manifest.presets![0]!, { locale: 'en' });
  const calls: string[] = [];
  const instance = await template.setup({
    THREE, scene, params, stage: { width: 640, height: 360, aspect: 640 / 360, fps: 60 }, audio: { cue: () => {} },
    resources: { item: async (id: string) => ({ kind: 'item', single({ view }: { view: string }) {
      calls.push(`${id}/${view}`);
      const mesh = new THREE.Mesh(new THREE.PlaneGeometry(), new THREE.MeshBasicMaterial({ map: new THREE.Texture() }));
      mesh.name = id;
      return mesh;
    } }) },
    text: { rasterize: () => ({ width: 12, height: 14, data: new Uint8Array(168) }), create: () => ({ object: new THREE.Group(), width: 12, height: 8, setOpacity: () => {} }) },
  } as unknown as SetupContext);
  expect(calls).toEqual([`${params.intro}/model`, `${params.item}/model`, ...[params.icon1, params.icon2, params.icon3].map(id => `${id}/gui`)]);
  for (const frame of [20, 21, 225, 20]) {
    instance.update(frame / 60);
    const active: string[] = [];
    scene.traverseVisible(node => {
      if (!(node instanceof THREE.Mesh) || !(node.material instanceof THREE.ShaderMaterial)) return;
      const { standard, opening, tex } = node.material.uniforms;
      if (!standard) return;
      expect(standard.value).toBe(true);
      expect(opening!.value).toBe(frame < 21);
      const model = node.parent!.children[0]!;
      if (!(model instanceof THREE.Mesh) || !(model.material instanceof THREE.MeshBasicMaterial)) throw new Error('展品缺失');
      expect(tex!.value).toBe(model.material.map);
      expect(node.position.z).toBeCloseTo(model.scale.x / 32 + .05);
      expect(Math.abs(node.parent!.parent!.rotation.y)).toBeGreaterThan(.2);
      active.push(model.name);
    });
    expect(active).toEqual([frame < 21 ? params.intro : params.item]);
  }
  instance.dispose?.();
});

it('T-TPL-C231-6 圆孔先加速再减速，标题分两拍落下，品分先于品级', () => {
  for (const [f, radius] of [[2, 12], [4, 58], [7, 141], [16, 268], [41, 368], [312, 366],
    [325, 316], [338, 129], [339, 96], [341, 29], [344, 0]] as const) expect(identify(f).radius).toBe(radius);
  expect(headingAt(12, 'first')).toEqual({ dy: -10, opacity: 0.38 });
  expect(headingAt(15, 'rest').opacity).toBe(0);
  expect(headingAt(17, 'rest')).toEqual(headingAt(12, 'first'));
  expect(headingAt(21, 'score').opacity).toBeGreaterThan(0);
  expect(headingAt(21, 'rank').opacity).toBe(0);
  expect(headingAt(39, 'rank')).toEqual({ dy: 0, opacity: 1 });
  expect(rowAt(53, 2)).toBe(0);
  expect(rowAt(54, 2)).toBeGreaterThan(0);
});

it('T-TPL-C231-4 调时后分界和声音事件仍能逆向定位', () => {
  const win = overlayWindows(30, 0.37, 4.2, 0.9);
  for (const f of [SEG.inStart, SEG.inEnd, SEG.outStart, SEG.outEnd, 4, 12, 15, 16, 17, 32, 339]) {
    expect(refFrameAt(timeAtRef(f, win, SEG), win, SEG)).toBeCloseTo(f);
  }
});

it('T-TPL-C231-11 品级条限制真实字面，剑心按亮边配准，停留末可逆', () => {
  expect(rankFit(120, 18)).toBe(.5);
  expect(rankFit(46, 26)).toBe(.5);
  expect(rankFit(60, 13)).toBe(1);
  for (const [f, x, y] of [[39,486,179],[73,485,180],[155,482,183],
    [225,481,184],[270,485,184],[310,484,183],[73,485,180]] as const) {
    const p = identify(f);
    expect(320 + p.x).toBeCloseTo(x);
    expect(180 - p.y).toBeCloseTo(y);
  }
  expect(identify(56).angle).toBeGreaterThan(identify(39).angle);
});
