import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { applyPreset, sanitizeParams, TemplateManifestSchema } from '../../packages/template-sdk/src/index';
import { overlayWindows } from '../../packages/templates/_lib/src/timing';
import { refFrameAt, timeAtRef } from '../../packages/templates/_lib/src/ref-track';
import { SEG, pose, ECHOES, echoAt, letterAt, CUES } from '../../packages/templates/night-slide/src/layout';

const manifest = TemplateManifestSchema.parse(JSON.parse(readFileSync(new URL('../../packages/templates/night-slide/manifest.json', import.meta.url), 'utf8')));
it('T-TPL-C264-1 圆幕先升起，标题随后归位，图片停在菱形角度', () => {
  expect(pose(12).top).toBe(206.9);
  const { radius, top, irisX } = pose(10);
  const half = Math.sqrt(radius ** 2 - (top + radius - 359.5) ** 2);
  expect(irisX - half).toBeCloseTo(112, -1);
  expect(irisX + half).toBeCloseTo(518, -1);
  expect(pose(18).radius).toBe(388.9);
  expect(pose(23).radius).toBe(451);
  expect(pose(31).shift).toBe(-37);
  expect(pose(31)).toMatchObject({ spin: -1.554, side: 132.028 });
  expect(pose(34)).toMatchObject({ x: 318.4, y: 239.35 });
  expect(pose(60)).toMatchObject({ spin: -4.098, side: 125.269 });
  expect(pose(135)).toMatchObject({ x: 318.35, y: 235.125, side: 121.436 });
  expect(pose(280).side).toBeCloseTo(136.573);
  expect(pose(135).shift).toBe(0);
  expect(pose(31).firstX).toBe(160);
  expect(pose(34).secondX).toBe(183);
  expect(pose(44).labelX).toBe(251);
  expect(pose(135)).toMatchObject({ firstX: 211.5, firstY: 70, secondY: 120, labelX: 320, labelY: 52.5 });
  expect(pose(240).labelY).toBe(56);
  expect(pose(135)).toMatchObject({ arcY: 261, arcRadius: 162.5 });
  expect(letterAt(27, 5)[3]).toBe(0);
  for (const i of [5, 6, 7, 8, 9]) {
    const f = 31 + (i - 5) * 3;
    expect(letterAt(f, i)[1]! * pose(f).size + 180).toBeCloseTo(139);
    expect(letterAt(f, i)[3]! * pose(f).size).toBeCloseTo(34);
  }
  expect((letterAt(135, 4)[0]! - letterAt(135, 0)[0]!) * pose(135).size).toBeCloseTo(191.2);
  expect(Math.abs(Math.cos(pose(140).spin))).toBeCloseTo(Math.SQRT1_2, 1);
});
it('T-TPL-C264-2 六幅小图避开中央方图，退场推近后完全消失', () => {
  expect(ECHOES).toHaveLength(6);
  expect(echoAt(65,1)[0]).toBeGreaterThan(echoAt(55,1)[0]!);
  expect(echoAt(90,1)[0]).toBeGreaterThan(echoAt(65,1)[0]!);
  expect(echoAt(135,1)[0]! * pose(135).size + 320).toBeCloseTo(95);
  expect(echoAt(135,1)[1]! * pose(135).size + 180).toBeCloseTo(187);
  expect(pose(282).size).toBeGreaterThan(pose(255).size);
  expect(pose(285).alpha).toBe(0.435);
  expect(pose(289).alpha).toBe(0);
});

