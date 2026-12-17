// 结构编辑器：两格的方块（门、床、高草、大型花、小型垂滴叶）放一半补另一半、删一半另一半跟着删。
import { describe, expect, it } from 'vitest';
import { partnerOf, placeCells, removeCells } from '../../apps/desktop/src/renderer/features/structure-editor/multiblock';
import { autoProps, blockPropSpec, placementState, propSpecFromBlockstate } from '../../apps/desktop/src/renderer/features/structure-editor/states';

const SIZE = [4, 4, 4] as const;
const idx = (x: number, y: number, z: number) => (y * SIZE[2] + z) * SIZE[0] + x;
/** 一个只读的格子表：cells 里没有的是空气 */
const grid = (cells: Record<number, string> = {}) => ({ size: SIZE, stateAt: (i: number) => cells[i] ?? null });

const DOOR_LOWER = 'minecraft:oak_door[facing=north,half=lower,hinge=left,open=false,powered=false]';
const DOOR_UPPER = 'minecraft:oak_door[facing=north,half=upper,hinge=left,open=false,powered=false]';

describe('两格的方块：另一半在哪、是什么', () => {
  it('half=lower/upper：门、高草、大型花、大型蕨、小型垂滴叶；上半在正上方', () => {
    expect(partnerOf(DOOR_LOWER)).toEqual({ offset: [0, 1, 0], state: DOOR_UPPER });
    expect(partnerOf(DOOR_UPPER)).toEqual({ offset: [0, -1, 0], state: DOOR_LOWER });
    expect(partnerOf('minecraft:tall_grass[half=lower]')).toEqual({ offset: [0, 1, 0], state: 'minecraft:tall_grass[half=upper]' });
    expect(partnerOf('minecraft:sunflower[half=lower]')?.state).toBe('minecraft:sunflower[half=upper]');
    expect(partnerOf('minecraft:large_fern[half=upper]')?.offset).toEqual([0, -1, 0]);
    expect(partnerOf('minecraft:small_dripleaf[facing=east,half=lower,waterlogged=false]')?.state).toBe('minecraft:small_dripleaf[facing=east,half=upper,waterlogged=false]');
  });

  it('床：床头在床脚往 facing 方向一格，四个朝向', () => {
    expect(partnerOf('minecraft:red_bed[facing=north,occupied=false,part=foot]')).toEqual({ offset: [0, 0, -1], state: 'minecraft:red_bed[facing=north,occupied=false,part=head]' });
    expect(partnerOf('minecraft:red_bed[facing=east,occupied=false,part=foot]')?.offset).toEqual([1, 0, 0]);
    expect(partnerOf('minecraft:red_bed[facing=south,occupied=false,part=foot]')?.offset).toEqual([0, 0, 1]);
    expect(partnerOf('minecraft:red_bed[facing=west,occupied=false,part=head]')).toEqual({ offset: [1, 0, 0], state: 'minecraft:red_bed[facing=west,occupied=false,part=foot]' });
  });

  it('楼梯、活板门、台阶（top/bottom）和普通方块不是两格的', () => {
    expect(partnerOf('minecraft:oak_stairs[facing=north,half=top,shape=straight]')).toBeNull();
    expect(partnerOf('minecraft:oak_trapdoor[facing=north,half=bottom,open=false]')).toBeNull();
    expect(partnerOf('minecraft:stone')).toBeNull();
  });

  it('放床时这一格是床脚', () => {
    const spec = propSpecFromBlockstate({ variants: Object.fromEntries(['east', 'north', 'south', 'west'].flatMap((f) => ['foot', 'head'].map((p) => [`facing=${f},part=${p}`, { model: 'x' }]))) });
    expect(autoProps('minecraft:red_bed', spec, { normal: [0, 1, 0], hitY: 1, look: [0, -0.4, -1] })).toEqual({ facing: 'north', part: 'foot' });
  });
});

