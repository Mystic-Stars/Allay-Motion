import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { applyPreset, sanitizeParams, TemplateManifestSchema } from '../../packages/template-sdk/src/index';
import { refFrameAt, timeAtRef } from '../../packages/templates/_lib/src/ref-track';
import { overlayWindows } from '../../packages/templates/_lib/src/timing';
import { backgroundZoom, composition, exhibitAt, INSERT, plateAt, rowAt, rowText, SEG, showReadings, titleAt, wipeAt } from '../../packages/templates/bench-test-report/src/layout';

const manifest = TemplateManifestSchema.parse(JSON.parse(readFileSync(new URL('../../packages/templates/bench-test-report/manifest.json', import.meta.url), 'utf8')));
const params = manifest.params!;

it('T-TPL-C210-1 测值为零时保留标签，自动、始终、隐藏分别生效', () => {
  for (const [value1, value2] of [[0, 60], [60, 0], [0, 0]] as const) {
    const p = sanitizeParams(params, { value1, value2 });
    const show = showReadings(String(p.readings), Number(p.value1), Number(p.value2));
    expect(show).toBe(true);
    expect(rowText('历时', value1, show)).toBe(`历时  ${value1}`);
    expect(rowText('耐久', value2, show)).toBe(`耐久  ${value2}`);
  }
  expect(rowText('Note', 0, showReadings('never', 0, 15))).toBe('Note');
  expect(rowText('', 60, showReadings('always', 60, 60))).toBe('60');
});

it('T-TPL-C210-2 九格依次出现，配料盘淡出后才能读数，交接快门不串帧', () => {
  expect(INSERT).toEqual([15, 20, 27, 33, 39, 45, 52, 58, 64]);
  INSERT.forEach((f, i) => {
    expect(plateAt(f - 0.51, f - 1).count).toBe(i);
    expect(plateAt(f - 0.49, f).count).toBe(i + 1);
  });
  expect(plateAt(60, 60)).toEqual({ x: 538, alpha: 1, count: 8 });
  expect(plateAt(114, 114).alpha).toBeGreaterThan(plateAt(120, 120).alpha);
  for (let f = 0; f < 122; f++) expect(rowAt(f + 0.49, f, 0).alpha).toBe(0);
  for (const d of [-0.49, 0, 0.49]) {
    expect(plateAt(122 + d, 122).alpha).toBe(0);
    expect(rowAt(122 + d, 122, 0).alpha).toBeGreaterThan(0);
    expect(rowAt(183 + d, 183, 1).alpha).toBe(0);
    expect(rowAt(184 + d, 184, 1).alpha).toBeGreaterThan(0);
  }
});

it('T-TPL-C210-3 两预设只差 20 和 85 两个值，标准演示按原片显示纯说明', () => {
  for (const locale of ['zh-CN', 'en']) {
    const [a, b] = manifest.presets!.map((p) => applyPreset(params, p, { locale }));
    expect(a).toMatchObject({ value1: 60, value2: 60, motionBlur: true });
    expect(b).toEqual({ ...a, value1: 20, value2: 85 });
    for (const p of [a!, b!]) {
      const show = showReadings(String(p.readings), Number(p.value1), Number(p.value2));
      for (const i of [1, 2]) {
        const label = `${locale === 'en' ? 'Description' : '说明'} ${i}`;
        expect(rowText(String(p[`label${i}`]), Number(p[`value${i}`]), show)).toBe(p === a ? label : `${label}  ${i === 1 ? 20 : 85}`);
      }
      expect(sanitizeParams(params, { ...p, motionBlur: false }, { locale })).toEqual({ ...p, motionBlur: false });
    }
  }
});

it('T-TPL-C210-6 背景持续推近，林间开口和远灯沿画心两侧向外移动', () => {
  // 原片 960×540，取开口左上和灯罩顶边中点。阈值边缘会受压缩与树叶影响。
  for (const [frame, left, top, lampX, lampY] of [[60, 385, 71, 670, 305], [200, 378, 60, 683, 308], [400, 369, 42, 702, 312]] as const) {
    const zoom = backgroundZoom(frame);
    expect(Math.abs(480 - 102 * zoom - left)).toBeLessThan(2);
    expect(Math.abs(270 - 210 * zoom - top)).toBeLessThan(3);
    expect(Math.abs(480 + 203 * zoom - lampX)).toBeLessThan(2);
    expect(Math.abs(270 + 38 * zoom - lampY)).toBeLessThan(2);
  }
  for (let f = 1; f < 420; f++) expect(backgroundZoom(f)).toBeGreaterThan(backgroundZoom(f - 1));
});

