// T-STR（docs/structures.md 11）：NBT 读取器和三种结构格式的解析。夹具全部由 helpers/nbt-writer.ts 现拼。
// - T-STR-NBT-1/2 读取器：全部标签读回、修订版 UTF-8；坏文件抛 NbtError、不卡死
// - T-STR-VAN-1 原版 .nbt：稀疏 blocks、多套调色板、jigsaw 的 final_state、隐藏方块
// - T-STR-LIT-1/2 Litematica：负尺寸、区域重叠；两种位打包按数组长度认
// - T-STR-SCH-1/2 Sponge v2、v3；方块状态字符串的规范化
// - T-STR-LIM-1 上限
import { describe, expect, it } from 'vitest';
import {
  canonicalBlockState,
  detectPacking,
  litematicBits,
  NbtError,
  parseBlockState,
  parseStructure,
  readNbt,
  StructureDataSchema,
  StructureError,
  unpackBits,
  vanillaStructureId,
  vanillaStructurePath,
  type NbtCompound,
  type NbtList,
  type NbtLongArray,
  type StructureData,
} from '../../packages/assets/src/index';
import { byte, bytes, compound, double, float, int, ints, litematic, long, longs, list, modifiedUtf8, packBits, short, sponge, str, vanillaNbt, writeNbt } from './helpers/nbt-writer';

const meta = { id: 'user:0123456789abcdef0123456789abcdef', name: 'fixture' };

/** (x, y, z) 处的方块状态 */
function at(s: StructureData, x: number, y: number, z: number): string {
  const [X, , Z] = s.size;
  return s.palette[s.blocks[(y * Z + z) * X + x]!]!;
}

describe('T-STR-NBT-1 全部标签读回', () => {
  it('13 种标签、空列表、嵌套复合、中文和 U+0000、补充平面字符', () => {
    const text = '试炼\u0000密室🧱';
    const file = writeNbt(
      compound([
        ['b', byte(-5)],
        ['s', short(-300)],
        ['i', int(-70000)],
        ['l', long(-(2n ** 40n) - 3n)],
        ['f', float(1.5)],
        ['d', double(-2.25)],
        ['ba', bytes(Int8Array.from([1, -2, 3]))],
        ['str', str(text)],
        ['emptyList', list([], 0)],
        ['nested', compound({ inner: compound({ x: int(1) }) })],
        ['ia', ints([1, -1, 2147483647])],
        ['la', longs([1n, -1n, 2n ** 62n + 5n])],
        ['lst', list([str('a'), str('b')])],
      ]),
      'root',
    );
    const r = readNbt(file);
    expect(r.name).toBe('root');
    expect(r.trailing).toBe(0);
    const v = r.value;
    expect([...v.keys()]).toEqual(['b', 's', 'i', 'l', 'f', 'd', 'ba', 'str', 'emptyList', 'nested', 'ia', 'la', 'lst']);
    expect(v.get('b')).toBe(-5);
    expect(v.get('s')).toBe(-300);
    expect(v.get('i')).toBe(-70000);
    expect(v.get('l')).toBe(-(2n ** 40n) - 3n);
    expect(v.get('f')).toBe(1.5);
    expect(v.get('d')).toBe(-2.25);
    expect([...(v.get('ba') as Int8Array)]).toEqual([1, -2, 3]);
    expect(v.get('str')).toBe(text);
    expect((v.get('emptyList') as NbtList).items).toEqual([]);
    expect(((v.get('nested') as NbtCompound).get('inner') as NbtCompound).get('x')).toBe(1);
    expect([...(v.get('ia') as Int32Array)]).toEqual([1, -1, 2147483647]);
    const la = v.get('la') as NbtLongArray;
    const asBig = (k: number) => (BigInt(la.hi[k]!) << 32n) | BigInt(la.lo[k]!);
    expect([asBig(0), asBig(1), asBig(2)]).toEqual([1n, -1n, 2n ** 62n + 5n]);
    expect((v.get('lst') as NbtList).items).toEqual(['a', 'b']);
    // U+0000 写成 C0 80
    expect(modifiedUtf8('\u0000')).toEqual([0xc0, 0x80]);
  });
});

