import { frameCount } from '../../packages/engine/src/frames';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import type { SetupContext } from '../../packages/template-sdk/src/index';
import template from '../../packages/templates/survey-slices/src/index';
import { titlePose } from '../../packages/templates/survey-slices/src/heading';

it('T-TPL-C190-7 标题错行只持续对应一帧，前框和底栏按各自轨迹运动', () => {
  for (const f of [24, 39, 41, 61, 64, 67, 210, 288]) expect(titlePose(f).offsets).toEqual([]);
  expect(titlePose(40)).toMatchObject({ start: 56 });
  expect(titlePose(40).offsets.slice(0, 4)).toEqual([4, 4, -3, -5]);
  expect([62, 63, 66, 94, 95, 263, 286].map(f => titlePose(f).start)).toEqual([56, 79, 66, 79, 55, 63, 76]);
  expect(pose(55)).toMatchObject({ slide: 29, tilt: .052, frontY: 217, codeWidth: 166 });
  expect(pose(210).codeWidth).toBeGreaterThan(200);
  const frames = [40, 62, 63, 66, 172, 210, 282];
  expect(frames.map(titlePose)).toEqual([...frames].reverse().map(titlePose).reverse());
});
import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { applyPreset, sanitizeParams, TemplateManifestSchema } from '../../packages/template-sdk/src/index';
import { overlayWindows } from '../../packages/templates/_lib/src/timing';
import { timeAtRef, refFrameAt } from '../../packages/templates/_lib/src/ref-track';
import { CUES, SEG, frontPose, pose } from '../../packages/templates/survey-slices/src/layout';
const manifest = TemplateManifestSchema.parse(JSON.parse(readFileSync(new URL('../../packages/templates/survey-slices/manifest.json', import.meta.url), 'utf8')));
it('T-TPL-C190-1 圆弧先从下缘推上，再从下缘撤走', () => {
  const defaults = applyPreset(manifest.params!, manifest.presets![0]!, { locale: 'en' });
  expect(defaults).toMatchObject({ frontPhoto: '', backPhoto: '', showStructures: false });
  expect(defaults.code).toMatch(/[ﾊﾌ]/);
  expect(pose(19).top).toBe(55);
  expect(pose(12).top).toBe(264);
  expect(pose(34).top).toBeLessThan(-150);
  expect(pose(368).bottom).toBe(151);
});
it('T-TPL-C190-2 三条注解分别出现，照片放缓', () => {
  expect([0, 1, 2].map(i => pose(130, i).note)).toEqual([1, 1, 0]);
  expect(pose(220, 2).note).toBe(1);
  expect(pose(19).slide).toBeGreaterThan(pose(54).slide);
});
it('T-TPL-C190-3 双语预设可往返，默认总帧数和参考片一致', () => {
  for (const locale of ['zh-CN', 'en']) {
    const values = manifest.presets!.map(p => applyPreset(manifest.params!, p, {
      locale
    }));
    expect(values[0]).not.toEqual(values[1]);
    for (const p of values) {
      expect(sanitizeParams(manifest.params!, JSON.parse(JSON.stringify(p)), {
        locale
      })).toEqual(p);
      const seconds = Number(p.inDuration) + Number(p.hold) + Number(p.outDuration);
      expect(seconds * 60).toBeCloseTo(373, 8);
      expect(frameCount(seconds, 60)).toBe(374);
    }
  }
});
it('T-TPL-C190-4 拉长停留后音画仍同步，倒序跳帧得到相同姿态', () => {
  const win = overlayWindows(30, .7, 8, .4);
  const frames = CUES.flatMap(f => [f - 1, f, f + 1]);
  for (const f of frames) expect(refFrameAt(timeAtRef(f, win, SEG), win, SEG)).toBeCloseTo(f);
  expect(frames.map(f => pose(f))).toEqual([...frames].reverse().map(f => pose(f)).reverse());
});

