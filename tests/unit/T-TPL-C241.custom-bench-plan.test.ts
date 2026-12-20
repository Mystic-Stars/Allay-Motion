// C241 自定义工作台工单 allay.builtin.custom-bench-plan 的验收测试（docs/templates/custom-bench-plan.md）。
// 画面本身由 test:engine 的 T-TPL-3、4、5 检查；这里测图样解析、两组预设和按参考片 670 量的事件帧。
import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { applyPreset, sanitizeParams, TemplateManifestSchema } from '../../packages/template-sdk/src/index';
import { ARROW_RECTS, pieceFit, benchAt, benchPlan, benchSample, buttonColor, COLUMN, ingredientTrack, insertAt, letterAt, patternOf, resultLight } from '../../packages/templates/custom-bench-plan/src/layout';

const manifest = TemplateManifestSchema.parse(JSON.parse(readFileSync(new URL('../../packages/templates/custom-bench-plan/manifest.json', import.meta.url), 'utf8')));
const defaults = sanitizeParams(manifest.params!, {});
const at = (f: number) => benchAt(f, f);

it('T-TPL-C241-1 图样按行最多接收九个 0/1，不足补 0，空格原位保留', () => {
  expect(patternOf('1')).toBe('100000000');
  expect(patternOf('101')).toBe('101000000');
  expect(patternOf('111111111')).toBe('111111111');
  // 原位留空：不把非空格往前紧缩
  expect(benchPlan('000000001').map((p) => p.slot)).toEqual([8]);
  expect(benchPlan('100000000').map((p) => p.slot)).toEqual([0]);
  // 放料顺序：自下而上、每行从左到右
  expect(benchPlan('111111111').map((p) => p.slot)).toEqual([6, 7, 8, 3, 4, 5, 0, 1, 2]);
});

it('T-TPL-C241-2 坏字符、超长或空串回退到 2×2 的 110110000，不抛错', () => {
  for (const bad of ['', '012', 'abc', '1101100001', ' 110', '1,1']) expect(patternOf(bad)).toBe('110110000');
  expect(benchPlan('x').map((p) => p.slot)).toEqual([3, 4, 0, 1]);
});

it('T-TPL-C241-3 两组预设：标准演示是中间一列，对角工单实际传入 100010001', () => {
  for (const locale of ['zh-CN', 'en']) {
    const [standard, diagonal] = manifest.presets!.map((p) => applyPreset(manifest.params!, p, { locale }));
    expect(standard!.pattern).toBe(COLUMN);
    expect(diagonal!.pattern).toBe('100010001');
    for (const p of [standard!, diagonal!]) {
      const saved = { ...p, motionBlur: false };
      expect(sanitizeParams(manifest.params!, JSON.parse(JSON.stringify(saved)), { locale })).toEqual(saved);
    }
  }
  // 标准演示：顶格用料、正中芯料、底格 16 根柄料，依参考片第 70、81、88 帧放入
  // 放料声按参考片音轨的峰（第 72、84、94 帧）
  expect(benchPlan(COLUMN)).toEqual([
    { slot: 7, key: 'handle', start: 70, cue: 72, count: 16 },
    { slot: 4, key: 'core', start: 81, cue: 84, count: 1 },
    { slot: 1, key: 'part', start: 88, cue: 94, count: 1 },
  ]);
  // 对角：三格都用“用料”，每 8 帧一格，声音晚 2 帧
  expect(benchPlan('100010001')).toEqual([
    { slot: 8, key: 'part', start: 70, cue: 72, count: 1 },
    { slot: 4, key: 'part', start: 78, cue: 80, count: 1 },
    { slot: 0, key: 'part', start: 86, cue: 88, count: 1 },
  ]);
  expect(Math.round((Number(defaults.inDuration) + Number(defaults.hold) + Number(defaults.outDuration)) * 60) + 1).toBe(360);
});

