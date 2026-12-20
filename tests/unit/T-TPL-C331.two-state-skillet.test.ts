import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { applyPreset, sanitizeParams, TemplateManifestSchema } from '../../packages/template-sdk/src/index';
import { overlayWindows } from '../../packages/templates/_lib/src/timing';
import { refFrameAt, timeAtRef } from '../../packages/templates/_lib/src/ref-track';
import { particleAt, plumes, SEG, stateAt } from '../../packages/templates/two-state-skillet/src/layout';

const manifest = TemplateManifestSchema.parse(JSON.parse(readFileSync(new URL('../../packages/templates/two-state-skillet/manifest.json', import.meta.url), 'utf8')));
const params = manifest.params!;

it('T-TPL-C331-1 无蒸汽时仍在原尺寸下切换，回弹后保持大小淡出', () => {
  expect(plumes(0)).toEqual([]);
  expect(stateAt(71, 71)).toMatchObject({ cooked: false, scale: 1, alpha: 1 });
  expect(stateAt(72, 72)).toMatchObject({ cooked: true, scale: 1, alpha: 1 });
  expect(stateAt(76, 76).y).toBeLessThan(stateAt(80, 80).y);
  for (let f = 231; f <= 244; f++) {
    expect(stateAt(f, f).scale).toBe(1);
    expect(stateAt(f, f).alpha).toBeLessThanOrEqual(stateAt(f - 1, f - 1).alpha);
  }
  expect(stateAt(235, 235).alpha).toBeGreaterThan(0.4);
  expect(stateAt(244, 244).alpha).toBe(0);
});

it('T-TPL-C331-2 烟气先到，快门子帧只选择同一个物品实例', () => {
  for (const delta of [-0.49, 0, 0.49]) {
    for (let f = 70; f <= 246; f++) expect(stateAt(f + delta, f).cooked).toBe(f >= 72);
    for (const p of plumes(4)) {
      expect(particleAt(p, 70 + delta, 70).alpha).toBe(0);
      expect(particleAt(p, 71 + delta, 71).alpha).toBeGreaterThan(0);
      expect(particleAt(p, 236 + delta, 236).alpha).toBe(0);
    }
  }
});

it('T-TPL-C331-3 中英预设仅热气簇数不同，关模糊可保存', () => {
  for (const locale of ['zh-CN', 'en']) {
    const [a, b] = manifest.presets!.map((v) => applyPreset(params, v, { locale }));
    expect(a).toMatchObject({ steam: 4, raw: 'minecraft:salmon', cooked: 'minecraft:cooked_salmon', motionBlur: true });
    expect(b).toEqual({ ...a, steam: 0 });
    expect(sanitizeParams(params, { ...b, motionBlur: false }, { locale })).toEqual({ ...b, motionBlur: false });
  }
});

it('T-TPL-C331-4 原时长含终点为 247 帧，调时和倒序取样保持每一团烟的寿命', () => {
  const p = sanitizeParams(params, {});
  const w = overlayWindows(60, Number(p.inDuration), Number(p.hold), Number(p.outDuration));
  expect(Math.round(w.duration * 60) + 1).toBe(247);
  const tracks = plumes(9);
  const frames = [71, 72, 76, 80, 231, 244, ...tracks.map((s) => s[5])].flatMap((i) => [i - 1, i, i + 1]);
  const sample = (f: number) => [stateAt(f, f), ...tracks.map((s) => particleAt(s, f, f))];
  const forward = frames.map(sample);
  expect([...frames].reverse().map(sample).reverse()).toEqual(forward);
  for (const f of frames) expect(refFrameAt(f / 60, w, SEG)).toBeCloseTo(f, 6);
  for (const fps of [24, 30, 60]) {
    const win = overlayWindows(fps, 0.4, 1.8, 0.5);
    for (const f of frames) expect(refFrameAt(timeAtRef(f, win, SEG), win, SEG)).toBeCloseTo(f, 6);
  }
});

it('T-TPL-C331-5 生熟交接各自保持朝向，实测弹跳和晚段漂移按鱼身独立配准', () => {
  expect(stateAt(30, 30)).toMatchObject({ x: 487.4, y: 266.5, angle: -3 });
  expect(stateAt(71.49, 71)).toMatchObject({ x: 476.3, y: 270.3, angle: -3.04 });
  expect(stateAt(71.51, 72)).toMatchObject({ x: 484.4, y: 265, angle: -3.02 });
  expect(stateAt(76, 76).angle).toBeCloseTo(-6.19, 6);
  expect(stateAt(80, 80).angle).toBeCloseTo(1.52, 6);
  expect(stateAt(180, 180).angle).toBeCloseTo(-.71, 6);
  const [upper, lower] = plumes(4);
  expect(particleAt(upper!, 90, 90).y).toBe(159);
  expect(particleAt(lower!, 128, 128).y).toBe(115);
  const tail = plumes(4).filter(t => t[8] === 'tail');
  expect(tail).toHaveLength(2);
  for (const t of tail) expect(particleAt(t, 230, 230).size).toBeGreaterThan(particleAt(t, 150, 150).size);
});
