// T-STR-DATA：同一批虚构内容独立拼成四种容器布局，检查归一化、写出和边界。
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { decodeStructureFile, StructureService, UserStructureStore } from '../../apps/desktop/src/main/resources/structures';
import { describe, expect, it } from 'vitest';
import { BlockEntityDataSchema, encodeLitematicV6, encodeSpongeV3, encodeStructureNbt, nbtCompound, nbtList, readNbt, parseStructure, StructureDataSchema, type BlockEntityData, type Point } from '../../packages/assets/src';
import { SaveStructureRequestSchema } from '../../apps/desktop/src/shared/structures';
import { byte, compound, int, ints, list, litematic, sponge, str, vanillaNbt, type W } from './helpers/nbt-writer';

const meta = { id: 'minecraft:test/room', name: 'room' };
const faces = ['test:moon', 'test:river', 'test:sun', 'test:hill'];
const layers = [ ['minecraft:cross', 'white'], ['minecraft:border', 'light_blue'], ['minecraft:stripe_top', 'black'] ];
const modernSide = (text: string) => compound({ messages: list([str(JSON.stringify({ text, bold: true, extra: [{ text: '甲', extra: ['乙'] }] })), str('"二"'), str(''), str('')]), color: str('blue'), has_glowing_text: byte(1) });
const size: Point = [2, 3, 2];
function cells(legacy: boolean): { state: string; id: string; fields: Record<string, W> }[] {
  const banner: Record<string, W> = legacy ? { Patterns: list(['cr', 'bo', 'ts'].map((p, i) => compound({ Pattern: str(p), Color: int([0, 3, 15][i]!) }))) }
    : { patterns: list(layers.map(([p, c]) => compound({ pattern: str(p!), color: str(c!) }))) };
  const sign: Record<string, W> = legacy ? { Text1: str('{"text":"旧","extra":[{"text":"行"}]}'), Text2: str('"二"'), Color: str('red'), GlowingText: byte(1) }
    : { front_text: modernSide('前'), back_text: modernSide('后') };
  const spawn = (id: string) => compound({ entity: compound({ id: str(id) }) });
  const itemCount = (count: number): Record<string, W> => legacy ? { Count: byte(count) } : { count: int(count) };
  return [
    { state: 'white_banner', id: 'banner', fields: { ...banner, CustomName: str('"旗"') } },
    { state: 'oak_hanging_sign', id: 'hanging_sign', fields: { ...sign, is_waxed: byte(1) } },
    { state: 'decorated_pot', id: 'decorated_pot', fields: { sherds: list(faces.map(str)) } },
    { state: 'player_head', id: 'skull', fields: { [legacy ? 'SkullOwner' : 'profile']: compound({ [legacy ? 'Name' : 'name']: str('TestPlayer'), properties: list([]) }), note_block_sound: str('test:chime') } },
    { state: 'trapped_chest', id: 'trapped_chest', fields: { CustomName: str('箱'), Items: list([]) } },
    { state: 'red_bed', id: 'bed', fields: { CustomName: str('床') } },
    { state: 'red_shulker_box', id: 'shulker_box', fields: { CustomName: str('盒') } },
    { state: 'chest', id: 'test:mystery', fields: { CustomName: str('未知') } },
    { state: 'spawner', id: 'mob_spawner', fields: { SpawnData: legacy ? compound({ id: str('test:moth') }) : spawn('test:moth') } },
    { state: 'trial_spawner', id: 'trial_spawner', fields: { ...(legacy ? { normal_config: compound({ spawn_potentials: list([compound({ data: spawn('test:owl'), weight: int(1) })]) }) } : { spawn_data: spawn('test:owl') }), ominous: byte(0) } },
    { state: 'vault', id: 'vault', fields: { shared_data: compound({ display_item: compound({ id: str('test:gem'), ...itemCount(3) }) }), is_ominous: byte(1) } },
    { state: 'soul_campfire', id: 'campfire', fields: { Items: list([compound({ Slot: byte(3), id: str('test:root'), ...itemCount(2) }), compound({ Slot: byte(1), id: str('berry') })]) } },
  ];
}
function fixture(format: string, legacy: boolean) {
  const entries = cells(legacy);
  const palette = entries.map((c) => ({ Name: `minecraft:${c.state}` }));
  const positions = entries.map((_, i): Point => [i % 2, i >> 2, (i >> 1) % 2]);
  const values = entries.map((_, i) => i);
  const id = (s: string) => str(s.includes(':') ? s : `minecraft:${s}`);
  if (format === 'nbt') return vanillaNbt({ size, palette, blocks: entries.map((e, i) => ({ pos: positions[i]!, state: i, nbt: { ...e.fields, id: id(e.id) } })) });
  if (format === 'litematic') {
    const tileEntities = entries.map((e, i) => { const [x, y, z] = positions[i]!; return compound({ x: int(x), y: int(y), z: int(z), id: id(e.id), ...e.fields }); });
    return litematic({ regions: [{ name: 'r', pos: [5, -8, 20], size: [-2, 3, -2], palette, values, tileEntities }] });
  }
  const version = format === 'v2' ? 2 : 3;
  return sponge({ version, size, palette: Object.fromEntries(palette.map((s, i) => [s.Name, i])), values,
    blockEntities: entries.map((e, i) => compound({ Id: id(e.id), Pos: ints(positions[i]!), ...(version === 3 ? { Data: compound(e.fields) } : e.fields) })) });
}
const side = (first: string, second: string, color: string, glowing: boolean) => ({ messages: [first, second, '', ''], color, glowing });

