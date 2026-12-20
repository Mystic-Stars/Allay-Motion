// C185 附能书房 allay.builtin.lectern-workroom 的验收测试（docs/templates/lectern-workroom.md）。
// 画面本身由 test:engine 的 T-TPL-3、4、5 检查；这里测同一张价表决定可用和扣费、两组预设、按参考片 116 量的事件帧和纯函数性质。
import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { applyPreset, sanitizeParams, TemplateManifestSchema } from '../../packages/template-sdk/src/index';
import { timeAtRef } from '../../packages/templates/_lib/src/ref-track';
import { overlayWindows } from '../../packages/templates/_lib/src/timing';
import { enchantmentFont } from '../../packages/templates/_lib/src/enchantment-book';
import {
  affordable, BADGE, bookFlipAt, bookOpenAt, CLEAR, CLICK, CURSOR_SHOW, cursorAt, enterOffsetAt, exitOffsetAt, highlightAt, HOVER, iconSize, ITEM, ITEM_START, LAPIS_START, materialVisible, OFFERS_FROM, pageFlips, popAt, rowTop, SEG,
  stockAfter, TITLE, zoomAt,
} from '../../packages/templates/lectern-workroom/src/layout';

const manifest = TemplateManifestSchema.parse(JSON.parse(readFileSync(new URL('../../packages/templates/lectern-workroom/manifest.json', import.meta.url), 'utf8')));

it('T-TPL-C185-1 余额为零时三档都不可成交，余额和物品保持原状；余额够时按选中那档扣费', () => {
  const costs = [1, 2, 3];
  for (const c of costs) expect(affordable(0, c)).toBe(false);
  for (const choice of [1, 2, 3]) expect(stockAfter(0, costs, choice)).toBe(0);
  // 余额 2：前两档可用、第三档锁着；选第三档不扣，选第二档扣 2
  expect(costs.map((c) => affordable(2, c))).toEqual([true, true, false]);
  expect(stockAfter(2, costs, 3)).toBe(2);
  expect(stockAfter(2, costs, 2)).toBe(0);
  expect(stockAfter(64, costs, 3)).toBe(61);
  // 翻书只作呈现：扣费那一刻书早已打开，扣费前后书的状态一样
  expect(bookOpenAt(CLICK - 1)).toBe(1);
  expect(bookOpenAt(CLICK + 1)).toBe(1);
});

it('T-TPL-C185-2 不弹出实际交互窗口：模板代码不碰 DOM、窗口和进程间通信', () => {
  const src = readFileSync(new URL('../../packages/templates/lectern-workroom/src/index.ts', import.meta.url), 'utf8');
  for (const word of ['window.', 'document.', 'ipcRenderer', 'alert(', 'prompt(', 'confirm(', 'fetch(']) expect(src.includes(word)).toBe(false);
  expect(manifest.category).toBe('overlay');
});

it('T-TPL-C185-3 两组预设：标准演示和材料不足，第二组实际传入 stock=0、choice=3；默认 298 帧', () => {
  for (const locale of ['zh-CN', 'en']) {
    const [standard, poor] = manifest.presets!.map((p) => applyPreset(manifest.params!, p, { locale }));
    expect(standard!.stock).toBe(64);
    expect(poor!.stock).toBe(0);
    expect(poor!.choice).toBe(3);
    expect(poor!.itemToEnchant).toBe(standard!.itemToEnchant);
    for (const p of [standard!, poor!]) {
      const saved = { ...p, motionBlur: false };
      expect(sanitizeParams(manifest.params!, JSON.parse(JSON.stringify(saved)), { locale })).toEqual(saved);
    }
    // 标准演示成交、材料不足不成交
    const costs = [1, 2, 3].map((i) => Number(standard![`cost${i}`]));
    expect(affordable(Number(standard!.stock), costs[Number(standard!.choice) - 1]!)).toBe(true);
    expect(affordable(Number(poor!.stock), costs[Number(poor!.choice) - 1]!)).toBe(false);
  }
  const d = Object.fromEntries(manifest.params!.map((p) => [p.key, p.default]));
  const win = overlayWindows(60, Number(d.inDuration), Number(d.hold), Number(d.outDuration));
  expect(Math.round(win.duration * 60)).toBe(SEG.outEnd + 1);
  expect(Math.ceil(win.duration * 60 - 1e-6) + 1).toBe(298);
  for (let f = 0; f < 298; f++) expect(timeAtRef(f, win, SEG) * 60).toBeCloseTo(f, 7);
});

