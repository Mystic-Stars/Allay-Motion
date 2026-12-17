// 第一人称的创造模式物品栏（用户 2026-12-08）：布局、滚动、点击和 Shift 点击、数字键、销毁格、点在外面。
// 依据游戏 26.1.2 代码（本机核对），期望值在测试里按规则另写。方块 ID 是测试里写的标识符。
import { describe, expect, it } from 'vitest';
import {
  clickCreative,
  clickDestroy,
  clickOutside,
  clickPlayer,
  cloneCreative,
  creativeItem,
  returnCarried,
  rowForScroll,
  scrollByWheel,
  scrollerY,
  scrollFromDrag,
  scrollRows,
  searchItems,
  shiftClearHotbar,
  shiftMovePlayer,
  slotAt,
  slotsOf,
  swapCreative,
  swapPlayer,
  TABS,
  tabHit,
  tabIcon,
  tabX,
  tabDrawY,
  type ScreenState,
} from '../../apps/desktop/src/renderer/features/structure-editor/creative';
import { emptyInventory, maxStack } from '../../apps/desktop/src/renderer/features/structure-editor/inventory';

const tab = (k: string) => TABS.find((t) => t.key === k)!;
const state = (over: Partial<ScreenState> = {}): ScreenState => ({ inv: emptyInventory(), carried: null, ...over });

describe('布局', () => {
  it('标签页：左边第 c 列在 27c，靠右的在 195 − 27 × (7 − c) + 1；上排画在 −28，下排在 132；图标偏 ±1', () => {
    expect(tabX(tab('building'))).toBe(0);
    expect(tabX(tab('redstone'))).toBe(108);
    expect(tabX(tab('search'))).toBe(169);
    expect(tabX(tab('hotbar'))).toBe(142);
    expect(tabX(tab('inventory'))).toBe(169);
    expect(tabDrawY(tab('building'))).toBe(-28);
    expect(tabDrawY(tab('tools'))).toBe(132);
    expect(tabIcon(tab('building'))).toEqual({ x: 5, y: -19 });
    expect(tabIcon(tab('tools'))).toEqual({ x: 5, y: 139 });
    // 上排的点击范围是 y −32 到 0，两边都含
    expect(tabHit(tab('building'), 0, -32)).toBe(true);
    expect(tabHit(tab('building'), 26, 0)).toBe(true);
    expect(tabHit(tab('building'), 27, 0)).toBe(false);
  });

  it('标签页的顺序和种类：上排 5 个类别 + 已保存的快捷栏、搜索，下排 5 个类别 + 物品栏；没有管理员用品', () => {
    expect(TABS.map((t) => t.key)).toEqual(['building', 'colored', 'natural', 'functional', 'redstone', 'hotbar', 'search', 'tools', 'combat', 'food', 'ingredients', 'spawnEggs', 'inventory']);
    expect(tab('search').background).toBe('item_search');
    expect(tab('inventory')).toMatchObject({ type: 'inventory', showTitle: false, background: 'inventory' });
  });

  it('物品格 9 × 5 在 (9 + 18c, 18 + 18r)，快捷栏在 y = 112；物品栏标签页：盔甲、副手，背包 27 格在 y = 54 起，销毁格在 (173, 112)', () => {
    const grid = slotsOf(tab('building'));
    expect(grid).toHaveLength(45 + 9);
    expect(grid[0]).toMatchObject({ kind: 'creative', x: 9, y: 18 });
    expect(grid[44]).toMatchObject({ kind: 'creative', x: 153, y: 90 });
    expect(grid[45]).toMatchObject({ kind: 'player', index: 0, x: 9, y: 112 });
    const inv = slotsOf(tab('inventory'));
    expect(inv.find((x) => x.kind === 'player' && x.index === 9)).toMatchObject({ x: 9, y: 54 });
    // 盔甲格：头 (54, 6)、胸 (54, 33)、腿 (108, 6)、脚 (108, 33)；副手 (35, 20)
    expect(inv.slice(0, 5)).toEqual([
      { kind: 'player', index: 39, x: 54, y: 6 },
      { kind: 'player', index: 38, x: 54, y: 33 },
      { kind: 'player', index: 37, x: 108, y: 6 },
      { kind: 'player', index: 36, x: 108, y: 33 },
      { kind: 'player', index: 40, x: 35, y: 20 },
    ]);
    expect(inv.at(-1)).toEqual({ kind: 'destroy', x: 173, y: 112 });
  });

  it('悬停范围是格子四周各多 1 个界面像素（右、下不含）', () => {
    expect(slotAt(tab('building'), 8, 17)).toMatchObject({ kind: 'creative', index: 0 });
    expect(slotAt(tab('building'), 25, 34)).toMatchObject({ kind: 'creative', index: 0 });
    expect(slotAt(tab('building'), 26, 18)).toMatchObject({ kind: 'creative', index: 1 });
    expect(slotAt(tab('building'), 7, 18)).toBeNull();
  });
});