describe.each(['nbt', 'v2', 'v3', 'litematic'])('T-STR-DATA-1 %s', (format) => {
  it.each([true, false])('旧格式=%s：内容、跳过计数及三种写出的往返', (legacy) => {
    const data = parseStructure(fixture(format, legacy), meta);
    const expected = [
      { kind: 'banner', customName: '旗', patterns: layers.map(([pattern, color]) => ({ pattern, color })) },
      { kind: 'sign', front: legacy ? side('旧行', '二', 'red', true) : side('前甲乙', '二', 'blue', true), back: legacy ? side('', '', 'black', false) : side('后甲乙', '二', 'blue', true), waxed: true },
      { kind: 'decorated_pot', sherds: faces }, { kind: 'skull', profileName: 'TestPlayer', noteBlockSound: 'test:chime' },
      { kind: 'chest', customName: '箱' }, { kind: 'bed', customName: '床' }, { kind: 'shulker_box', customName: '盒' },
      null,
      { kind: 'spawner', entity: 'test:moth' },
      { kind: 'trial_spawner', entity: 'test:owl', ominous: false },
      { kind: 'vault', displayItem: { id: 'test:gem', count: 3 }, ominous: true },
      { kind: 'campfire', items: [null, { id: 'minecraft:berry', count: 1 }, null, { id: 'test:root', count: 2 }] },
    ].flatMap((entity, index) => entity ? [{ index, data: entity }] : []);
    expect(data.blockEntities).toEqual(expected);
    expect(data.warnings).toContain('忽略了 1 个方块实体的内容');
    expect(data.warnings).toContain(`忽略了 ${legacy ? 3 : 4} 个方块实体字段`);
    expect(StructureDataSchema.safeParse(data).success).toBe(true);
    for (const bytes of [encodeStructureNbt({ ...data, dataVersion: 100 }), encodeSpongeV3(data, 100), encodeLitematicV6(data, 100)]) {
      const back = parseStructure(bytes, meta);
      expect(back.blockEntities).toEqual(expected);
      expect(back.dataVersion).toBe(4790);
      expect(back.warnings.join()).not.toContain('方块实体');
      expect(Array.from(back.blocks, (p) => back.palette[p])).toEqual(Array.from(data.blocks, (p) => data.palette[p]));
    }
  });
});

it('T-STR-DATA-8 新展示字段跳过坏数据并计数，缺省值保持为空', () => {
  const parse = (state: string, fields: Record<string, W>, expected: BlockEntityData, skipped: number) => {
    const data = parseStructure(one(state, fields), meta);
    expect(data.blockEntities).toEqual([{ index: 0, data: expected }]);
    expect(data.warnings.filter(w => w.includes('方块实体'))).toEqual(skipped ? [`忽略了 ${skipped} 个方块实体字段`] : []);
  };
  parse('spawner', { SpawnData: compound({ entity: compound({ id: str('test:../bad'), gear: list([]) }) }) }, { kind: 'spawner' }, 2);
  const candidate = (name: string) => compound({ data: compound({ entity: compound({ id: str(name) }) }), weight: int(1) });
  const config = compound({ spawn_potentials: list([candidate('bad id'), candidate('test:owl'), candidate('test:ewe')]) });
  parse('trial_spawner', { spawn_data: str('invalid'), normal_config: config, ominous: int(2) }, { kind: 'trial_spawner', entity: 'test:owl' }, 6);
  parse('trial_spawner', { spawn_data: compound({ entity: compound({ id: str('test:moth') }) }), normal_config: config }, { kind: 'trial_spawner', entity: 'test:moth' }, 1);
  parse('trial_spawner', { normal_config: str('registry_config') }, { kind: 'trial_spawner', config: 'minecraft:registry_config' }, 0);
  parse('trial_spawner', { normal_config: str('bad id') }, { kind: 'trial_spawner' }, 1);
  parse('vault', { shared_data: compound({ display_item: compound({ id: str('test:gem'), count: str('2'), components: compound({}) }) }) }, { kind: 'vault' }, 2);
  parse('vault', { shared_data: compound({ display_item: compound({}) }) }, { kind: 'vault' }, 0);
  parse('campfire', { Items: list([
    compound({ Slot: byte(4), id: str('test:reed') }), compound({ Slot: byte(1), id: str('test:reed'), count: int(100) }),
    compound({ Slot: byte(0), id: str('test:root') }), compound({ Slot: byte(0), id: str('test:reed') }), compound({ Slot: byte(0), id: str('bad id') }),
  ]) }, { kind: 'campfire', items: [{ id: 'test:reed', count: 1 }, null, null, null] }, 4);
  parse('soul_campfire', { Items: int(4) }, { kind: 'campfire', items: [null, null, null, null] }, 1);
  expect(() => parseStructure(one('spawner', { SpawnData: compound({ id: str('a'.repeat(257)) }) }), meta)).toThrow(expect.objectContaining({ reason: 'too-large' }));
  for (const invalid of [{ kind: 'campfire', items: [null] }, { kind: 'vault', displayItem: { id: 'test:gem', count: 0 } }, { kind: 'spawner', entity: 'bad id' }, { kind: 'trial_spawner', ominous: 1 }]) {
    expect(BlockEntityDataSchema.safeParse(invalid).success).toBe(false);
  }
});

