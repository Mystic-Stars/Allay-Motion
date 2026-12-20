import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { applyPreset, sanitizeParams, TemplateManifestSchema } from '../../packages/template-sdk/src/index';
import { overlayWindows } from '../../packages/templates/_lib/src/timing';
import { refFrameAt, timeAtRef } from '../../packages/templates/_lib/src/ref-track';
import { BOARD, boardAt, liquidLayer, noticeLayout, noticeLine, offer, SEG, SHADOW_ALPHA, stateAt } from '../../packages/templates/trade-ticket/src/layout';

const manifest = TemplateManifestSchema.parse(JSON.parse(readFileSync(new URL('../../packages/templates/trade-ticket/manifest.json', import.meta.url), 'utf8')));
const params = manifest.params!;

it('T-TPL-C333-1 增减第二成本时箭头和货物对齐，双成本在过冲时仍留出箭头间距', () => {
  for (const sold of [true, false]) {
    const a = offer(false, sold), b = offer(true, sold);
    expect(a.costs).toHaveLength(1);
    expect(b.costs).toHaveLength(2);
    expect(a.arrowX).toBe(b.arrowX);
    expect(a.resultX).toBe(b.resultX);
    for (let f = 0; f <= 186; f++) {
      const size = stateAt(f, f, sold).price * b.size;
      const [left, right] = b.costs;
      expect(left!.x - size / 2).toBeGreaterThan(-BOARD.width / 2 + 2 * BOARD.edge);
      expect(left!.x + size).toBeLessThan(right!.x);
      expect(right!.x + size * 0.5625).toBeLessThan(b.arrowX - 62.75);
    }
  }
});

it('T-TPL-C333-2 售罄只注册拒绝声，说明与横杠同步，货物保持原高度', () => {
  expect(offer(true, true)).toMatchObject({ sound: 'denySound', volume: 'denyVolume' });
  expect(offer(false, false)).toMatchObject({ sound: 'sound', volume: 'volume' });
  for (let f = 0; f <= 186; f++) {
    expect(stateAt(f, f, true)).toMatchObject({ lift: 0, blocked: f >= 17 });
    expect(stateAt(f, f, false).blocked).toBe(false);
  }
  expect(stateAt(16.49, 16, false).lift).toBe(0);
  expect(stateAt(17, 17, false).lift).toBeGreaterThan(0);
});

it('T-TPL-C333-3 售罄双成本预设只改两个开关，数量和模糊选项可编辑', () => {
  for (const locale of ['zh-CN', 'en']) {
    const [a, b] = manifest.presets!.map((v) => applyPreset(params, v, { locale }));
    expect(a).toMatchObject({ qty: 1, resultQty: 1, hasSecond: false, soldOut: false, motionBlur: true });
    expect(b).toEqual({ ...a, soldOut: true, hasSecond: true });
    const edited = { ...b, qty: 64, resultQty: 64, motionBlur: false };
    expect(sanitizeParams(params, edited, { locale })).toEqual(edited);
  }
});

it('T-TPL-C333-5 售罄说明单行适配长文和高字形，避开斜杠和票底暗边', () => {
  expect(noticeLine('  Sold\r\n  out\t')).toBe('Sold out');
  expect(noticeLine('  售罄 ')).toBe('售罄');
  expect(noticeLine(' \t\n')).toBe('');
  for (const [width, height, expected] of [[0, 0, 1], [54, 24, 1], [204, 24, 0.5], [60, 54, 0.5], [612, 54, 1 / 6]] as const) {
    const { y, scale } = noticeLayout(width, height);
    expect(scale).toBeCloseTo(expected);
    expect(width * scale).toBeLessThanOrEqual(102);
    expect(y - height * scale / 2).toBeGreaterThan(4 + 7);
    expect(y + height * scale / 2 - 2.9).toBeLessThan(BOARD.height / 2 - 3 * BOARD.edge);
  }
});

it('T-TPL-C333-4 含终点 187 帧，物品依次出现和分开过冲，倒序与调时可复现', () => {
  const p = sanitizeParams(params, {});
  const win = overlayWindows(60, Number(p.inDuration), Number(p.hold), Number(p.outDuration));
  expect(Math.round(win.duration * 60) + 1).toBe(187);
  const frames = [3, 9, 14, 17, 20, 30, 40, 140, 160, 176, 185].flatMap((i) => [i - 1, i, i + 1]);
  for (const sold of [true, false]) {
    const sample = (f: number) => stateAt(f, f, sold);
    const first = frames.map(sample);
    expect([...frames].reverse().map(sample).reverse()).toEqual(first);
    expect(sample(8).price).toBe(0);
    expect(sample(9).price).toBeGreaterThan(0);
    expect(sample(13).goods).toBe(0);
    expect(sample(14).goods).toBeGreaterThan(0);
    expect(sample(175).goods).toBeGreaterThan(0);
    expect(sample(176)).toMatchObject({ goods: 0, price: 0 });
  }
  expect(stateAt(20, 20, false).price).toBeGreaterThan(stateAt(30, 30, false).price);
  expect(stateAt(20, 20, false).goods).toBeLessThan(stateAt(30, 30, false).goods);
  expect(boardAt(0).scale).toBe(0);
  expect(boardAt(100).scale).toBeCloseTo(1, 2);
  expect(boardAt(160).scale).toBeGreaterThan(1.09);
  expect(boardAt(185).scale).toBe(0);
  for (const f of frames) expect(refFrameAt(f / 60, win, SEG)).toBeCloseTo(f, 6);
  for (const fps of [24, 30, 60]) {
    const w = overlayWindows(fps, 0.4, 2.2, 0.5);
    for (const f of frames) expect(refFrameAt(timeAtRef(f, w, SEG), w, SEG)).toBeCloseTo(f, 6);
  }
});

it('T-TPL-C333-6 只染药液，保留玻璃和投影，校正单成本中心与瓶底高度', () => {
  for (const locale of ['zh-CN', 'en']) {
    const d = sanitizeParams(params, {}, { locale });
    expect(d).toMatchObject({ tintPotion: true, potionColor: '#A41578' });
    const custom = { ...d, tintPotion: false, potionColor: '#33CC88' };
    expect(sanitizeParams(params, custom, { locale })).toEqual(custom);
  }
  expect(liquidLayer('minecraft:potion', true, .04, .11, .56)).toBe(true);
  expect(liquidLayer('minecraft:potion', false, .04, .11, .56)).toBe(false);
  expect(liquidLayer('minecraft:diamond', true, .04, .11, .56)).toBe(false);
  expect(liquidLayer('minecraft:potion', true, 1, 1, 1)).toBe(false);
  expect(liquidLayer('minecraft:potion', true, 0, 0, 0)).toBe(false);
  const deal = offer(false, false);
  expect(deal.costs[0]!.x).toBe(-148.5);
  expect(deal.size).toBe(132);
  expect(stateAt(30, 30, false).lift).toBeCloseTo(2.4, 6);
  expect(stateAt(100, 100, false).lift).toBeCloseTo(1.2, 6);
  expect(SHADOW_ALPHA).toBeCloseTo(.17, 6);
});