describe('滚动', () => {
  it('可滚行数 = ⌈物品数 / 9⌉ − 5；滚动比例 × 行数四舍五入到行；滚轮一格 = 1 / 行数；滑块在 18 + 95 × 比例', () => {
    expect(scrollRows(100)).toBe(7);
    expect(rowForScroll(0.5, 100)).toBe(4);
    expect(scrollByWheel(0.5, 1, 100)).toBeCloseTo(0.5 - 1 / 7, 9);
    expect(scrollByWheel(0, 1, 100)).toBe(0);
    expect(scrollByWheel(0.5, 1, 30)).toBe(0);
    expect(scrollerY(1)).toBe(113);
    expect(scrollFromDrag(18 + 7.5 + 97 / 2)).toBeCloseTo(0.5, 9);
    expect(creativeItem(Array.from({ length: 100 }, (_, i) => ({ id: `test:i${i}` })), 1, 0)).toEqual({ id: 'test:i63' });
  });
});

describe('物品格的点击', () => {
  it('手上空：左键拿 1 个，Shift 拿满堆；中键拿满堆', () => {
    expect(clickCreative(state(), { id: 'test:a' }, 0, false).carried).toEqual({ id: 'test:a', count: 1 });
    expect(clickCreative(state(), { id: 'test:a' }, 0, true).carried).toEqual({ id: 'test:a', count: 64 });
    expect(cloneCreative(state(), { id: 'test:a' }).carried).toEqual({ id: 'test:a', count: 64 });
  });
  it('拿着同一种：左键 +1（不超过满堆），Shift 满堆，右键 −1', () => {
    const s = state({ carried: { id: 'test:a', count: 5 } });
    expect(clickCreative(s, { id: 'test:a' }, 0, false).carried).toEqual({ id: 'test:a', count: 6 });
    expect(clickCreative(s, { id: 'test:a' }, 0, true).carried).toEqual({ id: 'test:a', count: 64 });
    expect(clickCreative(s, { id: 'test:a' }, 1, false).carried).toEqual({ id: 'test:a', count: 4 });
  });
  it('拿着别的：左键删掉手上的，右键 −1', () => {
    const s = state({ carried: { id: 'test:b', count: 3 } });
    expect(clickCreative(s, { id: 'test:a' }, 0, false).carried).toBeNull();
    expect(clickCreative(s, { id: 'test:a' }, 1, false).carried).toEqual({ id: 'test:b', count: 2 });
  });
  it('悬停按数字键：快捷栏那格变成满堆（床最多 1 个）', () => {
    expect(swapCreative(state(), { id: 'test:a' }, 2).inv.slots[2]).toEqual({ id: 'test:a', count: 64 });
    expect(swapCreative(state(), { id: 'minecraft:red_bed' }, 0).inv.slots[0]).toEqual({ id: 'minecraft:red_bed', count: 1 });
    expect(maxStack('minecraft:oak_sign')).toBe(16);
  });
  it('类别标签页里 Shift 点快捷栏：清掉那一格', () => {
    const s = swapCreative(state(), { id: 'test:a' }, 3);
    expect(shiftClearHotbar(s, 3).inv.slots[3]).toBeNull();
  });
});