it('T-TPL-C264-3 两种语言加载两组预设，参数可保存，默认 300 帧', () => {
  for (const locale of ['zh-CN', 'en']) {
    const [a, b] = manifest.presets!.map(p => applyPreset(manifest.params!, p, { locale }));
    expect(a).not.toEqual(b);
    expect(a).toMatchObject({"accent": "#ED25E9"});
    expect(a).toMatchObject({"moon": "minecraft:environment/celestial/moon/full_moon", "title1": "GLOOM", "title2": "NIGHT", "caption": "NIGHT OF DARKNESS"});
    // 每个图窗可以单独选文件，两组预设均不夹带默认相片。
    for (const preset of [a, b]) expect(preset).toMatchObject({ image: '' });
    const photos = { image: 'file:00000000-0000-4000-8000-000000000001' };
    expect(sanitizeParams(manifest.params!, { ...a, ...photos }, { locale })).toMatchObject(photos);
    expect(b).toMatchObject({"stars": 0});
    for (const p of [a!, b!]) {
      expect(sanitizeParams(manifest.params!, JSON.parse(JSON.stringify(p)), { locale })).toEqual(p);
    }
    // 输出帧包含 t=0，300 帧对应 299 个间隔。
    const duration = Number(a!.inDuration) + Number(a!.hold) + Number(a!.outDuration);
    expect(duration * 60).toBeCloseTo(299, 10);
    expect(Math.round(duration * 60) + 1).toBe(300);
  }
});

it('T-TPL-C264-4 变速后三段事件和相邻帧仍可乱序取样', () => {
  const win = overlayWindows(30, 0.25, 7, 0.9);
  const standard = overlayWindows(60, SEG.inEnd / 60, (SEG.outStart - SEG.inEnd) / 60, (SEG.outEnd - SEG.outStart + 1) / 60);
  for (const f of CUES) {
    expect(timeAtRef(f, standard, SEG) * 60).toBeCloseTo(f);
    expect(timeAtRef(f, win, SEG)).toBeGreaterThan(0);
    expect(timeAtRef(f, win, SEG)).toBeLessThan(win.duration);
  }
  const frames = [10, 18, 23, 31, 40, 47, 60, 75, 90, 135, 240, 270, 280, 285, ...CUES, SEG.inEnd, SEG.outStart].flatMap(f => [f - 1, f, f + 1]);
  const sample = (f: number) => pose(f);
  const poses = frames.map(sample);
  for (const f of frames) expect(refFrameAt(timeAtRef(f, win, SEG), win, SEG)).toBeCloseTo(f);
  expect([...frames].reverse().map(sample).reverse()).toEqual(poses);
});

it('T-TPL-C264-5 题签边框和文字分别对齐，第二排在字牌滑入时仍未回落', () => {
  expect(pose(48)).toMatchObject({ labelY: 46.1, captionY: 46 });
  expect(pose(60).labelWidth).toBe(197);
  expect(pose(135)).toMatchObject({ labelWidth: 190.5, labelY: 52.5, captionY: 53 });
  expect(pose(240)).toMatchObject({ labelWidth: 186, captionY: 55.5 });
  expect(pose(260).labelWidth).toBeCloseTo(190.5);
  expect(letterAt(50, 5)[1]! * pose(50).size + 180).toBeGreaterThan(118);
});

it('T-TPL-C264-6 末帧在第 299 帧，尾部淡出保持整帧，字宽与纵向起跳分开', () => {
  const win = overlayWindows(60, 105 / 60, 145 / 60, 49 / 60);
  expect(SEG.outEnd).toBe(298);
  for (const f of [3, 18, 31, 135, 250, 276, 285, 288, 289, 299]) {
    expect(refFrameAt(f / 60, win, SEG)).toBeCloseTo(f, 9);
  }
  expect(pose(288.24).alpha).toBe(.025);
  expect(pose(288.76).alpha).toBe(0);
  expect(pose(299).alpha).toBe(0);
  expect(letterAt(27, 5)[2]).toBe(0);
  expect(letterAt(31, 5)[2]!).toBeGreaterThan(20);
  expect(letterAt(135, 0)[2]!).toBeCloseTo(43.65, 1);
  const last = letterAt(135, 4);
  expect(Math.floor((last[0]! + last[2]!) * pose(135).size + 319.5)).toBe(445);
});
