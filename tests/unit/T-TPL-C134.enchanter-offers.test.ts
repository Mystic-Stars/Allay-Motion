// C134 书台三选 allay.builtin.enchanter-offers 的验收测试（docs/templates/enchanter-offers.md）。
// 画面本身由 test:engine 的 T-TPL-3、4、5 检查；这里测按参考片 101 量的事件帧、两组预设和纯函数性质。
// 任务卡写的“翻开的书在左、右侧三条报价”参考片里没有：参考片是铁砧式的三格面板，附魔书和物品合成附魔后的物品。
// 按计划以参考片为准，四条验收按参考片里的事件改写（见文档第 3 节）。
import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { applyPreset, sanitizeParams, TemplateManifestSchema } from '../../packages/template-sdk/src/index';
import { frameCount } from '../../packages/engine/src/frames';
import { overlayWindows } from '../../packages/templates/_lib/src/timing';
import {
  arrowBlue, arrowDrainAt, arrowFillAt, CLICK, CUES, CURSOR_SHOW, cursorAlphaAt, cursorAt, cursorTiltAt, iconPose, ITEM, itemRiseAt, itemSlideAt, panelOffsetAt, pressAt, RESULT_FROM, resultRiseAt,
  SEG, SLOT, SLOTS, STATION,
} from '../../packages/templates/enchanter-offers/src/layout';

const manifest = TemplateManifestSchema.parse(JSON.parse(readFileSync(new URL('../../packages/templates/enchanter-offers/manifest.json', import.meta.url), 'utf8')));

it('T-TPL-C134-1 两件原料升进来之后箭头才变蓝；箭头满了以后光标才进来点铁砧', () => {
  expect(itemRiseAt(77)).toBe(ITEM);
  expect(itemRiseAt(112)).toBe(0);
  expect(arrowFillAt(81)).toBe(0);
  expect(arrowFillAt(82)).toBe(2 / 88);
  expect(arrowFillAt(82, true)).toBe(6 / 88);
  expect(arrowFillAt(110)).toBe(1);
  expect(CURSOR_SHOW.from).toBeGreaterThan(110);
  // 光标最后停在上面的小格里
  const c = cursorAt(CLICK);
  expect(Math.abs(c.x - STATION.x)).toBeLessThan(STATION.size / 2);
  expect(Math.abs(c.y - STATION.y)).toBeLessThan(STATION.size / 2);
  expect(pressAt(CLICK + 2)).toBeLessThan(1);
  expect(pressAt(CLICK + 9)).toBe(1);
  // 箭头尾浅、尖深
  expect(arrowBlue(0)[1]).toBeGreaterThan(arrowBlue(14)[1]);
});

it('T-TPL-C134-2 点下去之前没有成品；原料滑出后成品才升上来；成品出现时一声', () => {
  expect(CLICK).toBeLessThan(RESULT_FROM);
  expect(itemSlideAt(CLICK)).toBe(0);
  expect(arrowDrainAt(CLICK)).toBe(0);
  expect(resultRiseAt(RESULT_FROM)).toBe(ITEM);
  expect(resultRiseAt(232)).toBe(24);
  expect(resultRiseAt(242)).toBe(0);
  // 成品升到一半时两件原料已经大半滑出格子
  expect(itemSlideAt(224)).toBeGreaterThanOrEqual(ITEM);
  expect(arrowDrainAt(234)).toBe(1);
  expect(CUES.result).toBe(RESULT_FROM);
  // 三个大格等大、左右对称
  expect(SLOTS[0]!.x).toBe(-SLOTS[2]!.x);
  expect(SLOT).toBeGreaterThan(ITEM);
});

it('T-TPL-C134-3 两组预设：标准演示和附魔剑，第二组实际换了物品和成品；默认 314 帧', () => {
  for (const locale of ['zh-CN', 'en']) {
    const [standard, sword] = manifest.presets!.map((p) => applyPreset(manifest.params!, p, { locale }));
    expect(standard!.target).toBe('minecraft:crossbow');
    expect(sword!.target).toBe('minecraft:diamond_sword');
    expect(sword!.result).toBe('minecraft:diamond_sword');
    expect(sword!.book).toBe(standard!.book);
    for (const p of [standard!, sword!]) {
      const saved = { ...p, motionBlur: false };
      expect(sanitizeParams(manifest.params!, JSON.parse(JSON.stringify(saved)), { locale })).toEqual(saved);
    }
  }
  const d = Object.fromEntries(manifest.params!.map((p) => [p.key, p.default]));
  const win = overlayWindows(60, Number(d.inDuration), Number(d.hold), Number(d.outDuration));
  expect(Math.round(win.duration * 60)).toBe(SEG.outEnd + 1);
  expect(frameCount(win.duration, 60)).toBe(314);
});

