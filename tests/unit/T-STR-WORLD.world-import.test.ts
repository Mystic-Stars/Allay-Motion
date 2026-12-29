// 从存档导入一块区域（docs/structures.md 第 15 节）。存档全由脚本现拼。
import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, readdir, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { deflateSync } from 'node:zlib';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ChunkError, decodeLz4Blocks, readWorldChunk, xxHash32 } from '../../packages/assets/src';
import { UserStructureStore } from '../../apps/desktop/src/main/resources/structures';
import { decompress, dimensionOf } from '../../apps/desktop/src/main/resources/world-source';
import { WorldService } from '../../apps/desktop/src/main/resources/worlds';
import { boxOf, countByName, parseCoordinate, startAt, toBlock, visibleTiles, zoomAt } from '../../apps/desktop/src/renderer/features/world-import/view';
import { overLimit, TILE_BLOCKS, WorldBoxRequestSchema, type OpenWorldResult, type WorldSummary } from '../../apps/desktop/src/shared/worlds';
import { byte, compound, gz, int, list, long, str, writeNbt, type W } from './helpers/nbt-writer';
import { worldClimate } from '../../apps/desktop/src/renderer/features/world-import/environment';
import { writeZip } from './helpers/resource-fixtures';
import { chunkNbt, COMPRESS, levelDat, lz4, regionsOf, type Blocks, type ChunkOptions } from './helpers/world-fixtures';

let dir: string;
let service: WorldService;
let store: UserStructureStore;
beforeEach(async () => {
  dir = await mkdtemp(join(process.cwd(), '.world-'));
  store = new UserStructureStore(join(dir, 'library'));
  service = new WorldService(store);
});
afterEach(async () => {
  await service.close();
  await rm(dir, { recursive: true, force: true });
});

const put = async (files: Record<string, Uint8Array>, root = 'save') => {
  for (const [name, data] of Object.entries(files)) {
    await mkdir(dirname(join(dir, root, name)), { recursive: true });
    await writeFile(join(dir, root, name), data);
  }
  return join(dir, root);
};
/** blocks 碰到的区块都写出来 */
const region = (blocks: Blocks, type: number | ((cx: number, cz: number) => number) = 2, options: ChunkOptions = {}) => {
  const at = new Set(Object.keys(blocks).map((k) => k.split(',').map((v) => Number(v) >> 4)).map(([x, , z]) => `${x},${z}`));
  return regionsOf([...at].map((k) => {
    const [x, z] = k.split(',').map(Number) as [number, number];
    const how = typeof type === 'number' ? type : type(x, z);
    return { x, z, type: how, data: COMPRESS[how]!(chunkNbt(x, z, blocks, options)) };
  }));
};
const under = (prefix: string, files: Record<string, Uint8Array>) => Object.fromEntries(Object.entries(files).map(([k, v]) => [`${prefix}/${k}`, v]));
const opened = (r: OpenWorldResult) => {
  if (!('ok' in r) || !r.ok) throw new Error(JSON.stringify(r));
  return r;
};
const inspected = async (min: [number, number, number], max: [number, number, number], world: string, save = 0, dimension = 0): Promise<WorldSummary> => {
  const r = await service.inspect({ world, save, dimension, min, max });
  if (!r.ok) throw new Error(r.error);
  return r;
};
/** 导入后按世界坐标读回来 */
const imported = async (min: [number, number, number], max: [number, number, number], world: string) => {
  const r = await service.import({ world, save: 0, dimension: 0, min, max }, '车厢');
  if (!r.ok) throw new Error(r.error);
  const raw = (await store.readRaw(r.structure.id))!;
  const { decodeStructureFile } = await import('../../apps/desktop/src/main/resources/structures');
  const data = decodeStructureFile(raw.bytes, { id: r.structure.id, name: raw.info.name });
  return { info: r.structure, data, at: (x: number, y: number, z: number) => data.palette[data.blocks[((y - min[1]) * data.size[2] + (z - min[2])) * data.size[0] + (x - min[0])]!] };
};

