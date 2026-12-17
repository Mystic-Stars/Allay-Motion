// T-STR（docs/structures.md 4、11）：主进程里的结构来源。夹具 jar、结构文件都由测试现拼。
// - T-STR-NBT-3 gzip 炸弹按 maxOutputLength 拒绝
// - T-STR-STORE-1 UserStructureStore：导入、同文件再导入、删除、index.json 坏一条、文件丢了、ID 拼目录外路径
// - T-STR-VL-1 原版层收录 data/minecraft/structure/，但资源栈的 has/list/read 看不到 data/
// - T-STR-IPC-1 structures.*、resources.readMany 的入参 schema
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { listVersions, openVanillaLayer } from '../../apps/desktop/src/main/resources/vanilla';
import { decodeStructureFile, StructureService, UserStructureStore, type VanillaStructureSource } from '../../apps/desktop/src/main/resources/structures';
import { IPC_ARGS } from '../../apps/desktop/src/shared/ipc-contract';
import { IPC } from '../../apps/desktop/src/shared/ipc-channels';
import { readNbt, StructureDataSchema, StructureInventorySchema, type StructureInventory } from '../../packages/assets/src';
import { SkinValueSchema } from '../../packages/template-sdk/src';
import { gz, litematic, sponge, vanillaNbt } from './helpers/nbt-writer';
import { solidPng, writeFiles, writeZip } from './helpers/resource-fixtures';

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(process.cwd(), '.allay-str-'));
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

const house = gz(vanillaNbt({ size: [2, 2, 2], palette: [{ Name: 'minecraft:oak_planks' }, { Name: 'minecraft:glass' }], blocks: [{ pos: [0, 0, 0], state: 0 }, { pos: [1, 1, 1], state: 1 }] }));
const castle = gz(litematic({ regions: [{ name: 'main', pos: [0, 0, 0], size: [2, 1, 1], palette: [{ Name: 'minecraft:air' }, { Name: 'minecraft:stone' }], values: [1, 1] }], name: '城堡' }));

describe('T-STR-NBT-3 解压炸弹', () => {
  it('解压后超过上限的被拒（too-large），坏的 gzip 是 corrupt', () => {
    // 全零的数据压缩后很小；上限在测试里调小到 1 MB（产品里是 256 MB），省内存
    const zeros = Buffer.alloc(4 * 1024 * 1024);
    const bomb = gz(new Uint8Array(zeros.buffer, zeros.byteOffset, zeros.byteLength));
    expect(bomb.byteLength).toBeLessThan(64 * 1024);
    expect(() => decodeStructureFile(bomb, { id: 'user:' + '0'.repeat(32), name: 'x' }, 1024 * 1024)).toThrow(expect.objectContaining({ reason: 'too-large' }));
    const broken = Uint8Array.from([0x1f, 0x8b, 8, 0, 1, 2, 3, 4]);
    expect(() => decodeStructureFile(broken, { id: 'user:' + '0'.repeat(32), name: 'x' })).toThrow(expect.objectContaining({ reason: 'corrupt' }));
  });

  it('未压缩的 NBT 也认', () => {
    const raw = vanillaNbt({ size: [1, 1, 1], palette: [{ Name: 'minecraft:stone' }], blocks: [{ pos: [0, 0, 0], state: 0 }] });
    expect(decodeStructureFile(raw, { id: 'user:' + '0'.repeat(32), name: 'x' }).stats.solid).toBe(1);
  });
});