function one(state: string, nbt: Record<string, W>, count = 1) {
  return vanillaNbt({ size: [1, 1, 1], palette: [{ Name: `minecraft:${state}` }], blocks: Array.from({ length: count }, () => ({ pos: [0, 0, 0], state: 0, nbt })) });
}
it('T-STR-DATA-2 缺省陶片、嵌套组件、未带实体 ID 的零件', () => {
  const pot = one('decorated_pot', { components: compound({ 'minecraft:pot_decorations': list([str('test:moon')]) }) });
  expect(parseStructure(pot, meta).blockEntities?.[0]?.data).toEqual({ kind: 'decorated_pot', sherds: ['test:moon', ...Array<string>(3).fill('minecraft:brick')] });
  const banner = one('white_banner', { components: compound({ 'minecraft:banner_patterns': list([compound({ pattern: str('test:star'), color: str('lime') })]), 'minecraft:custom_name': compound({ text: str('星'), extra: list([compound({ text: str('旗') })]) }) }) });
  expect(parseStructure(banner, meta).blockEntities?.[0]?.data).toEqual({ kind: 'banner', patterns: [{ pattern: 'test:star', color: 'lime' }], customName: '星旗' });
});

it('T-STR-DATA-3 导入与 IPC 拒绝超长行、层数、序列化字节和非法下标', () => {
  const pattern = (name: string) => compound({ pattern: str(name), color: str('red') });
  const oversize = 'test:' + 'a'.repeat(248);
  for (const bytes of [one('white_banner', { patterns: list(Array<W>(17).fill(pattern('test:a'))) }), one('white_banner', { patterns: list(Array<W>(16).fill(pattern(oversize))) }), one('oak_sign', { Text1: str('🧱'.repeat(91)) }), one('chest', { id: str('test:unknown') }, 2)]) {
    expect(() => parseStructure(bytes, meta)).toThrow(expect.objectContaining({ reason: 'too-large' }));
  }
  const base = parseStructure(fixture('nbt', false), meta);
  const valid = { name: '编辑稿', palette: base.palette, size, blocks: base.blocks, dataVersion: 123, order: null, blockEntities: base.blockEntities };
  expect(SaveStructureRequestSchema.safeParse(valid).success).toBe(true);
  const entry = { index: 0, data: { kind: 'bed' } };
  for (const entries of [[entry, entry], [{ ...entry, index: base.blocks.length }], [{ ...entry, index: 1 }, entry], [{ ...entry, data: { kind: 'chest', Items: [] } }], [{ ...entry, data: { kind: 'banner', patterns: Array(16).fill({ pattern: oversize, color: 'white' }) } }]]) {
    expect(SaveStructureRequestSchema.safeParse({ ...valid, blockEntities: entries }).success).toBe(false);
    expect(StructureDataSchema.safeParse({ ...base, blockEntities: entries }).success).toBe(false);
  }
  const edge = parseStructure(one('oak_sign', { Text1: str('🧱'.repeat(90)) }), meta).blockEntities![0]!.data;
  expect(BlockEntityDataSchema.safeParse(edge).success).toBe(true);
});

it('T-STR-DATA-4 结构超过 65536 条时连未知实体也计入输入预算', () => {
  const total = 65537;
  const tile = compound({ Id: str('test:unknown'), Pos: ints([0, 0, 0]) });
  const bytes = sponge({ version: 2, size: [257, 256, 1], palette: { 'minecraft:chest': 0 }, values: Array<number>(257 * 256).fill(0), blockEntities: Array<W>(total).fill(tile) });
  expect(() => parseStructure(bytes, meta)).toThrow(expect.objectContaining({ reason: 'too-large' }));
});

