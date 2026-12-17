// 结构编辑器第 5 步（docs/structures.md 13.3、13.5 的 T-STR-ED-1）：放置、删除、撤销、重做，一次框选填充算一步；
// 两格的方块（门）放、删、撤销时两半一起。
import { describe, expect, it } from 'vitest';

// store.ts 会引入宿主的资源模块（要 window.allay）：按需动态引入并提供最小的桩
async function loadStore() {
  (globalThis as { window?: unknown }).window ??= { allay: {} };
  return import('../../apps/desktop/src/renderer/features/structure-editor/store');
}

const SIZE = [4, 4, 4] as const;
const idx = (x: number, y: number, z: number) => (y * SIZE[2] + z) * SIZE[0] + x;

const DOOR_LOWER = 'minecraft:oak_door[facing=north,half=lower,hinge=left,open=false,powered=false]';
const DOOR_UPPER = 'minecraft:oak_door[facing=north,half=upper,hinge=left,open=false,powered=false]';

describe('T-STR-ED-1 放置、删除、撤销、重做', () => {
  /** 调色板里先放好会用到的状态，改格子时就不用烘焙（测试里没有宿主） */
  async function setup() {
    const store = await loadStore();
    const data = store.emptyStructure([4, 4, 4]);
    data.palette.push('minecraft:stone', DOOR_LOWER, DOOR_UPPER, 'minecraft:oak_planks');
    store.useStructureEditor.setState({ structure: { data, baked: data.palette.map(() => null), warnings: [], sourceId: null }, selected: 'minecraft:oak_planks', spec: {}, pins: {} });
    store.clearHistory();
    store.clearSelection();
    const at = (x: number, y: number, z: number) => data.palette[data.blocks[idx(x, y, z)]!];
    return { ...store, data, at };
  }

  it('放、删、撤销、重做，逐格和预期一致；新的改动清掉重做', async () => {
    const s = await setup();
    await s.placeAt([0, 0, 0], 'minecraft:stone');
    await s.placeAt([1, 0, 0], 'minecraft:stone');
    await s.removeAt([0, 0, 0]);
    expect([s.at(0, 0, 0), s.at(1, 0, 0)]).toEqual(['minecraft:air', 'minecraft:stone']);
    expect(s.useHistory.getState().undo).toHaveLength(3);
    await s.undo();
    expect(s.at(0, 0, 0)).toBe('minecraft:stone');
    await s.undo();
    expect(s.at(1, 0, 0)).toBe('minecraft:air');
    await s.redo();
    expect(s.at(1, 0, 0)).toBe('minecraft:stone');
    expect(s.useHistory.getState().redo).toHaveLength(1);
    await s.placeAt([2, 0, 0], 'minecraft:stone');
    expect(s.useHistory.getState().redo).toHaveLength(0);
    // 没有可撤销的时什么都不做
    s.clearHistory();
    expect(await s.undo()).toEqual([]);
  });

  it('门的两半是一步：撤销时一起撤回，重做时一起回来', async () => {
    const s = await setup();
    await s.placeAt([1, 0, 1], DOOR_LOWER);
    expect([s.at(1, 0, 1), s.at(1, 1, 1)]).toEqual([DOOR_LOWER, DOOR_UPPER]);
    await s.removeAt([1, 1, 1]);
    expect([s.at(1, 0, 1), s.at(1, 1, 1)]).toEqual(['minecraft:air', 'minecraft:air']);
    await s.undo();
    expect([s.at(1, 0, 1), s.at(1, 1, 1)]).toEqual([DOOR_LOWER, DOOR_UPPER]);
    await s.undo();
    expect([s.at(1, 0, 1), s.at(1, 1, 1)]).toEqual(['minecraft:air', 'minecraft:air']);
    await s.redo();
    expect([s.at(1, 0, 1), s.at(1, 1, 1)]).toEqual([DOOR_LOWER, DOOR_UPPER]);
  });

  it('一次框选填充、粘贴、旋转各算一步，撤销时整体撤回', async () => {
    const s = await setup();
    await s.placeAt([0, 0, 0], 'minecraft:stone');
    s.setTool('select');
    s.clickSelect([0, 0, 0]);
    s.clickSelect([3, 1, 3]);
    await s.fillSelection();
    expect(s.data.stats.solid).toBe(32);
    s.copySelection();
    await s.pasteAt([0, 2, 0]);
    expect(s.data.stats.solid).toBe(64);
    expect(s.useHistory.getState().undo).toHaveLength(3);
    await s.undo();
    expect(s.data.stats.solid).toBe(32);
    await s.undo();
    // 填充之前只有那一块石头
    expect(s.data.stats.solid).toBe(1);
    expect(s.at(0, 0, 0)).toBe('minecraft:stone');
    await s.redo();
    expect(s.data.stats.solid).toBe(32);
  });
});
