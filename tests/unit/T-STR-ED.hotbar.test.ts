// 结构编辑器第一人称的快捷栏（用户 2026-12-08 要求“和 Minecraft 相同的体验”）：选格、滚轮、中键选取方块进快捷栏的规则、
// 切换时物品名的显示和淡出、界面缩放。规则依据游戏 26.1.2 代码（本机核对），期望值在测试里按规则另写。
import { describe, expect, it } from 'vitest';
import { autoGuiScale, guiLayout } from '../../apps/desktop/src/renderer/features/structure-editor/gui-scale';
import { emptyInventory, heldItem, INVENTORY_SIZE, itemNameAlpha, pickBlock, scrollSlot, selectSlot, setSlot, suitableHotbarSlot, type InventoryState } from '../../apps/desktop/src/renderer/features/structure-editor/inventory';

const st = (id: string | null) => (id ? { id, count: 1 } : null);
const inv = (hotbar: (string | null)[], rest: Record<number, string> = {}, selected = 0): InventoryState => {
  const slots = Array.from({ length: INVENTORY_SIZE }, (_, i) => st(i < 9 ? (hotbar[i] ?? null) : (rest[i] ?? null)));
  return { slots, selected };
};
const ids = (s: InventoryState) => s.slots.map((x) => x?.id ?? null);

describe('快捷栏：选格', () => {
  it('数字键 1–9 选第 0–8 格；越界不动', () => {
    expect(selectSlot(emptyInventory(), 4).selected).toBe(4);
    expect(selectSlot(emptyInventory(), 9).selected).toBe(0);
    expect(selectSlot(emptyInventory(), -1).selected).toBe(0);
  });

  it('滚轮往下滚选右边一格，往上滚选左边一格，两头循环；一次只走一格', () => {
    expect(scrollSlot(emptyInventory(), 100).selected).toBe(1);
    expect(scrollSlot(emptyInventory(), -3).selected).toBe(8);
    expect(scrollSlot({ ...emptyInventory(), selected: 8 }, 1).selected).toBe(0);
    expect(scrollSlot(emptyInventory(), 0).selected).toBe(0);
  });
});

describe('中键选取方块进快捷栏（游戏的规则）', () => {
  it('快捷栏里已经有：切到那一格，别的不动', () => {
    const a = inv(['test:a', 'test:b', 'test:c'], {}, 0);
    const r = pickBlock(a, 'test:c');
    expect(r.selected).toBe(2);
    expect(ids(r)).toEqual(ids(a));
  });

  it('背包里有（快捷栏外）：和合适的快捷栏格交换并选中', () => {
    // 选中第 0 格（有东西），第 1 格空：合适的格是第 1 格
    const a = inv(['test:a'], { 20: 'test:z' }, 0);
    const r = pickBlock(a, 'test:z');
    expect(r.selected).toBe(1);
    expect(ids(r)[1]).toBe('test:z');
    expect(ids(r)[20]).toBeNull();
  });

  it('都没有：从选中的格往右找第一个空格放进去', () => {
    const a = inv(['test:a', 'test:b', null, 'test:d'], {}, 1);
    const r = pickBlock(a, 'test:x');
    expect(r.selected).toBe(2);
    expect(ids(r)[2]).toBe('test:x');
    // 往右找到头再从第 0 格接着找
    const full = inv(['test:0', 'test:1', 'test:2', 'test:3', 'test:4', 'test:5', 'test:6', 'test:7', null], {}, 8);
    expect(suitableHotbarSlot(full)).toBe(8);
    expect(suitableHotbarSlot({ ...full, selected: 3, slots: full.slots.map((s, i) => (i === 8 ? st('test:8') : s)) })).toBe(3);
  });

  it('快捷栏满了：放进选中的格，原来的东西挪到背包的第一个空格', () => {
    const hot = Array.from({ length: 9 }, (_, i) => `test:h${i}`);
    const r = pickBlock(inv(hot, {}, 4), 'test:new');
    expect(r.selected).toBe(4);
    expect(ids(r)[4]).toBe('test:new');
    expect(ids(r)[9]).toBe('test:h4');
  });

  it('快捷栏和背包都满了：原来的东西被替换掉', () => {
    const all = Array.from({ length: INVENTORY_SIZE }, (_, i) => `test:s${i}`);
    const r = pickBlock({ slots: all.map(st), selected: 0 }, 'test:new');
    expect(ids(r)[0]).toBe('test:new');
    expect(ids(r).includes('test:s0')).toBe(false);
  });

  it('手里的方块就是选中的那格；空格为 null', () => {
    expect(heldItem(setSlot(emptyInventory(), 0, 'test:a'))).toBe('test:a');
    expect(heldItem(emptyInventory())).toBeNull();
  });
});

describe('切换手持物品时的名字', () => {
  it('显示 40 tick，前 30 tick 不透明，最后 10 tick 按 剩余 × 256 / 10 淡出', () => {
    expect(itemNameAlpha(0)).toBe(1);
    expect(itemNameAlpha(29)).toBe(1);
    expect(itemNameAlpha(30)).toBeCloseTo(255 / 255);
    expect(itemNameAlpha(35)).toBeCloseTo(128 / 255);
    expect(itemNameAlpha(39)).toBeCloseTo(25 / 255);
    expect(itemNameAlpha(40)).toBe(0);
  });
});

describe('界面缩放（游戏的“自动”）', () => {
  it('每放大一倍要放得下 320 × 240 个界面像素', () => {
    expect(autoGuiScale(1920, 1080)).toBe(4);
    expect(autoGuiScale(1280, 720)).toBe(3);
    expect(autoGuiScale(854, 480)).toBe(2);
    expect(autoGuiScale(639, 479)).toBe(1);
  });
});

describe('界面尺寸取整', () => {
  it('界面宽高 = ⌈帧缓冲 / 倍数⌉（游戏 Window 设置缩放时除不尽加 1）', () => {
    // 1203 × 801 CSS 像素、dpr 1：倍数 3，宽 401，高 267
    expect(guiLayout(1203, 801, 1)).toEqual({ scale: 3, u: 3, width: 401, height: 267 });
    expect(guiLayout(1204, 802, 1)).toMatchObject({ width: 402, height: 268 });
    // dpr 1.25：帧缓冲 1505 × 1001 → 倍数 4，宽 377，高 251
    expect(guiLayout(1204, 801, 1.25)).toMatchObject({ scale: 4, u: 3.2, width: 377, height: 251 });
  });
});
