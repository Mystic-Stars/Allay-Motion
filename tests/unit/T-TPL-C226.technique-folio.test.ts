import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { applyPreset, sanitizeParams, TemplateManifestSchema } from '../../packages/template-sdk/src/index';
import { refDurations, refFrameAt, timeAtRef } from '../../packages/templates/_lib/src/ref-track';
import { overlayWindows } from '../../packages/templates/_lib/src/timing';
import { headingInk } from '../../packages/templates/technique-folio/src/heading';
import { SEG, exhibitAt, folio, paragraph, reveal, titleInk, trayPhase } from '../../packages/templates/technique-folio/src/layout';

const manifest = TemplateManifestSchema.parse(JSON.parse(readFileSync(new URL('../../packages/templates/technique-folio/manifest.json', import.meta.url), 'utf8')));

it('T-TPL-C226-1 切换技法后只显示对应说明', () => {
  for (const selected of [1, 2, 3]) expect([0, 1, 2].map(i => paragraph(198, i, selected, true))).toEqual([1, 2, 3].map(i => Number(i === selected)));
  expect([83, 84, 85, 83].map(f => folio(f, 3).active)).toEqual([1, 2, 2, 1]);
});

it('T-TPL-C226-2 合上后所有内容都隐藏', () => {
  expect(reveal(18, -1)).toBeCloseTo(0.65);
  expect(reveal(18, 0)).toBeCloseTo(0.53);
  expect(reveal(48, 1)).toBeCloseTo(0.27);
  expect(reveal(48, 2)).toBe(0);
  expect(reveal(105, 3)).toBe(1);
  expect(folio(424, 2).open).toBe(false);
  expect(paragraph(424, 2, 3, true)).toBe(0);
  expect(folio(420, 1).edge).toBe(475);
  expect(folio(423, 1).edge).toBe(595);
  for (const [frame, x, top] of [[10, 374, 422], [18, 110, 143], [369, -25, 1], [378, -6, 21], [408, 204, 241], [420, 475, 541]] as const) {
    const p = folio(frame, 2);
    expect(p.edge).toBe(x);
    expect(Math.abs(p.edge + p.bend - top)).toBeLessThanOrEqual(1);
  }
});

it('T-TPL-C226-3 中英文预设与原片分段时长', () => {
  for (const locale of ['zh-CN', 'en']) {
    const [standard, alternate] = manifest.presets!.map(p => applyPreset(manifest.params!, p, { locale }));
    expect(standard).toMatchObject({ ...refDurations(SEG), motionBlur: true });
    expect(standard).toMatchObject({ detail4: 'Forged in the Silver Sky' });
    expect(alternate).toMatchObject({'selected': 3});
    expect(sanitizeParams(manifest.params!, alternate!, { locale })).toEqual(alternate);
  }
});

it('T-TPL-C226-5 标题半格扩笔不堵孔、不跨行，保留原始墨迹', () => {
  const data = new Uint8Array([1, 0, 1, 0, 0, 1, 0, 0, 1, 0, 1, 0]);
  expect([...titleInk(data, 6)]).toEqual([255, 0, 255, 255, 0, 255, 0, 0, 255, 0, 255, 255]);
  expect(data[3]).toBe(0);
  expect(titleInk(new Uint8Array(), 0)).toHaveLength(0);
});

it('T-TPL-C226-6 默认方笔标题保留字距和内孔，手选字体回到资源栈字形', () => {
  const font = { family: 'embedded:default', bold: true };
  const text = 'ELEMENT AXE';
  const result = headingInk(text, font)!;
  expect([result.width, result.height]).toEqual([317, 35]);
  const at = (x: number, y: number) => result.data[y * result.width + x];
  for (const x of [25, 26, 27, 28, 53, 54, 55, 56]) {
    for (let y = 0; y < result.height; y++) expect(at(x, y)).toBe(0);
  }
  expect([at(10, 5), at(10, 10), at(10, 16), at(10, 24), at(10, 30)]).toEqual([255, 0, 255, 0, 255]);
  expect(headingInk('折页', font)).toBeNull();
  expect(headingInk(' ', font)).toBeNull();
  expect(headingInk(text, { ...font, family: 'minecraft:default' })).toBeNull();
  expect(headingInk(text, { ...font, italic: true })).toBeNull();
});

it('T-TPL-C226-7 停留调时不拉伸从左上角开始的收幕', () => {
  for (const hold of [0.1, 265 / 60, 20]) {
    const win = overlayWindows(60, 102 / 60, hold, 57 / 60);
    const sample = (offset: number) => folio(refFrameAt(win.out.start + offset / 60, win, SEG), 2);
    expect(sample(1).edge + sample(1).bend).toBeLessThan(0);
    expect(sample(2).edge + sample(2).bend).toBeCloseTo(1, 0);
    expect(sample(23).edge).toBeCloseTo(42);
    expect(sample(56).edge).toBeCloseTo(595);
  }
});

it('T-TPL-C226-8 底框双峰反光循环，顶边右移时底边左移', () => {
  for (const frame of [60, 75, 90, 105, 120, 135, 150, 198, 255, 60]) {
    expect(trayPhase(frame + 105)).toBeCloseTo(trayPhase(frame));
    expect(trayPhase(frame)).toBeGreaterThanOrEqual(0);
    expect(trayPhase(frame)).toBeLessThan(92);
  }
  expect(452 + 39 + trayPhase(198)).toBeCloseTo(494, 0);
  expect(452 - 14 - trayPhase(198)).toBeCloseTo(435, 0);
  expect(trayPhase(105) - trayPhase(90)).toBeCloseTo(13, 0);
});

it('T-TPL-C226-4 调时后分界和声音事件仍能逆向定位', () => {
  const win = overlayWindows(30, 0.37, 4.2, 0.9);
  for (const f of [SEG.inStart, SEG.inEnd, SEG.outStart, SEG.outEnd, 19, 26, 48, 65, 76, 83, 84, 85, 102, 420]) {
    expect(refFrameAt(timeAtRef(f, win, SEG), win, SEG)).toBeCloseTo(f);
  }
});

it('T-TPL-C226-9 青色高光跟随展品独立浮动，末帧保留圆弧后补透明', () => {
  const p = applyPreset(manifest.params!, manifest.presets![0]!, { locale: 'en' });
  const win = overlayWindows(60, Number(p.inDuration), Number(p.hold), Number(p.outDuration));
  expect(Math.round(win.duration * 60) + 1).toBe(425);
  expect(folio(16, 2).itemZoom).toBeCloseTo(.39);
  for (const [f, x, y] of [[18, 150, 208], [28, 129, 201], [198, 121.2, 176.8],
    [280, 122.7, 186.8], [380, 122, 168], [390, 125.3, 171.3], [198, 121.2, 176.8]] as const) {
    const page = folio(f, 2);
    const pose = exhibitAt(f, page.itemZoom);
    expect(pose.x - page.itemZoom * 18.6).toBeCloseTo(x, 1);
    expect(pose.y - page.itemZoom * 37).toBeCloseTo(y, 1);
    expect(pose.width / pose.height).toBeCloseTo(1.12);
  }
  expect(folio(refFrameAt(423 / 60, win, SEG), 2).edge).toBeCloseTo(595);
  expect(folio(refFrameAt(win.duration, win, SEG), 2).open).toBe(false);
});
