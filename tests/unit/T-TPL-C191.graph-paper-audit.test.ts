import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { applyPreset, sanitizeParams, TemplateManifestSchema } from '../../packages/template-sdk/src/index';
import { refDurations, refFrameAt, timeAtRef } from '../../packages/templates/_lib/src/ref-track';
import { overlayWindows } from '../../packages/templates/_lib/src/timing';
import { SEG, exhibit, holes, letterAt, rowAt } from '../../packages/templates/graph-paper-audit/src/layout';

const manifest = TemplateManifestSchema.parse(JSON.parse(readFileSync(new URL('../../packages/templates/graph-paper-audit/manifest.json', import.meta.url), 'utf8')));

it('T-TPL-C191-1 单行保留首行位置，量尺不再继续', () => {
  expect(rowAt(171, 0, 1, 85)).toMatchObject({ y: -5, width: 132.6 });
  expect(holes(4)).toMatchObject({ origin: -15, pitch: 86.94 });
  expect(holes(4).base).toBeCloseTo(8.26);
  expect(holes(200)).toMatchObject({ origin: 363, pitch: 80.5 });
  expect(holes(200).base).toBeCloseTo(15.6);
  expect(exhibit(171)).toMatchObject({ x: 207, side: 209, pitch: 32.5 });
});

it('T-TPL-C191-5 上下两带的退场覆盖率与棋盘扫描一致', () => {
  for (const [f, top, bottom] of [[196, 20.21, .96], [197, 35.89, 2.55], [198, 64.49, 6.31],
    [199, 98.2, 18.25], [200, 100, 59.42], [201, 100, 100]] as const) {
    const { base, slope, x, y, pitch, origin } = holes(f);
    const distance = (v: number) => Math.abs(v - Math.round(v / pitch) * pitch);
    const coverage = (start: number) => {
      let count = 0;
      for (let j = start + .5; j < start + 60; j++) for (let i = .5; i < 640; i++) {
        const d = distance(i - x) + distance(j - y);
        if (Math.min(d, pitch - d) <= base + slope * ((i - x) ** 2 + (j - origin) ** 2) / 10000) count++;
      }
      return count / 384;
    };
    // 顶带含白色框角和展品，底带没有界面干扰。
    expect(Math.abs(coverage(0) - top)).toBeLessThan(1.25);
    expect(Math.abs(coverage(300) - bottom)).toBeLessThan(.25);
  }
});

it('T-TPL-C191-2 六行和相同量程，文字依次过冲', () => {
  expect(rowAt(171, 5, 6, 100).y).toBeLessThan(120);
  expect(rowAt(171, 5, 6, 100).width).toBe(156);
  expect(rowAt(171, 0, 6, 0).width).toBe(0);
  expect(letterAt(16, 1).alpha).toBe(0);
  expect(letterAt(21, 1).size).toBeGreaterThan(1);
  expect(letterAt(44, 1).size).toBe(1);
});

it('T-TPL-C191-3 中英文预设与原片分段时长', () => {
  for (const locale of ['zh-CN', 'en']) {
    const [standard, alternate] = manifest.presets!.map(p => applyPreset(manifest.params!, p, { locale }));
    expect(standard).toMatchObject({ ...refDurations(SEG), motionBlur: true, item: 'minecraft:iron_sword' });
    expect(alternate).toMatchObject({'rows': 1, 'value1': 85});
    expect(sanitizeParams(manifest.params!, alternate!, { locale })).toEqual(alternate);
  }
});

it('T-TPL-C191-4 调时后分界和声音事件仍能逆向定位', () => {
  const win = overlayWindows(30, 0.37, 4.2, 0.9);
  for (const f of [SEG.inStart, SEG.inEnd, SEG.outStart, SEG.outEnd, 12, 23, 24, 25, 46, 47, 48, 69, 70, 71, 203]) {
    expect(refFrameAt(timeAtRef(f, win, SEG), win, SEG)).toBeCloseTo(f);
  }
});

it('T-TPL-C191-6 左下起笔，剑尖先上冲再回落，三颗菱标依次亮起', () => {
  for (const [f, top] of [[15, 269], [18, 225], [38, 90], [65, 45], [125, 72], [171, 62.8]] as const) {
    const p = exhibit(f);
    expect(p.y + (p.lift - 112) * p.side / 209).toBeCloseTo(top);
  }
  expect(exhibit(10).reach).toBeLessThan(209);
  expect(exhibit(38).reach - 209).toBe(107);
  expect(exhibit(120).reach).toBeLessThan(418);
  expect(exhibit(130).reach).toBe(418);
  for (const [i, first] of [20, 40, 67].entries()) {
    expect(rowAt(first - 1, i, 3, 30).bullet).toBe(0);
    expect(rowAt(first, i, 3, 30).bullet).toBeGreaterThan(0);
  }
});