describe('T-STR-NBT-2 坏文件', () => {
  const good = writeNbt(compound({ a: list([int(1), int(2)]), s: str('hello') }));

  it('每个位置截断都抛 NbtError', () => {
    for (let n = 0; n < good.length; n++) expect(() => readNbt(good.subarray(0, n))).toThrow(NbtError);
  });

  it('声明的长度超过剩余字节：不分配超大内存', () => {
    const f = Uint8Array.from([10, 0, 0, 12, 0, 1, 0x61, 0x7f, 0xff, 0xff, 0xff, 0]);
    expect(() => readNbt(f)).toThrow(/超过了剩余的字节/);
    const g = Uint8Array.from([10, 0, 0, 9, 0, 1, 0x61, 10, 0x7f, 0xff, 0xff, 0xff, 0]);
    expect(() => readNbt(g)).toThrow(NbtError);
  });

  it('嵌套 65 层、未知标签号、负长度、根不是复合标签', () => {
    let deep = compound({});
    for (let i = 0; i < 65; i++) deep = compound({ x: deep });
    expect(() => readNbt(writeNbt(deep))).toThrow(/嵌套超过/);
    expect(() => readNbt(Uint8Array.from([10, 0, 0, 13, 0, 1, 0x61, 0]))).toThrow(/未知的标签号/);
    expect(() => readNbt(Uint8Array.from([10, 0, 0, 7, 0, 1, 0x61, 0xff, 0xff, 0xff, 0xff, 0]))).toThrow(/负数/);
    expect(() => readNbt(Uint8Array.from([8, 0, 0, 0, 0]))).toThrow(/根不是复合标签/);
  });

  it('节点数上限', () => {
    const f = writeNbt(compound({ l: list(Array.from({ length: 100 }, (_, i) => int(i))) }));
    expect(() => readNbt(f, { maxNodes: 50 })).toThrow(/节点数/);
  });
});

describe('T-STR-VAN-1 原版结构 .nbt', () => {
  const palette = [{ Name: 'minecraft:stone' }, { Name: 'minecraft:oak_stairs', Properties: { half: 'bottom', facing: 'east' } }, { Name: 'minecraft:jigsaw' }, { Name: 'minecraft:structure_void' }, { Name: 'minecraft:structure_block' }, { Name: 'minecraft:air' }];
  const file = vanillaNbt({
    size: [3, 2, 2],
    palette,
    blocks: [
      { pos: [0, 0, 0], state: 0 },
      { pos: [1, 0, 0], state: 1 },
      { pos: [2, 0, 0], state: 2, nbt: { final_state: str('minecraft:air') } },
      { pos: [0, 1, 1], state: 2, nbt: { final_state: str('minecraft:stone_bricks') } },
      { pos: [1, 1, 1], state: 3 },
      { pos: [2, 1, 1], state: 4, nbt: { mode: str('DATA') } },
      { pos: [5, 0, 0], state: 0 },
      { pos: [0, 0, 1], state: 99 },
    ],
    entities: 2,
  });

  it('稀疏 blocks 展开成稠密数组，隐藏方块换成空气，jigsaw 换成 final_state', () => {
    const s = parseStructure(file, { id: 'minecraft:test/a', name: 'a' });
    expect(StructureDataSchema.safeParse(s).success).toBe(true);
    expect(s.size).toEqual([3, 2, 2]);
    expect(s.palette[0]).toBe('minecraft:air');
    expect(at(s, 0, 0, 0)).toBe('minecraft:stone');
    expect(at(s, 1, 0, 0)).toBe('minecraft:oak_stairs[facing=east,half=bottom]');
    expect(at(s, 2, 0, 0)).toBe('minecraft:air');
    expect(at(s, 0, 1, 1)).toBe('minecraft:stone_bricks');
    expect(at(s, 1, 1, 1)).toBe('minecraft:air');
    expect(at(s, 2, 1, 1)).toBe('minecraft:air');
    expect(at(s, 0, 0, 1)).toBe('minecraft:air');
    expect(s.stats).toEqual({ solid: 3, distinctStates: 3 });
    expect(s.dataVersion).toBe(4790);
    expect(s.blocks).toBeInstanceOf(Uint16Array);
    const w = s.warnings.join('\n');
    expect(w).toMatch(/隐藏了 2 个 minecraft:jigsaw/);
    expect(w).toMatch(/隐藏了 1 个 minecraft:structure_void/);
    expect(w).toMatch(/隐藏了 1 个 minecraft:structure_block/);
    expect(w).toMatch(/跳过了 2 个/);
    expect(w).toMatch(/忽略了 2 个实体/);
  });

  it('T-STR-VAN-2 26.4 的新键（id、properties）和旧键读出来完全一样，单套、多套调色板都是', () => {
    const blocks = [{ pos: [0, 0, 0] as [number, number, number], state: 0 }, { pos: [1, 0, 0] as [number, number, number], state: 1 }, { pos: [2, 0, 0] as [number, number, number], state: 2, nbt: { final_state: str('minecraft:stone_bricks') } }];
    for (const pal of [{ palette }, { palettes: [palette, [{ Name: 'minecraft:dirt' }]] }]) {
      const [before, after] = [false, true].map((newKeys) => parseStructure(vanillaNbt({ size: [3, 1, 1], ...pal, blocks, newKeys }), meta));
      expect(after).toEqual(before);
      expect(at(after!, 1, 0, 0)).toBe('minecraft:oak_stairs[facing=east,half=bottom]');
      expect(after!.stats).toEqual({ solid: 3, distinctStates: 3 });
    }
  });

  it('T-STR-VAN-3 认不出的调色板项当空气，但要数出来并警告', () => {
    const blocks = [0, 1, 0].map((state, x) => ({ pos: [x, 0, 0] as [number, number, number], state }));
    const s = parseStructure(vanillaNbt({ size: [3, 1, 1], palette: [{ Name: '不是方块' }, { Name: 'minecraft:stone' }], blocks }), meta);
    expect(s.stats).toEqual({ solid: 1, distinctStates: 1, unknown: 2 });
    expect(s.warnings[0]).toMatch(/有 2 个方块认不出/);
    expect(StructureDataSchema.safeParse(s).success).toBe(true);
  });

  it('多套调色板取第 1 套并警告', () => {
    const f = vanillaNbt({ size: [1, 1, 1], palettes: [[{ Name: 'minecraft:oak_planks' }], [{ Name: 'minecraft:spruce_planks' }]], blocks: [{ pos: [0, 0, 0], state: 0 }] });
    const s = parseStructure(f, meta);
    expect(at(s, 0, 0, 0)).toBe('minecraft:oak_planks');
    expect(s.warnings.join()).toMatch(/2 套调色板/);
  });

  it('原版结构 ID 和 jar 条目名互转，不合法的拒绝', () => {
    expect(vanillaStructurePath('minecraft:trial_chambers/chamber/chamber_1')).toBe('data/minecraft/structure/trial_chambers/chamber/chamber_1.nbt');
    expect(vanillaStructureId('data/minecraft/structure/village/plains/houses/plains_small_house_1.nbt')).toBe('minecraft:village/plains/houses/plains_small_house_1');
    for (const bad of ['minecraft:../x', 'minecraft:a/../b', 'minecraft:A', 'minecraft:a//b', 'other:a', 'minecraft:a/.hidden', 'user:abc']) expect(vanillaStructurePath(bad)).toBeNull();
    expect(vanillaStructureId('data/minecraft/recipe/x.json')).toBeNull();
    expect(vanillaStructureId('data/minecraft/structure/x.json')).toBeNull();
  });
});

