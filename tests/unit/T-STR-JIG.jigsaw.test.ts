import { mkdtemp, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { assembleJigsaw, parseJigsawPiece, parsePool, parseProcessors, type JigsawInputs, type JigsawOptions, type Point } from '../../packages/assets/src';
import { IPC_ARGS } from '../../apps/desktop/src/shared/ipc-contract';
import { IPC } from '../../apps/desktop/src/shared/ipc-channels';
import { StructureService, UserStructureStore } from '../../apps/desktop/src/main/resources/structures';
import { openVanillaLayer } from '../../apps/desktop/src/main/resources/vanilla';
import { byte, compound, gz, int, list as nbtList, str, vanillaNbt } from './helpers/nbt-writer';
import { writeZip } from './helpers/resource-fixtures';

const id = (s: string) => `minecraft:${s}`;
const single = (piece: string, processors: unknown = [], legacy = false) => ({ element_type: id(legacy ? 'legacy_single_pool_element' : 'single_pool_element'), location: id(piece), processors });
const pool = (elements: unknown[], fallback = 'empty') => ({ fallback: id(fallback), elements: elements.map((element) => ({ element, weight: 1 })) });
const list = (...elements: unknown[]) => ({ element_type: id('list_pool_element'), elements });
interface Cell { pos: Point; name?: string; props?: Record<string, string>; nbt?: NonNullable<Parameters<typeof vanillaNbt>[0]['blocks'][number]['nbt']> }
function nbt(size: Point, cells: Cell[]) {
  return vanillaNbt({ size, palette: cells.map((c) => ({ Name: c.name ?? id('jigsaw'), Properties: c.props ?? {} })), blocks: cells.map((c, state) => ({ pos: c.pos, state, ...(c.nbt ? { nbt: c.nbt } : {}) })) });
}
function socket(pos: Point, orientation: string, name: string, target = 'empty', pool = 'empty', final = 'air', extra: Cell['nbt'] = {}): Cell {
  return { pos, props: orientation.includes('_') ? { orientation } : { facing: orientation }, nbt: { name: str(id(name)), target: str(id(target)), pool: str(id(pool)), final_state: str(final), ...extra } };
}
const room = nbt([3, 1, 1], [socket([0, 0, 0], 'east_up', 'out', 'plug', 'fixtures', 'test:mount'), { pos: [2, 0, 0], name: 'test:wall' }]);
const lamp = nbt([1, 1, 1], [socket([0, 0, 0], 'north', 'plug', 'empty', 'empty', 'test:lamp[facing=north]')]);
const options: JigsawOptions = { startPool: id('start'), depth: 3, distance: 128, seed: 'one' };
function fixture(pools: Record<string, ReturnType<typeof pool>>, pieces: Record<string, Uint8Array>): JigsawInputs {
  return { pieces: new Map(Object.entries(pieces).map(([k, v]) => [id(k), parseJigsawPiece(v)])), pools: new Map(Object.entries(pools).map(([k, v]) => [id(k), parsePool(v)])), processors: new Map(), tags: new Map() };
}
const pair = () => fixture({ start: pool([single('room')]), fixtures: pool([single('lamp')]) }, { room, lamp });
type Result = ReturnType<typeof assembleJigsaw>;
function find(result: Result, name: string) {
  const i = result.blocks.findIndex((p) => result.palette[p]!.split('[')[0] === name);
  expect(i, name).toBeGreaterThanOrEqual(0);
  return { x: i % result.size[0], z: Math.floor(i/result.size[0]) % result.size[2], state: result.palette[result.blocks[i]!]!, origin: result.order[i] };
}

describe('T-STR-JIG 拼装虚构 NBT 零件', () => {
  it('14 四种展示内容随零件落在对应方块，灾厄状态仅从 NBT 读取', () => {
    const spawn = compound({ entity: compound({ id: str('test:moth') }) });
    const panel = nbt([2, 1, 2], [
      { pos: [0, 0, 0], name: id('spawner'), nbt: { SpawnData: spawn } },
      { pos: [0, 0, 1], name: id('trial_spawner'), props: { ominous: 'true' }, nbt: { spawn_data: spawn } },
      { pos: [1, 0, 0], name: id('vault'), props: { ominous: 'false' }, nbt: { shared_data: compound({ display_item: compound({ id: str('test:gem') }) }) } },
      { pos: [1, 0, 1], name: id('soul_campfire'), nbt: { Items: nbtList([compound({ Slot: byte(2), id: str('test:root'), Count: byte(3) })]) } },
    ]);
    const result = assembleJigsaw(fixture({ start: pool([single('panel')]) }, { panel }), options);
    expect(Object.fromEntries(result.blockEntities!.map(({ index, data }) => [result.palette[result.blocks[index]!]!, data]))).toEqual({
      'minecraft:spawner': { kind: 'spawner', entity: 'test:moth' },
      'minecraft:trial_spawner[ominous=true]': { kind: 'trial_spawner', entity: 'test:moth' },
      'minecraft:vault[ominous=false]': { kind: 'vault', displayItem: { id: 'test:gem', count: 1 } },
      'minecraft:soul_campfire': { kind: 'campfire', items: [null, null, { id: 'test:root', count: 3 }, null] },
    });
  });
  it('1 房间内部按名字接灯，旧 facing 和新版 orientation 经旋转相对，两个 final_state 都保留', () => {
    const result = assembleJigsaw(pair(), options);
    expect(result.stats).toEqual({ pieces: 2, skippedElements: 0, skippedProcessors: 0 });
    const mount = find(result, 'test:mount');
    const light = find(result, 'test:lamp');
    const dx = mount.x-light.x, dz = mount.z-light.z;
    expect(Math.abs(dx)+Math.abs(dz)).toBe(1);
    expect(light.state).toBe(`test:lamp[facing=${dx === -1 ? 'west' : dx === 1 ? 'east' : dz === -1 ? 'north' : 'south'}]`);
    expect([mount.origin, light.origin]).toEqual([1, 2]);
    expect(result.palette).not.toContain(id('jigsaw'));
  });
  it('13 零件旋转后，旗帜和告示牌内容留在对应格子，覆盖层移除旧内容', () => {
    const panel = nbt([2, 1, 1], [
      { pos: [0, 0, 0], name: id('white_wall_banner'), props: { facing: 'north' }, nbt: { CustomName: str('旗') } },
      { pos: [1, 0, 0], name: id('oak_wall_sign'), props: { facing: 'north' }, nbt: { Text1: str('前') } },
    ]);
    const build = (elements: unknown[], seed: string) => assembleJigsaw(fixture({ start: pool(elements) }, { panel, cover: nbt([2, 1, 1], [{ pos: [0, 0, 0], name: 'test:cover' }]) }), { ...options, seed });
    const states = new Set<string>();
    for (let i = 0; i < 12; i++) {
      const result = build([single('panel')], String(i));
      expect(result.blockEntities).toHaveLength(2);
      for (const entry of result.blockEntities!) {
        const state = result.palette[result.blocks[entry.index]!]!;
        if (entry.data.kind === 'banner') {
          expect(entry.data.customName).toBe('旗');
          expect(state).toContain(id('white_wall_banner'));
          states.add(state);
        } else {
          expect(entry.data).toMatchObject({ kind: 'sign', front: { messages: ['前', '', '', ''] } });
          expect(state).toContain(id('oak_wall_sign'));
        }
      }
    }
    expect(states.size).toBeGreaterThan(1);
    expect(build([list(single('panel'), single('cover'))], '1').blockEntities?.map((e) => e.data.kind)).toEqual(['sign']);
  });
  it('2 深度零只放起点，深度一不再扩展子件，距离按整个候选包围盒检查', () => {
    const chain = nbt([2, 1, 1], [socket([0, 0, 0], 'west_up', 'plug'), socket([1, 0, 0], 'east_up', 'out', 'plug', 'start')]);
    const data = fixture({ start: pool([single('chain')]) }, { chain });
    for (const depth of [0, 1, 3]) expect(assembleJigsaw(data, { ...options, depth }).stats.pieces).toBe(depth+1);
    expect(assembleJigsaw(data, { ...options, distance: 1 }).stats.pieces).toBe(1);
  });
  it('3 错名触发 fallback；empty 主动封口，fallback 循环终止', () => {
    const wrong = nbt([1, 1, 1], [socket([0, 0, 0], 'north_up', 'other')]);
    const build = (first: unknown[], fallback: string) => fixture({ start: pool([single('room')]), fixtures: pool(first, fallback), spare: pool([single('lamp')]) }, { room, lamp, wrong });
    expect(assembleJigsaw(build([single('wrong')], 'spare'), options).stats.pieces).toBe(2);
    expect(assembleJigsaw(build([{ element_type: id('empty_pool_element') }], 'spare'), options).stats.pieces).toBe(1);
    expect(assembleJigsaw(build([single('wrong')], 'fixtures'), options).stats.pieces).toBe(1);
  });
  it('4 两个内部接口指向同一格，只放 selection_priority 较高的家具', () => {
    const shell = nbt([3, 1, 1], [socket([0, 0, 0], 'east_up', 'out', 'plug', 'fixtures'), socket([2, 0, 0], 'west_up', 'out', 'plug', 'high', 'air', { selection_priority: int(7) })]);
    const high = nbt([1, 1, 1], [socket([0, 0, 0], 'west_up', 'plug', 'empty', 'empty', 'test:high')]);
    const data = fixture({ start: pool([single('shell')]), fixtures: pool([single('lamp')]), high: pool([single('high')]) }, { shell, lamp, high });
    const result = assembleJigsaw(data, options);
    expect(result.stats.pieces).toBe(2);
    expect(result.palette).toContain('test:high');
    expect(result.palette.some((s) => s.startsWith('test:lamp'))).toBe(false);
  });
  it('12 后加入的高 placement_priority 分支先占两条支路之间的空位', () => {
    const root = nbt([5, 1, 2], [
      socket([0, 0, 0], 'south_up', 'out', 'plug', 'left', 'air', { selection_priority: int(5) }),
      socket([4, 0, 0], 'south_up', 'out', 'plug', 'right', 'air', { placement_priority: int(7) }),
    ]);
    const left = nbt([2, 1, 1], [socket([0, 0, 0], 'north_up', 'plug'), socket([1, 0, 0], 'east_up', 'out', 'plug', 'a')]);
    const right = nbt([2, 1, 1], [socket([1, 0, 0], 'north_up', 'plug'), socket([0, 0, 0], 'west_up', 'out', 'plug', 'b')]);
    const terminal = (state: string) => nbt([1, 1, 1], [socket([0, 0, 0], 'east_up', 'plug', 'empty', 'empty', state)]);
    const data = fixture({ start: pool([single('root')]), left: pool([single('left')]), right: pool([single('right')]), a: pool([single('a')]), b: pool([single('b')]) }, { root, left, right, a: terminal('test:a'), b: terminal('test:b') });
    const result = assembleJigsaw(data, options);
    expect(result.stats.pieces).toBe(4);
    expect(result.palette).toContain('test:b');
    expect(result.palette).not.toContain('test:a');
  });
  it('5 竖直接口的 aligned 校验顶向，rollable 允许方位不同', () => {
    const child = nbt([1, 1, 1], [socket([0, 0, 0], 'down_west', 'plug')]);
    // 四个转角都能对接。aligned 只允许叶片朝父件顶向，rollable 允许其他方位。
    const make = (joint: string) => fixture({ start: pool([single('root')]), fixtures: pool([single('child')]) }, {
      root: nbt([1, 1, 1], [socket([0, 0, 0], 'up_north', 'out', 'plug', 'fixtures', 'test:base[facing=north]', { joint: str(joint) })]),
      child: nbt([1, 1, 1], [socket([0, 0, 0], 'down_west', 'plug', 'empty', 'empty', 'test:blade[facing=west]')]),
    });
    const facing = (r: Result, name: string) => find(r, name).state.split('facing=')[1];
    let rolled = false;
    for (let seed = 0; seed < 12; seed++) {
      const opt = { ...options, seed: String(seed) };
      const aligned = assembleJigsaw(make('aligned'), opt);
      expect(facing(aligned, 'test:blade')).toBe(facing(aligned, 'test:base'));
      const free = assembleJigsaw(make('rollable'), opt);
      if (facing(free, 'test:blade') !== facing(free, 'test:base')) rolled = true;
    }
    expect(rolled).toBe(true);
    const vertical = fixture({ start: pool([single('root')]), fixtures: pool([single('child')]) }, { root: nbt([1, 1, 1], [socket([0, 0, 0], 'up_north', 'out', 'plug', 'fixtures', 'air', { joint: str('aligned') })]), child });
    expect(assembleJigsaw(vertical, options).size).toEqual([1, 2, 1]);
  });
  it('6 rule、block_ignore 和 capped 按零件执行，feature 和未知处理器各记一次', () => {
    const rule = { processor_type: id('rule'), rules: [{ input_predicate: { predicate_type: id('random_block_match'), block: 'test:a', probability: 1 }, output_state: { Name: 'test:b' } }] };
    const pipeline = [{ processor_type: id('capped'), limit: 1, delegate: rule }, { processor_type: id('block_ignore'), blocks: [{ Name: 'test:a' }] }, { processor_type: id('future') }];
    const data = fixture({ start: pool([list(single('line', pipeline), { element_type: id('feature_pool_element') })]) }, { line: nbt([2, 1, 1], [{ pos: [0, 0, 0], name: 'test:a' }, { pos: [1, 0, 0], name: 'test:a' }]) });
    const result = assembleJigsaw(data, options);
    expect(result.stats).toEqual({ pieces: 1, skippedElements: 1, skippedProcessors: 1 });
    expect(result.palette).toEqual([id('air'), 'test:b']);
    expect([...result.blocks].sort()).toEqual([0, 1]);
  });
  it('6 处理器里的方块状态：26.4 的字符串、{ id, properties } 和旧的 { Name, Properties } 结果相同', () => {
    const run = (plain: unknown, lit: unknown, ignored: unknown) => parseProcessors([
      { processor_type: id('rule'), rules: [plain, lit].map((output_state) => ({ input_predicate: { predicate_type: id('always_true') }, output_state })) },
      { processor_type: id('block_ignore'), blocks: [ignored] },
    ]);
    const before = run({ Name: 'test:b' }, { Name: 'test:lamp', Properties: { lit: 'true', facing: 'east' } }, { Name: 'test:a' });
    expect(before.skipped).toBe(0);
    expect(run('test:b', { id: 'test:lamp', properties: { lit: 'true', facing: 'east' } }, { id: 'test:a' })).toEqual(before);
    expect(run({ foo: 'test:b' }, 'test:lamp', 'test:a').skipped).toBe(1);
  });
  it('7 list 叠放、legacy 空气、protected_blocks 保护已有方块，rot 和 gravity 使用平地', () => {
    const base = nbt([2, 1, 1], [{ pos: [0, 0, 0], name: 'test:keep' }, { pos: [1, 0, 0], name: 'test:other' }]);
    const overlay = nbt([2, 1, 1], [{ pos: [0, 0, 0], name: 'test:new' }, { pos: [1, 0, 0], name: id('air') }]);
    const items = [single('base'), single('overlay', id('protect'), true), single('base', [{ processor_type: id('block_rot'), integrity: 0 }])];
    const data = fixture({ start: pool([list(...items)]) }, { base, overlay });
    const p = parseProcessors([{ processor_type: id('protected_blocks'), value: 'minecraft:keep' }]);
    const r = assembleJigsaw({ ...data, processors: new Map([[id('protect'), p]]), tags: new Map([[id('keep'), new Set(['test:keep'])]]) }, options);
    expect(r.stats.pieces).toBe(3);
    expect(r.palette).toEqual([id('air'), 'test:keep', 'test:other']);
    expect([...r.order]).toEqual([1, 1]);
    const ground = fixture({ start: pool([single('root')]), child: pool([single('drop', [{ processor_type: id('gravity'), offset: 0 }])]) }, {
      root: nbt([1, 2, 1], [socket([0, 1, 0], 'up_north', 'out', 'plug', 'child')]), drop: nbt([1, 1, 1], [socket([0, 0, 0], 'down_north', 'plug', 'empty', 'empty', 'test:drop')]),
    });
    expect([...assembleJigsaw(ground, options).blocks]).toEqual([1, 0, 0]);
  });
  it('8 同一输入逐格和统计可重现，种子改变可产生另一种布局', () => {
    const data = pair();
    expect(assembleJigsaw(data, options)).toEqual(assembleJigsaw(data, options));
    expect(new Set(Array.from({ length: 16 }, (_, i) => JSON.stringify(assembleJigsaw(data, { ...options, seed: String(i) }).blocks)) ).size).toBeGreaterThan(1);
  });
  it('9 单零件、拼装边长和最终包围盒体积预算', () => {
    expect(() => parseJigsawPiece(nbt([257, 1, 1], []))).toThrow(expect.objectContaining({ reason: 'too-large' }));
    expect(() => assembleJigsaw(pair(), { ...options, maxSize: 2 })).toThrow(expect.objectContaining({ reason: 'too-large' }));
    const shell = nbt([160, 160, 160], []);
    expect(() => parseJigsawPiece(shell)).toThrow(expect.objectContaining({ reason: 'too-large' }));
    const roomA = nbt([128, 128, 200], [socket([127, 0, 0], 'east_up', 'out', 'plug', 'more')]);
    const roomB = nbt([128, 128, 200], [socket([0, 0, 0], 'west_up', 'plug')]);
    const data = fixture({ start: pool([single('a')]), more: pool([single('b')]) }, { a: roomA, b: roomB });
    expect(() => assembleJigsaw(data, { ...options, distance: 256 })).toThrow(expect.objectContaining({ reason: 'too-large' }));
  });
});

it('T-STR-JIG-10 同一夹具 jar 从列表、别名和处理器引用一路到用户 NBT，可按返回 ID 重读；失败不登记', async () => {
  const dir = await mkdtemp(join(process.cwd(), '.allay-jigsaw-'));
  const jarPath = join(dir, 'fixture.jar');
  const worldgen = 'data/minecraft/worldgen/';
  const rule = { processor_type: id('rule'), rules: [{ input_predicate: { predicate_type: id('block_match'), block: 'test:lamp' }, output_state: { Name: 'test:on' } }] };
  const definition = { type: id('jigsaw'), start_pool: id('start'), size: 1, max_distance_from_center: 12, pool_aliases: [{ type: id('random_group'), groups: [{ weight: 1, data: [{ type: id('random'), alias: id('fixtures'), targets: [{ weight: 1, data: id('lamps') }] }] }] }] };
  const entries = Object.entries({
    [`${worldgen}structure/workshop.json`]: definition, [`${worldgen}structure/ocean.json`]: { type: id('ocean') },
    [`${worldgen}template_pool/start.json`]: pool([single('room')]), [`${worldgen}template_pool/lamps.json`]: pool([single('lamp', id('light'))]),
    [`${worldgen}template_pool/oversized.json`]: pool(Array.from({ length: 513 }, () => single('lamp'))),
    [`${worldgen}processor_list/light.json`]: { processors: [rule, { processor_type: id('protected_blocks'), value: id('locks') }] },
    'data/minecraft/tags/block/locks.json': { values: ['#minecraft:base'] }, 'data/minecraft/tags/block/base.json': { values: ['test:fixed'] },
  }).map(([name, value]) => ({ name, data: JSON.stringify(value) }));
  try {
    writeZip(jarPath, [...entries, { name: 'assets/minecraft/fixture.txt', data: 'fixture' }, { name: 'data/minecraft/structure/room.nbt', data: gz(nbt([3, 1, 1], [socket([0, 0, 0], 'east_up', 'out', 'plug', 'fixtures', 'test:mount'), { pos: [2, 0, 0], name: id('chest'), nbt: { CustomName: str('零件箱') } }])) }, { name: 'data/minecraft/structure/lamp.nbt', data: gz(lamp) }]);
    const layer = await openVanillaLayer({ versionId: 'fixture', releaseTime: '', gameDir: dir, jarPath, objectsDir: dir, assetIndexPath: null });
    try {
      expect(await layer.read(entries[0]!.name)).toBeNull();
      const ids: string[][] = [];
      const store = new UserStructureStore(dir, undefined, (changed) => ids.push(changed));
      const service = new StructureService(store, { jigsawArchive: () => layer.jigsaw, vanillaStructures: () => ({ available: true, ids: [], gameVersion: 'fixture' }), readVanillaStructure: async () => null });
      expect(await service.vanillaPools()).toEqual({ version: 'fixture', structures: [{ id: id('workshop'), startPool: id('start'), depth: 1, distance: 12 }] });
      const req = { structure: id('workshop'), seed: '999999999999999999' };
      expect(await service.assemble({ ...req, maxSize: 2 })).toEqual({ ok: false, error: 'too-large' });
      expect(await service.assemble({ startPool: id('absent'), seed: '0' })).toEqual({ ok: false, error: 'not-found' });
      expect(await service.assemble({ startPool: id('oversized'), seed: '0' })).toEqual({ ok: false, error: 'too-large' });
      expect(await store.list()).toEqual([]);
      const running = service.assemble(req);
      expect(await service.assemble(req)).toEqual({ ok: false, error: 'busy' });
      const result = await running;
      expect(result).toMatchObject({ ok: true, stats: { pieces: 2, skippedProcessors: 0, skippedElements: 0 } });
      if (!result.ok) throw Error('夹具拼装失败');
      expect(result.structure.name).toContain(req.seed);
      expect(result.structure.name).toContain('workshop');
      const saved = await service.read(result.structure.id);
      expect(saved?.palette).toContain('test:on');
      expect(saved?.blockEntities).toEqual([{ index: saved!.blocks.findIndex((i) => saved!.palette[i] === id('chest')), data: { kind: 'chest', customName: '零件箱' } }]);
      expect(saved?.order && [...saved.order].sort()).toEqual([1, 1, 2]);
      expect(ids).toEqual([[result.structure.id]]);
      expect(await service.assemble(req)).toMatchObject({ structure: { id: result.structure.id } });
      expect(await store.list()).toHaveLength(1);
      expect(await service.assemble({ startPool: id('start'), seed: 0, depth: 0 })).toMatchObject({ ok: true, stats: { pieces: 1 } });
      let enabled = true;
      const changing = new StructureService(store, { jigsawArchive: () => enabled ? layer.jigsaw : undefined, vanillaStructures: () => ({ available: false, ids: [], gameVersion: null }), readVanillaStructure: async () => null });
      const job = changing.assemble(req);
      enabled = false;
      const before = ids.length;
      expect(await job).toEqual({ ok: false, error: 'no-vanilla' });
      expect(ids).toHaveLength(before);
      expect(await changing.vanillaPools()).toEqual({ version: null, structures: [] });
    } finally { layer.close(); }
  } finally { await rm(dir, { recursive: true, force: true }); }
});

it('T-STR-JIG-11 IPC 拒绝路径、双来源和越界选项', () => {
  const schema = IPC_ARGS[IPC.structures.assemble];
  expect(schema.safeParse([{ startPool: id('workshop/start'), seed: '0', depth: 0 }]).success).toBe(true);
  for (const bad of [{ structure: id('../a') }, { structure: 'c:\\file' }, { structure: 'test:abc' }, { structure: id('ok'), startPool: id('also') }, { depth: 1 }, { startPool: id('s'), depth: 33 }, { startPool: id('s'), maxSize: 257 }, { startPool: id('s'), seed: 2**54 }]) expect(schema.safeParse([{ seed: 0, ...bad }]).success).toBe(false);
  expect(IPC_ARGS[IPC.structures.vanillaPools].safeParse(['file']).success).toBe(false);
});
