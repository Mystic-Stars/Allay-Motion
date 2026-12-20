import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { applyPreset, sanitizeParams, TemplateManifestSchema } from '../../packages/template-sdk/src/index';
import { SEG, FIT, ARRIVALS, dock, pieceAt, trayAt } from '../../packages/templates/quick-slot-tooltip/src/layout';
import { refFrameAt, timeAtRef } from '../../packages/templates/_lib/src/ref-track';
import { overlayWindows } from '../../packages/templates/_lib/src/timing';
import { armorOf, armorTextureId } from '../../packages/templates/_lib/src/controls/armor';

const manifest = TemplateManifestSchema.parse(JSON.parse(readFileSync(new URL('../../packages/templates/quick-slot-tooltip/manifest.json', import.meta.url), 'utf8')));
const params = manifest.params!;
const defaults = sanitizeParams(params, {});

it('T-TPL-C295-1 四件独立弹入，整盘过冲回落后渐大、淡出', () => {
  expect(ARRIVALS).toEqual([11, 16, 22, 29]);
  ARRIVALS.forEach((f, i) => {
    expect(pieceAt(f - 1, i)).toBe(0);
    expect(pieceAt(f, i)).toBeGreaterThan(0);
    expect(pieceAt(f + 10, i)).toBeGreaterThan(1);
    expect(pieceAt(60, i)).toBe(1);
  });
  expect(trayAt(18).scale).toBeGreaterThan(trayAt(30).scale);
  expect(trayAt(180).scale).toBeGreaterThan(trayAt(30).scale);
  expect(trayAt(202).alpha).toBeCloseTo(0.63);
  expect(trayAt(206).alpha).toBe(0);
});

it('T-TPL-C295-2 装备资源对应穿戴槽位，单格两端都在盘内', () => {
  expect(['head', 'chest', 'legs', 'feet'].map((key) => armorOf(String(defaults[key]))?.slot)).toEqual(['head', 'chest', 'legs', 'feet']);
  expect(armorTextureId('legs', 'netherite')).toBe('minecraft:entity/equipment/humanoid_leggings/netherite');
  expect(dock(1, false)).toEqual({ x: -160, captionX: -92 });
  expect(dock(9, true)).toEqual({ x: 160, captionX: 92 });
});

it('T-TPL-C295-3 中英文预设与原片帧数', () => {
  const duration = Number(defaults.inDuration) + Number(defaults.hold) + Number(defaults.outDuration);
  expect(Math.round(duration * 60) + 1).toBe(210);
  for (const locale of ['zh-CN', 'en']) {
    const presets = manifest.presets!.map((p) => applyPreset(params, p, { locale }));
    expect(presets).toMatchObject([{ set: true }, { set: false, slot: 9, side: 'right' }, { set: false, slot: 1, side: 'left' }]);
    for (const p of presets) expect(sanitizeParams(params, p, { locale })).toEqual(p);
  }
});

it('T-TPL-C295-4 变速、倒拖、重复采样', () => {
  const win = overlayWindows(30, 0.85, 2.5, 0.65);
  const sample = (f: number) => trayAt(f);
  const frame = refFrameAt(timeAtRef(18, win, SEG), win, SEG);
  expect(frame).toBeCloseTo(18);
  const before = sample(frame);
  sample(SEG.outEnd);
  sample(SEG.inStart);
  expect(sample(frame)).toEqual(before);
});

it('T-TPL-C295-5 第 44 帧四件装备分别对齐轮廓，底板与末段淡出逐帧变化', () => {
  expect(55 * FIT.head.width).toBeCloseTo(51, 0);
  expect(42 * FIT.head.height).toBeCloseTo(50, 0);
  expect(FIT.head.y).toBe(-5);
  expect(31 * FIT.legs.width).toBeCloseTo(42, 0);
  expect(FIT.feet.height).toBeLessThan(FIT.chest.height);
  expect(trayAt(44).scale * 313).toBeCloseTo(317);
  expect(trayAt(120).scale * 313).toBeCloseTo(332);
  for (let f = 200; f <= 206; f++) expect(trayAt(f).alpha).toBeLessThan(trayAt(f - 1).alpha);
});