describe('游戏用代码画的方块：方块状态文件里没有属性时按方块名补', () => {
  // 床、箱子、告示牌的方块状态文件只有一个 "" 变体（26.1.2 实测放下的床没有任何属性）
  const EMPTY = { variants: { '': { model: 'minecraft:block/bed' } } };
  it('床补上朝向、头脚：放下的是床脚，自动补上床头', () => {
    const spec = blockPropSpec('minecraft:red_bed', EMPTY);
    expect(spec.part).toEqual(['foot', 'head']);
    const state = placementState('minecraft:red_bed', spec, { normal: [0, 1, 0], hitY: 1, look: [0, -0.4, -1] }, {});
    expect(state).toBe('minecraft:red_bed[facing=north,occupied=false,part=foot]');
    expect(placeCells(grid(), [1, 0, 1], state)?.[1]).toEqual({ index: idx(1, 0, 0), state: 'minecraft:red_bed[facing=north,occupied=false,part=head]' });
  });
  it('告示牌、墙上的告示牌、箱子、头颅各有各的属性；文件里有的属性优先', () => {
    expect(Object.keys(blockPropSpec('minecraft:oak_sign', EMPTY))).toContain('rotation');
    expect(Object.keys(blockPropSpec('minecraft:oak_wall_sign', EMPTY))).toContain('facing');
    expect(blockPropSpec('minecraft:chest', EMPTY).type).toEqual(['single', 'left', 'right']);
    expect(Object.keys(blockPropSpec('minecraft:zombie_head', EMPTY))).toContain('rotation');
    expect(blockPropSpec('minecraft:stone', EMPTY)).toEqual({});
    expect(blockPropSpec('minecraft:red_bed', { variants: { 'facing=east,part=foot': { model: 'x' } } }).facing).toEqual(['east']);
  });
});

describe('放一半补另一半、删一半另一半跟着删', () => {
  it('放门：下半和上半一起放；上面有方块或出了范围就不放', () => {
    expect(placeCells(grid(), [1, 0, 1], DOOR_LOWER)).toEqual([
      { index: idx(1, 0, 1), state: DOOR_LOWER },
      { index: idx(1, 1, 1), state: DOOR_UPPER },
    ]);
    expect(placeCells(grid({ [idx(1, 1, 1)]: 'minecraft:stone' }), [1, 0, 1], DOOR_LOWER)).toBeNull();
    expect(placeCells(grid(), [1, 3, 1], DOOR_LOWER)).toBeNull();
    expect(placeCells(grid(), [1, 0, 1], 'minecraft:stone')).toEqual([{ index: idx(1, 0, 1), state: 'minecraft:stone' }]);
  });

  it('放床：床头在视线方向那一格；那里出了范围就不放', () => {
    const foot = 'minecraft:red_bed[facing=east,occupied=false,part=foot]';
    expect(placeCells(grid(), [1, 0, 1], foot)?.[1]).toEqual({ index: idx(2, 0, 1), state: 'minecraft:red_bed[facing=east,occupied=false,part=head]' });
    expect(placeCells(grid(), [3, 0, 1], foot)).toBeNull();
  });

  it('删门的上半或下半，另一半都跟着删；另一半不是同一个方块时不动它', () => {
    const cells = { [idx(1, 0, 1)]: DOOR_LOWER, [idx(1, 1, 1)]: DOOR_UPPER };
    expect(removeCells(grid(cells), [1, 1, 1]).map((c) => c.index)).toEqual([idx(1, 1, 1), idx(1, 0, 1)]);
    expect(removeCells(grid(cells), [1, 0, 1]).map((c) => c.index)).toEqual([idx(1, 0, 1), idx(1, 1, 1)]);
    // 导入的结构里另一半的其他属性可能不一样（open 不同）：仍然算
    const odd = { [idx(1, 0, 1)]: DOOR_LOWER, [idx(1, 1, 1)]: DOOR_UPPER.replace('open=false', 'open=true') };
    expect(removeCells(grid(odd), [1, 0, 1])).toHaveLength(2);
    const lone = { [idx(1, 0, 1)]: DOOR_LOWER, [idx(1, 1, 1)]: 'minecraft:stone' };
    expect(removeCells(grid(lone), [1, 0, 1])).toEqual([{ index: idx(1, 0, 1), state: null }]);
    const tall = { [idx(0, 0, 0)]: 'minecraft:tall_grass[half=lower]', [idx(0, 1, 0)]: 'minecraft:tall_grass[half=upper]' };
    expect(removeCells(grid(tall), [0, 1, 0])).toHaveLength(2);
  });
});