describe('T-STR-STORE-1 用户导入的结构', () => {
  function src(name: string, bytes: Uint8Array): string {
    const p = join(dir, name);
    writeFileSync(p, bytes);
    return p;
  }

  it('导入三种格式；按内容哈希命名；同文件再导入是同一条；删除', async () => {
    const store = new UserStructureStore(join(dir, 'userData'));
    const a = await store.importFile(src('城堡.litematic', castle));
    expect(a).toMatchObject({ ok: true, structure: { name: '城堡', format: 'litematic', size: [2, 1, 1], solid: 2 } });
    if (!('ok' in a) || !a.ok) throw new Error('import failed');
    expect(a.structure.id).toMatch(/^user:[0-9a-f]{32}$/);
    const b = await store.importFile(src('house.nbt', house));
    const c = await store.importFile(src('tiny.schem', gz(sponge({ version: 3, size: [1, 1, 1], palette: { 'minecraft:stone': 0 }, values: [0] }))));
    expect(b).toMatchObject({ ok: true, structure: { name: 'house', format: 'nbt' } });
    expect(c).toMatchObject({ ok: true, structure: { format: 'schem' } });
    const again = await store.importFile(src('copy.litematic', castle));
    expect(again).toMatchObject({ ok: true, structure: { id: a.structure.id } });
    expect(await store.list()).toHaveLength(3);
    const files = readdirSync(store.dir).sort();
    expect(files.filter((f) => f.endsWith('.tmp'))).toEqual([]);
    expect(files).toContain(`${a.structure.id.slice(5)}.litematic`);
    // 读回来能解析
    const svc = new StructureService(store, { vanillaStructures: () => ({ available: false, gameVersion: null, ids: [] }), readVanillaStructure: async () => null });
    expect((await svc.read(a.structure.id))?.size).toEqual([2, 1, 1]);
    expect(await svc.info(a.structure.id)).toMatchObject({ name: '城堡', solid: 2 });
    expect(await svc.remove(a.structure.id)).toBe(true);
    expect(await svc.read(a.structure.id)).toBeNull();
    expect(readdirSync(store.dir)).not.toContain(`${a.structure.id.slice(5)}.litematic`);
  });

  it('T-STR-ED-3 改名只写索引；覆盖导入条目，处理同 ID、已有目标和过期 ID', async () => {
    const changes: string[][] = [];
    const store = new UserStructureStore(dir, undefined, (ids) => changes.push(ids));
    const svc = new StructureService(store, { vanillaStructures: () => ({ available: false, gameVersion: null, ids: [] }), readVanillaStructure: async () => null });
    const result = await store.importFile(src('input.litematic', castle));
    if (!('ok' in result) || !result.ok) throw Error('import failed');
    const id = result.structure.id;
    const data = (await svc.read(id))!;
    const before = (await store.readRaw(id))!;
    expect(await store.rename(id, '新名字')).toEqual({ ...result.structure, name: '新名字' });
    expect((await store.readRaw(id))?.bytes).toEqual(before.bytes);
    expect((await svc.info(id))?.name).toBe('新名字');
    expect(await store.rename('user:' + 'e'.repeat(32), '无')).toBeNull();
    const req = { size: data.size, palette: data.palette, blocks: data.blocks, dataVersion: data.dataVersion, order: null, name: '已编辑' };
    const other = await store.saveData(req);
    const saved = await store.saveData({ ...req, replaces: id });
    if (!saved.ok || !other.ok) throw Error('save failed');
    expect(saved.structure.id).toBe(other.structure.id);
    expect(await svc.read(id)).toBeNull();
    expect(readdirSync(store.dir)).not.toContain(id.slice(5) + '.litematic');
    expect(await store.saveData({ ...req, replaces: id })).toEqual({ ok: false, error: 'not-found' });
    expect(await store.saveData({ ...req, replaces: saved.structure.id })).toMatchObject({ ok: true });
    expect((await new UserStructureStore(dir).list()).map((s) => s.id)).toEqual([other.structure.id]);
    await svc.remove(other.structure.id);
    await svc.remove(other.structure.id);
    expect(changes).toEqual([[id], [id], [other.structure.id], [id, other.structure.id], [other.structure.id], [other.structure.id]]);
  });

  it('扩展名不对、内容不是结构、坏文件、太大：拒绝且不留文件', async () => {
    const store = new UserStructureStore(join(dir, 'userData'));
    expect(await store.importFile(src('a.zip', house))).toEqual({ ok: false, error: 'unsupported' });
    expect(await store.importFile(src('b.nbt', gz(Uint8Array.from([10, 0, 0, 3, 0, 1, 0x61, 0, 0, 0, 1, 0]))))).toEqual({ ok: false, error: 'unsupported' });
    expect(await store.importFile(src('c.schem', Uint8Array.from([1, 2, 3])))).toEqual({ ok: false, error: 'corrupt' });
    expect(await store.importFile(join(dir, 'missing.nbt'))).toEqual({ ok: false, error: 'corrupt' });
    const huge = gz(vanillaNbt({ size: [1024, 1024, 1024], palette: [{ Name: 'minecraft:stone' }], blocks: [] }));
    expect(await store.importFile(src('d.nbt', huge))).toEqual({ ok: false, error: 'too-large' });
    expect(await store.list()).toEqual([]);
    expect(readdirSync(store.dir).filter((f) => f !== 'index.json')).toEqual([]);
  });

  it('index.json 坏一条只丢那一条；文件丢了的不列；目录外的 ID 读不到', async () => {
    const root = join(dir, 'userData');
    const store = new UserStructureStore(root);
    const ok = await store.importFile(src('house.nbt', house));
    if (!('ok' in ok) || !ok.ok) throw new Error('import failed');
    const index = JSON.parse(readFileSync(join(store.dir, 'index.json'), 'utf8')) as unknown[];
    const ghost = { ...ok.structure, id: 'user:' + 'f'.repeat(32) };
    writeFileSync(join(store.dir, 'index.json'), JSON.stringify([...index, { id: '../evil', name: 'x' }, ghost]));
    const fresh = new UserStructureStore(root);
    expect((await fresh.list()).map((s) => s.id)).toEqual([ok.structure.id]);
    for (const bad of ['user:../../x', 'user:' + 'f'.repeat(32), '../x', 'minecraft:a']) expect(await fresh.readRaw(bad)).toBeNull();
    expect(await fresh.remove('user:' + 'f'.repeat(32))).toBe(false);
  });
});

