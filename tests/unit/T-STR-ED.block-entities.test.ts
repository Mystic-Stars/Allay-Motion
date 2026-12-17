// 结构编辑器里的方块实体数据（旗帜图案、陶片、告示牌文字等，StructureData.blockEntities）：
// 改了方块的格子丢掉数据，撤销、重做带回来；复制粘贴、旋转、镜像跟着格子走；存之前裁剪时按新下标重编号。
import { describe, expect, it } from 'vitest';
import type { BlockEntityData } from '../../packages/assets/src/index';
import { copyBox, mirrorClip, pasteCells, rotateClip } from '../../apps/desktop/src/renderer/features/structure-editor/selection';

async function loadStore() {
  (globalThis as { window?: unknown }).window ??= { allay: {} };
  return import('../../apps/desktop/src/renderer/features/structure-editor/store');
}

const SIZE = [4, 4, 4] as const;
const idx = (x: number, y: number, z: number) => (y * SIZE[2] + z) * SIZE[0] + x;
const BANNER = 'minecraft:red_banner[rotation=0]';
const CREEPER: BlockEntityData = { kind: 'banner', patterns: [{ pattern: 'minecraft:creeper', color: 'black' }] };
const BORDER: BlockEntityData = { kind: 'banner', patterns: [{ pattern: 'minecraft:border', color: 'yellow' }] };

async function setup() {
  const store = await loadStore();
  const data = store.emptyStructure([...SIZE]);
  // 旋转后的旗帜也先放进调色板（测试里没有宿主，不烘焙）
  data.palette.push('minecraft:stone', BANNER, 'minecraft:red_banner[rotation=4]');
  data.blocks[idx(1, 0, 1)] = 2;
  data.blocks[idx(2, 0, 1)] = 2;
  data.stats.solid = 2;
  data.blockEntities = [
    { index: idx(1, 0, 1), data: CREEPER },
    { index: idx(2, 0, 1), data: BORDER },
  ];
  store.useStructureEditor.setState({ structure: { data, baked: data.palette.map(() => null), warnings: [], sourceId: null }, selected: 'minecraft:stone', spec: {}, pins: {} });
  store.clearHistory();
  store.clearSelection();
  const dataAt = (x: number, y: number, z: number) => data.blockEntities?.find((e) => e.index === idx(x, y, z))?.data ?? null;
  return { ...store, data, dataAt };
}

describe('T-STR-ED-BE 编辑器里的方块实体数据', () => {
  it('删掉或换掉方块：那一格的数据去掉；撤销带回来，重做再去掉；列表一直按下标递增', async () => {
    const s = await setup();
    await s.removeAt([1, 0, 1]);
    expect(s.dataAt(1, 0, 1)).toBeNull();
    expect(s.data.blockEntities).toEqual([{ index: idx(2, 0, 1), data: BORDER }]);
    await s.placeAt([2, 0, 1], 'minecraft:stone');
    expect(s.data.blockEntities).toBeUndefined();
    await s.undo();
    await s.undo();
    expect(s.data.blockEntities).toEqual([
      { index: idx(1, 0, 1), data: CREEPER },
      { index: idx(2, 0, 1), data: BORDER },
    ]);
    await s.redo();
    expect(s.dataAt(1, 0, 1)).toBeNull();
    expect(s.dataAt(2, 0, 1)).toEqual(BORDER);
    // 同样的方块再放一次（不改方块）：数据留着
    await s.placeAt([2, 0, 1], BANNER);
    expect(s.dataAt(2, 0, 1)).toEqual(BORDER);
  });

  it('复制粘贴：数据跟着贴过去；贴到同样的旗帜上也换数据（算一步）', async () => {
    const s = await setup();
    s.setTool('select');
    s.clickSelect([1, 0, 1]);
    s.clickSelect([1, 0, 1]);
    s.copySelection();
    await s.pasteAt([1, 2, 1]);
    expect(s.dataAt(1, 2, 1)).toEqual(CREEPER);
    await s.pasteAt([2, 0, 1]);
    expect(s.dataAt(2, 0, 1)).toEqual(CREEPER);
    await s.undo();
    expect(s.dataAt(2, 0, 1)).toEqual(BORDER);
  });

  it('原地旋转：数据跟着格子转到新位置，内容不变', async () => {
    const s = await setup();
    s.setTool('select');
    s.clickSelect([1, 0, 1]);
    s.clickSelect([2, 0, 2]);
    await s.transformSelection('rotate');
    // 2 × 2 顺时针转：(x, z) → (1 − z, x)，相对最小角 (1, 0, 1)
    expect(s.dataAt(2, 0, 1)).toEqual(CREEPER);
    expect(s.dataAt(2, 0, 2)).toEqual(BORDER);
    expect(s.dataAt(1, 0, 1)).toBeNull();
    expect(s.data.palette[s.data.blocks[idx(2, 0, 2)]!]).toBe('minecraft:red_banner[rotation=4]');
  });

  it('存之前裁剪：数据按裁剪后的下标重编号，按下标递增；没有数据时不带这个字段', async () => {
    const s = await setup();
    const c = s.cropToBlocks(s.data)!;
    expect(c.size).toEqual([2, 1, 1]);
    expect(c.blockEntities).toEqual([
      { index: 0, data: CREEPER },
      { index: 1, data: BORDER },
    ]);
    const plain = s.emptyStructure([2, 2, 2]);
    plain.palette.push('minecraft:stone');
    plain.blocks[0] = 1;
    expect('blockEntities' in s.cropToBlocks(plain)!).toBe(false);
  });
});

describe('T-STR-ED-BE 剪贴板', () => {
  const data = { size: [2, 1, 2] as [number, number, number], palette: ['minecraft:air', BANNER], blocks: Uint16Array.from([1, 0, 0, 1]), blockEntities: [{ index: 3, data: CREEPER }] };
  it('复制带上数据、旋转和镜像跟着格子走，粘贴给每格带 data；没有数据的剪贴板不写 entities', () => {
    const clip = copyBox(data, { min: [0, 0, 0], max: [1, 0, 1] });
    expect(clip.entities).toEqual([null, null, null, CREEPER]);
    // 顺时针：(1, 1) → (0, 1)
    expect(rotateClip(clip, 1).entities).toEqual([null, null, CREEPER, null]);
    expect(mirrorClip(clip, 'x').entities).toEqual([null, null, CREEPER, null]);
    expect(pasteCells([4, 1, 4], clip, [1, 0, 1]).filter((c) => c.data)).toEqual([{ index: 2 * 4 + 2, state: BANNER, data: CREEPER }]);
    expect(copyBox({ ...data, blockEntities: undefined }, { min: [0, 0, 0], max: [1, 0, 1] })).not.toHaveProperty('entities');
  });
});
