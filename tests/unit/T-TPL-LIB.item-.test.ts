// _lib 里第 6 批加的 item-* 文件（docs/templates/batch-6.md）：纯函数部分的测试。
import { describe, expect, it } from 'vitest';
import { BOOK_OPAQUE, BOOK_PAPER, BOOK_SIZE, coverUv, LINE_HEIGHT, LINES_PER_PAGE, TEXT_TOP } from '../../packages/templates/_lib/src/item-book';
import { DECORATION_SIZE, LEGACY_ICON_INDEX, legacyIconUv, MAP_BORDER, MAP_FULL, MAP_INNER, snapRotation } from '../../packages/templates/_lib/src/item-map';

describe('T-TPL-LIB item-map', () => {
  it('纸面 142 = 内容 128 + 两边各 7；标记 8 个地图像素', () => {
    expect(MAP_FULL).toBe(MAP_INNER + 2 * MAP_BORDER);
    expect(MAP_FULL).toBe(142);
    expect(DECORATION_SIZE).toBe(8);
  });

  it('旧图集：128 × 128，一格 8 × 8，16 个一行', () => {
    expect(legacyIconUv(LEGACY_ICON_INDEX.player!)).toEqual([0, 0, 1 / 16, 1 / 16]);
    expect(legacyIconUv(5)).toEqual([40 / 128, 0, 48 / 128, 8 / 128]);
    // red_x 是 26 号：第二行第 11 格
    expect(legacyIconUv(LEGACY_ICON_INDEX.red_x!)).toEqual([80 / 128, 8 / 128, 88 / 128, 16 / 128]);
  });

  it('标记的朝向对齐到 22.5° 一格', () => {
    expect(snapRotation(0)).toBe(0);
    expect(snapRotation(10)).toBe(0);
    expect(snapRotation(12)).toBe(22.5);
    expect(snapRotation(-100)).toBe(-90);
  });
});

describe('T-TPL-LIB item-book', () => {
  it('书页 192 × 192；不透明部分和纸都在里面；14 行正文落在纸上', () => {
    const [ox, oy, ow, oh] = BOOK_OPAQUE;
    expect(ox + ow).toBeLessThanOrEqual(BOOK_SIZE);
    expect(oy + oh).toBeLessThanOrEqual(BOOK_SIZE);
    const [px, py, pw, ph] = BOOK_PAPER;
    expect(px).toBeGreaterThan(ox);
    expect(px + pw).toBeLessThan(ox + ow);
    expect(py).toBeGreaterThan(oy);
    expect(py + ph).toBeLessThan(oy + oh);
    expect(TEXT_TOP + LINES_PER_PAGE * LINE_HEIGHT).toBeLessThanOrEqual(py + ph);
  });

  it('coverUv：居中、只裁不拉伸，裁出来的宽高比等于画面', () => {
    const r = [0, 0, 100, 50];
    // 2:1 的区域裁成 1:1：取中间 50 × 50
    expect(coverUv(r, 1, 100)).toEqual([0.25, 0, 0.75, 0.5]);
    // 裁成 4:1：取中间一条 100 × 25
    expect(coverUv(r, 4, 100)).toEqual([0, 0.125, 1, 0.375]);
    for (const aspect of [16 / 9, 9 / 16, 1]) {
      const [u0, v0, u1, v1] = coverUv(BOOK_PAPER, aspect);
      expect((u1 - u0) / (v1 - v0)).toBeCloseTo(aspect, 9);
    }
  });
});
