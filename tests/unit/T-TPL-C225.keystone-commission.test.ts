import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { applyPreset, sanitizeParams, TemplateManifestSchema } from '../../packages/template-sdk/src/index';
import { overlayWindows } from '../../packages/templates/_lib/src/timing';
import { timeAtRef, refFrameAt } from '../../packages/templates/_lib/src/ref-track';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import type { SetupContext } from '../../packages/template-sdk/src/index';
import { BEAM, CUES, SEG, STAR_INSET, pose, swordPose, textPose } from '../../packages/templates/keystone-commission/src/layout';
import template from '../../packages/templates/keystone-commission/src/index';
const manifest = TemplateManifestSchema.parse(JSON.parse(readFileSync(new URL('../../packages/templates/keystone-commission/manifest.json', import.meta.url), 'utf8')));
it('T-TPL-C225-1 银线先露出，底板延迟展开', () => {
  expect(pose(5).flash).toBe(0);
  expect(pose(6)).toMatchObject({ start: 2, end: 32, flash: .31 });
  expect(pose(10)).toMatchObject({ start: 33, end: 107, open: 0 });
  expect(pose(13)).toMatchObject({ start: 26, end: 149 });
  expect(pose(18).open).toBeCloseTo(.65);
  expect(pose(21).flash).toBe(0);
  expect(pose(55).x).toBe(14);
});
it('T-TPL-C225-2 退场不收高度，滑出期间整牌渐隐', () => {
  expect(pose(348).reveal).toBe(1);
  expect([350, 356, 358, 360].map(f => pose(f).open)).toEqual([1, 1, 1, 1]);
  expect([350, 356, 357, 358, 359, 360].map(f => pose(f).x + 295)).toEqual([214, 148, 133, 111, 91, 67]);
  expect(pose(350).opacity).toBeCloseTo(.635);
  expect(pose(356).reveal).toBe(0);
  expect(pose(356).opacity).toBeLessThan(pose(350).opacity);
  expect(pose(362).x).toBeLessThan(-295);
});
it('T-TPL-C225-3 双语预设可往返，默认总帧数和参考片一致', () => {
  for (const locale of ['zh-CN', 'en']) {
    const values = manifest.presets!.map(p => applyPreset(manifest.params!, p, {
      locale
    }));
    expect(values[0]).not.toEqual(values[1]);
    for (const p of values) {
      expect(sanitizeParams(manifest.params!, JSON.parse(JSON.stringify(p)), {
        locale
      })).toEqual(p);
      expect(Math.round((Number(p.inDuration) + Number(p.hold) + Number(p.outDuration)) * 60) + 1).toBe(365);
    }
  }
});
it('T-TPL-C225-4 拉长停留后音画仍同步，倒序跳帧得到相同姿态', () => {
  const win = overlayWindows(30, .7, 8, .4);
  const frames = CUES.flatMap(f => [f - 1, f, f + 1]);
  for (const f of frames) expect(refFrameAt(timeAtRef(f, win, SEG), win, SEG)).toBeCloseTo(f);
  expect(frames.map(f => pose(f))).toEqual([...frames].reverse().map(f => pose(f)).reverse());
});

it('T-TPL-C225-5 三行文字分别写完，末段只随整牌淡出', () => {
  for (const [i, first, last] of [[0, 14, 41], [1, 19, 25], [2, 25, 31]] as const) {
    expect(textPose(first - 1, i).fraction).toBe(0);
    expect(textPose(first, i).fraction).toBeGreaterThan(0);
    expect(textPose(last - 1, i).fraction).toBeLessThan(1);
    expect(textPose(last, i).fraction).toBe(1);
    expect(textPose(355, i)).toEqual({ alpha: 1, fraction: 1, scaleY: 1 });
  }
  expect(textPose(22, 0).fraction * 139).toBeCloseTo(64);
  expect(textPose(22, 1).fraction * 187).toBeCloseTo(107);
  expect(textPose(29, 2).fraction * 172).toBeCloseTo(121);
  expect([55, 96, 156, 183, 264, 324].map(f => pose(f).dy)).toEqual([2, 6, 0, 0, 6, 1]);
});

it('T-TPL-C225-6 遮片跟随自定义行宽，乱序跳帧不会留住遮片或光晕', async () => {
  const resolve = createRequire(new URL('../../packages/engine/package.json', import.meta.url)).resolve;
  const THREE = (await import(pathToFileURL(resolve('three')).href)) as SetupContext['THREE'];
  const scene = new THREE.Scene();
  const params = { ...applyPreset(manifest.params!, manifest.presets![0]!, { locale: 'en' }), title: '新', first: '短句', second: '', item: '' };
  const ctx = {
    THREE, scene, params, stage: { width: 640, height: 360, fps: 60 }, audio: { cue() {} },
    text: {
      create: ({ text }: { text: string }) => ({ object: new THREE.Group(), width: 12 * text.length, setOpacity() {} }),
      rasterize: () => ({ width: 1, height: 1, data: new Uint8Array([1]) })
    }, resources: { item: async () => null }
  } as unknown as SetupContext;
  const instance = await template.setup(ctx);
  const sample = (f: number) => {
    instance.update(f / 60);
    const edges: number[] = [];
    scene.traverse(o => {
      if (o instanceof THREE.Mesh && o.visible && o.material instanceof THREE.MeshBasicMaterial && !o.material.colorWrite) {
        edges.push(o.position.x - o.scale.x / 2);
      }
    });
    return edges;
  };
  expect(sample(5)).toEqual([]);
  const edges = sample(22);
  expect(edges).toHaveLength(2);
  expect(edges[0]).toBeCloseTo(103.5 + 12 * 1.55 * 64 / 139);
  expect(edges[1]).toBeCloseTo(103.5 + 24 * 1.55 * 107 / 187);
  expect(sample(183)).toEqual([]);
  expect(sample(22)).toEqual(edges);
  instance.dispose?.();
});

it('T-TPL-C225-7 365 帧保留两次提示与退场轨迹，四尖徽章和主光带按实拍定位', () => {
  const p = applyPreset(manifest.params!, manifest.presets![0]!, { locale: 'en' });
  const win = overlayWindows(60, Number(p.inDuration), Number(p.hold), Number(p.outDuration));
  expect(win.duration * 60).toBeCloseTo(364, 10);
  for (const f of [6, 16, 19, 25, 55, 320, 350, 356, 360, 362, 363]) {
    expect(refFrameAt(f / 60, win, SEG)).toBeCloseTo(f, 10);
  }
  expect(CUES.map(f => Math.round(timeAtRef(f, win, SEG) * 60))).toEqual([16, 350]);
  expect(49 / (1 + STAR_INSET)).toBeCloseTo(18, 1);
  expect(14 + BEAM.origin + BEAM.slope * (83 - 12)).toBeCloseTo(200.53, 2);
  expect(BEAM.width).toBe(27);
  expect([96, 183, 264].map(f => swordPose(pose(f).dy).y)).toEqual([58.5, 52.5, 58.5]);
  expect(swordPose(pose(183).dy).rotation).toBeCloseTo(1.28);
});
