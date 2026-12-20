import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { expect, it } from 'vitest';
import type { SetupContext } from '../../packages/template-sdk/src/index';
import template from '../../packages/templates/tool-triptych/src/index';
import { applyPreset, sanitizeParams, TemplateManifestSchema } from '../../packages/template-sdk/src/index';
import { overlayWindows } from '../../packages/templates/_lib/src/timing';
import { timeAtRef, refFrameAt } from '../../packages/templates/_lib/src/ref-track';
import { frameCount } from '../../packages/engine/src/frames';
import { CUES, SEG, TOOL_FIT, pose, sweepAt, triptychDuration } from '../../packages/templates/tool-triptych/src/layout';
const manifest = TemplateManifestSchema.parse(JSON.parse(readFileSync(new URL('../../packages/templates/tool-triptych/manifest.json', import.meta.url), 'utf8')));
it('T-TPL-C329-1 圆幕半径先扩后收', () => {
  for (const [f, r] of [[10, 48.5], [20, 164.2], [30, 275.5], [40, 333.7], [175, 364.1], [182, 319.5], [190, 198.3], [194, 85], [195, 62]] as const) {
    expect(Math.abs(pose(f).radius - r)).toBeLessThan(.5);
  }
  for (const f of [1, 2, 3]) expect(pose(f).opacity).toBeCloseTo(pose(199 - f).opacity);
  expect(pose(2).opacity).toBeCloseTo(.66);
  expect(pose(199).radius).toBe(0);
});
it('T-TPL-C329-2 中板先进入，左右板先消散', () => {
  expect([0, 1, 2].map(i => 54 + pose(40, i).y)).toEqual([199, 146, 308]);
  expect([33, 34, 35, 37, 40].map(f => 54 + pose(f, 1).y)).toEqual([262, 227, 204, 174, 146]);
  expect([0, 1, 2].map(i => 54 + pose(81, i).y)).toEqual([61, 59, 67]);
  expect([0, 1, 2].map(i => 54 + pose(105, i).y)).toEqual([54, 54, 54]);
  expect(pose(40, 0).letters).toBeGreaterThan(0);
  expect(pose(40, 1).letters).toBe(0);
  expect(pose(40, 2).letters).toBe(0);
  expect(pose(28).title).toBeCloseTo(2 / 7);
  expect(pose(35).tag).toBeCloseTo(5 / 9);
  expect(pose(40, 1).y).toBeLessThan(pose(40, 0).y);
  expect(pose(40, 2).y).toBeGreaterThan(pose(40, 0).y);
  expect(pose(181, 1).tile).toBeLessThan(pose(181, 2).tile);
});
it('T-TPL-C329-3 双语预设可往返，默认总帧数和参考片一致', () => {
  for (const locale of ['zh-CN', 'en']) {
    const values = manifest.presets!.map(p => applyPreset(manifest.params!, p, {
      locale
    }));
    expect(values[0]).toMatchObject({ tag: 'LEGENDARY', title: 'WEAPONS', label1: 'HIVEMIND', name1: 'SWORD', label2: "DAWN'S", name2: 'BOW', label3: 'RUIN', name3: 'VANDAL' });
    expect(values[0]).not.toEqual(values[1]);
    for (const p of values) {
      expect(sanitizeParams(manifest.params!, JSON.parse(JSON.stringify(p)), {
        locale
      })).toEqual(p);
      expect(Math.round((Number(p.inDuration) + Number(p.hold) + Number(p.outDuration)) * 60)).toBe(200);
    }
  }
});
it('T-TPL-C329-4 拉长停留后音画仍同步，倒序跳帧得到相同姿态', () => {
  const win = overlayWindows(30, .7, 8, .4);
  const frames = CUES.flatMap(f => [f - 1, f, f + 1]);
  for (const f of frames) expect(refFrameAt(timeAtRef(f, win, SEG), win, SEG)).toBeCloseTo(f);
  expect(frames.map(f => pose(f))).toEqual([...frames].reverse().map(f => pose(f)).reverse());
});

