// C139 铁砧落印 allay.builtin.anvil-stamp 的验收测试（docs/templates/anvil-stamp.md）。
// 画面本身由 test:engine 的 T-TPL-3、4、5 检查；这里测按参考片 56 量的事件帧、两组预设和纯函数性质。
// 任务卡写的“锤印压进物品、压印深度”参考片里没有：参考片是铁砧界面，两件原料合成、按下按钮时名字栏写上新名字。
// 按计划以参考片为准，四条验收按参考片里的事件改写（见文档第 3 节）。
import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { applyPreset, sanitizeParams, TemplateManifestSchema } from '../../packages/template-sdk/src/index';
import { frameCount } from '../../packages/engine/src/frames';
import { refFrameAt, timeAtRef } from '../../packages/templates/_lib/src/ref-track';
import { overlayWindows } from '../../packages/templates/_lib/src/timing';
import { backdropOffsetAt, CUES, INPUT_START, popAt, pressAt, resultAt, SEG, slotCenter, STAMP, travelFrame, uiOffsetAt } from '../../packages/templates/anvil-stamp/src/layout';

const manifest = TemplateManifestSchema.parse(JSON.parse(readFileSync(new URL('../../packages/templates/anvil-stamp/manifest.json', import.meta.url), 'utf8')));

it('T-TPL-C139-1 新名字和成品只在按下按钮之后出现；按下之前两件原料都已落定', () => {
  for (const s of INPUT_START) expect(popAt(STAMP - 1, STAMP - 1, s)).toBe(1);
  expect(resultAt(STAMP - 1, STAMP - 1)).toBe(0);
  expect(resultAt(STAMP, STAMP)).toBeGreaterThan(0.9);
  expect(resultAt(129, 129)).toBe(1);
  // 按钮在成品出现那一刻缩到最小
  expect(pressAt(STAMP)).toBeLessThan(pressAt(STAMP - 3));
  expect(pressAt(STAMP)).toBeLessThan(pressAt(STAMP + 3));
  expect(pressAt(127)).toBe(1);
  expect(CUES.stamp).toBe(STAMP);
});

it('T-TPL-C139-2 原料先后弹进前两格，过冲后回原大；格子从左到右', () => {
  expect(INPUT_START[1]!).toBeGreaterThan(INPUT_START[0]! + 16);
  expect(popAt(INPUT_START[0]! - 1, INPUT_START[0]! - 1, INPUT_START[0]!)).toBe(0);
  expect(popAt(INPUT_START[0]! + 7, INPUT_START[0]! + 7, INPUT_START[0]!)).toBeGreaterThan(1);
  expect(popAt(INPUT_START[0]! + 16, INPUT_START[0]! + 16, INPUT_START[0]!)).toBe(1);
  expect(slotCenter(0).x).toBeLessThan(slotCenter(1).x);
  expect(slotCenter(1).x).toBeLessThan(slotCenter(2).x);
});

it('T-TPL-C139-3 两组预设：标准演示和命名牌改名，第二组实际换了原料、成品和名字；默认 241 帧', () => {
  for (const locale of ['zh-CN', 'en']) {
    const [standard, rename] = manifest.presets!.map((p) => applyPreset(manifest.params!, p, { locale }));
    expect(standard!.input1).toBe('minecraft:totem_of_undying');
    expect(rename!.input1).toBe('minecraft:name_tag');
    expect(rename!.result).toBe('minecraft:iron_sword');
    expect(rename!.name).toBe(locale === 'en' ? 'Bridge stamp' : '桥头印');
    expect(rename!.action).toBe(standard!.action);
    for (const p of [standard!, rename!]) {
      const saved = { ...p, motionBlur: false };
      expect(sanitizeParams(manifest.params!, JSON.parse(JSON.stringify(saved)), { locale })).toEqual(saved);
    }
  }
  const d = Object.fromEntries(manifest.params!.map((p) => [p.key, p.default]));
  const win = overlayWindows(60, Number(d.inDuration), Number(d.hold), Number(d.outDuration));
  expect(Math.round(win.duration * 60)).toBe(SEG.outEnd + 1);
});

it('T-TPL-C139-4 事件前、当、后一帧可复现，乱序回取结果一样；背景和界面首末都在画外', () => {
  const events = [4, 8, 20, ...INPUT_START, 107, STAMP, 122, 210, 217, 226];
  const snap = (f: number) => JSON.stringify([backdropOffsetAt(f), uiOffsetAt(f), INPUT_START.map((s) => popAt(f, f, s)), pressAt(f), resultAt(f, f)]);
  const frames = events.flatMap((e) => [e - 1, e, e + 1]);
  const forward = frames.map(snap);
  expect([...frames].reverse().map(snap).reverse()).toEqual(forward);
  expect(backdropOffsetAt(SEG.inStart)).toBe(1080);
  expect(backdropOffsetAt(SEG.outEnd)).toBe(1080);
  expect(backdropOffsetAt(8)).toBe(0);
  expect(uiOffsetAt(20)).toBe(0);
  expect(uiOffsetAt(SEG.outEnd)).toBeGreaterThan(1000);
});

it('T-TPL-C139-5 含透明首末为 241 帧，背景和界面分开曝光，动作与提示音同帧', () => {
  const d = Object.fromEntries(manifest.params!.map(p => [p.key, p.default]));
  const win = overlayWindows(60, Number(d.inDuration), Number(d.hold), Number(d.outDuration));
  expect(frameCount(win.duration, 60)).toBe(241);
  expect(Object.values(CUES).map(f => Math.round(timeAtRef(f, win, SEG) * 60))).toEqual([55, 81, 115]);
  for (let f = 0; f <= 240; f++) expect(refFrameAt(f / 60, win, SEG)).toBeCloseTo(f, 8);
  for (const [f, y] of [[4, 296], [5, 181], [6, 94], [7, 34], [217, 20], [219, 122], [225, 338.5]] as const) {
    expect(backdropOffsetAt(f) / 3).toBeCloseTo(y);
  }
  expect(uiOffsetAt(travelFrame(5 + 7 / 32, 5)) / 3 + 74).toBeGreaterThan(360);
  expect(travelFrame(6.49, 6)).toBe(travelFrame(6.51, 7));
  expect(uiOffsetAt(6) / 3).toBe(250);
  expect(uiOffsetAt(219) / 3).toBe(281);
  expect((uiOffsetAt(travelFrame(215.25, 215)) - uiOffsetAt(travelFrame(214.75, 215))) / 3).toBeCloseTo(37.25);
  expect(slotCenter(1).x / 3 + 320).toBeCloseTo(298.5);
});