describe('T-STR-INV 用户结构的物品栏', () => {
  const slot = { id: 'test:parts/bolt', count: 64 };
  const inventory: StructureInventory = {
    hotbar: [...Array<null>(8).fill(null), slot], main: Array<null>(27).fill(null), armor: [slot, null, null, null],
    offhand: slot, selected: 8, mode: 'survival',
  };
  const req = { size: [1, 1, 1] as [number, number, number], name: '夹具', palette: ['minecraft:air', 'test:panel'], blocks: Uint16Array.of(1), order: Uint32Array.of(7), dataVersion: 123 };
  const open = () => new StructureService(new UserStructureStore(dir), { vanillaStructures: () => ({ available: false, gameVersion: null, ids: [] }), readVanillaStructure: async () => null });

  it('T-STR-INV-1 旧索引缺字段读回 null；同 ID 只改物品栏，重开能读回，NBT 字节不变', async () => {
    const service = open();
    const old = await service.store.saveData(req);
    if (!old.ok) throw Error('save failed');
    const id = old.structure.id;
    expect(old.structure).not.toHaveProperty('inventory');
    expect((await open().read(id))?.inventory).toBeNull();
    const before = (await service.store.readRaw(id))!.bytes;
    expect((await service.read(id))?.inventory).toBeNull();
    expect(await service.store.saveData({ ...req, replaces: id, inventory })).toMatchObject({ ok: true, structure: { id } });
    expect((await service.read(id))?.inventory).toEqual(inventory);
    // 旧快照没有 skin 键，重开后也保持缺省。
    expect(StructureDataSchema.parse(await open().read(id)).inventory).toStrictEqual(inventory);
    const after = (await service.store.readRaw(id))!.bytes;
    expect(after).toEqual(before);
    const root = readNbt(gunzipSync(after)).value;
    expect(root.has('inventory')).toBe(false);
    expect(root.has('build_order')).toBe(true);
  });

  it('T-STR-INV-2 覆盖更换 ID 时采用新物品栏；旧调用方省略字段时随条目迁移', async () => {
    const service = open();
    const old = await service.store.saveData({ ...req, inventory });
    if (!old.ok) throw Error('save failed');
    const updated = { ...inventory, selected: 0, offhand: null, mode: 'creative' as const };
    const next = await service.store.saveData({ ...req, dataVersion: 124, inventory: updated, replaces: old.structure.id });
    if (!next.ok) throw Error('replace failed');
    expect(next.structure.id).not.toBe(old.structure.id);
    expect(await service.read(old.structure.id)).toBeNull();
    expect((await open().read(next.structure.id))?.inventory).toEqual(updated);
    expect(await service.store.saveData({ ...req, replaces: next.structure.id })).toMatchObject({ ok: true, structure: { id: old.structure.id, inventory: updated } });
  });

  it('T-STR-INV-3 IPC 拒绝槽数、数量、ID、模式、选格或对象字段非法的快照', () => {
    const schema = IPC_ARGS[IPC.structures.save];
    expect(schema.safeParse([{ ...req, inventory }]).success).toBe(true);
    for (const patch of [
      { hotbar: [] }, { main: Array<null>(28).fill(null) }, { armor: [] }, { selected: -1 }, { selected: 9 }, { selected: 0.5 },
      { mode: 'spectator' }, { offhand: { ...slot, count: 0 } }, { offhand: { ...slot, count: 65 } }, { offhand: { ...slot, count: 1.5 } },
      { offhand: { ...slot, id: 'bolt' } }, { offhand: { ...slot, id: 'test:../x' } }, { offhand: { ...slot, id: 'test:?' } },
      { offhand: { ...slot, extra: true } }, { extra: true },
    ]) expect(schema.safeParse([{ ...req, inventory: { ...inventory, ...patch } }]).success).toBe(false);
  });

  const skinId = '0123456789abcdef'.repeat(4);
  it.each([
    { source: 'default', model: 'wide' },
    { source: 'user', id: skinId, model: 'slim' },
  ] as const)('T-STR-INV-4 带 $source 皮肤的快照保存后，重开能原样读回', async (skin) => {
    const snapshot = { ...inventory, skin };
    const [request] = IPC_ARGS[IPC.structures.save].parse([{ ...req, inventory: snapshot }]);
    const saved = await open().store.saveData(request);
    if (!saved.ok) throw Error('save failed');
    expect(StructureDataSchema.parse(await open().read(saved.structure.id)).inventory).toStrictEqual(snapshot);
  });

  it('T-STR-INV-6 带组件的物品（药水、附魔书、画、烟花、不祥旗帜）保存后，重开能原样读回', async () => {
    const snapshot: StructureInventory = {
      ...inventory,
      hotbar: [
        { id: 'minecraft:potion', count: 1, components: { potion: 'strong_swiftness' } },
        { id: 'minecraft:enchanted_book', count: 1, components: { storedEnchantments: { sharpness: 5, binding_curse: 1 } } },
        { id: 'minecraft:diamond_sword', count: 1, components: { enchantments: { sharpness: 2 } } },
        { id: 'minecraft:painting', count: 3, components: { paintingVariant: 'kebab' } },
        { id: 'minecraft:firework_rocket', count: 64, components: { flightDuration: 2 } },
        { id: 'minecraft:white_banner', count: 1, components: { ominousBanner: true } },
        { id: 'minecraft:suspicious_stew', count: 1, components: { stewEffects: [{ id: 'night_vision', duration: 100 }] } },
        null,
        null,
      ],
    };
    const [request] = IPC_ARGS[IPC.structures.save].parse([{ ...req, inventory: snapshot }]);
    const saved = await open().store.saveData(request);
    if (!saved.ok) throw Error('save failed');
    expect(StructureDataSchema.parse(await open().read(saved.structure.id)).inventory).toStrictEqual(snapshot);
    // 组件不认识的字段、超出范围的值在保存的边界上就拒绝
    expect(IPC_ARGS[IPC.structures.save].safeParse([{ ...req, inventory: { ...snapshot, offhand: { id: 'minecraft:potion', count: 1, components: { script: 'x' } } } }]).success).toBe(false);
    expect(IPC_ARGS[IPC.structures.save].safeParse([{ ...req, inventory: { ...snapshot, offhand: { id: 'minecraft:firework_rocket', count: 1, components: { flightDuration: 9 } } } }]).success).toBe(false);
  });

  it('T-STR-INV-5 物品栏与模板对皮肤值的校验一致，保存 IPC 拒绝非法值', () => {
    const samples = [
      ...['wide', 'slim'].flatMap((model) => [
        { skin: { source: 'default', model }, valid: true },
        { skin: { source: 'user', id: skinId, model }, valid: true },
      ]),
      { skin: { source: 'default', model: 'wide', id: skinId }, valid: false },
      { skin: { source: 'user', model: 'wide', id: skinId, extra: true }, valid: false },
      { skin: { source: 'default', model: 'unknown' }, valid: false },
      { skin: { source: 'user', model: 'unknown', id: skinId }, valid: false },
      { skin: { source: 'user', model: 'wide' }, valid: false },
      { skin: { source: 'user', model: 'wide', id: skinId.slice(1) }, valid: false },
      { skin: { source: 'user', model: 'wide', id: skinId.toUpperCase() }, valid: false },
      { skin: { source: 'user', model: 'wide', id: 'g'.repeat(64) }, valid: false },
      { skin: { source: 'other', model: 'wide' }, valid: false },
      { skin: null, valid: false },
    ];
    for (const { skin, valid } of samples) {
      const snapshot = { ...inventory, skin };
      expect(SkinValueSchema.safeParse(skin).success).toBe(valid);
      expect(StructureInventorySchema.safeParse(snapshot).success).toBe(valid);
      expect(IPC_ARGS[IPC.structures.save].safeParse([{ ...req, inventory: snapshot }]).success).toBe(valid);
    }
  });
});

