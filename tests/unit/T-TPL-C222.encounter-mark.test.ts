import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import type { SetupContext } from '../../packages/template-sdk/src/index';
import template from '../../packages/templates/encounter-mark/src/index';
import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { applyPreset, sanitizeParams, TemplateManifestSchema } from '../../packages/template-sdk/src/index';
import { overlayWindows } from '../../packages/templates/_lib/src/timing';
import { timeAtRef, refFrameAt } from '../../packages/templates/_lib/src/ref-track';
import { CUES, SEG, pose } from '../../packages/templates/encounter-mark/src/layout';
const manifest = TemplateManifestSchema.parse(JSON.parse(readFileSync(new URL('../../packages/templates/encounter-mark/manifest.json', import.meta.url), 'utf8')));
it('T-TPL-C222-1 生物先长大再变红，烟团第 58 帧出现', () => {
  expect(pose(35).height).toBe(262);
  expect(pose(53).hurt).toBe(0);
  expect(pose(58).smoke).toBe(1);
});
it('T-TPL-C222-2 末段物品越过下沿，烟团散尽', () => {
  expect(pose(62).height).toBe(223);
  expect(pose(87).x).toBe(561);
  expect(pose(97).smoke).toBeCloseTo(.88);
  expect(pose(93).y).toBeGreaterThan(360);
  expect(pose(103).smoke).toBe(0);
  expect(pose(66).height).toBe(0);
});
it('T-TPL-C222-3 双语预设可往返，默认总帧数和参考片一致', () => {
  for (const locale of ['zh-CN', 'en']) {
    const values = manifest.presets!.map(p => applyPreset(manifest.params!, p, {
      locale
    }));
    expect(values[0]).not.toEqual(values[1]);
    for (const p of values) {
      expect(sanitizeParams(manifest.params!, JSON.parse(JSON.stringify(p)), {
        locale
      })).toEqual(p);
      expect(Math.round((Number(p.inDuration) + Number(p.hold) + Number(p.outDuration)) * 60)).toBe(112);
    }
  }
});
it('T-TPL-C222-4 拉长停留后音画仍同步，倒序跳帧得到相同姿态', () => {
  const win = overlayWindows(30, .7, 8, .4);
  const frames = CUES.flatMap(f => [f - 1, f, f + 1]);
  for (const f of frames) expect(refFrameAt(timeAtRef(f, win, SEG), win, SEG)).toBeCloseTo(f);
  expect(frames.map(f => pose(f))).toEqual([...frames].reverse().map(f => pose(f)).reverse());
});

it('T-TPL-C222-5 受击倒拖后颜色复原，关烟后不显示任何团簇', async () => {
  const resolve = createRequire(new URL('../../packages/engine/package.json', import.meta.url)).resolve;
  const THREE = (await import(pathToFileURL(resolve('three')).href)) as SetupContext['THREE'];
  for (const smoke of [true, false]) {
    const scene = new THREE.Scene();
    const object = new THREE.Mesh(new THREE.BoxGeometry(1, 2, 1), new THREE.MeshBasicMaterial());
    let hurt = 0;
    const params = applyPreset(manifest.params!, manifest.presets![0]!, { locale: 'en' });
    const ctx = {
      THREE, scene, stage: { width: 1920, height: 1080, fps: 60 }, params: { ...params, smoke },
      audio: { cue() {} }, text: { create: () => ({ object: new THREE.Group() }) },
      resources: {
        entity: async () => ({ object, setPose(p: { hurt?: number }) { hurt = p.hurt ?? 0; } }),
        item: async () => null
      }
    } as unknown as SetupContext;
    const instance = await template.setup(ctx);
    const sample = (frame: number) => {
      instance.update(frame / 60);
      let particles = 0;
      scene.traverse(node => {
        if (node instanceof THREE.Mesh && node.visible && node.geometry.getAttribute('color')) {
          particles += node.geometry.getAttribute('position').count / 4;
        }
      });
      return { hurt, particles };
    };
    expect(sample(58)).toEqual({ hurt: 1, particles: smoke ? 18 * 12 : 0 });
    expect(sample(103).particles).toBe(0);
    expect(sample(35)).toEqual({ hurt: 0, particles: 0 });
    expect(sample(58)).toEqual({ hurt: 1, particles: smoke ? 18 * 12 : 0 });
    instance.dispose?.();
    object.geometry.dispose();
    object.material.dispose();
  }
});
