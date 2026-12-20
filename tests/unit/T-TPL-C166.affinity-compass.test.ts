import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { applyPreset, sanitizeParams, TemplateManifestSchema } from '../../packages/template-sdk/src/index';
import { refFrameAt, timeAtRef } from '../../packages/templates/_lib/src/ref-track';
import { overlayWindows } from '../../packages/templates/_lib/src/timing';
import { captionAt, dialAt, HUB, jewelAt, revealAt, LOCK, meterMode, NEEDLE, openingAt, SEG, slideAt, slotAt, sweepAt, wheelAt } from '../../packages/templates/affinity-compass/src/layout';

const manifest = TemplateManifestSchema.parse(JSON.parse(readFileSync(new URL('../../packages/templates/affinity-compass/manifest.json', import.meta.url), 'utf8')));
const params = manifest.params!;
const defaults = sanitizeParams(params, {});
const win = overlayWindows(60, Number(defaults.inDuration), Number(defaults.hold), Number(defaults.outDuration));
const values = [0, 55, 100, 60, 25, 70];

it('T-TPL-C166-1 三扇区选第六钳到第三，零值保留指针和针轴', () => {
  const s = dialAt(NEEDLE, 3, 6, values);
  expect(s.index).toBe(2);
  expect(s.rows.map(r => r.chosen)).toEqual([false, false, true]);
  expect(s.pointer).toBeCloseTo(5 * Math.PI / 6, 9);
  const zero = dialAt(NEEDLE, 3, 1, values);
  expect(zero.rows[0]!.radius).toBe(.12);
  expect(zero.pointer).toBe(-Math.PI / 2);
  expect(zero.rows[2]!.radius).toBe(1);
});

it('T-TPL-C166-2 六项共用一把径向量尺，改变数值不改变角宽、他项或外签坐标', () => {
  for (const n of [3, 4, 5, 6]) {
    const a = dialAt(200, n, 2, values), b = dialAt(200, n, 2, [50, ...values.slice(1)]);
    expect(b.step * n).toBeCloseTo(2 * Math.PI);
    expect(a.rows.slice(1)).toEqual(b.rows.slice(1));
    expect(b.rows[0]).toEqual({ ...a.rows[0], value: 50, radius: .56 });
    expect(b.rows[1]!.radius).toBeCloseTo(.12 + .88 * .55);
    for (const [i, row] of a.rows.entries()) {
      expect(Math.hypot(row.x, row.y)).toBeGreaterThan(195);
      for (const other of a.rows.slice(i + 1)) {
        expect(Math.abs(row.x - other.x) >= 90 || Math.abs(row.y - other.y) >= 30).toBe(true);
      }
    }
  }
  expect(dialAt(34, 6, 1, values).rows.every(r => r.radius === HUB)).toBe(true);
});

it('T-TPL-C166-3 双语标准演示为八框，三向轮只覆盖扇区数和选择', () => {
  for (const locale of ['en', 'zh-CN']) {
    const [standard, three] = manifest.presets!.map(p => applyPreset(params, p, { locale }));
    expect(standard).toMatchObject({ sectors: 4, selected: 2, motionBlur: true, display: 'auto' });
    expect(three).toEqual({ ...standard, sectors: 3, selected: 3 });
    const all = Array.from({ length: 6 }, (_, i) => Number(standard![`value${i + 1}`]));
    expect(all).toEqual([55, 55, 55, 55, 55, 55]);
    expect(meterMode('auto', 4, 2, all)).toBe(false);
    expect(meterMode('auto', 3, 3, all)).toBe(true);
    expect(meterMode('auto', 4, 2, values)).toBe(true);
    expect(meterMode('meter', 4, 2, all)).toBe(true);
    expect(meterMode('wheel', 3, 3, all)).toBe(false);
  }
  expect(sanitizeParams(params, { motionBlur: false, sound: null })).toMatchObject({ motionBlur: false, sound: null });
});

