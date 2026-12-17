// T-STR-ED-4、9：在内存中核对交换格式的标签、位序和稠密网格；夹具全部现拼。
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { StructureService, UserStructureStore } from '../../apps/desktop/src/main/resources/structures';
import { AIR, BUILD_ORDER_KEY, encodeLitematicV6, encodeSpongeV3, nbtCompound, nbtList, nbtLongArray, parseStructure, readNbt, type StructureData } from '../../packages/assets/src/index';
import { packBits } from './helpers/nbt-writer';
import { IPC } from '../../apps/desktop/src/shared/ipc-channels';
import { IPC_ARGS } from '../../apps/desktop/src/shared/ipc-contract';

function fixture(count: number, size: [number, number, number]): StructureData {
  const palette = [AIR, ...Array.from({ length: count - 1 }, (_, i) => `test:block_${i}[axis=z]`)];
  const blocks = Uint16Array.from({ length: size[0] * size[1] * size[2] }, (_, i) => (i * 11 + 1) % count);
  return { formatVersion: 1, format: 'nbt', id: 'user:' + 'b'.repeat(32), name: '测试房间', size, palette, blocks, order: new Uint32Array(blocks.length).fill(17), dataVersion: 1234, stats: { solid: blocks.filter((v) => v !== 0).length, distinctStates: count - 1 }, warnings: [] };
}

describe('T-STR-ED-4 交换格式与已有读取器的往返', () => {
  for (const [name, encode] of [['schem', encodeSpongeV3], ['litematic', encodeLitematicV6]] as const) {
    it(`${name} 保留尺寸、完整调色板和逐格下标，省略搭建顺序`, () => {
      // 3 位和 5 位的两种布局长度不同；150 项调色板还覆盖 Sponge 的多字节 VarInt。
      for (const data of [fixture(7, [4, 4, 4]), fixture(24, [8, 4, 8]), fixture(150, [9, 3, 7]), fixture(1, [1, 1, 1])]) {
        const beforeExport = Date.now();
        const bytes = encode(data, 1234);
        const { value: root, name: rootName, trailing } = readNbt(bytes);
        expect(rootName).toBe('');
        expect(trailing).toBe(0);
        expect(Buffer.from(bytes).includes(Buffer.from(BUILD_ORDER_KEY))).toBe(false);
        if (name === 'schem') {
          const schematic = nbtCompound(root.get('Schematic'))!;
          expect(schematic.get('Version')).toBe(3);
          expect(nbtCompound(schematic.get('Blocks'))?.get('Data')).toBeInstanceOf(Int8Array);
        } else {
          expect(root.get('Version')).toBe(6);
          expect(root.get('SubVersion')).toBe(1);
          expect(root.get('MinecraftDataVersion')).toBe(1234);
          const [x, y, z] = data.size;
          const metadata = nbtCompound(root.get('Metadata'))!;
          expect(metadata.has('BlockStatePacking')).toBe(false);
          const created = metadata.get('TimeCreated');
          expect(created).toBeTypeOf('bigint');
          expect(created).toBeGreaterThanOrEqual(BigInt(beforeExport));
          expect(created).toBeLessThanOrEqual(BigInt(Date.now()));
          expect(Object.fromEntries(metadata)).toMatchObject({ Name: data.name, Author: '', Description: '', RegionCount: 1, TotalVolume: x * y * z, TotalBlocks: data.stats.solid, TimeModified: created });
          expect(Object.fromEntries(nbtCompound(metadata.get('EnclosingSize'))!)).toEqual({ x, y, z });
          const regions = nbtCompound(root.get('Regions'))!;
          expect(regions.size).toBe(1);
          const region = nbtCompound(regions.get('main'))!;
          expect(Object.fromEntries(nbtCompound(region.get('Position'))!)).toEqual({ x: 0, y: 0, z: 0 });
          expect(Object.fromEntries(nbtCompound(region.get('Size'))!)).toEqual({ x, y, z });
          const palette = nbtList(region.get('BlockStatePalette'))!;
          expect(palette.items).toHaveLength(data.palette.length);
          expect(nbtCompound(palette.items[0])?.get('Name')).toBe(AIR);
          for (const field of ['Entities', 'TileEntities', 'PendingBlockTicks', 'PendingFluidTicks']) expect(nbtList(region.get(field))?.items).toEqual([]);
          const longs = nbtLongArray(region.get('BlockStates'))!;
          const bits = Math.max(2, Math.ceil(Math.log2(data.palette.length)));
          expect(longs.length).toBe(Math.ceil((data.blocks.length * bits) / 64));
          const expected = packBits([...data.blocks], bits, 'tight');
          for (let k = 0; k < longs.length; k++) {
            expect((BigInt(longs.hi[k]!) << 32n) | BigInt(longs.lo[k]!)).toBe(expected[k]);
          }
        }
        const back = parseStructure(bytes, data);
        expect(back).toMatchObject({ format: name, dataVersion: 1234, size: data.size, palette: data.palette, warnings: [] });
        expect(back.blocks).toEqual(data.blocks);
        expect(back.order).toBeUndefined();
      }
    });
  }

  it('litematic 将 (1, 2, 1) 的三位下标 101 分到相邻两个 long，回读时还原', () => {
    const data = fixture(7, [4, 3, 2]);
    data.blocks.fill(0);
    data.blocks[(2 * 2 + 1) * 4 + 1] = 0b101;
    data.stats = { solid: 1, distinctStates: 1 };
    const bytes = encodeLitematicV6(data, 1234);
    const regions = nbtCompound(readNbt(bytes).value.get('Regions'))!;
    const longs = nbtLongArray(nbtCompound(regions.get('main'))?.get('BlockStates'))!;
    // 第 21 格占第 63–65 位。两种布局都是两个 long，必须看内容才能区分。
    expect([...longs.hi]).toEqual([-2147483648, 0]);
    expect([...longs.lo]).toEqual([0, 0b10]);
    const back = parseStructure(bytes, data);
    expect(back.blocks).toEqual(data.blocks);
    expect(back.warnings.join()).toMatch(/按紧密打包读/);
  });
});

it('T-STR-ED-9 导出只接受用户 ID 和格式，额外的路径一律拒绝', () => {
  const schema = IPC_ARGS[IPC.structures.export];
  const id = 'user:' + 'b'.repeat(32);
  for (const format of ['schem', 'litematic']) expect(schema.safeParse([id, format]).success).toBe(true);
  for (const args of [[id, 'schem', 'C:\\file.schem'], ['minecraft:house', 'schem'], ['../house', 'schem'], [id, 'nbt'], [{ id, format: 'schem', path: 'file' }]]) {
    expect(schema.safeParse(args).success).toBe(false);
  }
});

it('T-STR-ED-9 对话框取消和失效 ID 都不写文件，建议文件名清理路径分隔符', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'allay-struct-dialog-'));
  try {
    const svc = new StructureService(new UserStructureStore(dir), { vanillaStructures: () => ({ available: false, ids: [], gameVersion: null }), readVanillaStructure: async () => null });
    const saved = await svc.store.saveData({ ...fixture(3, [3, 1, 1]), name: '../room', order: null });
    if (!saved.ok) throw Error('save failed');
    const pick = vi.fn(async () => null);
    expect(await svc.exportFile(saved.structure.id, 'schem', pick)).toEqual({ canceled: true });
    expect(pick).toHaveBeenCalledWith('.._room.schem');
    expect(await svc.exportFile('user:' + 'e'.repeat(32), 'schem', pick)).toEqual({ ok: false, error: 'not-found' });
    expect(pick).toHaveBeenCalledTimes(1);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