it('T-TPL-C241-4 事件前一帧、事件帧、后一帧可复现：放料、按钮转绿和回灰、成品弹出、显隐', () => {
  for (const { start } of benchPlan(COLUMN)) {
    expect(insertAt(start - 1, start - 1, start).scale).toBe(0);
    expect(insertAt(start, start, start).scale).toBeGreaterThan(0);
    expect(insertAt(start + 1, start + 1, start).scale).toBeGreaterThan(insertAt(start, start, start).scale);
  }
  expect([at(77).green, at(78).green, at(79).green]).toEqual([false, true, true]);
  expect([at(156).green, at(157).green, at(158).green]).toEqual([true, false, false]);
  expect(at(157).result).toBe(0);
  expect(at(158).result).toBeGreaterThan(0);
  expect(at(159).result).toBeGreaterThan(at(158).result);
  expect([at(26).visible, at(27).visible, at(329).visible, at(330).visible]).toEqual([false, true, true, false]);
  // 标题逐字从左到右放大（参考片第 36–43 帧）：第 37 帧 CUS 长全、O 还在长；第 39 帧 CUSTOM 基本长全；第 43 帧最后一个 T 仍略小，第 44 帧十个字（空格不算）全部长好
  expect(letterAt(32.6, 0)).toBe(0);
  expect(letterAt(37, 2)).toBe(1);
  expect(letterAt(37, 3)).toBeLessThan(1);
  expect(letterAt(37, 3)).toBeGreaterThan(letterAt(37, 4));
  expect(letterAt(39, 5)).toBeGreaterThan(0.95);
  expect(letterAt(39, 6)).toBeLessThan(1);
  expect(letterAt(43, 9)).toBeLessThan(1);
  expect(letterAt(44, 9)).toBe(1);
  // 切到别的时刻再回来，状态一样
  const hold = at(200);
  at(90);
  at(320);
  expect(at(200)).toEqual(hold);
});

it('T-TPL-C241-5 格盘独立推近，按钮渐变，成品出现前先亮起背光', () => {
  for (const [f, left, output] of [[45, 160, 386], [60, 151, 390], [80, 174, 379], [200, 182, 374]] as const) {
    const p = at(f);
    const zoom = p.scale * p.controls;
    expect(Math.abs(320 + p.x - 137.75 * zoom - left)).toBeLessThan(2);
    expect(Math.abs(320 + p.x + 55.5 * zoom - output)).toBeLessThan(2);
  }
  for (const [f, edge] of [[300, 142], [310, 182], [315, 218], [319, 264]] as const) {
    const p = at(f);
    const firstRow = p.top + (111 - 55.75 * p.controls - p.rise) * p.scale;
    expect(Math.abs(firstRow - edge)).toBeLessThan(2);
  }
  const frames = [74, 80, 115, 152, 155, 157, 200];
  const colors = ['#353535', '#2b5135', '#00dd3b', '#00dd3b', '#429a5a', '#6e6e6e', '#6e6e6e'];
  expect(frames.map(buttonColor)).toEqual(colors);
  expect([...frames].reverse().map(buttonColor).reverse()).toEqual(colors);
  expect(resultLight(149).alpha).toBe(0);
  expect(resultLight(157).radius).toBeCloseTo(6.8);
  expect(at(157).result).toBe(0);
  expect(resultLight(163).radius).toBe(20);
  expect(resultLight(170).alpha).toBe(0);
});

it('T-TPL-C241-7 原料背光先扩张再淡出，物品仍在放料帧出现', () => {
  for (const { start, slot } of benchPlan(COLUMN)) {
    const at = (f: number) => insertAt(f, f, start, ingredientTrack(COLUMN, slot));
    expect(at(start - 10).radius).toBe(0);
    const before = at(start - 1);
    expect(before.scale).toBe(0);
    expect(before.radius).toBeCloseTo(slot === 1 ? 3.6 : 8.9);
    const gray = (alpha: number) => {
      const base = ((139 / 255 + .055) / 1.055) ** 2.4;
      return Math.round(255 * (1.055 * (base + alpha * (1 - base)) ** (1 / 2.4) - .055));
    };
    expect(gray(before.flash)).toBe(slot === 1 ? 192 : 180);
    expect(gray(at(start).flash)).toBe(slot === 1 ? 190 : 178);
    expect(at(start).scale).toBeGreaterThan(0);
    expect(at(start + 5).radius).toBeGreaterThan(before.radius);
    expect(at(start + 5).flash).toBeLessThan(before.flash);
    const end = start + (slot === 1 ? 19 : 15);
    expect(at(end - .03125).flash).toBeGreaterThan(0);
    expect(at(end).flash).toBe(0);
    expect(at(end + .03125).flash).toBe(0);
    expect(at(start + 19).flash).toBe(0);
    expect(at(start - 1)).toEqual(before);
  }
  expect(insertAt(80.2, 80, 81).scale).toBe(0);
});