describe('T-STR-LIT-1 Litematica：负尺寸、区域重叠', () => {
  it('两个区域合并，负尺寸往负方向延伸，重叠处后面的胜出', () => {
    const pal = [{ Name: 'minecraft:air' }, { Name: 'minecraft:stone' }, { Name: 'minecraft:glass' }];
    // 区域 A：原点 (0,0,0)，尺寸 2×1×1，两格都是石头
    // 区域 B：原点 (1,0,0)，尺寸 -2×1×1（占 x = 0..1），左边玻璃、右边空气
    const file = litematic({
      regions: [
        { name: 'A', pos: [0, 0, 0], size: [2, 1, 1], palette: pal, values: [1, 1] },
        { name: 'B', pos: [1, 0, 0], size: [-2, 1, 1], palette: pal, values: [2, 0] },
        { name: 'C', pos: [0, 2, -1], size: [1, 1, 1], palette: pal, values: [1] },
      ],
      name: '城堡',
    });
    const s = parseStructure(file, meta);
    expect(s.format).toBe('litematic');
    expect(s.name).toBe('城堡');
    expect(s.size).toEqual([2, 3, 2]);
    // C 在 z = -1，平移后整体 z + 1
    expect(at(s, 0, 0, 1)).toBe('minecraft:glass');
    expect(at(s, 1, 0, 1)).toBe('minecraft:stone');
    expect(at(s, 0, 2, 0)).toBe('minecraft:stone');
    expect(at(s, 0, 0, 0)).toBe('minecraft:air');
    expect(s.warnings.join()).toMatch(/区域重叠/);
    expect(StructureDataSchema.safeParse(s).success).toBe(true);
  });
});

