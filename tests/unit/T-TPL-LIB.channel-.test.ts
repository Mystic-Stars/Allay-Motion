// _lib 里第 8 批加的 channel-* 文件（docs/templates/batch-8.md）：纯函数部分的测试。
import { describe, expect, it } from 'vitest';
import { fallbackBlockColor, popIn, ringCells, ringOrder, staggerTimes, toRingOrder } from '../../packages/templates/_lib/src/channel-blocks';
import { containSize, coverUv } from '../../packages/templates/_lib/src/channel-image';

describe('T-TPL-LIB channel-blocks', () => {
  it('一圈格子：从左上角顺时针，不重复，个数 = 2 × (列 + 行) − 4', () => {
    const cells = ringCells(4, 3);
    expect(cells).toEqual([[0, 0], [1, 0], [2, 0], [3, 0], [3, 1], [3, 2], [2, 2], [1, 2], [0, 2], [0, 1]]);
    expect(new Set(ringCells(9, 6).map((c) => c.join())).size).toBe(2 * (9 + 6) - 4);
    expect(ringCells(3, 1)).toEqual([[0, 0], [1, 0], [2, 0]]);
    expect(ringCells(1, 2)).toEqual([[0, 0], [0, 1]]);
  });

  it('搭建顺序：都在 0–1 之间；顺时针按序；从下往上时下边中点最早、上边中点最晚、左右对称', () => {
    const cells = ringCells(5, 4);
    const rnd = () => 0.5;
    const cw = ringOrder('clockwise', cells, 5, 4, rnd);
    expect(cw[0]).toBe(0);
    expect(cw[cw.length - 1]).toBe(1);
    const up = ringOrder('bottomUp', cells, 5, 4, rnd);
    const at = (c: number, r: number) => up[cells.findIndex(([x, y]) => x === c && y === r)]!;
    expect(at(2, 3)).toBe(0);
    expect(at(2, 0)).toBe(1);
    expect(at(0, 1)).toBeCloseTo(at(4, 1));
    expect(at(0, 2)).toBeLessThan(at(0, 1));
    const corners = ringOrder('corners', cells, 5, 4, rnd);
    for (const [c, r] of [[0, 0], [4, 0], [4, 3], [0, 3]] as const) expect(corners[cells.findIndex(([x, y]) => x === c && y === r)]).toBe(0);
    let k = 0;
    const rand = ringOrder('random', cells, 5, 4, () => ((k = (k * 7 + 3) % 11) / 11));
    expect([...rand].sort((a, b) => a - b)[0]).toBe(0);
    expect(Math.max(...rand)).toBe(1);
    expect(ringOrder('clockwise', [[0, 0]], 1, 1, rnd)).toEqual([0]);
    expect(toRingOrder('nope', 'bottomUp')).toBe('bottomUp');
  });

  it('错开的落位时刻：第一块在 start 开始，最后一块在 end 落定', () => {
    const { starts, length } = staggerTimes([0, 0.5, 1], 1, 3);
    expect(starts[0]).toBe(1);
    expect(starts[2]! + length).toBeCloseTo(3);
    expect(popIn(0)).toBe(0);
    expect(popIn(1)).toBe(1);
    expect(popIn(0.8)).toBeGreaterThan(1);
  });

  it('没有贴图时的颜色：染料名取染料色，其余稳定', () => {
    expect(fallbackBlockColor('minecraft:red_wool')).toBe('#A12722');
    expect(fallbackBlockColor('minecraft:dark_oak_planks')).toBe('#4B321A');
    expect(fallbackBlockColor('minecraft:xyz')).toBe(fallbackBlockColor('minecraft:xyz'));
  });
});

describe('T-TPL-LIB channel-image', () => {
  it('整张放进框里：宽图贴宽、高图贴高', () => {
    expect(containSize(2, 100, 100)).toEqual({ width: 100, height: 50 });
    expect(containSize(0.5, 100, 100)).toEqual({ width: 50, height: 100 });
    expect(containSize(1, 0, 10)).toEqual({ width: 0, height: 0 });
  });

  it('铺满框：多出的一边居中裁掉', () => {
    expect(coverUv(2, 1)).toEqual([0.25, 0, 0.75, 1]);
    expect(coverUv(1, 2)).toEqual([0, 0.25, 1, 0.75]);
    expect(coverUv(1, 1)).toEqual([0, 0, 1, 1]);
  });
});