it('T-TPL-C134-4 事件前、当、后一帧可复现，乱序回取结果一样；面板首末都在画外', () => {
  const events = [12, 72, 77, 82, 110, CURSOR_SHOW.from, CLICK, 210, RESULT_FROM, 234, 250, 297];
  const snap = (f: number) => JSON.stringify([panelOffsetAt(f), itemRiseAt(f), arrowFillAt(f), cursorAt(f), pressAt(f), arrowDrainAt(f), itemSlideAt(f), resultRiseAt(f)]);
  const frames = events.flatMap((e) => [e - 1, e, e + 1]);
  const forward = frames.map(snap);
  expect([...frames].reverse().map(snap).reverse()).toEqual(forward);
  // 面板高 816、中心在画面中心：偏移超过 540 + 408 就完全在画外
  expect(panelOffsetAt(SEG.inStart)).toBeGreaterThan(948);
  expect(panelOffsetAt(SEG.outEnd)).toBeGreaterThan(948);
  expect(panelOffsetAt(72)).toBe(0);
});

it('T-TPL-C134-5 光标绕尖端转正，点击后归位，黑边从第 250 帧开始透出面板', () => {
  expect(cursorTiltAt(140)).toBeGreaterThan(20);
  expect(cursorTiltAt(157)).toBe(0);
  expect(cursorAt(180)).toEqual({ x: 3, y: -172 });
  expect(cursorAt(196)).toEqual({ x: 5, y: -172 });
  expect(cursorAt(203)).toEqual(cursorAt(190));
  for (const f of [248, 249, 250, 251, 252, 257, 258]) {
    expect(cursorTiltAt(f)).toBe(0);
    expect(cursorAt(f)).toEqual({ x: -1.5, y: -181 });
  }
  const green = [0, 0, 20, 43, 65, 86, 108, 130, 152, 175, 197];
  green.forEach((g, i) => expect(Math.abs(197 * (1 - cursorAlphaAt(248 + i)) - g)).toBeLessThan(2));
  expect(cursorAlphaAt(249)).toBe(1);
  expect(cursorAlphaAt(250)).toBeCloseTo(8 / 9);
  expect(cursorAlphaAt(257.21875)).toBeGreaterThan(0);
  expect(cursorAlphaAt(258)).toBe(0);
  expect(CURSOR_SHOW.to).toBe(258);
});

it('T-TPL-C134-6 限定默认图标的朝向，替换物品保留自己的视图', () => {
  expect(iconPose('target', 'minecraft:crossbow')).toEqual({ scale: .94, mirror: -1, angle: -8, x: -6, y: -3 });
  expect(iconPose('result', 'minecraft:crossbow')).toMatchObject({ scale: .89, mirror: -1, angle: 0 });
  expect(iconPose('target', 'minecraft:diamond_sword')).toEqual({ scale: 1, mirror: 1, angle: 0, x: 0, y: 0 });
  expect(iconPose('book', 'minecraft:enchanted_book').scale).toBe(1.08);
  expect(iconPose('station', 'minecraft:anvil').mirror).toBe(-1);
});

it('T-TPL-C134-7 两侧箭头分开推进，成品在 232 帧后仍有八像素行程', () => {
  expect([82, 84, 90, 110].map(f => Math.round(88 * arrowFillAt(f, true)))).toEqual([6, 19, 48, 88]);
  expect([82, 84, 90, 110].map(f => Math.round(88 * arrowFillAt(f)))).toEqual([2, 17, 46, 88]);
  expect([221, 222, 226, 230, 232, 236, 242].map(resultRiseAt)).toEqual([192, 153, 67, 33, 24, 9, 0]);
  expect([232, 233, 234].map(arrowDrainAt)).toEqual([.93, .966, 1]);
});
