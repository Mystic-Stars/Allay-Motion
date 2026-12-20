import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { applyPreset, defaultParams, parseManifest, sanitizeParams } from '../../packages/template-sdk/src/index';
import { noteAt, NOTE_SEG, popAt } from '../../packages/templates/_lib/src/note-heading';
import { refFrameAt, timeAtRef } from '../../packages/templates/_lib/src/ref-track';
import { overlayWindows } from '../../packages/templates/_lib/src/timing';
import { detailAt, DETAIL_SIZE, detailOrder, noteBox } from '../../packages/templates/inset-note/src/layout';

const parsed = parseManifest(JSON.parse(readFileSync(join(import.meta.dirname, '../../packages/templates/inset-note/manifest.json'), 'utf8')));
if (!parsed.ok) throw new Error(JSON.stringify(parsed));
const { params = [], presets = [] } = parsed.manifest;
const d = defaultParams(params, { locale: 'en' });
const row = { width: 282, height: 12 };

describe('T-TPL-C143 框内短笺', () => {
  it('T-TPL-C143-1 清空正文时行距、底部余量一起消失，标题基线不动', () => {
    const title = noteBox(220, [], 14), both = noteBox(220, [row], 14);
    expect(title.centers).toEqual([]);
    expect(title.height).toBe(90);
    expect(both.height - title.height).toBeCloseTo(22.4);
    expect(title.baseline).toBe(both.baseline);
    expect(noteBox(0, [row], 14).centers[0]).toBe(20);
  });
  it('T-TPL-C143-2 空行与自动换行分别按行距和真实字高占位', () => {
    const rows = [row, { width: 0, height: 0 }, { width: 458, height: 53 }, row];
    for (const inset of [8, 14, 28]) {
      const box = noteBox(230, rows, inset);
      expect(box.centers[2]! - box.centers[0]!).toBeCloseTo(28.8 + (53 - 12) / 2);
      rows.forEach(({ height }, i) => expect(box.centers[i]! + 6 + height / 2).toBeLessThan(box.height - inset));
      expect(box.width).toBeGreaterThanOrEqual(458 + 2 * inset);
    }
  });
  it('T-TPL-C143-3 宽边预设左右各加十，首末状态不因边距改变', () => {
    for (const locale of ['zh-CN', 'en'] as const) {
      const takes = presets.map((p) => applyPreset(params, p, { locale }));
      for (const take of takes) expect(sanitizeParams(params, take)).toEqual(take);
      expect(takes[1]!.inset).toBe(24);
      const widths = takes.slice(0, 2).map((p) => noteBox(222, [row], Number(p.inset)).width);
      expect(widths[1]! - widths[0]!).toBe(20);
      expect([0, 150, 599].map((f) => noteAt(f).panel)).toEqual([0, 1, 0]);
    }
  });
  it('T-TPL-C143-4 正文先到，标题逐字回弹，任意时长可跳帧复现', () => {
    expect(String(d.detail).split('\n')).toHaveLength(6);
    expect((Number(d.inDuration) + Number(d.hold) + Number(d.outDuration)) * 60).toBeCloseTo(599);
    expect(detailAt(4, 0, 6).alpha).toBeGreaterThan(0);
    expect(detailAt(4, 2, 6).alpha).toBe(0);
    expect([4, 5, 6].map((f) => popAt(f, 0, 8))).toEqual([0, 0, 0.19]);
    expect(popAt(16, 0, 8)).toBeGreaterThan(1);
    expect(popAt(70, 39, 40)).toBe(1);
    const win = overlayWindows(30, 0.35, 2, 0.8);
    for (const f of [8, 9, 10, 577, 578, 579, 594, 595, 596, 9]) expect(refFrameAt(timeAtRef(f, win, NOTE_SEG), win, NOTE_SEG)).toBeCloseTo(f);
    expect(noteAt(594).fade).toBeGreaterThan(0);
    expect(noteAt(595).fade).toBe(0);
  });
});

it('T-TPL-C143-5 英文说明四行完整回读，空行占高度且不占入场拍', () => {
  const text = String(d.detail);
  expect(text).toBe('Would cure the parasite epidemic\n\nScientist is working on it at corncopia\n\nPlayers would need to help the\nscientist craft the antidote');
  expect(sanitizeParams(params, { detail: text }).detail).toBe(text);
  const { count, order } = detailOrder(text.split('\n'));
  expect(order).toEqual([0, -1, 1, -1, 2, 3]);
  expect(count).toBe(4);
  expect(detailAt(15, 3, count).alpha).toBe(0);
  expect(detailAt(16, 3, count).alpha).toBeGreaterThan(0);
  expect(detailAt(25, 3, count).x).toBeCloseTo(-6);
  expect(detailAt(40, 3, count)).toEqual({ x: 0, alpha: 1 });
  const layout = noteBox(220, order.map(i => ({ width: i < 0 ? 0 : 190 * DETAIL_SIZE, height: i < 0 ? 0 : 8 * DETAIL_SIZE })), 14);
  expect(layout.width).toBeCloseTo(332.45);
  expect(layout.height).toBeCloseTo(184.4);
  expect(layout.centers[5]! - layout.centers[0]!).toBeCloseTo(72);
});