it('T-TPL-C329-5 三栏位置不随菱孔下沉，外栏先透光，中栏最后合拢', () => {
  for (let i = 0; i < 3; i++) {
    for (let f = 174; f <= 197; f += .5) {
      const p = pose(f, i);
      expect(p.y).toBe(0);
      expect(p.roll).toBe(0);
      expect(p.outer).toBeGreaterThanOrEqual(p.inner);
    }
  }
  expect(pose(174, 0).outer).toBe(0);
  expect(pose(175, 2).outer).toBeGreaterThan(0);
  expect(pose(182, 0)).toMatchObject({ outer: 10, inner: .3 });
  expect(pose(185, 1).outer).toBeCloseTo(1.5);
  expect(pose(189, 1).inner).toBeCloseTo(2);
  expect(pose(192, 1).inner).toBeCloseTo(10);
  expect(pose(192, 2).inner).toBeGreaterThan(18.2);
  expect(pose(197, 1).inner).toBeGreaterThan(18.2);
});

it('T-TPL-C329-6 主副标题从右收字，左沿同时向中间移动', () => {
  expect(pose(22).title).toBeCloseTo(1 / 7);
  expect(pose(28).titleLeft).toBe(275);
  expect(pose(51).title).toBe(1);
  expect(pose(173).tag).toBeCloseTo(8 / 9);
  expect(pose(174).title).toBeCloseTo(6 / 7);
  expect(pose(185)).toMatchObject({ titleLeft: 267, tagLeft: 300 });
  expect(pose(190).title).toBeCloseTo(1 / 7);
  expect(pose(193).title).toBe(0);
});

it('T-TPL-C329-7 F199 空场计入 200 帧，三栏斜扫高光按实测顺序经过中心', () => {
  const p = applyPreset(manifest.params!, manifest.presets![0]!, { locale: 'en' });
  const playback = Number(p.inDuration) + Number(p.hold) + Number(p.outDuration);
  expect(frameCount(triptychDuration(playback), 60)).toBe(200);
  expect(pose(198).opacity).toBeGreaterThan(0);
  expect(pose(199).opacity).toBe(0);
  for (const [i, f] of [117, 131, 136].entries()) {
    expect(sweepAt(f - 1, i)).toBeLessThan(0);
    expect(sweepAt(f, i)).toBe(0);
    expect(sweepAt(f + 1, i)).toBeGreaterThan(0);
    expect(sweepAt(175, i)).toBeGreaterThan(220);
  }
  expect(TOOL_FIT[1].x).toBe(-19);
  expect(TOOL_FIT[2].width * 125).toBeCloseTo(99, 0);
});

it('T-TPL-C329-8 实例输出 200 帧，末帧整个快门内无可见图层，回跳后光带恢复', async () => {
  const resolve = createRequire(new URL('../../packages/engine/package.json', import.meta.url)).resolve;
  const THREE = await import(new URL('./three.module.js', pathToFileURL(resolve('three'))).href) as SetupContext['THREE'];
  const scene = new THREE.Scene();
  const params = applyPreset(manifest.params!, manifest.presets![0]!, { locale: 'en' });
  const instance = await template.setup({
    THREE, params, scene,
    stage: { width: 1920, height: 1080, aspect: 16 / 9, fps: 60, pixelScale: 1 },
    resources: { item: async () => ({ single: () => new THREE.Group() }) },
    audio: { cue() {} },
  } as unknown as SetupContext);
  expect(frameCount(instance.duration, 60)).toBe(200);
  const fog = scene.children.find(o => o.renderOrder === 500);
  if (!(fog instanceof THREE.Mesh && fog.material instanceof THREE.ShaderMaterial)) throw new Error('缺少前景光带');
  const sweeps = fog.material.uniforms.sweeps!.value as Float32Array;
  instance.update(131 / 60);
  const first = Array.from(sweeps);
  expect(first[1]).toBe(0);
  instance.update(198 / 60);
  expect(fog.visible).toBe(true);
  for (const f of [0, .24, 198.76, 199]) {
    instance.update(f / 60);
    expect(scene.children.some(o => o.visible)).toBe(false);
  }
  instance.update(131 / 60);
  expect(Array.from(sweeps)).toEqual(first);
  expect(fog.visible).toBe(true);
  instance.dispose?.();
});
