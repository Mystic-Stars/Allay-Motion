import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { applyPreset, sanitizeParams, TemplateManifestSchema } from '../../packages/template-sdk/src/index';
import { overlayWindows } from '../../packages/templates/_lib/src/timing';
import { timeAtRef, refFrameAt } from '../../packages/templates/_lib/src/ref-track';
import { CUES, SEG, captionPose, framing, letterScale, panelVisible, pose, samplePose } from '../../packages/templates/three-sample-arc/src/layout';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import type { SetupContext } from '../../packages/template-sdk/src/index';
import template from '../../packages/templates/three-sample-arc/src/index';
const manifest = TemplateManifestSchema.parse(JSON.parse(readFileSync(new URL('../../packages/templates/three-sample-arc/manifest.json', import.meta.url), 'utf8')));
it('T-TPL-C274-1 窄竖线横向展开', () => {
  expect(pose(10).w).toBe(10);
  expect(pose(43).w).toBe(221);
  expect(pose(93).h).toBe(189);
});
it('T-TPL-C274-2 三个物品错拍，退出先压低面板', () => {
  expect(samplePose(42, 0).x).toBeLessThan(225);
  expect(samplePose(42, 2).x).toBe(447);
  expect([30, 43, 60, 93, 129].map(f => samplePose(f, 1).y)).toEqual([306, 255, 208, 183, 177]);
  expect([330, 334, 336, 340, 342].map(f => pose(f).h)).toEqual([113, 69, 41, 8, 3]);
  expect(pose(344).fade).toBeGreaterThan(0);
  expect(pose(345).fade).toBe(0);
  expect(pose(345).w).toBe(0);
});
it('T-TPL-C274-3 双语预设可往返，默认总帧数和参考片一致', () => {
  for (const locale of ['zh-CN', 'en']) {
    const values = manifest.presets!.map(p => applyPreset(manifest.params!, p, {
      locale
    }));
    expect(values[0]).not.toEqual(values[1]);
    for (const p of values) {
      expect(sanitizeParams(manifest.params!, JSON.parse(JSON.stringify(p)), {
        locale
      })).toEqual(p);
      const duration = Number(p.inDuration) + Number(p.hold) + Number(p.outDuration);
      expect(duration * 60).toBeCloseTo(358, 9);
      expect(1 + Math.round(duration * 60)).toBe(359);
    }
  }
});
it('T-TPL-C274-4 拉长停留后音画仍同步，倒序跳帧得到相同姿态', () => {
  const win = overlayWindows(30, .7, 8, .4);
  const frames = CUES.flatMap(f => [f - 1, f, f + 1]);
  for (const f of frames) expect(refFrameAt(timeAtRef(f, win, SEG), win, SEG)).toBeCloseTo(f);
  expect(frames.map(f => pose(f))).toEqual([...frames].reverse().map(f => pose(f)).reverse());
});

it('T-TPL-C274-5 标题先长首字再长末字，收起时从右往左', () => {
  expect(letterScale(19, 0, 14)).toBe(0);
  expect(letterScale(20, 0, 14)).toBeGreaterThan(0);
  expect(letterScale(35, 13, 14)).toBeCloseTo(.08);
  expect(letterScale(93, 13, 14)).toBe(1);
  expect(letterScale(327, 13, 14)).toBe(0);
  expect(letterScale(332, 0, 14)).toBeGreaterThan(0);
  expect(letterScale(333, 0, 1)).toBe(0);
});

it('T-TPL-C274-6 三份说明各自逐字出现，后写的字先在基线下方', () => {
  for (const [i, f] of [53, 89, 90].entries()) {
    expect(captionPose(f - 1, i, 0, 7).alpha).toBe(0);
    expect(captionPose(f, i, 0, 7).alpha).toBeGreaterThan(0);
    expect(captionPose(f + 29, i, 6, 7).alpha).toBe(0);
    expect(captionPose(f + 30, i, 6, 7).y).toBeGreaterThan(captionPose(f + 30, i, 0, 7).y);
    expect(captionPose(179, i, 6, 7).y).toBeCloseTo(captionPose(179, i, 0, 7).y);
  }
});

it('T-TPL-C274-7 扫光只改实例材质，乱序跳帧后恢复同一束光', async () => {
  const resolve = createRequire(new URL('../../packages/engine/package.json', import.meta.url)).resolve;
  const THREE = (await import(pathToFileURL(resolve('three')).href)) as SetupContext['THREE'];
  const scene = new THREE.Scene();
  const geom = new THREE.PlaneGeometry(1, 1);
  const shared = new THREE.MeshBasicMaterial();
  const models: InstanceType<typeof THREE.Mesh>[] = [];
  const instance = await template.setup({
    THREE, scene, stage: { width: 640, height: 360, fps: 60 }, audio: { cue() {} },
    params: applyPreset(manifest.params!, manifest.presets![1]!, { locale: 'en' }),
    resources: { item: async () => ({ single(options: unknown) {
      expect(options).toEqual({ view: 'model', glint: false });
      const model = new THREE.Mesh(geom, [shared, shared]);
      models.push(model);
      return model;
    } }) },
    text: { create: () => ({ object: new THREE.Group(), width: 6, setOpacity() {} }) }
  } as unknown as SetupContext);
  expect(models).toHaveLength(3);
  expect(shared.transparent).toBe(false);
  const copies = models.map(m => Array.isArray(m.material) ? m.material[0]! : m.material);
  expect(new Set(copies).size).toBe(3);
  expect(copies).not.toContain(shared);
  const shader = { uniforms: {} as Record<string, { value: number }>, vertexShader: '#include <project_vertex>', fragmentShader: '#include <opaque_fragment>' };
  copies[0]!.onBeforeCompile(shader as never, undefined as never);
  expect(shader.vertexShader).toContain('vStagePoint');
  const values = [146, 176, 209, 146].map(f => {
    instance.update(f / 60);
    return shader.uniforms.uSweep!.value;
  });
  expect(values[0]).toBeGreaterThan(70);
  expect(values[1]).toBeCloseTo(-4.02);
  expect(values[2]).toBeLessThan(-90);
  expect(values[3]).toBe(values[0]);
  instance.dispose?.();
  geom.dispose();
  shared.dispose();
});

it('T-TPL-C274-8 默认按解码序号对齐，两端各留一帧', () => {
  const p = applyPreset(manifest.params!, manifest.presets![0]!, { locale: 'en' });
  const win = overlayWindows(60, Number(p.inDuration), Number(p.hold), Number(p.outDuration));
  for (let frame = 357; frame >= 1; frame--) {
    expect(refFrameAt(frame / 60, win, SEG)).toBeCloseTo(frame, 8);
    expect(timeAtRef(frame, win, SEG) * 60).toBeCloseTo(frame, 8);
  }
});

it('T-TPL-C274-9 三栏分别校正高宽，换物不沿用旧物品形变，345 帧全空', () => {
  expect([0, 1, 344, 345, 358].map(panelVisible)).toEqual([false, true, true, false, false]);
  const a = framing('minecraft:shears', 0, 179);
  const b = framing('minecraft:leather_chestplate', 1, 179);
  const c = framing('minecraft:golden_boots', 2, 179);
  expect(Math.round(57 * a.sy)).toBe(85);
  expect(Math.round(55 * c.sy)).toBe(78);
  expect(b.dy).toBeGreaterThan(6);
  expect(framing('minecraft:leather_chestplate', 1, 60).dy).toBe(9);
  for (let i = 0; i < 3; i++) expect(framing('minecraft:amethyst_shard', i, 179)).toEqual({ sx: 1, sy: 1, dx: 0, dy: 0 });
});