describe('T-STR-WORLD-1 区块格式', () => {
  it.each([
    ['1.18 以后', {}],
    ['1.16–1.17', { old: true }],
    ['1.13–1.15，下标跨 long', { old: true, spans: true }],
  ] as [string, ChunkOptions][])('%s：4 到 12 位的调色板都读得对', (_name, options) => {
    for (const padding of [0, 14, 15, 30, 31, 200, 600, 3000]) {
      const blocks: Blocks = { '-1,-64,-1': 'minecraft:stone', '-16,-49,-16': 'minecraft:oak_stairs[facing=east,half=top]', '-3,5,-9': 'test:lamp' };
      const chunk = readWorldChunk(chunkNbt(-1, -1, blocks, { ...options, padding }), -1, -1);
      expect(chunk.sections.map((s) => s.y)).toEqual([-4, 0]);
      const read = (x: number, y: number, z: number) => {
        const s = chunk.sections.find((v) => v.y === y >> 4)!;
        return s.palette[s.cells![((y & 15) * 16 + (z & 15)) * 16 + (x & 15)]!];
      };
      expect(read(-1, -64, -1)).toEqual({ name: 'minecraft:stone', props: {} });
      expect(read(-16, -49, -16)).toEqual({ name: 'minecraft:oak_stairs', props: { facing: 'east', half: 'top' } });
      expect(read(-3, 5, -9)?.name).toBe('test:lamp');
      expect(chunk.sections[0]!.cells!.reduce((n, c) => n + (c ? 1 : 0), 0)).toBe(2);
    }
  });

  it('只解要的高度；旧版本、坐标对不上、下标越界、NBT 坏了各有原因', () => {
    const blocks: Blocks = { '0,0,0': 'minecraft:stone', '0,100,0': 'minecraft:dirt' };
    expect(readWorldChunk(chunkNbt(0, 0, blocks), 0, 0, 90, 110).sections.map((s) => s.y)).toEqual([6]);
    const reason = (bytes: Uint8Array) => {
      try {
        readWorldChunk(bytes, 0, 0);
      } catch (err) {
        return err instanceof ChunkError ? err.reason : String(err);
      }
      return null;
    };
    expect(reason(chunkNbt(0, 0, blocks, { dataVersion: 1343 }))).toBe('old-version');
    expect(reason(chunkNbt(0, 0, blocks, { at: [1, 0] }))).toBe('damaged');
    expect(reason(chunkNbt(0, 0, blocks).subarray(0, 300))).toBe('damaged');
    expect(reason(Uint8Array.from([...Array.from({ length: 700 }, () => [10, 0, 0]).flat()]))).toBe('damaged');
  });
});

describe('T-STR-WORLD-2 区块压缩', () => {
  it('xxHash32 和公开的对照值一致；LZ4 的引用可以和自己重叠', () => {
    const text = (s: string) => new TextEncoder().encode(s);
    expect(xxHash32(text(''), 0)).toBe(0x02cc5d05);
    expect(xxHash32(text('abc'), 0)).toBe(0x32d153ff);
    expect(xxHash32(text('Nobody inspects the spammish repetition'), 0)).toBe(0xe2293b2f);
    const plain = text('abcabcabcabcz');
    const packed = [0x35, 97, 98, 99, 3, 0, 0x10, 122];
    const one = lz4(plain);
    const head = Buffer.from(one.subarray(0, 21));
    head.writeInt32LE(packed.length, 9);
    expect(new TextDecoder().decode(decodeLz4Blocks(Uint8Array.from([...head, ...packed]), 100))).toBe('abcabcabcabcz');
    expect(() => decodeLz4Blocks(one, 12)).toThrow(expect.objectContaining({ reason: 'too-large' }) as Error);
    expect(() => decodeLz4Blocks(lz4(plain, 2 ** 30), 2 ** 31)).toThrow(expect.objectContaining({ reason: 'damaged' }) as Error);
    const flipped = one.slice();
    flipped[25]! ^= 1;
    expect(() => decodeLz4Blocks(flipped, 100)).toThrow(expect.objectContaining({ reason: 'damaged' }) as Error);
  });

  it('解压超过上限就停；不认识的方式说明原因', async () => {
    const bomb = new Uint8Array(1 << 20);
    for (const type of [1, 2]) await expect(decompress(COMPRESS[type]!(bomb), type, 1000)).rejects.toMatchObject({ reason: 'too-large' });
    await expect(decompress(Uint8Array.from([1, 2, 3]), 2)).rejects.toMatchObject({ reason: 'damaged' });
    await expect(decompress(new Uint8Array(4), 127)).rejects.toMatchObject({ reason: 'compression' });
  });

  it('四种压缩和单独存放的 .mcc 导入后一样', async () => {
    const blocks: Blocks = {};
    for (let i = 0; i < 5; i++) blocks[`${i * 16 + 3},70,8`] = `test:block_${i}`;
    const files = region(blocks, (cx) => (cx % 4) + 1);
    // 最后一块换成 .mcc
    const big = { x: 4, z: 0, type: 2, data: new Uint8Array(), external: true };
    const all = regionsOf([...[0, 1, 2, 3].map((x) => ({ x, z: 0, type: x + 1, data: COMPRESS[x + 1]!(chunkNbt(x, 0, blocks)) })), big]);
    expect(Object.keys(all)).toEqual(Object.keys(files));
    const w = opened(await service.open(await put({ 'level.dat': levelDat('A', [0, 0]), ...under('region', all), 'region/c.4.0.mcc': deflateSync(chunkNbt(4, 0, blocks)) })));
    const s = await inspected([0, 70, 8], [79, 70, 8], w.world);
    expect(s.bad).toEqual([]);
    expect(s.states.map((v) => v.state)).toEqual([0, 1, 2, 3, 4].map((i) => `test:block_${i}`));
  });
});