describe('背包格的点击（普通容器的规则）', () => {
  const withSlot = (i: number, id: string, count: number) => {
    const s = state();
    s.inv.slots[i] = { id, count };
    return s;
  };
  it('左键：拿起整叠、整叠放下、同种合并、不同就交换', () => {
    const s = withSlot(4, 'test:a', 10);
    const up = clickPlayer(s, 4, 0);
    expect(up.carried).toEqual({ id: 'test:a', count: 10 });
    expect(up.inv.slots[4]).toBeNull();
    expect(clickPlayer(up, 5, 0).inv.slots[5]).toEqual({ id: 'test:a', count: 10 });
    const merge = clickPlayer({ ...withSlot(4, 'test:a', 60), carried: { id: 'test:a', count: 10 } }, 4, 0);
    expect(merge.inv.slots[4]).toEqual({ id: 'test:a', count: 64 });
    expect(merge.carried).toEqual({ id: 'test:a', count: 6 });
    const swap = clickPlayer({ ...withSlot(4, 'test:a', 2), carried: { id: 'test:b', count: 1 } }, 4, 0);
    expect(swap.inv.slots[4]).toEqual({ id: 'test:b', count: 1 });
    expect(swap.carried).toEqual({ id: 'test:a', count: 2 });
  });
  it('右键：拿起一半（向上取整）、放下一个', () => {
    const half = clickPlayer(withSlot(4, 'test:a', 7), 4, 1);
    expect(half.carried).toEqual({ id: 'test:a', count: 4 });
    expect(half.inv.slots[4]).toEqual({ id: 'test:a', count: 3 });
    const put = clickPlayer({ ...state(), carried: { id: 'test:a', count: 3 } }, 6, 1);
    expect(put.inv.slots[6]).toEqual({ id: 'test:a', count: 1 });
    expect(put.carried).toEqual({ id: 'test:a', count: 2 });
  });
  it('物品栏标签页 Shift 点：快捷栏 ↔ 背包，先补同种再找空格；数字键和快捷栏交换', () => {
    const s = withSlot(0, 'test:a', 10);
    s.inv.slots[12] = { id: 'test:a', count: 60 };
    const r = shiftMovePlayer(s, 0);
    expect(r.inv.slots[12]).toEqual({ id: 'test:a', count: 64 });
    expect(r.inv.slots[9]).toEqual({ id: 'test:a', count: 6 });
    expect(r.inv.slots[0]).toBeNull();
    const w = swapPlayer(withSlot(20, 'test:z', 1), 20, 1);
    expect(w.inv.slots[1]).toEqual({ id: 'test:z', count: 1 });
    expect(w.inv.slots[20]).toBeNull();
  });
  it('销毁格：左键删掉手上的，Shift 清空整个背包；点在外面：左键丢整叠、右键丢一个；关界面时手上的放回背包', () => {
    expect(clickDestroy(state({ carried: { id: 'test:a', count: 3 } }), false).carried).toBeNull();
    expect(clickDestroy(withSlot(30, 'test:a', 1), true).inv.slots.every((x) => x === null)).toBe(true);
    expect(clickOutside(state({ carried: { id: 'test:a', count: 3 } }), 1).carried).toEqual({ id: 'test:a', count: 2 });
    expect(clickOutside(state({ carried: { id: 'test:a', count: 3 } }), 0).carried).toBeNull();
    expect(returnCarried(state({ carried: { id: 'test:a', count: 3 } })).inv.slots[0]).toEqual({ id: 'test:a', count: 3 });
  });
});

describe('搜索', () => {
  it('按 ID 和两种语言的名字，不分大小写', () => {
    const all = [
      { stack: { id: 'minecraft:oak_stairs' }, zh: '橡木楼梯', en: 'Oak Stairs' },
      { stack: { id: 'minecraft:stone' }, zh: '石头', en: 'Stone' },
    ];
    expect(searchItems(all, 'STAIRS')).toEqual([{ id: 'minecraft:oak_stairs' }]);
    expect(searchItems(all, '石')).toEqual([{ id: 'minecraft:stone' }]);
    expect(searchItems(all, '')).toHaveLength(2);
  });
});