it('T-TPL-C210-5 方屏和竖屏的展品、投影、类别条和配料盘从上到下互不遮挡', () => {
  for (const [width, height] of [[1080, 1080], [1080, 1920]] as const) {
    const { fit, uiY, itemY, shadowY } = composition(width, height);
    expect(shadowY - 18).toBeGreaterThan(uiY - 104);
    expect((504 - uiY) * fit).toBeLessThan(height / 2);
    for (let f = 0; f <= 419; f++) {
      const center = itemY - exhibitAt(f).y;
      expect(center - 171).toBeGreaterThan(shadowY);
      expect((center + 171) * fit).toBeLessThan(height / 2);
    }
  }
});

it('T-TPL-C210-4 420 帧包含时长终点，弧边、文字、盘和展品乱序回取一致', () => {
  const p = sanitizeParams(params, {});
  const win = overlayWindows(60, Number(p.inDuration), Number(p.hold), Number(p.outDuration));
  expect(Math.round(win.duration * 60) + 1).toBe(420);
  const events = [1, ...INSERT, 110, 121, 122, 184, 397, 418].flatMap((f) => [f - 1, f, f + 1]);
  const sample = (f: number) => [wipeAt(f), titleAt(f), exhibitAt(f), plateAt(f, f), rowAt(f, f, 0), rowAt(f, f, 1)];
  const first = events.map(sample);
  expect([...events].reverse().map(sample).reverse()).toEqual(first);
  expect(wipeAt(3)).toEqual({ middle: 188, bend: 116, direction: 1 });
  expect(wipeAt(417)).toEqual({ middle: 512, bend: 68, direction: -1 });
  expect(titleAt(40)).toEqual({ x: 476, alpha: 1 });
  for (const f of events) expect(refFrameAt(f / 60, win, SEG)).toBeCloseTo(f, 6);
  for (const fps of [24, 30, 60]) {
    const w = overlayWindows(fps, 0.48, 2.5, 0.7);
    for (const f of events) expect(refFrameAt(timeAtRef(f, w, SEG), w, SEG)).toBeCloseTo(f, 6);
  }
});

it('T-TPL-C210-7 弧边通过第 6 帧实测中线，两行说明使用各自的首帧亮度和到达时刻', () => {
  expect(wipeAt(6)).toEqual({ middle: 442, bend: 60, direction: 1 });
  expect(wipeAt(398)).toEqual({ middle: -26, bend: 32, direction: -1 });
  expect(plateAt(16, 16).alpha).toBeCloseTo((2 / 9) ** 2.55, 9);
  expect(plateAt(114, 114).alpha).toBeCloseTo(0.655 ** 2.55, 9);
  expect(plateAt(121, 121).alpha).toBe(0);
  for (const [frame, line, alpha] of [[122, 0, 0.037], [124, 0, 0.362], [126, 0, 1],
    [184, 1, 0.362], [185, 1, 0.694], [186, 1, 1]] as const) {
    expect(rowAt(frame, frame, line).alpha).toBeCloseTo(alpha, 9);
  }
});

it('T-TPL-C210-8 弓弦角度与悬浮同步，地面投影在两轮中回到同一高度', () => {
  expect(sanitizeParams(params, {}).polishedBow).toBe(true);
  expect(sanitizeParams(params, { polishedBow: false }).polishedBow).toBe(false);
  expect(exhibitAt(8).x).toBe(186);
  for (const f of [50, 250]) {
    expect(exhibitAt(f).tilt).toBeCloseTo(45.95, 8);
    expect(exhibitAt(f).shadowLift).toBeCloseTo(4, 8);
    expect(exhibitAt(f + 100).tilt).toBeCloseTo(44.05, 8);
    expect(exhibitAt(f + 100).shadowLift).toBeCloseTo(23, 8);
  }
});