it('T-STR-DATA-5 区域重叠时只保留最终方块的内容', () => {
  const palette = [{ Name: 'minecraft:air' }, { Name: 'minecraft:chest' }, { Name: 'test:wall' }];
  const tile = (x: number) => compound({ x: int(x), y: int(0), z: int(0), id: str('minecraft:chest'), CustomName: str(String(x)) });
  const bytes = litematic({ regions: [
    { name: 'a', pos: [3, 0, 0], size: [-2, 1, 1], palette, values: [1, 1], tileEntities: [tile(0), tile(1)] },
    { name: 'b', pos: [1, 0, 0], size: [3, 1, 1], palette, values: [0, 2, 0] },
  ] });
  const data: BlockEntityData = { kind: 'chest', customName: '1' };
  expect(parseStructure(bytes, meta).blockEntities).toEqual([{ index: 2, data }]);
});

it('T-STR-DATA-6 从原版 read 到编辑、用户库 save/read、两个交换文件导出', async () => {
  const dir = await mkdtemp(join(process.cwd(), '.allay-entity-'));
  try {
    const store = new UserStructureStore(dir, async () => 5000);
    const service = new StructureService(store, {
      vanillaStructures: () => ({ available: true, gameVersion: 'test', ids: [meta.id] }),
      readVanillaStructure: async () => ({ bytes: fixture('nbt', true), revision: '1' }),
    });
    const data = (await service.read(meta.id))!;
    const entries = structuredClone(data.blockEntities!);
    for (const { data: entity } of entries) {
      if (entity.kind === 'sign') entity.back.messages[3] = '{"text":"原样保留"}';
    }
    const request = SaveStructureRequestSchema.parse({ name: meta.name, size: data.size, palette: data.palette, blocks: data.blocks, dataVersion: 100, order: null, blockEntities: entries });
    const saved = await store.saveData(request);
    if (!saved.ok) throw Error('夹具保存失败');
    expect(await service.read(saved.structure.id)).toMatchObject({ blockEntities: entries, dataVersion: 5000 });
    for (const format of ['schem', 'litematic'] as const) {
      const file = join(dir, 'fixture.' + format);
      expect(await service.exportFile(saved.structure.id, format, async () => file)).toEqual({ ok: true });
      expect(decodeStructureFile(await readFile(file), meta)).toMatchObject({ format, blockEntities: entries, dataVersion: 5000 });
    }
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

it('T-STR-DATA-7 保存旧结构时使用现代 NBT 标签和对应的实体 ID', () => {
  const data = parseStructure(fixture('v2', true), meta);
  const root = readNbt(encodeStructureNbt(data)).value;
  const blocks = nbtList(root.get('blocks'))!.items;
  const entity = (i: number) => nbtCompound(nbtCompound(blocks[i])?.get('nbt'))!;
  expect(entity(0).has('Patterns')).toBe(false);
  expect(nbtCompound(nbtList(entity(0).get('patterns'))!.items[1])?.get('color')).toBe('light_blue');
  expect(entity(1).get('id')).toBe('minecraft:hanging_sign');
  expect(entity(1).has('Text1')).toBe(false);
  const front = nbtCompound(entity(1).get('front_text'))!;
  expect(nbtCompound(nbtList(front.get('messages'))!.items[0])?.get('text')).toBe('旧行');
  expect(front.get('has_glowing_text')).toBe(1);
  expect(entity(1).get('is_waxed')).toBe(1);
  expect(entity(4).get('id')).toBe('minecraft:trapped_chest');
  expect(entity(4).has('Items')).toBe(false);
  expect(entity(8).get('id')).toBe('minecraft:mob_spawner');
  const nestedEntity = (index: number, key: string) => nbtCompound(nbtCompound(entity(index).get(key))?.get('entity'))?.get('id');
  expect(nestedEntity(8, 'SpawnData')).toBe('test:moth');
  expect(nestedEntity(9, 'spawn_data')).toBe('test:owl');
  expect(entity(9).get('ominous')).toBe(0);
  const display = nbtCompound(nbtCompound(entity(10).get('shared_data'))?.get('display_item'));
  expect(display).toEqual(new Map<string, unknown>([['id', 'test:gem'], ['count', 3]]));
  expect(nbtList(entity(11).get('Items'))?.items.map(item => Object.fromEntries(nbtCompound(item)!))).toEqual([
    { Slot: 1, id: 'minecraft:berry', count: 1 }, { Slot: 3, id: 'test:root', count: 2 },
  ]);
});
