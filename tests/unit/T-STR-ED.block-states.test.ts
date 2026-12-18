// 结构编辑器第 3 步（docs/structures.md 13.3、13.5 的 T-STR-ED-6）：方块状态的属性表、默认值、放置规则、手动定下的值；
// 方块面板的组内顺序（照创造模式物品栏）和格子视图的排法。方块状态 JSON 是测试里手写的。
import { describe, expect, it } from 'vitest';
import { compareCreative, type PaletteRow } from '../../apps/desktop/src/renderer/features/structure-editor/blocks';
import { autoProps, defaultProps, dirOfNormal, horizontalLook, nearestLook, placementState, propSpecFromBlockstate, stateString } from '../../apps/desktop/src/renderer/features/structure-editor/states';

// BlockPalette.tsx 会引入 React 和宿主模块：只取纯函数 toLines，按需动态引入并给最小的桩
async function loadToLines() {
  (globalThis as { window?: unknown }).window ??= { allay: {} };
  return (await import('../../apps/desktop/src/renderer/features/structure-editor/BlockPalette')).toLines;
}

const STAIRS = propSpecFromBlockstate({
  variants: Object.fromEntries(['east', 'north', 'south', 'west'].flatMap((f) => ['bottom', 'top'].flatMap((h) => ['inner_left', 'straight'].map((s) => [`facing=${f},half=${h},shape=${s}`, { model: 'x' }])))),
});
const LOG = propSpecFromBlockstate({ variants: { 'axis=x': { model: 'a' }, 'axis=y': { model: 'b' }, 'axis=z': { model: 'c' } } });
const SLAB = propSpecFromBlockstate({ variants: { 'type=bottom': { model: 'a' }, 'type=double': { model: 'b' }, 'type=top': { model: 'c' } } });
const FURNACE = propSpecFromBlockstate({ variants: Object.fromEntries(['east', 'north', 'south', 'west'].flatMap((f) => ['false', 'true'].map((l) => [`facing=${f},lit=${l}`, { model: 'x' }]))) });
const PISTON = propSpecFromBlockstate({ variants: Object.fromEntries(['down', 'east', 'north', 'south', 'up', 'west'].map((f) => [`extended=false,facing=${f}`, { model: 'x' }])) });
const BUTTON = propSpecFromBlockstate({ variants: Object.fromEntries(['ceiling', 'floor', 'wall'].flatMap((fa) => ['east', 'north', 'south', 'west'].map((f) => [`face=${fa},facing=${f},powered=false`, { model: 'x' }]))) });
const WALL = propSpecFromBlockstate({ multipart: [{ when: { up: 'true' }, apply: { model: 'p' } }, { when: { north: 'low|tall' }, apply: { model: 's' } }] });

/** 从南边、略高处往北看 */
const LOOK_NORTH: [number, number, number] = [0, -0.4, -1];

describe('T-STR-ED-6 属性表与默认值', () => {
  it('从 variants 的键和 multipart 的 when 收集属性和值', () => {
    expect(STAIRS).toEqual({ facing: ['east', 'north', 'south', 'west'], half: ['bottom', 'top'], shape: ['inner_left', 'straight'] });
    expect(WALL).toEqual({ up: ['true', 'false'], north: ['low', 'tall'] });
    expect(propSpecFromBlockstate({ variants: { '': { model: 'x' } } })).toEqual({});
    expect(propSpecFromBlockstate(null)).toEqual({});
  });

  it('默认值：常见默认值表里有的用它，否则取第一个；墙默认有柱子', () => {
    expect(defaultProps(STAIRS)).toEqual({ facing: 'north', half: 'bottom', shape: 'straight' });
    expect(defaultProps(LOG)).toEqual({ axis: 'y' });
    expect(defaultProps(WALL, 'stone_wall')).toMatchObject({ up: 'true' });
    expect(stateString('minecraft:oak_stairs', { half: 'top', facing: 'east' })).toBe('minecraft:oak_stairs[facing=east,half=top]');
  });

  it('方向的换算', () => {
    expect(dirOfNormal([0, 1, 0])).toBe('up');
    expect(dirOfNormal([-1, 0, 0])).toBe('west');
    expect(horizontalLook(LOOK_NORTH)).toBe('north');
    expect(nearestLook([0, -1, -0.2])).toBe('down');
  });
});