it('T-TPL-C241-8 进场拖影不移动中心帧，关闭模糊后不扩展采样', () => {
  for (const f of [36, 37, 40, 44]) {
    const edge = (sign: number) => benchSample(f + sign * .21875, f, true);
    expect(benchSample(f, f, true)).toBe(f);
    expect(benchSample(f + .21875, f, false)).toBe(f + .21875);
    expect(edge(1) - edge(-1)).toBeGreaterThan(.4375);
    expect((edge(1) + edge(-1)) / 2).toBeCloseTo(f);
  }
  for (const f of [60, 80, 158, 319]) expect(benchSample(f + .2, f, true)).toBe(f + .2);
});

it('T-TPL-C241-9 顶格缓起，f108 达峰后回落，连续快门不提前放料', () => {
  const track = ingredientTrack(COLUMN, 1);
  const scale = (f: number, center = Math.round(f)) => insertAt(f, center, 88, track).scale;
  expect(scale(87.21875)).toBe(0);
  expect(scale(87.78125)).toBeGreaterThan(0);
  expect(scale(88)).toBeLessThan(scale(89));
  // 参考片 640×360，顶格有色像素面积约为稳定面积乘以边长比例的平方。
  const samples = [[88, 2], [89, 4], [92, 44], [94, 128], [100, 616], [108, 785], [115, 714], [120, 634], [130, 609]] as const;
  for (const [f, area] of samples) {
    expect(Math.abs(scale(f) - Math.sqrt(area / 610))).toBeLessThan(.03);
    expect(scale(benchSample(f, f, false))).toBe(scale(f));
  }
  expect(scale(94.21875)).toBeGreaterThan(scale(94));
  expect(scale(107)).toBeLessThan(scale(108));
  expect(scale(109)).toBeLessThan(scale(108));
  expect(scale(280)).toBe(1);
  const original = samples.map(([f]) => scale(f));
  expect([...samples].reverse().map(([f]) => scale(f)).reverse()).toEqual(original);
});

it('T-TPL-C241-10 底格与中格先后回弹，非标准图样沿用八帧间隔的放料曲线', () => {
  const bottom = (f: number) => insertAt(f, f, 70, ingredientTrack(COLUMN, 7)).scale;
  const middle = (f: number) => insertAt(f, f, 81, ingredientTrack(COLUMN, 4)).scale;
  expect(bottom(87)).toBeGreaterThan(bottom(94));
  expect(middle(87)).toBeLessThan(middle(94));
  expect(middle(99)).toBeGreaterThan(middle(108));
  expect([bottom(115), middle(115)]).toEqual([1, 1]);
  for (const pattern of ['100010001', '111111111', '010']) {
    for (const { slot, start } of benchPlan(pattern)) {
      const track = ingredientTrack(pattern, slot);
      expect(insertAt(start + 2, start + 2, start, track).scale).toBeCloseTo(.45);
      expect(insertAt(start + 24, start + 24, start, track).scale).toBe(1);
    }
  }
});

it('T-TPL-C241-11 推近时格盘对准原片三行格心，箭头保留四级台阶', () => {
  for (const [frame, rows] of [[60, [148, 203, 258]], [68, [139, 194, 249]]] as const) {
    const p = at(frame);
    rows.forEach((expected, i) => {
      const y = p.top + (111 + (11 + (i - 1) * 44.5) * p.controls - p.rise) * p.scale;
      expect(Math.abs(y - expected)).toBeLessThan(1);
    });
  }
  const p = at(200);
  expect(ARROW_RECTS.map(([x]) => Math.round(320 + p.x + (23 + x) * p.scale))).toEqual([326, 342, 346, 350, 354]);
  expect(ARROW_RECTS.map(rect => rect[3])).toEqual([12, 28, 20, 12, 4]);
});

it('T-TPL-C241-12 仅标准原料启用附魔和留边补偿，用户选图与通用图样保持原尺寸', () => {
  expect(pieceFit('top', 'minecraft:diamond')).toMatchObject({ size: 38, y: -1.25, glint: false });
  expect(pieceFit('middle', 'minecraft:nether_star')).toMatchObject({ x: 2, glint: true });
  expect(pieceFit('bottom', 'minecraft:stick').glint).toBe(true);
  expect(pieceFit('result', 'minecraft:packed_ice')).toMatchObject({ size: 35, y: -1.5 });
  expect(pieceFit('result', 'minecraft:chest').size).toBe(38);
  expect(pieceFit('other', 'minecraft:stick')).toEqual({ size: 35, x: 0, y: 0, glint: false });
});