describe('T-STR-WORLD-3 取一块区域', () => {
  it('T-STR-WORLD-BIOME-2 读取环境并按需套用：统一色板不改缓存，原配色重复导入得到相同 ID', async () => {
    const data = writeNbt(compound({ DataVersion: int(4000), xPos: int(0), zPos: int(0), sections: list([compound({
      Y: byte(4), block_states: compound({ palette: list([compound({ Name: str('minecraft:grass_block') })]) }),
      biomes: compound({ palette: list([str('minecraft:snowy_plains')]) }),
    })]) }));
    const w = opened(await service.open(await put({
      'level.dat': gz(writeNbt(compound({ Data: compound({ DayTime: long(36000n), raining: byte(1) }) }))),
      ...under('region', regionsOf([{ x: 0, z: 0, type: 2, data: deflateSync(data) }])),
    })));
    const min: [number, number, number] = [3, 64, 0], max: [number, number, number] = [8, 64, 0];
    const summary = await inspected(min, max, w.world);
    expect(summary.biomes).toEqual([{ name: 'minecraft:snowy_plains', count: 6 }]);
    const save = w.saves[0]!;
    expect(worldClimate(save, 'minecraft:overworld', summary)).toEqual({ dimension: 'overworld', worldTime: { start: 12000, speed: 0 }, climate: { biome: 'snowy_plains', strength: 1, weather: 'snow' } });
    expect(worldClimate(save, 'minecraft:the_end', summary)?.climate?.weather).toBe('clear');
    expect(worldClimate(save, 'test:sky', summary)).toBeNull();
    expect(worldClimate(save, 'minecraft:overworld', summary, 'swamp')?.climate).toMatchObject({ biome: 'swamp', weather: 'rain' });
    const tile = await service.tile({ world: w.world, save: 0, dimension: 0, x: 0, z: 0, minY: 64, maxY: 64 });
    expect(tile?.climates?.[0]).toBeGreaterThan(0);
    const initial = await imported(min, max, w.world);
    const override = await service.import({ world: w.world, save: 0, dimension: 0, min, max, tint: 'swamp' }, '车厢');
    if (!override.ok) throw new Error(override.error);
    const raw = (await store.readRaw(override.structure.id))!;
    const { decodeStructureFile } = await import('../../apps/desktop/src/main/resources/structures');
    expect(decodeStructureFile(raw.bytes, { id: override.structure.id, name: '车厢' }).biomes?.palette).toEqual(['minecraft:swamp']);
    expect(override.structure.id).not.toBe(initial.info.id);
    expect((await imported(min, max, w.world)).info.id).toBe(initial.info.id);
    expect(initial.data.biomes?.palette).toEqual(['minecraft:snowy_plains']);
  });
  it('跨区块、跨区域、负坐标：每格都在原来的位置，存进结构库后读回来一样，存档一个字节没变', async () => {
    const blocks: Blocks = {};
    // 围着 (0,0) 的四个区域各放一串，再加几个远端的
    for (let x = -20; x <= 20; x++) blocks[`${x},${-60 + Math.abs(x)},${x}`] = x < 0 ? 'minecraft:stone' : `minecraft:oak_log[axis=${x % 2 ? 'x' : 'z'}]`;
    blocks['-513,10,-1'] = 'test:far';
    const root = await put({ 'level.dat': levelDat('我的世界', [5, -7]), ...under('region', region(blocks)) });
    const digest = async () => {
      const h = createHash('sha256');
      for (const f of (await readdir(root, { recursive: true })).sort()) h.update(f).update(await readFile(join(root, f)).catch(() => ''));
      return h.digest('hex');
    };
    const before = await digest();
    const w = opened(await service.open(root));
    expect(w.saves).toMatchObject([{ name: '我的世界', version: '1.21.1', spawn: [5, -7], dimensions: [{ id: 'minecraft:overworld' }] }]);
    expect(w.saves[0]!.dimensions[0]!.regions).toHaveLength(3);
    const min: [number, number, number] = [-520, -64, -20];
    const max: [number, number, number] = [20, 20, 20];
    const s = await inspected(min, max, w.world);
    expect(s).toMatchObject({ size: [541, 85, 41], solid: 42, bad: [], unknown: 0 });
    expect(s.missing).toBeGreaterThan(0);
    const got = await imported(min, max, w.world);
    expect(got.info).toMatchObject({ name: '车厢', size: [541, 85, 41], solid: 42 });
    for (const [k, state] of Object.entries(blocks)) expect(got.at(...(k.split(',').map(Number) as [number, number, number])), k).toBe(state);
    // 同一块再导入一次是同一条
    expect((await imported(min, max, w.world)).info.id).toBe(got.info.id);
    expect(await store.list()).toHaveLength(1);
    expect(await digest()).toBe(before);
  });

  it('坏的区块说明是哪个、为什么，别的照样导入', async () => {
    const blocks: Blocks = Object.fromEntries([0, 1, 2, 3, 4, 5].map((i) => [`${i * 16},64,0`, 'minecraft:stone']));
    const chunk = (x: number, type: number, data = COMPRESS[type]?.(chunkNbt(x, 0, blocks)) ?? new Uint8Array(8)) => ({ x, z: 0, type, data });
    const good = chunk(1, 2);
    const files = regionsOf([chunk(0, 2), { ...good, data: good.data.slice(0, 40) }, chunk(2, 9), { ...chunk(3, 2), external: true }, { ...chunk(4, 2), data: deflateSync(chunkNbt(4, 0, blocks, { dataVersion: 1000 })) }, chunk(5, 2)]);
    // 区域文件被截断：最后一个区块只剩一半
    const file = files['r.0.0.mca']!;
    const w = opened(await service.open(await put(under('region', { 'r.0.0.mca': file.subarray(0, file.length - 4090), 'r.1.0.mca': Buffer.alloc(0), 'r.2.0.mca': Buffer.alloc(100, 1) }))));
    const s = await inspected([0, 64, 0], [1100, 64, 0].map((v, i) => (i === 0 ? 1023 : v)) as [number, number, number], w.world);
    expect(s.bad).toEqual([
      { x: 1, z: 0, reason: 'damaged' },
      { x: 2, z: 0, reason: 'compression' },
      { x: 3, z: 0, reason: 'damaged' },
      { x: 4, z: 0, reason: 'old-version' },
      { x: 5, z: 0, reason: 'damaged' },
    ]);
    expect(s).toMatchObject({ solid: 1, missing: 58, chunks: 64 });
    expect((await inspected([1024, 64, 0], [1039, 64, 0], w.world)).bad).toEqual([{ x: 64, z: 0, reason: 'damaged' }]);
  });

  it('看不见的方块另外列出；认不出的计数；告示牌的字留下，箱子里的东西不留', async () => {
    const blocks: Blocks = { '0,0,0': 'minecraft:barrier', '1,0,0': 'minecraft:barrier', '2,0,0': 'minecraft:light[level=3]', '3,0,0': 'minecraft:cave_air', '4,0,0': 'Bad Name!', '5,0,0': 'minecraft:oak_sign[rotation=0]', '6,0,0': 'minecraft:chest[facing=north]' };
    const at = (x: number, id: string, more: Record<string, W>) => compound({ x: int(x), y: int(0), z: int(0), id: str(id), ...more });
    const entities = [at(5, 'minecraft:sign', { front_text: compound({ messages: list([str('"你好"'), str('""'), str('""'), str('""')]) }) }), at(6, 'minecraft:chest', { Items: list([compound({ id: str('minecraft:diamond') })]) }), at(99, 'minecraft:sign', {})];
    const w = opened(await service.open(await put(under('region', region(blocks, 2, { entities })))));
    const s = await inspected([0, 0, 0], [6, 0, 0], w.world);
    expect(s).toMatchObject({ solid: 2, unknown: 1, hidden: [{ name: 'minecraft:barrier', count: 2 }, { name: 'minecraft:light', count: 1 }] });
    const got = await imported([0, 0, 0], [6, 0, 0], w.world);
    expect(JSON.stringify(got.data.blockEntities)).toContain('你好');
    expect(JSON.stringify(got.data)).not.toContain('diamond');
  });

  it('超过结构的上限时直接拒绝，不去读；关掉以后不能再用', async () => {
    const w = opened(await service.open(await put(under('region', region({ '0,0,0': 'minecraft:stone' })))));
    const at = { world: w.world, save: 0, dimension: 0 };
    for (const max of [[1024, 0, 0], [511, 255, 511]] as [number, number, number][]) {
      expect(await service.inspect({ ...at, min: [0, 0, 0], max })).toEqual({ ok: false, error: 'too-large' });
      expect(await service.import({ ...at, min: [0, 0, 0], max }, 'x')).toEqual({ ok: false, error: 'too-large' });
    }
    expect(overLimit([1025, 300, 300])).toEqual({ axes: ['x'], volume: 1025 * 300 * 300 });
    expect(overLimit([256, 256, 256])).toBeNull();
    await service.close(w.world);
    expect(await service.inspect({ ...at, min: [0, 0, 0], max: [1, 1, 1] })).toEqual({ ok: false, error: 'closed' });
    expect(await service.tile({ ...at, x: 0, z: 0, minY: 0, maxY: 1 })).toBeNull();
    expect(WorldBoxRequestSchema.safeParse({ ...at, min: [0, 0, 0], max: [-1, 0, 0] }).success).toBe(false);
  });
});