describe('T-STR-LIT-2 两种位打包', () => {
  it.each([2, 3, 5, 7, 16])('%i 位：紧密打包和不跨 long 都读对', (bits) => {
    const volume = 16 * 16 * 8;
    const values = Array.from({ length: volume }, (_, i) => (i * 7919) % Math.min(1 << bits, 40));
    for (const packing of ['tight', 'padded'] as const) {
      const longsArr = packBits(values, bits, packing);
      const hi = Int32Array.from(longsArr.map((x) => Number(BigInt.asIntN(32, x >> 32n))));
      const lo = Uint32Array.from(longsArr.map((x) => Number(BigInt.asUintN(32, x))));
      const detected = detectPacking(volume, bits, longsArr.length);
      // 64 能被位数整除时两种写法一样，认成哪种都对
      if (64 % bits !== 0) expect(detected).toBe(packing);
      expect([...unpackBits(hi, lo, bits, volume, detected!)]).toEqual(values);
    }
  });

  it('整个文件：不跨 long 的 3 位数据', () => {
    const pal = [{ Name: 'minecraft:air' }, ...Array.from({ length: 6 }, (_, i) => ({ Name: `minecraft:block_${i}` }))];
    expect(litematicBits(pal.length)).toBe(3);
    const values = Array.from({ length: 4 * 4 * 4 }, (_, i) => i % 7);
    const s = parseStructure(litematic({ regions: [{ name: 'r', pos: [0, 0, 0], size: [4, 4, 4], palette: pal, values, packing: 'padded' }] }), meta);
    expect(at(s, 1, 0, 0)).toBe('minecraft:block_0');
    expect(at(s, 2, 3, 3)).toBe('minecraft:block_5');
    expect(at(s, 3, 3, 3)).toBe('minecraft:air');
    expect(s.warnings.join()).not.toMatch(/认不出位打包/);
  });

  it('旧导出带 padded 标记时，即使两种布局等长也能读对跨界处', () => {
    const palette = [{ Name: 'minecraft:air' }, ...Array.from({ length: 5 }, (_, i) => ({ Name: `test:b${i}` }))];
    const values = new Array<number>(22).fill(0);
    values[21] = 5;
    const bytes = litematic({ legacyPaddedMarker: true, regions: [{ name: 'r', pos: [0, 0, 0], size: [22, 1, 1], palette, values, packing: 'padded' }] });
    const s = parseStructure(bytes, meta);
    expect(at(s, 21, 0, 0)).toBe('test:b4');
    expect(s.warnings).toEqual([]);
  });

  it('体积小、两种长度恰好相等时按紧密打包读并警告', () => {
    const pal = [{ Name: 'minecraft:air' }, ...Array.from({ length: 100 }, (_, i) => ({ Name: `minecraft:b${i}` }))];
    expect(litematicBits(pal.length)).toBe(7);
    const values = Array.from({ length: 105 }, (_, i) => i % 101);
    const s = parseStructure(litematic({ regions: [{ name: 'r', pos: [0, 0, 0], size: [7, 5, 3], palette: pal, values }] }), meta);
    // 游戏改了键以后，Litematica 存的调色板会跟着变
    expect(parseStructure(litematic({ newKeys: true, regions: [{ name: 'r', pos: [0, 0, 0], size: [7, 5, 3], palette: pal, values }] }), meta)).toEqual(s);
    expect(at(s, 6, 4, 2)).toBe(`minecraft:b${(104 % 101) - 1}`);
    expect(s.warnings.join()).toMatch(/认不出位打包/);
  });

  it('数组长度两种都对不上时拒绝', () => {
    const pal = [{ Name: 'minecraft:air' }, { Name: 'minecraft:stone' }, { Name: 'minecraft:dirt' }, { Name: 'minecraft:sand' }, { Name: 'minecraft:clay' }];
    const file = litematic({ regions: [{ name: 'r', pos: [0, 0, 0], size: [10, 10, 10], palette: pal, values: Array.from({ length: 900 }, () => 1) }] });
    expect(() => parseStructure(file, meta)).toThrow(StructureError);
  });
});