it('T-TPL-C185-4 事件前、当、后一帧可复现，乱序回取一样；先后顺序和参考片一致；首末都在画外', () => {
  expect(LAPIS_START).toBeLessThan(ITEM_START);
  expect(ITEM_START).toBeLessThan(OFFERS_FROM);
  expect(OFFERS_FROM).toBeLessThan(HOVER);
  expect(HOVER).toBeLessThan(CLICK);
  expect(CLICK).toBeLessThan(CLEAR);
  // 光标停在选中的那一行里
  for (const choice of [1, 2, 3]) {
    const y = cursorAt(200, choice).y;
    expect(y).toBeGreaterThan(rowTop(choice - 1));
    expect(y).toBeLessThan(rowTop(choice));
  }
  const events = [3, 35, LAPIS_START, ITEM_START, OFFERS_FROM, HOVER, CLICK, CLEAR, 277, 287];
  const snap = (f: number) =>
    JSON.stringify([enterOffsetAt(f), exitOffsetAt(f), zoomAt(f), popAt(f, f, LAPIS_START), popAt(f, f, ITEM_START), bookOpenAt(f), pageFlips(bookFlipAt(f)), cursorAt(f, 3)]);
  const frames = events.flatMap((e) => [e - 1, e, e + 1]);
  const forward = frames.map(snap);
  expect([...frames].reverse().map(snap).reverse()).toEqual(forward);
  expect(enterOffsetAt(SEG.inStart)).toBeGreaterThanOrEqual(1080);
  expect(exitOffsetAt(SEG.outEnd)).toBeGreaterThanOrEqual(1920);
  expect(enterOffsetAt(35)).toBe(0);
  expect(exitOffsetAt(276)).toBe(0);
});

it('T-TPL-C185-5 成交帧收起材料，余额不足时保留材料，显示余额时遵循价表', () => {
  const defaults = sanitizeParams(manifest.params!, {});
  expect(defaults).toMatchObject({ runeFont: { family: 'minecraft:alt' }, showBalance: false });
  expect(sanitizeParams(manifest.params!, { showBalance: true }).showBalance).toBe(true);
  const frames = [39, 40, 187, 188, 189, 230, 187];
  const sample = (stock: number, showBalance: boolean) => frames.map(f =>
    materialVisible(f, affordable(stock, 3), stockAfter(stock, [1, 2, 3], 3), showBalance));
  expect(sample(64, false)).toEqual([false, true, true, false, false, false, true]);
  expect(sample(64, true)).toEqual([false, true, true, true, true, true, true]);
  expect(sample(3, true)).toEqual(sample(64, false));
  expect(sample(2, false)).toEqual(sample(64, true));
  expect(sample(0, true)).toEqual(frames.map(() => false));
});

it('T-TPL-C185-6 只为附魔字体查询可选图集，缺图或字格尺寸无效时保留样式回退', async () => {
  const font = { family: 'minecraft:alt', bold: true, italic: true };
  const fallback = { ...font, family: 'embedded:default' };
  let calls = 0;
  const context = (image: unknown) => ({ resources: {
    async texture(id: string, opts: { optional: true }) {
      calls++;
      expect(id).toBe('minecraft:font/ascii_sga');
      expect(opts).toEqual({ optional: true });
      return image === null ? null : { image };
    },
  } });
  const custom = { ...font, family: 'minecraft:default' };
  expect(await enchantmentFont(context(null), custom)).toBe(custom);
  expect(calls).toBe(0);
  for (const bad of [null, undefined, {}, { width: 128, height: 64 }, { width: 129, height: 128 }, { width: 256, height: 255 }]) {
    expect(await enchantmentFont(context(bad), font)).toEqual(fallback);
  }
  for (const size of [128, 256]) expect(await enchantmentFont(context({ width: size, height: size }), font)).toBe(font);
  expect(calls).toBe(8);
});

it('T-TPL-C185-7 高亮从半亮过渡，成交先熄高亮再收报价，余额不足时始终关闭', () => {
  const frames = [134, 135, 136, 187, 188, 189, 135];
  expect(frames.map(f => highlightAt(f - 1e-10, true))).toEqual([0, .5, 1, 1, 0, 0, .5]);
  expect(frames.map(f => highlightAt(f, false))).toEqual(frames.map(() => 0));
  expect([CLICK, CLEAR]).toEqual([188, 189]);
  expect(materialVisible(188 - 1e-10, true, 61, false)).toBe(false);
  expect(CURSOR_SHOW).toEqual({ from: 125, to: 251 });
  expect(cursorAt(250, 3).y).toBe(418);
  expect(bookOpenAt(96)).toBe(1);
});

it('T-TPL-C185-8 实拍标题、徽章、物品透明留边和灰底轨迹分开校准', () => {
  expect(Math.round(280 * TITLE.advance)).toBe(267);
  expect(BADGE).toEqual({ dx: 12, dy: 8 });
  expect(iconSize('minecraft:lapis_lazuli') / ITEM).toBeCloseTo(1.25);
  expect(iconSize('minecraft:diamond_sword') / ITEM).toBeCloseTo(1.05);
  expect(iconSize('minecraft:stone')).toBe(ITEM);
  expect([3, 6, 8, 10].map(f => enterOffsetAt(f) / 3)).toEqual([357, 302, 226, 165]);
  expect([277, 278, 279, 280, 286].map(f => exitOffsetAt(f) / 3)).toEqual([1, 27, 140, 329, 634]);
  expect(exitOffsetAt(287 - .21875)).toBeGreaterThan(1920);
});
