import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { applyPreset, sanitizeParams, TemplateManifestSchema } from '../../packages/template-sdk/src/index';
import { refDurations, refFrameAt, timeAtRef } from '../../packages/templates/_lib/src/ref-track';
import { overlayWindows } from '../../packages/templates/_lib/src/timing';
import { SEG, light, poolAt, poolShadow, titleAt } from '../../packages/templates/single-pool-light/src/layout';

const manifest = TemplateManifestSchema.parse(JSON.parse(readFileSync(new URL('../../packages/templates/single-pool-light/manifest.json', import.meta.url), 'utf8')));

it('T-TPL-C257-1 关闭名称不改变光池与物品的深度', () => {
  const p = poolAt(135, 72);
  expect(p.itemZ).toBeGreaterThan(p.poolZ);
  expect(p.floor - p.y).toBe(92);
});

it('T-TPL-C257-2 独立光池外围完全透明', () => {
  expect(light(200, 0, 115)).toBe(0);
  expect(light(0, 24, 115)).toBe(0);
  expect(light(0, 0, 115)).toBe(1);
  expect(poolAt(215, 72).top).toBe(349);
});

it('T-TPL-C257-5 弧顶、展品中心和光束各自按测量曲线前进', () => {
  for (const [f, top] of [[5, 230], [10, 91], [15, 16], [204, 40], [210, 202]] as const) {
    expect(poolAt(f, 72).top).toBeCloseTo(top);
  }
  expect(poolAt(7, 72).y).toBeGreaterThan(410);
  expect(poolAt(19, 72).y).toBeCloseTo(281);
  expect(poolAt(34, 72).y).toBeCloseTo(228.5);
  expect(poolAt(135, 72).y).toBeCloseTo(200.5);
  for (let f = 90; f > 0; f--) expect(poolAt(f, 72).power).toBeGreaterThanOrEqual(poolAt(f - 1, 72).power);
});

it('T-TPL-C257-6 首字 f32 出现，末字 f47 起笔，自选长度仍然错峰', () => {
  for (const count of [4, 9, 40]) {
    expect(titleAt(31, 0, count).alpha).toBe(0);
    expect(titleAt(32, 0, count).alpha).toBeGreaterThan(0);
    expect(titleAt(46, count - 1, count).alpha).toBe(0);
    expect(titleAt(47, count - 1, count).alpha).toBeGreaterThan(0);
    expect(titleAt(75, count - 1, count)).toEqual(titleAt(75, 0, 1));
  }
  expect(titleAt(41, 0, 9).y).toBeLessThan(titleAt(65, 0, 9).y);
  expect(titleAt(50, 0, 9).spread).toBeGreaterThan(1);
});

it('T-TPL-C257-3 中英文预设与原片分段时长', () => {
  for (const locale of ['zh-CN', 'en']) {
    const [standard, alternate] = manifest.presets!.map(p => applyPreset(manifest.params!, p, { locale }));
    expect(standard).toMatchObject({ ...refDurations(SEG), motionBlur: true });
    expect(alternate).toMatchObject({'pool': 40});
    expect(sanitizeParams(manifest.params!, alternate!, { locale })).toEqual(alternate);
  }
});

it('T-TPL-C257-4 调时后分界和声音事件仍能逆向定位', () => {
  const win = overlayWindows(30, 0.37, 4.2, 0.9);
  for (const f of [SEG.inStart, SEG.inEnd, SEG.outStart, SEG.outEnd, 11, 12, 13, 208, 209, 210]) {
    expect(refFrameAt(timeAtRef(f, win, SEG), win, SEG)).toBeCloseTo(f);
  }
});

it('T-TPL-C257-7 两侧弦高、底部光强和竖直硬影跟随同一展品', () => {
  for (const [f, x, y] of [[7, 240, 236], [10, 280, 171], [15, 240, 64], [210, 200, 254]] as const) {
    const p = poolAt(f, 72);
    const edge = p.centerY - Math.sqrt((p.centerY - p.top) ** 2 - x ** 2);
    expect(Math.abs(edge - y)).toBeLessThan(1);
    const v = poolShadow(p.angle, p.size, p.shadow);
    expect(v.x * Math.cos(p.angle) - v.y * Math.sin(p.angle)).toBeCloseTo(0, 10);
    expect((v.y * Math.cos(p.angle) + v.x * Math.sin(p.angle)) * p.size).toBeCloseTo(-p.shadow, 10);
  }
  expect([6, 24, 55, 80].map(f => poolAt(f, 72).power)).toEqual([0, .258, .739, 1]);
  expect(poolAt(135, 72).shadow).toBeCloseTo(11.058);
});
