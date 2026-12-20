import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { applyPreset, sanitizeParams, TemplateManifestSchema } from '../../packages/template-sdk/src/index';
import { refDurations, refFrameAt, timeAtRef } from '../../packages/templates/_lib/src/ref-track';
import { overlayWindows } from '../../packages/templates/_lib/src/timing';
import { SEG, covered, keyAt, neonAt, unveiling } from '../../packages/templates/veil-reveal/src/layout';
import { outlineDistance } from '../../packages/templates/veil-reveal/src/neon';

const manifest = TemplateManifestSchema.parse(JSON.parse(readFileSync(new URL('../../packages/templates/veil-reveal/manifest.json', import.meta.url), 'utf8')));

it('T-TPL-C254-1 揭布到一半时上下取样点的遮挡不同', () => {
  expect(covered(-30, 232.5, 60)).toBe(true);
  expect(covered(30, 232.5, 60)).toBe(false);
  expect(unveiling(232.5, 86).exposed).toBeGreaterThan(0.5);
});

it('T-TPL-C254-2 缺物品时中央占位符也能穿过遮罩', () => {
  expect(covered(0, 219, 60)).toBe(true);
  expect(covered(0, 246, 60)).toBe(false);
  expect(unveiling(180, 60).width).toBe(446);
});

it('T-TPL-C254-5 展示段保留标签，转侧时只亮前三个字，退场边缘固定', () => {
  expect(neonAt(24, 'label', 0, 8).power).toBeGreaterThan(.8);
  expect(neonAt(24, 'label', 6, 8).power).toBe(0);
  expect(neonAt(180, 'label', 7, 8).power).toBeGreaterThan(.8);
  expect(unveiling(237, 60)).toMatchObject({ width: 614, height: 347, yaw: 1.5 });
  expect(neonAt(237, 'name', 2, 6).power).toBeGreaterThan(0);
  expect(neonAt(237, 'name', 3, 6).power).toBe(0);
  expect(neonAt(380, 'suffix', 3, 4).power).toBeGreaterThan(.7);
  expect(unveiling(398, 60).drop).toBe(225);
});

it('T-TPL-C254-6 霓虹轮廓在笔画内外衰减，空字形没有轮廓', () => {
  const data = new Uint8Array(81).fill(1);
  const d = outlineDistance(data, 9, 9, 1, 1);
  expect(d[55]).toBe(d[56]);
  expect(d[60]).toBeGreaterThan(d[56]!);
  expect(outlineDistance(data.fill(0), 9, 9, 1, 1).every(v => v === 255)).toBe(true);
});

it('T-TPL-C254-3 中英文预设与原片分段时长', () => {
  for (const locale of ['zh-CN', 'en']) {
    const [standard, alternate] = manifest.presets!.map(p => applyPreset(manifest.params!, p, { locale }));
    expect(standard).toMatchObject({ ...refDurations(SEG), motionBlur: true });
    expect(alternate).toMatchObject({'lift': 86});
    expect(sanitizeParams(manifest.params!, alternate!, { locale })).toEqual(alternate);
  }
});

it('T-TPL-C254-4 调时后分界和声音事件仍能逆向定位', () => {
  const win = overlayWindows(30, 0.37, 4.2, 0.9);
  for (const f of [SEG.inStart, SEG.inEnd, SEG.outStart, SEG.outEnd, 18, 72, 81, 90, 99, 107, 237, 238, 239, 391]) {
    expect(refFrameAt(timeAtRef(f, win, SEG), win, SEG)).toBeCloseTo(f);
  }
});

it('T-TPL-C254-7 面板开合和左右钥匙按实拍边界分段，标签延后独立显现', () => {
  for (const [f, width] of [[3, 1.4], [10, 22], [30, 288], [59, 416], [90, 446], [288, 640]] as const) {
    expect(unveiling(f, 60).width).toBeCloseTo(width);
  }
  expect(unveiling(288, 60).height).toBe(360);
  for (const [f, y] of [[380, 1], [392, 87], [402, 292], [408, 354], [410, 365]] as const) {
    expect(unveiling(f, 60).drop).toBe(y);
  }
  expect(keyAt(180, false, 446)).toMatchObject({ x: -130, angle: -.245, note: 1 });
  expect(keyAt(180, true, 446)).toMatchObject({ x: 127, angle: .245, note: 1 });
  expect(keyAt(35, false, 332).note).toBe(0);
  expect(keyAt(237, true, 614).x).toBeGreaterThan(280);
});