describe('T-STR-WORLD-4 找存档和维度', () => {
  it('维度按目录认：旧写法、26.1 起的写法、模组和数据包的', () => {
    expect(dimensionOf('world/region')).toEqual({ root: 'world', id: 'minecraft:overworld' });
    expect(dimensionOf('region')).toEqual({ root: '', id: 'minecraft:overworld' });
    expect(dimensionOf('a/b/DIM-1/region')).toEqual({ root: 'a/b', id: 'minecraft:the_nether' });
    expect(dimensionOf('DIM1/region')).toEqual({ root: '', id: 'minecraft:the_end' });
    expect(dimensionOf('w/dimensions/minecraft/overworld/region')).toEqual({ root: 'w', id: 'minecraft:overworld' });
    expect(dimensionOf('dimensions/mod/sky/high/region')).toEqual({ root: '', id: 'mod:sky/high' });
    expect(dimensionOf('w/entities')).toBeNull();
  });

  const stone = region({ '0,64,0': 'minecraft:stone' });
  const files = { 'server/world/level.dat': levelDat('车站', [0, 0]), ...under('server/world/region', stone), ...under('server/world/dimensions/train/yard/region', region({ '-1,3,-1': 'train:hull' })), ...under('server/world/DIM-1/region', stone), ...under('server/world/entities', stone), 'server/mods/a.jar': new Uint8Array(3) };
  it.each(['folder', 'zip'])('%s：存档在子目录里也找得到，自定义维度读得出', async (kind) => {
    const root = await put(files);
    const zip = join(dir, 'pack.zip');
    if (kind === 'zip') writeZip(zip, Object.entries(files).map(([name, data]) => ({ name, data })));
    const w = opened(await service.open(kind === 'zip' ? zip : root));
    expect(w.saves).toEqual([{ name: '车站', version: '1.21.1', spawn: [0, 0], dimensions: [{ id: 'minecraft:overworld', regions: [[0, 0]] }, { id: 'minecraft:the_nether', regions: [[0, 0]] }, { id: 'train:yard', regions: [[-1, -1]] }] }]);
    expect(JSON.stringify(w)).not.toContain(dir.slice(-8));
    expect((await inspected([-1, 3, -1], [-1, 3, -1], w.world, 0, 2)).states).toEqual([{ state: 'train:hull', count: 1 }]);
  });

  it('不是存档、坏的 zip 各有原因；不跟着符号链接走', async () => {
    expect(await service.open(join(dir, 'none'))).toEqual({ ok: false, error: 'not-found' });
    expect(await service.open(await put({ 'a.txt': new Uint8Array(1) }, 'plain'))).toEqual({ ok: false, error: 'not-found' });
    await writeFile(join(dir, 'bad.zip'), 'nope');
    expect(await service.open(join(dir, 'bad.zip'))).toEqual({ ok: false, error: 'damaged' });
    const real = await put(under('region', stone), 'real');
    await mkdir(join(dir, 'linked'));
    await symlink(real, join(dir, 'linked', 'world'), 'junction');
    expect(await service.open(join(dir, 'linked'))).toEqual({ ok: false, error: 'not-found' });
  });
});

