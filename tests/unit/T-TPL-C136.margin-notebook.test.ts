import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { applyPreset, defaultParams, parseManifest, sanitizeParams } from '../../packages/template-sdk/src/index';
import { overlayWindows } from '../../packages/templates/_lib/src/timing';
import { refFrameAt, timeAtRef } from '../../packages/templates/_lib/src/ref-track';
import { annotation, bookAt, driftAt, fan, leafProjection, pageLift, SEG, TURN_SOUNDS } from '../../packages/templates/margin-notebook/src/layout';

const parsed = parseManifest(JSON.parse(readFileSync(join(import.meta.dirname, '../../packages/templates/margin-notebook/manifest.json'), 'utf8')));
if (!parsed.ok) throw new Error(JSON.stringify(parsed));
const { params = [], presets = [] } = parsed.manifest;
const d = defaultParams(params, { locale: 'en' });
const win = overlayWindows(60, Number(d.inDuration), Number(d.hold), Number(d.outDuration));

describe('T-TPL-C136 页边笔记', () => {
  it('T-TPL-C136-1 批注接到实际可见行，空页没有批注线', () => {
    expect(annotation([], 4)).toBeNull();
    expect(annotation([64, 47], 4)).toBe(47);
    expect(annotation([64, 47, 24, 9], 1)).toBe(64);
    expect(annotation([64, 47, 24, 9], 4)).toBe(9);
  });
  it('T-TPL-C136-2 翻页时书脊固定，前后纸张按页依次打开', () => {
    expect(fan(75, 0)).toBeGreaterThan(0.5);
    expect(fan(75, 1)).toBeLessThan(0.5);
    expect(fan(97, 7)).toBeLessThan(0.5);
    expect(fan(98, 7)).toBeGreaterThan(0.5);
    expect(fan(115, 7)).toBe(1);
    for (let i = 0; i < 7; i++) {
      const mid = 270 + 120 * i;
      expect(bookAt(mid, 8)).toMatchObject({ turn: i + 1, hinge: 0 });
      expect(bookAt(mid, 8).phase).toBeLessThan(0.5);
      expect(bookAt(mid + 1, 8).phase).toBeGreaterThan(0.5);
      expect(168 * Math.cos(Math.PI * bookAt(mid + 2, 8).phase)).toBeCloseTo(-47, 0);
      expect(bookAt(mid + 20, 8).phase).toBe(1);
    }
    expect(bookAt(1111, 8).closing).toBeGreaterThan(0.5);
    expect(bookAt(1144, 8).hinge).toBe(82);
  });
  it('T-TPL-C136-3 末行旁注及单跨页均可加载，单跨页不多翻', () => {
    for (const locale of ['zh-CN', 'en'] as const) {
      const takes = presets.map((p) => applyPreset(params, p, { locale }));
      for (const take of takes) expect(sanitizeParams(params, take)).toEqual(take);
      expect(takes[1]!.noteLine).toBe(4);
      expect(bookAt(900, Number(takes[2]!.spreads)).turn).toBe(0);
      expect(takes[0]!.body8).not.toEqual(takes[0]!.body);
    }
  });
  it('T-TPL-C136-4 封面放大过冲、翻页和落出可在变速后重取', () => {
    expect(win.duration * 60).toBeCloseTo(1191);
    expect(bookAt(36, 8).scale).toBeCloseTo(192 / 168);
    expect(bookAt(44, 8).scale).toBeLessThan(1);
    expect(bookAt(1189, 8).drop).toBeGreaterThan(300);
    const alt = overlayWindows(30, 1, 2, 1);
    for (const f of [26, 75, ...TURN_SOUNDS, 1135, 1175]) for (const frame of [f - 1, f, f + 1, f]) {
      expect(refFrameAt(timeAtRef(frame, alt, SEG), alt, SEG)).toBeCloseTo(frame);
    }
  });
});

it('T-TPL-C136-5 书脊等高，翻起的两面外缘增高且不改变原投影宽度', () => {
  for (const side of [-1, 1]) {
    for (const angle of [0, 0.35, 1.1, 1.54]) {
      const p = leafProjection(-side * angle);
      const w = 1 + side * 168 * p.perspective;
      expect(p.width / w).toBeCloseTo(Math.cos(angle));
      expect(103 / w).toBeCloseTo(103 / (1 - Math.sin(angle) / 6));
      expect(103 / (1 + 0 * p.perspective)).toBe(103);
    }
  }
});

it('T-TPL-C136-6 封面、跨页插图和关闭快门与正文独立保存', () => {
  const files = params.filter((p) => p.type === 'texture' && p.allowFile);
  expect(files.map((p) => p.key)).toEqual(['coverImage', 'image1', 'image2', 'image3', 'image4', 'image5', 'image6', 'image7']);
  expect(d.motionBlur).toBe(true);
  const saved = { ...d, coverImage: 'minecraft:item/apple', image2: 'minecraft:item/book', motionBlur: false };
  expect(sanitizeParams(params, JSON.parse(JSON.stringify(saved)), { locale: 'en' })).toEqual(saved);
});

it('T-TPL-C136-7 按翻起页外缘核对合书和翻页透视，f1188 仍有封底', () => {
  for (let i = 0; i < 7; i++) {
    const pose = bookAt(268 + 120 * i, 8);
    expect(168 * Math.cos(pose.phase * Math.PI)).toBeCloseTo(80, 6);
    const sheet = leafProjection(-pose.phase * Math.PI, pageLift(pose.local), 1);
    expect(103 / (1 + sheet.perspective * 168)).toBeCloseTo(123.188, 3);
  }
  expect(bookAt(1105, 8).closing).toBeCloseTo(0.12, 6);
  expect(bookAt(1110, 8).closing).toBeLessThan(.5);
  expect(bookAt(1111, 8).closing).toBeGreaterThan(.5);
  expect(bookAt(1188, 8).drop + 180 - 103).toBe(347);
  expect(bookAt(1189, 8).drop + 180 - 103).toBeGreaterThan(360);
  expect(driftAt(1160).x).toBe(6);
  expect(168 * Math.cos(fan(83, 0) * Math.PI)).toBeCloseTo(-134, 0);
});

it('T-TPL-C136-8 左右页眉以当前语言初始化，分别保存，不改变正文或原注释行', () => {
  for (const locale of ['zh-CN', 'en'] as const) {
    const original = defaultParams(params, { locale });
    expect([original.leftHeading, original.rightHeading]).toEqual(locale === 'en' ? ['Left Page', 'Right Page'] : ['左页', '右页']);
    const custom = { ...original, leftHeading: 'A', rightHeading: 'B', noteLine: 4 };
    expect(sanitizeParams(params, custom, { locale })).toEqual(custom);
  }
});