describe('T-STR-SCH-1 Sponge v2、v3', () => {
  const palette = { 'minecraft:air': 7, 'oak_stairs[half=bottom, facing=north]': 300, 'minecraft:stone': 2 };
  const values = [7, 300, 2, 300, 7, 2];

  it.each([2, 3] as const)('v%i 读对：调色板值不连续、变长整数跨 2 字节', (version) => {
    const s = parseStructure(sponge({ version, size: [3, 2, 1], palette, values }), meta);
    expect(s.format).toBe('schem');
    expect(s.size).toEqual([3, 2, 1]);
    expect(at(s, 0, 0, 0)).toBe('minecraft:air');
    expect(at(s, 1, 0, 0)).toBe('minecraft:oak_stairs[facing=north,half=bottom]');
    expect(at(s, 2, 0, 0)).toBe('minecraft:stone');
    expect(at(s, 0, 1, 0)).toBe('minecraft:oak_stairs[facing=north,half=bottom]');
    expect(s.stats.solid).toBe(4);
  });

  it('Width 大于 32767 按无符号读（随后因超过每边上限被拒）', () => {
    expect(() => parseStructure(sponge({ version: 2, size: [40000, 1, 1], palette, values: [] }), meta)).toThrow(/每边最多/);
  });

  it('项数不等于体积时拒绝', () => {
    expect(() => parseStructure(sponge({ version: 3, size: [3, 2, 1], palette, values: values.slice(1) }), meta)).toThrow(/短/);
    expect(() => parseStructure(sponge({ version: 3, size: [3, 2, 1], palette, values: [...values, 2] }), meta)).toThrow(/长/);
  });
});

describe('T-STR-SCH-2 方块状态字符串', () => {
  it('缺命名空间、属性乱序、带空格、大写', () => {
    const s = parseBlockState(' Oak_Stairs[ waterlogged=false , facing = east ] ')!;
    expect(canonicalBlockState(s)).toBe('minecraft:oak_stairs[facing=east,waterlogged=false]');
    expect(canonicalBlockState(parseBlockState('minecraft:stone[]')!)).toBe('minecraft:stone');
    expect(canonicalBlockState(parseBlockState('mymod:fancy_block')!)).toBe('mymod:fancy_block');
    for (const bad of ['', 'a b', 'stone[facing]', 'stone[facing=east', 'stone[a=b=c]', '../x']) expect(parseBlockState(bad)).toBeNull();
  });
});

describe('T-STR-LIM-1 上限', () => {
  it('每边、体积、空结构、认不出的格式、坏 NBT', () => {
    const big = vanillaNbt({ size: [2000, 1, 1], palette: [{ Name: 'minecraft:stone' }], blocks: [] });
    expect(() => parseStructure(big, meta)).toThrow(expect.objectContaining({ reason: 'too-large' }));
    const vol = vanillaNbt({ size: [512, 512, 512], palette: [{ Name: 'minecraft:stone' }], blocks: [] });
    expect(() => parseStructure(vol, meta)).toThrow(expect.objectContaining({ reason: 'too-large' }));
    const zero = vanillaNbt({ size: [0, 1, 1], palette: [{ Name: 'minecraft:stone' }], blocks: [] });
    expect(() => parseStructure(zero, meta)).toThrow(expect.objectContaining({ reason: 'corrupt' }));
    expect(() => parseStructure(writeNbt(compound({ foo: int(1) })), meta)).toThrow(expect.objectContaining({ reason: 'unsupported' }));
    expect(() => parseStructure(Uint8Array.from([1, 2, 3]), meta)).toThrow(expect.objectContaining({ reason: 'corrupt' }));
  });

  it('区域数上限', () => {
    const pal = [{ Name: 'minecraft:air' }, { Name: 'minecraft:stone' }];
    const regions = Array.from({ length: 257 }, (_, i) => ({ name: `r${i}`, pos: [i, 0, 0] as [number, number, number], size: [1, 1, 1] as [number, number, number], palette: pal, values: [1] }));
    expect(() => parseStructure(litematic({ regions }), meta)).toThrow(expect.objectContaining({ reason: 'too-large' }));
  });

  it('StructureDataSchema 拦下长度不对、下标越界、palette[0] 不是空气', () => {
    const s = parseStructure(vanillaNbt({ size: [1, 1, 2], palette: [{ Name: 'minecraft:stone' }], blocks: [{ pos: [0, 0, 0], state: 0 }] }), meta);
    expect(StructureDataSchema.safeParse(s).success).toBe(true);
    expect(StructureDataSchema.safeParse({ ...s, blocks: new Uint16Array(3) }).success).toBe(false);
    expect(StructureDataSchema.safeParse({ ...s, blocks: Uint16Array.from([0, 9]) }).success).toBe(false);
    expect(StructureDataSchema.safeParse({ ...s, palette: ['minecraft:stone', 'minecraft:air'] }).success).toBe(false);
    expect(StructureDataSchema.safeParse({ ...s, id: 'minecraft:../x' }).success).toBe(false);
  });
});
