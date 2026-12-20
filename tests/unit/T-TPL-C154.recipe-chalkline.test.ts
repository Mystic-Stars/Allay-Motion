import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { applyPreset, sanitizeParams, TemplateManifestSchema } from '../../packages/template-sdk/src/index';
import { formulaEvents, formulaScale, sheetSample } from '../../packages/templates/_lib/src/nine-grid';
import { chalkPosition, iconPose } from '../../packages/templates/recipe-chalkline/src/index';
import { chalkGridY, paperBand } from '../../packages/templates/recipe-chalkline/src/paper';

const manifest = TemplateManifestSchema.parse(JSON.parse(readFileSync(new URL('../../packages/templates/recipe-chalkline/manifest.json', import.meta.url), 'utf8')));
const defaults = sanitizeParams(manifest.params!, {});
const ids = Array.from({ length: 9 }, (_, i) => String(defaults[`cell${i + 1}`]));

it('T-TPL-C154-1 原片九格，五格预设只排五个序号，空格不占号', () => {
  const schedule = formulaEvents(ids, false, true);
  expect(schedule.slots.map((s) => s.start)).toEqual([42, 49, 56, 63, 70, 77, 84, 91, 98]);
  expect(formulaEvents(ids.slice(0, 5), false, true).slots.map((s) => s.digit)).toEqual([1, 2, 3, 4, 5]);
  const gaps = formulaEvents(['a', ' ', 'b'], false, true);
  expect(gaps.slots).toEqual([{ start: 42, digit: 1 }, { start: Infinity, digit: 0 }, { start: 49, digit: 2 }]);
});

it('T-TPL-C154-2 关闭编号不改变上料和成品帧', () => {
  for (const count of [1, 5, 8, 9]) {
    const numbered = formulaEvents(ids.slice(0, count), false, true);
    const plain = formulaEvents(ids.slice(0, count), false, false);
    expect(plain.slots).toEqual(numbered.slots.map(({ start }) => ({ start, digit: 0 })));
    expect(plain.reveal).toBe(109);
    expect(numbered.reveal).toBe(109);
  }
});

it('T-TPL-C154-4 快门不提前显示成品，灰底和工单分开运动', () => {
  expect(formulaScale(108.49, 108, 109, true)).toBe(0);
  expect(formulaScale(109, 109, 109, true)).toBeCloseTo(0.025);
  expect(formulaScale(110, 110, 109, true)).toBeCloseTo(0.21);
  const pose = (f: number) => ({ top: paperBand(f, f, 1, false).top, y: chalkGridY(f) });
  const p = pose(43);
  expect(p).toEqual({ top: 0, y: 14 });
  expect(pose(217)).toEqual({ top: 193, y: 206 });
  expect(pose(224).top).toBeGreaterThanOrEqual(360);
  expect(pose(43)).toEqual(p);
});

it('T-TPL-C154-5 灰底与工单的纵向拖影覆盖入退场，关闭模糊保持原时刻', () => {
  for (const [frame, bottom] of [[39, 322], [42, 304], [49, 287]] as const) {
    expect(Math.abs(180 + 96.75 * 3.31 / 3 + chalkGridY(frame) - bottom)).toBeLessThan(1);
    expect(sheetSample(frame, frame, true)).toBe(frame);
    expect(sheetSample(frame + .2, frame, false)).toBe(frame + .2);
  }
  const edge = (frame: number, sign: number) => paperBand(frame + sign * .21875, frame, 1, true).top;
  expect(edge(26, 1)).toBeLessThan(360);
  expect(edge(26, -1)).toBeGreaterThan(360);
  expect(Math.abs(edge(30, -1) - 194)).toBeLessThan(2);
  expect(Math.abs(edge(214, 1) - 32)).toBeLessThan(2);
});

it('T-TPL-C154-6 灰底标准快门内各段连续，中心和关闭模糊时不展宽', () => {
  for (const step of [.5, 1, 2]) for (const f of [28, 31, 214, 215, 216, 217, 218, 221]) {
    const bands = Array.from({ length: 8 }, (_, i) => paperBand(f + (i - 3.5) * step / 16, f, step, true));
    if (f < 43) bands.reverse();
    bands.forEach(({ top, bottom }, i) => {
      expect(bottom).toBeGreaterThanOrEqual(top);
      if (i) expect(top).toBeCloseTo(bands[i - 1]!.bottom, 10);
    });
    const still = paperBand(f, f, step, false);
    expect(still.top).toBe(still.bottom);
    expect(paperBand(f, f, step, true)).toEqual(still);
    expect(paperBand(f, f - .2, step, false)).toEqual(still);
  }
});

it('T-TPL-C154-7 按原片同一列五档亮度检查高速退场，倒放仍得到相同灰底', () => {
  const profile = (f: number) => {
    const bands = Array.from({ length: 8 }, (_, i) => paperBand(f + (i - 3.5) / 16, f, 1, true));
    const green = Array.from({ length: 360 }, (_, y) => 40 + 156 * bands.reduce((sum, { top, bottom }) => {
      const coverage = top === bottom ? Number(y + .5 >= top) : Math.max(0, Math.min(1, (y + .5 - top) / (bottom - top)));
      return sum + coverage / 8;
    }, 0));
    return [51, 80, 118, 160, 189].map(threshold => green.findIndex(g => g > threshold));
  };
  const samples = [[214, 4, 9, 16, 27, 35], [215, 40, 50, 63, 80, 93], [216, 99, 113, 131, 148, 161],
    [217, 167, 177, 193, 207, 217], [218, 222, 231, 242, 252, 260]] as const;
  for (const [f, ...edges] of samples) {
    profile(f).forEach((y, i) => expect(Math.abs(y - edges[i]!)).toBeLessThanOrEqual(3));
  }
  expect([...samples].reverse().map(([f]) => profile(f)).reverse()).toEqual(samples.map(([f]) => profile(f)));
});

it('T-TPL-C154-3 双语预设、动态模糊持久化和 237 帧时长', () => {
  expect(manifest.params!.filter((p) => p.controlsMotionBlur)).toMatchObject([{ key: 'motionBlur', default: true }]);
  for (const locale of ['zh-CN', 'en']) {
    const presets = manifest.presets!.map((p) => applyPreset(manifest.params!, p, { locale }));
    expect(presets).toMatchObject([{ filled: 9, showOrder: true }, { filled: 8, showOrder: false }, { filled: 5 }]);
    for (const p of presets) {
      const saved = { ...p, motionBlur: false };
      expect(sanitizeParams(manifest.params!, JSON.parse(JSON.stringify(saved)), { locale })).toEqual(saved);
    }
  }
  expect(Math.round((Number(defaults.inDuration) + Number(defaults.hold) + Number(defaults.outDuration)) * 60) + 1).toBe(237);
});

it('T-TPL-C154-9 对照横屏成品槽、钻石轮廓和替换物品朝向', () => {
  const p = chalkPosition(9, false);
  expect(320 + p.x * 3.31 / 3).toBeCloseTo(468.73, 1);
  expect(180 + p.y * 3.31 / 3).toBeCloseTo(189.05, 1);
  expect(iconPose('minecraft:diamond', false, true).size * 3.31 / 3 * .8).toBeCloseTo(37.5, 1);
  expect(iconPose('minecraft:crossbow', true, true).angle).toBe(62);
  expect(iconPose('minecraft:crossbow', true, false)).toEqual(iconPose('minecraft:apple', true, true));
  expect(chalkGridY(212.2)).toBe(0);
  expect(chalkGridY(218)).toBe(265);
});