it('T-TPL-C190-6 默认双空框不取资源，横图优先于结构并居中裁切', async () => {
  const resolve = createRequire(new URL('../../packages/engine/package.json', import.meta.url)).resolve;
  const THREE = (await import(pathToFileURL(resolve('three')).href)) as SetupContext['THREE'];
  for (const supplied of [false, true]) {
    const params = applyPreset(manifest.params!, manifest.presets![0]!, { locale: 'en' });
    const scene = new THREE.Scene();
    const texture = new THREE.DataTexture(new Uint8Array(8), 2, 1);
    const loaded: string[] = [];
    const ctx = {
      THREE, scene, stage: { width: 1920, height: 1080, fps: 60 },
      params: supplied ? { ...params, frontPhoto: 'front', backPhoto: 'back', showStructures: true } : params,
      resources: { texture: async (id: string) => { loaded.push(id); return texture; } },
      audio: { cue() {} }, text: { create: () => ({ object: new THREE.Group(), width: 16, setOpacity() {} }) }
    } as unknown as SetupContext;
    const instance = await template.setup(ctx);
    const sample = () => {
      instance.update(172 / 60);
      const bounds: number[][] = [];
      scene.traverse(m => {
        if (!(m instanceof THREE.Mesh) || !(m.material instanceof THREE.MeshBasicMaterial) || m.material.map !== texture) return;
        const pos = m.geometry.getAttribute('position');
        const uv = m.geometry.getAttribute('uv');
        expect(uv.getX(0)).toBeCloseTo((1 - 134 / 368) / 2);
        expect(uv.getX(2)).toBeCloseTo(1 - uv.getX(0));
        bounds.push([pos.getX(2) - pos.getX(0), pos.getY(0) - pos.getY(1)]);
      });
      return bounds;
    };
    const first = sample();
    expect(first).toEqual(supplied ? [[134, 184], [134, 184]] : []);
    expect(loaded).toEqual(supplied ? ['back', 'front'] : []);
    instance.update(19 / 60);
    expect(sample()).toEqual(first);
    instance.dispose?.();
    texture.dispose();
  }
});

it('T-TPL-C190-5 只剖前景屋顶和近墙，缺结构时各用一个备用物品', async () => {
  const resolve = createRequire(new URL('../../packages/engine/package.json', import.meta.url)).resolve;
  const THREE = (await import(pathToFileURL(resolve('three')).href)) as SetupContext['THREE'];
  for (const missing of [false, true]) {
    const params = applyPreset(manifest.params!, manifest.presets![0]!, { locale: 'en' });
    params.showStructures = true;
    const requested: [string, boolean][] = [];
    const hidden: number[] = [];
    const fallback: string[] = [];
    let committed = 0, disposed = 0;
    const blocks = [{ y: 8, z: 2 }, { y: 5, z: 9 }, { y: 3, z: 9 }, { y: 7, z: 8 }];
    const ctx = {
      THREE, params, scene: new THREE.Scene(), stage: { width: 1920, height: 1080, fps: 60 },
      audio: { cue() {} }, text: { create: () => ({ object: new THREE.Group(), width: 16, setOpacity() {} }) },
      resources: {
        structure: async (id: string, options: { cutaway: boolean }) => {
          requested.push([id, options.cutaway]);
          if (missing) return null;
          return {
            size: [10, 10, 10], blockCount: blocks.length, block: (index: number) => blocks[index],
            mesh: () => ({
              object: new THREE.Group(), commit() { committed++; }, dispose() { disposed++; },
              setBlock(index: number, offset: number[], size: number) {
                expect(options.cutaway).toBe(true);
                expect(offset).toEqual([0, 0, 0]);
                expect(size).toBe(0);
                hidden.push(index);
              }
            })
          };
        },
        item: async (id: string) => { fallback.push(id); return { single: () => new THREE.Group() }; }
      }
    } as unknown as SetupContext;
    const instance = await template.setup(ctx);
    for (const frame of [172, 19, 172]) instance.update(frame / 60);
    expect(requested).toEqual([[params.building, false], [params.structure, true]]);
    expect(hidden).toEqual(missing ? [] : [0, 1]);
    expect(fallback).toEqual(missing ? [params.item, params.item] : []);
    expect(committed).toBe(missing ? 0 : 2);
    instance.dispose?.();
    expect(disposed).toBe(committed);
  }
});

it('T-TPL-C190-8 第一段说明随弧顶露出，遮罩前后各有一次曝光变化', () => {
  expect([14, 16, 17, 19, 20, 22, 30].map(f => pose(f).top)).toEqual([225, 171, 136, 55, 21, -34, -138]);
  expect([358, 360, 362, 364, 367, 371].map(f => pose(f).bottom)).toEqual([484, 428, 369, 300, 189, 49]);
  expect(pose(19).note).toBe(1);
  expect([19, 30, 45, 346, 353, 360].map(f => pose(f).exposure)).toEqual([1.8, 1.4, 1, 1, 1.2, 1.46]);
  expect(pose(346.5).exposure).toBeCloseTo(1.01375);
});

it('T-TPL-C190-9 第二、三条先闪后暗，星标分开取样，实拍前框不随取帧顺序漂移', () => {
  for (const [row, first, dip] of [[1, 96, 99], [2, 200, 204]] as const) {
    expect(pose(first - 1, row)).toMatchObject({ note: 0, star: 0 });
    expect(pose(first, row).note).toBeGreaterThan(pose(dip, row).note);
    expect(pose(dip, row).star).toBeGreaterThan(.6);
    expect(pose(first + 17, row).note).toBe(1);
  }
  expect(frontPose(172).y).toBe(213);
  expect(frontPose(210)).toMatchObject({ x: 411, y: 217 });
  expect(frontPose(172).tilt).toBeCloseTo(.051);
});