describe('T-STR-WORLD-5 俯视图', () => {
  it('每列取高度范围内最高的看得见的方块；没有的留空', async () => {
    const blocks: Blocks = { '-1,60,-1': 'minecraft:stone', '-1,90,-1': 'minecraft:glass', '-1,95,-1': 'minecraft:barrier', '-128,-64,-128': 'minecraft:bedrock' };
    const w = opened(await service.open(await put(under('region', region(blocks)))));
    const tile = async (maxY: number) => {
      const r = (await service.tile({ world: w.world, save: 0, dimension: 0, x: -1, z: -1, minY: -64, maxY }))!;
      return [0, TILE_BLOCKS * TILE_BLOCKS - 1, 5].map((i) => (r.cells[i] ? [r.names[r.cells[i]! - 1], r.heights[i]] : null));
    };
    expect(await tile(319)).toEqual([['minecraft:bedrock', -64], ['minecraft:glass', 90], null]);
    expect(await tile(80)).toEqual([['minecraft:bedrock', -64], ['minecraft:stone', 60], null]);
  });

  it('缩放以光标为准；只挑看得到、又有地形的块，中间的先读；太远时不读', () => {
    const view = { x: 100, z: -50, scale: 1 };
    const at = toBlock(view, 800, 600, 700, 100);
    const near = zoomAt(view, 800, 600, 700, 100, 4);
    expect(toBlock(near, 800, 600, 700, 100).map((v) => Math.round(v * 1e6) / 1e6)).toEqual(at);
    const regions = new Set(['0,0', '-1,-1']);
    const tiles = visibleTiles({ x: 0, z: 0, scale: 1 }, 512, 512, regions);
    expect(tiles).toHaveLength(8);
    expect(tiles.slice(0, 2).map(String).sort()).toEqual(['-1,-1', '0,0']);
    expect(visibleTiles({ x: 0, z: 0, scale: 0.1 }, 512, 512, regions)).toEqual([]);
    expect(startAt([3, 43], [[0, 0]])).toEqual([3, 43]);
    expect(startAt([9999, 0], [[-1, 0], [0, 0], [1, 0]])).toEqual([256, 256]);
  });

  it('两个角谁大谁小都行；填错或没填全没有范围；同一种方块合成一行', () => {
    expect(boxOf({ x1: '5', x2: '-3', y1: '70', y2: '60', z1: '−1', z2: '4' })).toEqual({ min: [-3, 60, -1], max: [5, 70, 4] });
    for (const bad of ['', '1.5', 'a', '99999999']) expect(boxOf({ x1: bad, x2: '1', y1: '1', y2: '1', z1: '1', z2: '1' }), bad).toBeNull();
    expect(parseCoordinate(' -12 ')).toBe(-12);
    expect(countByName([{ state: 'a:b[x=1]', count: 2 }, { state: 'a:c', count: 3 }, { state: 'a:b[x=2]', count: 4 }])).toEqual([{ name: 'a:b', count: 6 }, { name: 'a:c', count: 3 }]);
  });
});
