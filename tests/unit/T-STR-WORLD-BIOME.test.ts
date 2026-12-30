// 虚构存档。所有区块、群系与方块数据由测试自己拼，仓库里没有游戏文件。
import { describe, expect, it } from 'vitest';
import {
  BIOME_CLIMATES, BIOME_KEY, StructureDataSchema, WorldBoxReader, bakeBlockStates, biomePreset, chunkSurface, cropBiomes, encodeLitematicV6, encodeSpongeV3, encodeStructureNbt, parseStructure,
  readLevelInfo, readWorldChunk, validBiomeGrid, type WorldBox,
} from '../../packages/assets/src';
import { planStructureMesh } from '../../packages/engine/src/structure-mesh';
import { WorldBoxRequestSchema } from '../../apps/desktop/src/shared/worlds';
import { SaveStructureRequestSchema } from '../../apps/desktop/src/shared/structures';
import { byte, bytes, compound, int, ints, list, long, longs, str, writeNbt } from './helpers/nbt-writer';
import { pack } from './helpers/world-fixtures';

const names = ['minecraft:plains', 'minecraft:swamp', 'minecraft:desert', 'minecraft:jungle', 'mod:sky'];
const palette = list([compound({ Name: str('minecraft:grass_block') })]);
const chunk = (ids: string[], data: bigint[], x = -1) => writeNbt(compound({
  DataVersion: int(4000), xPos: int(x), zPos: int(-1),
  sections: list([compound({
    Y: byte(-1), block_states: compound({ palette }),
    biomes: compound({ palette: list(ids.map(str)), ...(data.length ? { data: longs(data) } : {}) }),
  })]),
}));
const id = 'user:' + '2'.repeat(32);
const area = (box: WorldBox, ids = names, data = pack(Array.from({ length: 64 }, (_, i) => i % names.length), 3, false)) => {
  const reader = new WorldBoxReader(box);
  reader.add(readWorldChunk(chunk(ids, data), -1, -1));
  const result = reader.finish('tiny');
  result.data.id = id;
  return result;
};

describe('T-STR-WORLD-BIOME 选区保留群系', () => {
  it('3 位打包包括跨过低 32 位的格子和每个 long 末端的填充，负坐标和俯视图取样对应', () => {
    const values = Array.from({ length: 64 }, (_, i) => i % names.length);
    const c = readWorldChunk(chunk(names, pack(values, 3, false)), -1, -1);
    expect(c.sections[0]!.biomes).toEqual(values.map((i) => names[i]));
    const found: string[] = [];
    chunkSurface(c, -16, -1, (x, z, _y, _block, biome) => {
      if (x % 4 === 0 && z % 4 === 0) found.push(biome!);
    });
    expect(found).toEqual(values.slice(48).map((i) => names[i]));
    const { data, biomes } = area({ min: [-13, -16, -16], max: [-8, -16, -16] });
    expect(data.biomes).toEqual({ offset: [3, 0, 0], palette: names.slice(0, 3), cells: Uint8Array.of(1, 2, 3) });
    expect(biomes).toEqual([{ name: names[1], count: 4 }, { name: names[0], count: 1 }, { name: names[2], count: 1 }]);
    expect(cropBiomes(data.biomes!, data.size, [2, 0, 0], [4, 1, 1])).toEqual({ ...data.biomes!, offset: [1, 0, 0], cells: Uint8Array.of(2, 3) });
  });

  it('三种结构格式可往返，原文件无群系时没有多余字段；无效的扩展不会吞掉方块', () => {
    const box: WorldBox = { min: [-13, -11, -9], max: [-1, -1, -1] };
    const { data } = area(box);
    expect(StructureDataSchema.safeParse(data).success).toBe(true);
    for (const file of [encodeStructureNbt(data), encodeLitematicV6(data, 4000, 0), encodeSpongeV3(data, 4000)]) {
      const saved = parseStructure(file, { id, name: 'test' });
      expect(saved.biomes).toEqual(data.biomes);
      expect(saved.stats.solid).toBe(data.stats.solid);
    }
    expect(area(box, names, [0n]).data.biomes).toBeUndefined();
    expect(area(box, ['bad name'], []).data.biomes).toBeUndefined();
    expect(area(box, ['test:forest'], []).data.biomes!.palette).toEqual(['test:forest']);
    const invalid = writeNbt(compound({
      size: list([int(1), int(1), int(1)]), palette, blocks: list([compound({ pos: list([int(0), int(0), int(0)]), state: int(0) })]),
      [BIOME_KEY]: compound({ offset: ints([0, 0, 0]), palette: list([str(names[0]!)]), cells: bytes(Uint8Array.of(3)) }),
    }));
    const loaded = parseStructure(invalid, { id, name: 'test' });
    expect(loaded.biomes).toBeUndefined();
    expect(loaded.stats.solid).toBe(1);
  });

  it('换群系仅影响着色面，不改几何；没有颜色定义的群系沿用缺省色', async () => {
    const { data } = area({ min: [-16, -16, -16], max: [-9, -16, -16] });
    const { blocks } = await bakeBlockStates(data.palette, async () => null);
    const renderOf = () => 'opaque' as const;
    const current = planStructureMesh(data, blocks, { renderOf });
    const plain = planStructureMesh({ ...data, biomes: undefined }, blocks, { renderOf });
    expect(current.triangles).toBe(plain.triangles);
    expect(current.groups.map((g) => g.positions)).toEqual(plain.groups.map((g) => g.positions));
    expect(current.groups.map((g) => g.colors)).not.toEqual(plain.groups.map((g) => g.colors));
    expect(biomePreset('test:swamp')).toBeUndefined();
    expect(biomePreset('minecraft:mangrove_swamp')).toBe('swamp');
    expect(BIOME_CLIMATES.plains.colors.water).not.toEqual(BIOME_CLIMATES.swamp.colors.water);
  });

  it('IPC 拒绝错位网格、越界下标和非法覆盖值；时刻按整日取模，天气按存档中正在生效的值', () => {
    const { data } = area({ min: [-16, -16, -16], max: [-16, -16, -16] });
    const { size, palette: p, blocks, biomes, dataVersion } = data;
    const save = { size, palette: p, blocks, biomes, dataVersion, name: 'test', order: null };
    expect(SaveStructureRequestSchema.safeParse(save).success).toBe(true);
    expect(SaveStructureRequestSchema.safeParse({ ...save, biomes: { ...biomes, cells: Uint8Array.of(2) } }).success).toBe(false);
    expect(validBiomeGrid({ size, biomes: { ...biomes!, cells: new Uint8Array(2) } })).toBe(false);
    const req = { world: 'd95b33be-d8c8-47c8-bfaf-56fcd85b169c', save: 0, dimension: 0, min: [0, 0, 0], max: [1, 1, 1] };
    expect(WorldBoxRequestSchema.safeParse({ ...req, tint: 'swamp' }).success).toBe(true);
    expect(WorldBoxRequestSchema.safeParse({ ...req, tint: '../../x' }).success).toBe(false);
    expect(readLevelInfo(writeNbt(compound({ Data: compound({ DayTime: long(48005n), raining: byte(1), thundering: byte(1) }) })))).toMatchObject({ dayTime: 5, weather: 'thunder' });
  });
});
