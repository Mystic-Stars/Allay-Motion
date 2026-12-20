import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import type { SetupContext } from '../../packages/template-sdk/src/index';
import template from '../../packages/templates/profile-handoff/src/index';
import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { frameCount } from '../../packages/engine/src/frames';
import { applyPreset, defaultParams, sanitizeParams, TemplateManifestSchema } from '../../packages/template-sdk/src/index';
import { handoffAt, pointerTime, pressedAt, SEG, selectedAt } from '../../packages/templates/profile-handoff/src/layout';
import { refFrameAt, timeAtRef } from '../../packages/templates/_lib/src/ref-track';
import { overlayWindows } from '../../packages/templates/_lib/src/timing';

const manifest = TemplateManifestSchema.parse(JSON.parse(readFileSync(new URL('../../packages/templates/profile-handoff/manifest.json', import.meta.url), 'utf8')));
const params = manifest.params!;

it('T-TPL-C235-1 第 38 帧换选，活动框单独从上行移到下行', () => {
  expect([37, 38, 39, 37].map(selectedAt)).toEqual([0, 1, 1, 0]);
  expect([38, 39, 42, 47, 56, 68].map((f) => handoffAt(f).highlight)).toEqual([0, 15, 31, 45, 57, 63]);
});
it('T-TPL-C235-2 同名和空头像仍按行号选中，不读取真实账号', () => {
  expect(sanitizeParams(params, { old: 'A', new: 'A' })).toMatchObject({ old: 'A', new: 'A', oldPortrait: '', newPortrait: '' });
  expect(handoffAt(90).highlight - handoffAt(30).highlight).toBe(63);
});
it('T-TPL-C235-3 交接与静音预设支持两种语言', () => {
  for (const locale of ['en', 'zh-CN']) {
    const presets = manifest.presets!.map((p) => applyPreset(params, p, { locale }));
    for (const preset of presets) expect(sanitizeParams(params, preset, { locale })).toEqual(preset);
    expect(presets[1]).toMatchObject(locale === 'en' ? { old: 'Night shift', new: 'Day shift' } : { old: '夜班', new: '日班' });
    expect(presets[2]).toMatchObject({ showCursor: false, sound: null, moveSound: null });
  }
});
it('T-TPL-C235-4 光标按压、下落与变速倒拖不依赖调用顺序', () => {
  const win = overlayWindows(30, 0.4, 1.9, 0.8);
  for (const f of [37, 38, 39, 67, 68, 69, 38]) expect(refFrameAt(timeAtRef(f, win, SEG), win, SEG)).toBeCloseTo(f);
  expect(handoffAt(38).pointer.scale).toBeLessThan(handoffAt(35).pointer.scale);
  expect(handoffAt(66).pointer.y).toBeGreaterThan(handoffAt(60).pointer.y);
  expect(handoffAt(68).pointer.alpha).toBe(0);
  expect(handoffAt(80).scale).toBe(1);
});

it('T-TPL-C235-5 末张面板按参考片保留，新增第 136 帧透明余量', () => {
  const p = defaultParams(params, { locale: 'en' });
  const win = overlayWindows(60, Number(p.inDuration), Number(p.hold), Number(p.outDuration));
  expect(frameCount(win.duration, 60)).toBe(137);
  for (const f of [10, 38, 46, 68, 102, 133, 134, 135]) {
    expect(refFrameAt(f / 60, win, SEG)).toBeCloseTo(f, 8);
  }
  expect(handoffAt(135).scale * 279).toBeCloseTo(58);
  expect(win.out.end * 60).toBeCloseTo(135);
});

it('T-TPL-C235-6 白框只亮八帧，落框后指尖还在画面内停留两帧', () => {
  expect([37, 38, 45, 46, 47, 38].map(pressedAt)).toEqual([false, true, true, false, false, true]);
  const sample = (f: number) => handoffAt(f, pointerTime(f)).pointer;
  expect([3, 4, 67, 68, 69, 70].map(f => sample(f).alpha)).toEqual([0, 1, 1, 1, 1, 0]);
  for (const [f, x, bottom] of [[66, 393, 322], [67, 384, 345], [68, 373, 374], [69, 364, 397]] as const) {
    const p = sample(f);
    expect(p.x).toBeCloseTo(x);
    expect(p.y + 37 * p.scale).toBeCloseTo(bottom);
    expect(p.y).toBeLessThan(360);
  }
});

it('T-TPL-C235-7 模板入口保留 f135 的面板，f136 及其曝光余量隐藏全层', async () => {
  const resolve = createRequire(new URL('../../packages/engine/package.json', import.meta.url)).resolve;
  const THREE = await import(new URL('./three.module.js', pathToFileURL(resolve('three'))).href) as SetupContext['THREE'];
  const scene = new THREE.Scene();
  const cues: number[] = [];
  const instance = await template.setup({
    THREE, scene, params: defaultParams(params, { locale: 'en' }),
    stage: { width: 1920, height: 1080, fps: 60 },
    audio: { cue(_id: string, time: number) { cues.push(Math.round(time * 60)); } },
    text: { create: () => ({ object: new THREE.Group(), width: 30, height: 10, setOpacity() {} }) },
  } as unknown as SetupContext);
  expect(cues).toEqual([10, 38, 133]);
  const sample = (f: number) => {
    instance.update(f / 60);
    let meshes = 0;
    scene.traverseVisible(node => { if (node instanceof THREE.Mesh) meshes++; });
    return meshes;
  };
  const last = sample(135);
  expect(last).toBeGreaterThan(0);
  expect(sample(136)).toBe(0);
  expect(sample(135.51)).toBe(0);
  expect(sample(.49)).toBe(0);
  expect(sample(0)).toBe(0);
  expect(sample(135)).toBe(last);
  expect(sample(69)).toBe(sample(70) + 2);
  instance.dispose?.();
});