describe('T-STR-VL-1 原版层里的结构', () => {
  function makeGame(): string {
    const game = join(dir, '.minecraft');
    writeFiles(join(game, 'versions', '9.9'), { '9.9.json': JSON.stringify({ id: '9.9', type: 'release', releaseTime: '2030-01-01T00:00:00+00:00' }) });
    writeZip(join(game, 'versions', '9.9', '9.9.jar'), [
      { name: 'version.json', data: JSON.stringify({ id: '9.9', world_version: 12345, pack_version: 42 }) },
      { name: 'assets/minecraft/textures/block/stone.png', data: solidPng('#808080') },
      { name: 'data/minecraft/structure/village/house_1.nbt', data: house },
      { name: 'data/minecraft/structure/empty.nbt', data: house },
      { name: 'data/minecraft/structure/Bad Name.nbt', data: house },
      { name: 'data/minecraft/recipe/x.json', data: '{}' },
      { name: 'data/other/structure/y.nbt', data: house },
    ]);
    return game;
  }

  it('只列出 minecraft 的结构；资源栈看不到 data/', async () => {
    const [install] = await listVersions(makeGame());
    const layer = await openVanillaLayer(install!);
    try {
      expect(layer.vanilla.dataVersion).toBe(12345);
      for (const [layerVersion, input, expected] of [[layer.vanilla.dataVersion, null, 12345], [null, null, 4790], [12345, 12, 12]] as const) {
        const store = new UserStructureStore(dir, async () => layerVersion);
        const saved = await store.saveData({ name: '版本', size: [1, 1, 1], palette: ['minecraft:air'], blocks: new Uint16Array(1), order: null, dataVersion: input });
        if (!saved.ok) throw Error('save failed');
        const raw = (await store.readRaw(saved.structure.id))!;
        expect(decodeStructureFile(raw.bytes, raw.info).dataVersion).toBe(expected);
      }
      expect(layer.structures.ids).toEqual(['minecraft:empty', 'minecraft:village/house_1']);
      expect(layer.has('data/minecraft/structure/village/house_1.nbt')).toBe(false);
      expect(layer.list('data/')).toEqual([]);
      expect(await layer.read('data/minecraft/structure/village/house_1.nbt')).toBeNull();
      expect(await layer.read('data/minecraft/recipe/x.json')).toBeNull();
      expect(layer.has('assets/minecraft/textures/block/stone.png')).toBe(true);
      expect(await layer.structures.read('minecraft:recipe/x')).toBeNull();
      expect(await layer.structures.read('minecraft:../recipe/x')).toBeNull();
      const bytes = await layer.structures.read('minecraft:village/house_1');
      expect(bytes && decodeStructureFile(bytes, { id: 'minecraft:village/house_1', name: 'house_1' }).stats.solid).toBe(2);

      // StructureService：只读列表里有的原版 ID，按层的 revision 缓存
      const source: VanillaStructureSource = {
        vanillaStructures: () => ({ available: true, gameVersion: layer.name, ids: [...layer.structures.ids] }),
        readVanillaStructure: async (id) => {
          const b = await layer.structures.read(id);
          return b ? { bytes: b, revision: layer.revision } : null;
        },
      };
      const svc = new StructureService(new UserStructureStore(join(dir, 'ud')), source);
      expect((await svc.list()).vanilla).toEqual({ available: true, gameVersion: '9.9', ids: ['minecraft:empty', 'minecraft:village/house_1'] });
      expect(await svc.info('minecraft:village/house_1')).toMatchObject({ name: 'house_1', size: [2, 2, 2], solid: 2, format: 'nbt' });
      expect(await svc.read('minecraft:village/house_2')).toBeNull();
    } finally {
      layer.close();
    }
  });
});

