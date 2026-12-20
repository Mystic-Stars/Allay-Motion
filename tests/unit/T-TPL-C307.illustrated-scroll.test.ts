import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { applyPreset, sanitizeParams, TemplateManifestSchema } from '../../packages/template-sdk/src/index';
import { frameCount } from '../../packages/engine/src/frames';
import { overlayWindows } from '../../packages/templates/_lib/src/timing';
import { refFrameAt, timeAtRef } from '../../packages/templates/_lib/src/ref-track';
import { SEG, pose, CUES, CAPTION, shaftReach } from '../../packages/templates/illustrated-scroll/src/layout';

const manifest = TemplateManifestSchema.parse(JSON.parse(readFileSync(new URL('../../packages/templates/illustrated-scroll/manifest.json', import.meta.url), 'utf8')));
it('T-TPL-C307-1 横轴先缩小回弹，随后上下展开', () => {
  expect(pose(7).visible).toBe(false);
  expect(pose(8).alpha).toBeCloseTo(0.1);
  expect(pose(12).k).toBeCloseTo(1.766);
  expect(pose(21).k).toBeLessThan(pose(20).k);
  expect(pose(22).k).toBeGreaterThan(pose(21).k);
  for (const [f, height] of [[48, 126], [53, 209.62], [68, 317.6], [110, 319.8]] as const) {
    const p = pose(f);
    expect(2 * p.halfW * p.k).toBeCloseTo(height, 1);
  }
  expect(pose(120).y).toBeCloseTo(187.9, 1);
  expect(pose(180).y).toBeCloseTo(181, 1);
});
it('T-TPL-C307-2 合卷后缩小消失，缺图不会加载默认照片', () => {
  const p = pose(216);
  expect(p.halfW * p.k).toBeCloseTo(38.84, 1);
  expect(pose(233).alpha).toBe(1);
  expect(pose(233.25).visible).toBe(true);
  expect(pose(233.75).visible).toBe(false);
  expect(pose(234).alpha).toBe(0);
  expect(manifest.params!.find(p => p.key === 'image')?.default).toBe('');
  expect(CUES).toContain(210);
});

it('T-TPL-C307-3 两种语言加载两组预设，参数可保存，默认 245 帧', () => {
  for (const locale of ['zh-CN', 'en']) {
    const [a, b] = manifest.presets!.map(p => applyPreset(manifest.params!, p, { locale }));
    expect(a).not.toEqual(b);
    expect(a).toMatchObject({"paper": "#CEB18B"});
    expect(a).toMatchObject({"caption": "Your Text"});
    // 每个图窗可以单独选文件，两组预设均不夹带默认相片。
    for (const preset of [a, b]) expect(preset).toMatchObject({ image: '' });
    const photos = { image: 'file:00000000-0000-4000-8000-000000000001' };
    expect(sanitizeParams(manifest.params!, { ...a, ...photos }, { locale })).toMatchObject(photos);
    expect(b).toMatchObject({"blank": "#777773", "paper": "#E2DACA"});
    for (const p of [a!, b!]) {
      expect(sanitizeParams(manifest.params!, JSON.parse(JSON.stringify(p)), { locale })).toEqual(p);
    }
    const duration = Number(a!.inDuration) + Number(a!.hold) + Number(a!.outDuration);
    expect(duration * 60).toBeCloseTo(244, 9);
    expect(frameCount(duration, 60)).toBe(245);
    expect(SEG.outEnd).toBe(243);
  }
});

it('T-TPL-C307-4 变速后三段事件和相邻帧仍可乱序取样', () => {
  const win = overlayWindows(30, 0.25, 7, 0.9);
  const standard = overlayWindows(60, SEG.inEnd / 60, (SEG.outStart - SEG.inEnd) / 60, (SEG.outEnd - SEG.outStart + 1) / 60);
  for (const f of CUES) {
    expect(timeAtRef(f, standard, SEG) * 60).toBeCloseTo(f);
    expect(timeAtRef(f, win, SEG)).toBeGreaterThan(0);
    expect(timeAtRef(f, win, SEG)).toBeLessThan(win.duration);
  }
  const frames = [10, 14, 20, 42, 49, 52, 58, 65, 110, 180, 205, 210, 214, 222, 229, 234, ...CUES, SEG.inEnd, SEG.outStart].flatMap(f => [f - 1, f, f + 1]);
  const sample = (f: number) => pose(f);
  const poses = frames.map(sample);
  for (const f of frames) expect(refFrameAt(timeAtRef(f, win, SEG), win, SEG)).toBeCloseTo(f);
  expect([...frames].reverse().map(sample).reverse()).toEqual(poses);
});

it('T-TPL-C307-5 快门内首帧不漏纸，木杆近景外伸，题签跟随卷面，空槽仅使用颜色', () => {
  expect(pose(7.49).visible).toBe(false);
  expect(pose(8).visible).toBe(true);
  expect(pose(233.49).visible).toBe(true);
  expect(pose(233.51).visible).toBe(false);
  expect(shaftReach(12) * pose(12).k).toBeCloseTo(239.47, 1);
  expect(shaftReach(110) * 2).toBeCloseTo(266.2);
  const p = pose(110);
  expect(p.y + CAPTION.y).toBeCloseTo(269.1, 2);
  expect(p.x + CAPTION.x - CAPTION.width / 2).toBeCloseTo(259.5);
  const [a, b] = manifest.presets!.map(v => applyPreset(manifest.params!, v, { locale: 'en' }));
  expect(a).toMatchObject({ image: '', matte: '#503C37' });
  expect(b).toMatchObject({ image: '', matte: '#E2DACA' });
});
