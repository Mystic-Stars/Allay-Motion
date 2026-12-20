import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { applyPreset, sanitizeParams, TemplateManifestSchema } from '../../packages/template-sdk/src/index';
import { overlayWindows } from '../../packages/templates/_lib/src/timing';
import { refFrameAt, timeAtRef } from '../../packages/templates/_lib/src/ref-track';
import { badgePosition, cursorAt, EVENT, receipt, scaleAt, SEG, stateAt } from '../../packages/templates/enchant-receipt/src/layout';

const manifest = TemplateManifestSchema.parse(JSON.parse(readFileSync(new URL('../../packages/templates/enchant-receipt/manifest.json', import.meta.url), 'utf8')));
const params = manifest.params!;

it('T-TPL-C310-1 高亮先消失，下一帧材料和原物退场，只有结果实例带光', () => {
  for (const d of [-0.49, 0, 0.49]) {
    expect(stateAt(108 + d, 108).highlight).toBe(false);
    expect(stateAt(109 + d, 109).highlight).toBe(true);
    expect(stateAt(160 + d, 160)).toMatchObject({ highlight: true, offers: true });
    expect(stateAt(161 + d, 161)).toMatchObject({ highlight: false, offers: true, item: 1, material: 1, done: false });
    expect(stateAt(162 + d, 162)).toMatchObject({ highlight: false, offers: false, item: 0, material: 0, done: true });
  }
  expect(receipt('always', 'Echo', 14).ends).toMatchObject([
    { key: 'item', x: -122, glint: false }, { key: 'result', x: 122, glint: true },
  ]);
});

it('T-TPL-C310-2 清空效果文字只留下短连接，两个物品仍在中行范围内', () => {
  for (const link of [12, 14, 30, 55]) {
    const dash = receipt('auto', '  ', link);
    const text = receipt('always', '回声', link);
    expect(dash).toMatchObject({ show: true, text: '', width: link });
    expect(text.width).toBeGreaterThan(dash.width);
    for (const r of [text, dash]) {
      expect(r.ends[0]!.x + 28).toBeLessThan(-r.width / 2);
      expect(r.ends[1]!.x - 28).toBeGreaterThan(r.width / 2);
      for (const end of r.ends) expect(Math.abs(end.x) + 28).toBeLessThan(501.5 / 2);
    }
    expect(receipt('never', '', link).show).toBe(false);
  }
});

it('T-TPL-C310-3 标准演示清空三行，短接预设只改连接长并在中行显示结果', () => {
  for (const locale of ['zh-CN', 'en']) {
    const [a, b] = manifest.presets!.map((preset) => applyPreset(params, preset, { locale }));
    expect(a).toMatchObject({ link: 30, runeFont: { family: 'minecraft:alt' }, motionBlur: true });
    expect(b).toEqual({ ...a, link: 14 });
    for (const p of [a!, b!]) {
      expect(receipt(String(p.receipt), String(p.effect), Number(p.link)).show).toBe(p === b);
      expect(sanitizeParams(params, { ...p, motionBlur: false }, { locale })).toEqual({ ...p, motionBlur: false });
    }
  }
});

it('T-TPL-C310-4 含时长终点共 245 帧，乱序取样、过冲与书页姿态可复现', () => {
  const p = sanitizeParams(params, {});
  const w = overlayWindows(60, Number(p.inDuration), Number(p.hold), Number(p.outDuration));
  expect(Math.round(w.duration * 60) + 1).toBe(245);
  const frames = [...Object.values(EVENT), 18, 30, 54, 70, 100, 158, 223, 241].flatMap((f) => [f - 1, f, f + 1]);
  const sample = (f: number) => stateAt(f, f);
  const first = frames.map(sample);
  expect([...frames].reverse().map(sample).reverse()).toEqual(first);
  expect(sample(18).material).toBe(0);
  expect(sample(19).material).toBeGreaterThan(0);
  expect(sample(51).item).toBe(0);
  expect(sample(52).item).toBeGreaterThan(0);
  expect(sample(55).offers).toBe(false);
  expect(sample(56).offers).toBe(true);
  expect(sample(70).open).toBe(1);
  expect(scaleAt(18)).toBeGreaterThan(1.08);
  expect(scaleAt(30)).toBe(1);
  expect(scaleAt(0)).toBe(0);
  expect(scaleAt(244)).toBe(0);
  expect(cursorAt(128).scale).toBeGreaterThan(0.99);
  expect(cursorAt(158).scale).toBeLessThan(0.9);
  expect(cursorAt(222).scale).toBeGreaterThan(0);
  expect(cursorAt(223).scale).toBe(0);
  for (const f of frames) expect(refFrameAt(f / 60, w, SEG)).toBeCloseTo(f, 6);
  for (const fps of [24, 30, 60]) {
    const win = overlayWindows(fps, 0.4, 2.5, 0.65);
    for (const f of frames) expect(refFrameAt(timeAtRef(f, win, SEG), win, SEG)).toBeCloseTo(f, 6);
  }
});

it('T-TPL-C310-5 报价预亮一帧，扣料后留两帧空槽，成品独立弹入', () => {
  for (const offset of [-0.49, 0, 0.49]) {
    const at = (f: number) => stateAt(f + offset, f);
    expect([107, 108, 109, 160, 161].map(f => at(f).hoverOpacity)).toEqual([0, 0.4, 1, 1, 0]);
    expect(at(161).done).toBe(false);
    for (const f of [162, 163]) {
      expect(at(f)).toMatchObject({ done: true, offers: false, material: 0, item: 0, resultScale: 0 });
    }
    expect(at(164).resultScale).toBeGreaterThan(0);
    expect(at(175).resultScale).toBeCloseTo(1.12);
    expect(at(200).resultScale).toBe(1);
  }
  expect([164, 165, 168, 175, 190, 163].map(f => stateAt(f, f).resultScale)).toEqual([0.28, 0.58, 0.91, 1.12, 1, 0]);
  expect([0, 1, 2].map(badgePosition)).toEqual([{ x: 521, y: 237 }, { x: 521, y: 325 }, { x: 524, y: 413 }]);
});
