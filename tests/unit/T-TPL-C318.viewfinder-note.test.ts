import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { applyPreset, sanitizeParams, TemplateManifestSchema, type SetupContext } from '../../packages/template-sdk/src/index';
import template from '../../packages/templates/viewfinder-note/src/index';
import { frameCount } from '../../packages/engine/src/frames';
import { overlayWindows } from '../../packages/templates/_lib/src/timing';
import { refFrameAt, timeAtRef } from '../../packages/templates/_lib/src/ref-track';
import { SEG, pose, CUES, noteLines, noteSample } from '../../packages/templates/viewfinder-note/src/layout';

const manifest = TemplateManifestSchema.parse(JSON.parse(readFileSync(new URL('../../packages/templates/viewfinder-note/manifest.json', import.meta.url), 'utf8')));
it('T-TPL-C318-1 右侧白字先到，图标最后进入', () => {
  expect(pose(7).right).toBe(6);
  expect(pose(13).right).toBe(223);
  expect(pose(13.5).right).toBe(233);
  expect(pose(18).right - 296).toBeCloseTo(2);
  expect(pose(36).right).toBe(376);
  expect(pose(37).right).toBe(377);
  expect(noteLines('One\nTwo\nThree')).toEqual(['One', 'Two Three']);
  expect(noteLines('View from the pass')).toEqual(['View from', 'the pass']);
  expect(CUES).toEqual([13]);
});
it('T-TPL-C318-2 字面与底边分别淡出，尾部静止', () => {
  expect(pose(489).right).toBe(pose(500).right);
  expect(pose(494).alpha).toBeCloseTo(0.628);
  expect(pose(494).inkAlpha).toBeCloseTo(0.8616, 3);
  expect(pose(498).inkAlpha).toBeCloseTo(0.5239, 3);
  expect(pose(500).alpha).toBeCloseTo(0.15);
  expect(pose(502).inkAlpha).toBe(0);
  expect(pose(502).visible).toBe(false);
});

it('T-TPL-C318-3 两种语言加载两组预设，参数可保存，默认 517 帧', () => {
  for (const locale of ['zh-CN', 'en']) {
    const [a, b] = manifest.presets!.map(p => applyPreset(manifest.params!, p, { locale }));
    expect(a).not.toEqual(b);
    expect(a).toMatchObject({"note": "PLAYER POV"});
    expect(a).toMatchObject({"skin": "minecraft:entity/player/wide/steve"});
    // 每个图窗可以单独选文件，两组预设均不夹带默认相片。
    for (const preset of [a, b]) expect(preset).toMatchObject({ image: '' });
    const photos = { image: 'file:00000000-0000-4000-8000-000000000001' };
    expect(sanitizeParams(manifest.params!, { ...a, ...photos }, { locale })).toMatchObject(photos);
    expect(b).toMatchObject({"stroke": 1, "inset": 25});
    for (const p of [a!, b!]) {
      expect(sanitizeParams(manifest.params!, JSON.parse(JSON.stringify(p)), { locale })).toEqual(p);
    }
    const duration = Number(a!.inDuration) + Number(a!.hold) + Number(a!.outDuration);
    expect(duration * 60).toBeCloseTo(516, 9);
    expect(Math.round(duration * 60) + 1).toBe(517);
    expect(frameCount(duration, 60)).toBe(517);
  }
});

it('T-TPL-C318-4 变速后三段事件和相邻帧仍可乱序取样', () => {
  const win = overlayWindows(30, 0.25, 7, 0.9);
  const standard = overlayWindows(60, SEG.inEnd / 60, (SEG.outStart - SEG.inEnd) / 60, (SEG.outEnd - SEG.outStart + 1) / 60);
  for (const f of CUES) {
    expect(timeAtRef(f, standard, SEG) * 60).toBeCloseTo(f);
    expect(timeAtRef(f, win, SEG)).toBeGreaterThan(0);
    expect(timeAtRef(f, win, SEG)).toBeLessThan(win.duration);
  }
  const frames = [7, 8, 10, 13, 16, 19, 22, 26, 30, 36, 260, 489, 494, 498, 500, 502, ...CUES, SEG.inEnd, SEG.outStart].flatMap(f => [f - 1, f, f + 1]);
  const sample = (f: number) => pose(f);
  const poses = frames.map(sample);
  for (const f of frames) expect(refFrameAt(timeAtRef(f, win, SEG), win, SEG)).toBeCloseTo(f);
  expect([...frames].reverse().map(sample).reverse()).toEqual(poses);
});

it('T-TPL-C318-5 逐帧定位外沿与双层淡出，快门不越过空帧', () => {
  const win = overlayWindows(60, 0.6, 7.55, 0.45);
  for (let n = 1; n <= 515; n++) expect(refFrameAt(n / 60, win, SEG)).toBeCloseTo(n, 8);
  expect(noteSample(6.2, 6, true).visible).toBe(false);
  expect(noteSample(9.8, 10, true)).toMatchObject({ right: 144, exposure: 8.625 });
  expect(noteSample(10.2, 10, false).exposure).toBe(0);
  expect(noteSample(494, 494, true).alpha * 255).toBeCloseTo(160.14);
  expect(noteSample(501.8, 502, true).visible).toBe(false);
  expect(noteSample(501.2, 501, true).alpha).toBeCloseTo(0.073);
});

it('T-TPL-C318-6 旁注实际装载后含透明终点，半帧快门不泄漏', async () => {
  const { createRequire } = await import('node:module');
  const { pathToFileURL } = await import('node:url');
  const resolve = createRequire(new URL('../../packages/engine/package.json', import.meta.url)).resolve;
  const THREE = await import(new URL('./three.module.js', pathToFileURL(resolve('three'))).href) as SetupContext['THREE'];
  const scene = new THREE.Scene();
  const params = applyPreset(manifest.params!, manifest.presets![0]!, { locale: 'en' });
  const times: number[] = [];
  const instance = await template.setup({
    THREE, scene, params, stage: { width: 1920, height: 1080, fps: 60 },
    audio: { cue: (_id: string, time: number) => times.push(Math.round(60 * time)) },
    resources: { texture: async () => null },
    text: { rasterize: () => ({ width: 1, height: 1, data: new Uint8Array([1]) }) },
  } as unknown as SetupContext);
  expect(frameCount(instance.duration, 60)).toBe(517);
  expect(times).toEqual(CUES);
  const visible = (frame: number) => {
    instance.update(Math.max(0, Math.min(instance.duration, frame / 60)));
    return scene.children[0]!.visible;
  };
  for (const n of [7, 37, 489, 501]) expect(visible(n)).toBe(true);
  for (const n of [0, 6, 502, 516]) {
    for (const dt of [-0.21875, 0, 0.21875]) expect(visible(n + dt)).toBe(false);
  }
  expect(visible(501)).toBe(true);
  instance.dispose?.();
});
