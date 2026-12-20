import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { applyPreset, sanitizeParams, TemplateManifestSchema } from '../../packages/template-sdk/src/index';
import { overlayWindows } from '../../packages/templates/_lib/src/timing';
import { refFrameAt, timeAtRef } from '../../packages/templates/_lib/src/ref-track';
import { SEG, pose, CUES, letterOffset, letterScale } from '../../packages/templates/visor-fieldnote/src/layout';

const manifest = TemplateManifestSchema.parse(JSON.parse(readFileSync(new URL('../../packages/templates/visor-fieldnote/manifest.json', import.meta.url), 'utf8')));
it('T-TPL-C120-1 空图也由方盒轨迹控制，先过冲再回落', () => {
  for (const [i, frame] of [9, 16, 24].entries()) {
    expect(letterScale(frame - .51, i, frame - 1)).toBe(0);
    expect(letterScale(frame, i, frame)).toBeGreaterThan(0);
    expect(letterScale(frame + .25, i, frame)).toBeGreaterThan(letterScale(frame, i, frame));
  }
  expect(letterScale(9, 0)).toBeCloseTo(0.2);
  expect(letterScale(15, 1)).toBe(0);
  expect(letterScale(16, 1)).toBeGreaterThan(0);
  expect(letterScale(23, 2)).toBe(0);
  expect(letterScale(24, 2)).toBeGreaterThan(0);
  expect(letterScale(25, 0)).toBeCloseTo(1.11);
  expect(pose(25, 18).cube).toBeCloseTo(1.18);
  expect(pose(80, 18).cube).toBe(1);
  expect(pose(220, 18).scale).toBeCloseTo(0.365);
});
it('T-TPL-C120-2 视差不影响底板', () => {
  expect(pose(3, 18).visible).toBe(false);
  expect(pose(4, 18)).toMatchObject({ right: 61, opacity: 0.24, visible: true });
  expect(pose(10, 18).opacity).toBe(1);
  expect(pose(36, 18).right).toBe(258);
  expect(pose(74, 18).right).toBeCloseTo(301.8);
  expect(pose(15, 18).right).toBe(pose(15, 0).right);
  expect(pose(15, 18).shift).toBeCloseTo(1.5048);
  expect(pose(15, 18).lift).toBeCloseTo(73.65);
  expect(pose(26, 18).cube).toBeCloseTo(1.19);
  expect(pose(26, 18).shift).toBeLessThan(0);
  expect(pose(44, 18).cube).toBeLessThan(1);
  expect(pose(58, 18).cube).toBe(1);
  expect(pose(15, 0).shift).toBe(0);
});

it('T-TPL-C120-3 两种语言加载两组预设，参数可保存，默认 225 帧', () => {
  for (const locale of ['zh-CN', 'en']) {
    const [a, b] = manifest.presets!.map(p => applyPreset(manifest.params!, p, { locale }));
    expect(a).not.toEqual(b);
    expect(a).toMatchObject({"shell": "minecraft:entity/slime/slime", "caption": "POV"});
    // 每个图窗可以单独选文件，两组预设均不夹带默认相片。
    for (const preset of [a, b]) expect(preset).toMatchObject({ image: '' });
    const photos = { image: 'file:00000000-0000-4000-8000-000000000001' };
    expect(sanitizeParams(manifest.params!, { ...a, ...photos }, { locale })).toMatchObject(photos);
    expect(b).toMatchObject({"parallax": 0});
    for (const p of [a!, b!]) {
      expect(sanitizeParams(manifest.params!, JSON.parse(JSON.stringify(p)), { locale })).toEqual(p);
    }
    // 引擎包含 t = 0 和时长终点，224 个间隔实际输出 225 帧。
    const duration = Number(a!.inDuration) + Number(a!.hold) + Number(a!.outDuration);
    expect(duration * 60).toBeCloseTo(224, 9);
    expect(Math.ceil(duration * 60 - 1e-6) + 1).toBe(225);
  }
});

it('T-TPL-C120-4 变速后三段事件和相邻帧仍可乱序取样', () => {
  const win = overlayWindows(30, 0.25, 7, 0.9);
  const standard = overlayWindows(60, SEG.inEnd / 60, (SEG.outStart - SEG.inEnd) / 60, (SEG.outEnd - SEG.outStart + 1) / 60);
  for (const f of CUES) {
    expect(timeAtRef(f, standard, SEG) * 60).toBeCloseTo(f);
    expect(timeAtRef(f, win, SEG)).toBeGreaterThan(0);
    expect(timeAtRef(f, win, SEG)).toBeLessThan(win.duration);
  }
  const frames = [5, 10, 15, 20, 24, 27, 36, 52, 80, 205, 216, 222, ...CUES, SEG.inEnd, SEG.outStart].flatMap(f => [f - 1, f, f + 1]);
  const sample = (f: number) => pose(f, 18);
  const poses = frames.map(sample);
  for (const f of frames) expect(refFrameAt(timeAtRef(f, win, SEG), win, SEG)).toBeCloseTo(f);
  expect([...frames].reverse().map(sample).reverse()).toEqual(poses);
});

it('T-TPL-C120-5 窄条与过冲时的左缘、各字横移、收口宽度独立取样', () => {
  expect(pose(4, 18).left).toBe(57);
  expect(pose(26, 18).left).toBeCloseTo(45.5);
  expect(pose(80, 18).left).toBeCloseTo(50.65);
  expect(letterOffset(16, 1)).toBeCloseTo(-6.8);
  expect(letterOffset(26, 2)).toBeCloseTo(-4.4);
  expect(letterOffset(40, 2)).toBeCloseTo(1.54);
  expect(letterOffset(80, 2)).toBe(0);
  expect(letterOffset(16, 0)).toBe(0);
  const p = pose(220, 18);
  expect((p.right - p.left) * p.scale).toBeCloseTo(91.74, 2);
});

it('T-TPL-C120-6 默认时间与参考逐帧同号，图窗下棱和双眼分开移动，末帧全空', () => {
  const p = applyPreset(manifest.params!, manifest.presets![0]!, { locale: 'en' });
  const win = overlayWindows(60, Number(p.inDuration), Number(p.hold), Number(p.outDuration));
  for (let f = 0; f <= 224; f++) {
    const at = refFrameAt(f / 60, win, SEG);
    expect(at).toBeCloseTo(f, 8);
    expect(pose(at, 18).visible).toBe(f >= 4 && f <= 223);
  }
  expect([7, 15, 26, 40, 60, 80].map(f => pose(f, 18).right - 1)).toEqual([70, 147, 223, 266, 293, 301]);
  expect(pose(15, 18).depth).toBe(22.5);
  expect(pose(15, 18).lift + pose(15, 18).drop).toBeCloseTo(77.25);
  expect(pose(80, 18).depth).toBe(16.6);
  expect(pose(223, 18).scale).toBeCloseTo(.075, 6);
  expect(pose(224, 18).scale).toBe(0);
});