describe('T-STR-IPC-1 入参 schema', () => {
  it('structures.*', () => {
    const rename = IPC_ARGS[IPC.structures.rename];
    for (const name of ['', '   ', 'x'.repeat(201)]) expect(rename.safeParse(['user:' + 'a'.repeat(32), name]).success).toBe(false);
    expect(rename.safeParse(['minecraft:a', '房子']).success).toBe(false);
    const read = IPC_ARGS[IPC.structures.read];
    for (const ok of ['minecraft:trial_chambers/chamber/chamber_1', 'user:' + 'a'.repeat(32)]) expect(read.safeParse([ok]).success).toBe(true);
    for (const bad of ['minecraft:../x', 'minecraft:a/./b', 'user:abc', 'C:\\x.nbt', 'x'.repeat(300), 1, null]) expect(read.safeParse([bad]).success).toBe(false);
    expect(IPC_ARGS[IPC.structures.remove].safeParse(['minecraft:a']).success).toBe(false);
    expect(IPC_ARGS[IPC.structures.remove].safeParse(['user:' + 'a'.repeat(32)]).success).toBe(true);
    expect(IPC_ARGS[IPC.structures.import].safeParse(['C:\\a.nbt']).success).toBe(false);
    expect(IPC_ARGS[IPC.structures.list].safeParse([]).success).toBe(true);
  });

  it('resources.readMany 只能读方块状态和模型 JSON', () => {
    const s = IPC_ARGS[IPC.resources.readMany];
    expect(s.safeParse([['assets/minecraft/blockstates/oak_stairs.json', 'assets/minecraft/models/block/stairs.json', 'assets/mypack/models/block/a/b.json']]).success).toBe(true);
    for (const bad of ['data/minecraft/structure/a.nbt', 'assets/minecraft/textures/block/stone.png', 'assets/minecraft/models/../../x.json', 'assets/minecraft/models/block/a.png', '/assets/minecraft/models/a.json']) {
      expect(s.safeParse([[bad]]).success).toBe(false);
    }
    expect(s.safeParse([[]]).success).toBe(false);
    expect(s.safeParse([Array.from({ length: 513 }, () => 'assets/minecraft/models/a.json')]).success).toBe(false);
  });
});