it('T-TPL-C166-4 事件前后可倒序复现，改时长后仍落在同一事件', () => {
  expect(win.duration * 60).toBeCloseTo(286);
  const frames = [7, 34, 76, 104, NEEDLE, 140, 146, LOCK, 166, 263, 276].flatMap(f => [f - 1, f, f + 1]);
  const sample = (f: number) => [wheelAt(f), openingAt(f), slideAt(f), dialAt(f, 6, 2, values),
    ...Array.from({ length: 8 }, (_, i) => slotAt(f, i)), captionAt(f, 8, 9, false), captionAt(f, 10, 11, true)];
  expect(frames.map(sample)).toEqual([...frames].reverse().map(sample).reverse());
  const custom = overlayWindows(30, .56, 3, .42);
  for (const f of frames) {
    expect(refFrameAt(f / 60, win, SEG)).toBeCloseTo(f, 8);
    expect(refFrameAt(timeAtRef(f, custom, SEG), custom, SEG)).toBeCloseTo(f, 8);
  }
  expect(slideAt(274)).toBe(590);
  expect(slideAt(277)).toBeGreaterThan(960);
});

it('T-TPL-C166-5 选中框从左下转到右上并回稳，名称和说明错开升入', () => {
  for (const [f, x, y] of [[80, 366, 382], [135, 445, 157], [144, 442, 243], [226, 396, 281]] as const) {
    const p = wheelAt(f), s = slotAt(f, 0);
    expect(Math.abs(p.x + s.x * p.radius / 72 - x)).toBeLessThan(6);
    expect(Math.abs(p.y + s.y * p.radius / 72 - y)).toBeLessThan(6);
  }
  expect(wheelAt(76).angle).toBeGreaterThan(wheelAt(104).angle);
  expect(captionAt(144, 0, 9, false).alpha).toBe(1);
  expect(captionAt(144, 0, 11, true).alpha).toBe(0);
  expect(captionAt(164, 10, 11, true).drop).toBeGreaterThan(0);
  expect(captionAt(226, 10, 11, true)).toMatchObject({ x: 517, drop: 0, alpha: 1 });
});

it('T-TPL-C166-6 拖影跟随每帧位移，关闭或停稳时没有拖尾', () => {
  expect(sweepAt(226, 1, true)).toBe(0);
  expect(sweepAt(264, 1, true)).toBe(0);
  expect(sweepAt(274, 1, true)).toBeCloseTo((841 - 387) * .09);
  expect(sweepAt(274, .5, true)).toBeCloseTo(sweepAt(274, 1, true) / 2);
  expect(sweepAt(274, 1, false)).toBe(0);
  expect(sweepAt(274, 8, true)).toBe(96);
  expect(sweepAt(279, 1, true)).toBe(0);
});

it('T-TPL-C166-7 八框保留各自的倾角，锁定后倒放不跳转', () => {
  const angles = (f: number) => Array.from({ length: 8 }, (_, i) => slotAt(f, i).tilt * 180 / Math.PI);
  const final = [49, 55, 45, 7, 45, 44, 52, 39];
  const locked = angles(164);
  locked.forEach((a, i) => expect(a - 180).toBeCloseTo(final[i]!, 6));
  for (let f = 164; f > 115; f--) {
    const previous = angles(f - 1);
    angles(f).forEach((a, i) => expect(Math.abs(a - previous[i]!)).toBeLessThan(14));
  }
  expect(angles(226)).toEqual(locked);
  expect(angles(164)).toEqual(locked);
});

it('T-TPL-C166-8 首个独立格从 f6 出现，f276 保留拖尾，f277 后清空', () => {
  expect(revealAt(5.49).visible).toBe(false);
  expect(revealAt(6).visible).toBe(true);
  expect(revealAt(6).leading).toBeGreaterThan(.05);
  expect(revealAt(7).leading).toBe(1);
  for (let f = 7; f <= 43; f++) expect(openingAt(f)).toBeGreaterThan(openingAt(f - 1));
  expect(openingAt(30)).toBeCloseTo(.97);
  expect(revealAt(276).visible).toBe(true);
  for (let f = 277; f <= 286; f++) expect(revealAt(f).visible).toBe(false);
});

it('T-TPL-C166-9 钻石沿屏幕竖轴伸展，分离外框旋转与物品投影', () => {
  expect(jewelAt(80)).toEqual({ width: 1, height: 1, x: -0, y: -0 });
  const pose = jewelAt(226);
  expect(Math.abs(43 * pose.width - 30)).toBeLessThanOrEqual(1);
  expect(Math.abs(40 * pose.height - 65)).toBeLessThanOrEqual(1);
  expect(jewelAt(LOCK)).toEqual(pose);
  expect(jewelAt(135).height).toBeGreaterThan(1);
  expect(jewelAt(226)).toEqual(pose);
});
