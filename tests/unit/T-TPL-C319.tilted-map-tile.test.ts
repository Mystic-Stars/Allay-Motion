import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { applyPreset, sanitizeParams, TemplateManifestSchema, type SetupContext } from '../../packages/template-sdk/src/index';
import template from '../../packages/templates/tilted-map-tile/src/index';
import { frameCount } from '../../packages/engine/src/frames';
import { overlayWindows } from '../../packages/templates/_lib/src/timing';
import { refFrameAt, timeAtRef } from '../../packages/templates/_lib/src/ref-track';
import { SEG, pose, CUES } from '../../packages/templates/tilted-map-tile/src/layout';

const manifest = TemplateManifestSchema.parse(JSON.parse(readFileSync(new URL('../../packages/templates/tilted-map-tile/manifest.json', import.meta.url), 'utf8')));
it('T-TPL-C319-1 反向停靠改变倾角符号但不翻转贴图', () => {
  const a = pose(44, 14, false), b = pose(44, 14, true);
  expect(a.angle).toBe(-b.angle);
  expect(a.k).toBe(b.k);
  expect(a.x + b.x).toBe(640);
});
it('T-TPL-C319-2 入场先反转再回摆，退出时整张收回', () => {
  expect(pose(10, 14, false).angle).toBeLessThan(pose(22, 14, false).angle);
  expect(pose(180, 14, false).k).toBeCloseTo(0.17);
  expect(pose(181, 14, false).visible).toBe(false);
  expect(pose(5, 14, false).angle * 180 / Math.PI).toBeCloseTo(49.58);
  expect(pose(37, 14, false).y).toBeCloseTo(183.24);
  expect(pose(80, 14, false)).toMatchObject({ x: 316.69, y: 185.6 });
  for (const f of [22, 167]) {
    const key = f === 22 ? 'angle' : 'k';
    const peak = pose(f, 14, false)[key];
    for (const df of [-1, 1]) expect(pose(f + df, 14, false)[key]).toBeLessThan(peak);
  }
  expect(pose(167, 14, false).k).toBeCloseTo(1.017);
  expect(CUES).toEqual([7, 175]);
});

it('T-TPL-C319-3 两种语言加载两组预设，参数可保存，默认 182 帧', () => {
  for (const locale of ['zh-CN', 'en']) {
    const [a, b] = manifest.presets!.map(p => applyPreset(manifest.params!, p, { locale }));
    expect(a).not.toEqual(b);
    expect(a).toMatchObject({"outline": "#F2F2F2"});
    // 每个图窗可以单独选文件，两组预设均不夹带默认相片。
    for (const preset of [a, b]) expect(preset).toMatchObject({ image: '' });
    const photos = { image: 'file:00000000-0000-4000-8000-000000000001' };
    expect(sanitizeParams(manifest.params!, { ...a, ...photos }, { locale })).toMatchObject(photos);
    expect(b).toMatchObject({"side": "right", "tilt": 20});
    for (const p of [a!, b!]) {
      expect(sanitizeParams(manifest.params!, JSON.parse(JSON.stringify(p)), { locale })).toEqual(p);
    }
    const duration = Number(a!.inDuration) + Number(a!.hold) + Number(a!.outDuration);
    expect(duration * 60).toBeCloseTo(181, 9);
    expect(Math.round(duration * 60) + 1).toBe(182);
    expect(frameCount(duration, 60)).toBe(182);
  }
});

it('T-TPL-C319-4 变速后三段事件和相邻帧仍可乱序取样', () => {
  const win = overlayWindows(30, 0.25, 7, 0.9);
  const standard = overlayWindows(60, SEG.inEnd / 60, (SEG.outStart - SEG.inEnd) / 60, (SEG.outEnd - SEG.outStart + 1) / 60);
  for (const f of CUES) {
    expect(timeAtRef(f, standard, SEG) * 60).toBeCloseTo(f);
    expect(timeAtRef(f, win, SEG)).toBeGreaterThan(0);
    expect(timeAtRef(f, win, SEG)).toBeLessThan(win.duration);
  }
  const frames = [1, 3, 4, 6, 8, 10, 16, 22, 32, 44, 80, 118, 168, 175, 179, ...CUES, SEG.inEnd, SEG.outStart].flatMap(f => [f - 1, f, f + 1]);
  const sample = (f: number) => pose(f, 14, false);
  const poses = frames.map(sample);
  for (const f of frames) expect(refFrameAt(timeAtRef(f, win, SEG), win, SEG)).toBeCloseTo(f);
  expect([...frames].reverse().map(sample).reverse()).toEqual(poses);
});

it('T-TPL-C319-5 末帧回到棋盘，第 180 帧保留缩小的贴纸', () => {
  const win = overlayWindows(60, 38 / 60, 127 / 60, 16 / 60);
  for (let n = 1; n <= 180; n++) expect(refFrameAt(n / 60, win, SEG)).toBeCloseTo(n, 8);
  expect(pose(4, 14, false).k).toBeCloseTo(0.309, 3);
  expect(pose(179, 14, false).k).toBeCloseTo(0.384, 3);
  expect(pose(refFrameAt(180 / 60, win, SEG), 14, false).visible).toBe(true);
  expect(pose(refFrameAt(win.duration, win, SEG), 14, false).visible).toBe(false);
});

it('T-TPL-C319-6 贴纸实际装载后含透明终点，半帧快门不泄漏', async () => {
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
  expect(frameCount(instance.duration, 60)).toBe(182);
  expect(times).toEqual(CUES);
  const visible = (frame: number) => {
    instance.update(Math.max(0, Math.min(instance.duration, frame / 60)));
    return scene.children[0]!.visible;
  };
  for (const n of [1, 4, 165, 180]) expect(visible(n)).toBe(true);
  for (const n of [0, 181]) {
    for (const dt of [-0.21875, 0, 0.21875]) expect(visible(n + dt)).toBe(false);
  }
  expect(visible(180)).toBe(true);
  instance.dispose?.();
});
