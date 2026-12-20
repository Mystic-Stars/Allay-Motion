import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import type { SetupContext } from '../../packages/template-sdk/src/index';
import template from '../../packages/templates/encounter-mark/src/index';
import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { applyPreset, sanitizeParams, TemplateManifestSchema } from '../../packages/template-sdk/src/index';
import { overlayWindows } from '../../packages/templates/_lib/src/timing';
import { timeAtRef, refFrameAt } from '../../packages/templates/_lib/src/ref-track';
import { frameCount } from '../../packages/engine/src/frames';
import { CUES, SEG, pose, puffAt, PUFFS } from '../../packages/templates/encounter-mark/src/layout';
const manifest = TemplateManifestSchema.parse(JSON.parse(readFileSync(new URL('../../packages/templates/encounter-mark/manifest.json', import.meta.url), 'utf8')));
it('T-TPL-C222-1 生物先长大再变红，烟团第 58 帧出现', () => {
  expect(pose(35).height).toBe(262);
  expect(pose(53).hurt).toBe(0);
  expect(pose(58).smoke).toBe(1);
});
it('T-TPL-C222-2 末段物品越过下沿，烟团散尽', () => {
  expect(pose(62).height).toBe(223);
  expect(pose(87)).toMatchObject({ x: 552, y: 327, spin: -78 });
  expect(pose(97).smoke).toBeCloseTo(.88);
  expect(pose(93).y).toBeGreaterThan(360);
  expect(pose(103).smoke).toBe(0);
  expect([65, 66, 67, 68, 69, 70].map(f => pose(f).height)).toEqual([176, 149, 109, 71, 34, 0]);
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
      const win = overlayWindows(60, Number(p.inDuration), Number(p.hold), Number(p.outDuration));
      expect(win.duration * 60).toBeCloseTo(111, 9);
      expect(frameCount(win.duration, 60)).toBe(112);
      for (let f = 0; f < 112; f++) expect(refFrameAt(f / 60, win, SEG)).toBeCloseTo(f, 8);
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
        item: async () => null, texture: async () => null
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

it('T-TPL-C222-6 按飞剑亮刃位置核对转角、受击退红和烟团寿命', () => {
  expect(pose(49)).toMatchObject({ x: 37, y: 238, spin: 26 });
  expect(pose(62)).toMatchObject({ x: 338, y: 184, spin: -21, hurt: .34 });
  expect(pose(79)).toMatchObject({ x: 470, y: 237, spin: -49, hurt: 0 });
  expect(PUFFS).toHaveLength(18);
  expect(puffAt(57, 0).visible).toBe(false);
  expect(puffAt(58, 0)).toMatchObject({ visible: true, sprite: 7, x: 337, y: 134 });
  expect(puffAt(95, 0).y).toBeCloseTo(76.65);
  expect(puffAt(95, 0).visible).toBe(true);
  expect(puffAt(95, 3).visible).toBe(false);
  for (let i = 0; i < PUFFS.length; i++) expect(puffAt(103, i).visible).toBe(false);
});

it('T-TPL-C222-7 原版粒子只在装载时请求，倒拖还原全部团簇，首末帧不露出', async () => {
  const resolve = createRequire(new URL('../../packages/engine/package.json', import.meta.url)).resolve;
  const THREE = (await import(pathToFileURL(resolve('three')).href)) as SetupContext['THREE'];
  const scene = new THREE.Scene();
  const ids: string[] = [];
  const textures = Array.from({ length: 8 }, () => new THREE.Texture());
  const params = applyPreset(manifest.params!, manifest.presets![0]!, { locale: 'en' });
  const instance = await template.setup({
    THREE, scene, params, stage: { width: 640, height: 360, fps: 60 },
    audio: { cue() {} },
    resources: {
      item: async () => ({ single: () => new THREE.Group() }),
      entity: async () => ({ object: new THREE.Group(), setPose() {} }),
      texture: async (id: string) => { ids.push(id); return textures[ids.length - 1]; },
    },
  } as unknown as SetupContext);
  const sample = (f: number) => {
    instance.update(f / 60);
    const out: number[][] = [];
    scene.traverseVisible(node => {
      if (!(node instanceof THREE.Mesh) || !(node.material instanceof THREE.MeshBasicMaterial) || !node.material.map) return;
      const pos = node.geometry.getAttribute('position');
      for (let i = 0; i < pos.count; i += 4) {
        if (pos.getX(i + 2) > pos.getX(i)) out.push([textures.indexOf(node.material.map), pos.getX(i), pos.getY(i)]);
      }
    });
    return out;
  };
  expect(frameCount(instance.duration, 60)).toBe(112);
  const start = sample(58);
  expect(start).toHaveLength(18);
  expect(start[0]).toEqual([7, -21, 84]);
  expect(sample(95)).toHaveLength(PUFFS.filter((_, i) => puffAt(95, i).visible).length);
  for (const f of [0, 57, 103, 111]) expect(sample(f)).toEqual([]);
  expect(sample(58)).toEqual(start);
  expect(ids).toEqual(textures.map((_, i) => `minecraft:particle/generic_${i}`));
  instance.dispose?.();
  for (const texture of textures) texture.dispose();
});