describe('T-STR-ED-6 放置规则（照游戏）', () => {
  it('楼梯：朝向和玩家面朝的方向一样；点在顶面上是下半，点在侧面上半是上半，点在底面上是上半', () => {
    expect(autoProps('minecraft:oak_stairs', STAIRS, { normal: [0, 1, 0], hitY: 1, look: LOOK_NORTH })).toEqual({ facing: 'north', half: 'bottom' });
    expect(autoProps('minecraft:oak_stairs', STAIRS, { normal: [0, 0, 1], hitY: 0.8, look: LOOK_NORTH })).toEqual({ facing: 'north', half: 'top' });
    expect(autoProps('minecraft:oak_stairs', STAIRS, { normal: [0, -1, 0], hitY: 0, look: [1, 0.3, 0] })).toEqual({ facing: 'east', half: 'top' });
  });

  it('原木：轴向是点到的面的轴', () => {
    expect(autoProps('minecraft:oak_log', LOG, { normal: [0, 1, 0], hitY: 1, look: LOOK_NORTH })).toEqual({ axis: 'y' });
    expect(autoProps('minecraft:oak_log', LOG, { normal: [1, 0, 0], hitY: 0.5, look: LOOK_NORTH })).toEqual({ axis: 'x' });
    expect(autoProps('minecraft:oak_log', LOG, { normal: [0, 0, -1], hitY: 0.5, look: LOOK_NORTH })).toEqual({ axis: 'z' });
  });

  it('台阶：上下半同楼梯', () => {
    expect(autoProps('minecraft:oak_slab', SLAB, { normal: [0, 1, 0], hitY: 1, look: LOOK_NORTH })).toEqual({ type: 'bottom' });
    expect(autoProps('minecraft:oak_slab', SLAB, { normal: [1, 0, 0], hitY: 0.7, look: LOOK_NORTH })).toEqual({ type: 'top' });
  });

  it('熔炉正面朝着玩家；活塞朝着玩家（含上下）；按钮贴在点到的面上', () => {
    expect(autoProps('minecraft:furnace', FURNACE, { normal: [0, 1, 0], hitY: 1, look: LOOK_NORTH })).toEqual({ facing: 'south' });
    expect(autoProps('minecraft:piston', PISTON, { normal: [0, 1, 0], hitY: 1, look: [0, -1, -0.1] })).toEqual({ facing: 'up' });
    expect(autoProps('minecraft:piston', PISTON, { normal: [0, 1, 0], hitY: 1, look: LOOK_NORTH })).toEqual({ facing: 'south' });
    expect(autoProps('minecraft:stone_button', BUTTON, { normal: [1, 0, 0], hitY: 0.5, look: LOOK_NORTH })).toEqual({ face: 'wall', facing: 'east' });
    expect(autoProps('minecraft:stone_button', BUTTON, { normal: [0, 1, 0], hitY: 1, look: LOOK_NORTH })).toEqual({ face: 'floor', facing: 'north' });
  });

  it('面板里手动定下的值优先，不合法的忽略；没定的仍按规则', () => {
    const ctx = { normal: [0, 1, 0] as [number, number, number], hitY: 1, look: LOOK_NORTH };
    expect(placementState('minecraft:oak_stairs', STAIRS, ctx, {})).toBe('minecraft:oak_stairs[facing=north,half=bottom,shape=straight]');
    expect(placementState('minecraft:oak_stairs', STAIRS, ctx, { half: 'top', shape: 'inner_left' })).toBe('minecraft:oak_stairs[facing=north,half=top,shape=inner_left]');
    expect(placementState('minecraft:oak_stairs', STAIRS, ctx, { facing: 'sideways' })).toBe('minecraft:oak_stairs[facing=north,half=bottom,shape=straight]');
    expect(placementState('minecraft:stone', {}, ctx, {})).toBe('minecraft:stone');
  });
});

describe('方块面板：组内按创造模式物品栏的顺序、格子视图', () => {
  it('同一种材料的一套放在一起；木材按橡木、云杉、白桦……；砖的本体和楼梯、台阶在一起；颜色按物品栏顺序', () => {
    const ids = ['minecraft:acacia_planks', 'minecraft:oak_stairs', 'minecraft:birch_planks', 'minecraft:oak_planks', 'minecraft:spruce_log', 'minecraft:oak_log', 'minecraft:stripped_oak_log', 'minecraft:oak_slab', 'minecraft:spruce_planks'];
    expect([...ids].sort(compareCreative)).toEqual(['minecraft:oak_log', 'minecraft:stripped_oak_log', 'minecraft:oak_planks', 'minecraft:oak_stairs', 'minecraft:oak_slab', 'minecraft:spruce_log', 'minecraft:spruce_planks', 'minecraft:birch_planks', 'minecraft:acacia_planks']);
    const stone = ['minecraft:stone_brick_wall', 'minecraft:stone_brick_slab', 'minecraft:stone_bricks', 'minecraft:stone_brick_stairs', 'minecraft:andesite'];
    expect([...stone].sort(compareCreative)).toEqual(['minecraft:andesite', 'minecraft:stone_bricks', 'minecraft:stone_brick_stairs', 'minecraft:stone_brick_slab', 'minecraft:stone_brick_wall']);
    const dyed = ['minecraft:red_wool', 'minecraft:white_concrete', 'minecraft:black_wool', 'minecraft:white_wool', 'minecraft:light_gray_wool'];
    expect([...dyed].sort(compareCreative)).toEqual(['minecraft:white_wool', 'minecraft:light_gray_wool', 'minecraft:black_wool', 'minecraft:red_wool', 'minecraft:white_concrete']);
  });

  it('格子视图：每组按列数切成几排，标题行不变；列表视图一块一行', async () => {
    const toLines = await loadToLines();
    const b = (id: string) => ({ id, zh: id, en: id });
    const rows: PaletteRow[] = [{ kind: 'header', key: 'building', count: 5 }, ...['a', 'b', 'c', 'd', 'e'].map((x): PaletteRow => ({ kind: 'block', block: b(x) })), { kind: 'header', key: 'natural', count: 1 }, { kind: 'block', block: b('f') }];
    const grid = toLines(rows, 'grid', 2);
    expect(grid.map((l) => (l.kind === 'header' ? l.row.key : l.kind === 'cells' ? l.blocks.map((x) => x.id).join('') : l.block.id))).toEqual(['building', 'ab', 'cd', 'e', 'natural', 'f']);
    expect(toLines(rows, 'list', 2)).toHaveLength(rows.length);
  });
});
