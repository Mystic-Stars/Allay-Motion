// 把 StructureData 写成游戏结构方块用的 .nbt（docs/structures.md 13.4，S6）：编辑器里搭的结构存进用户结构时用。
// 写出的是未压缩的 NBT（调用方自己 gzip）；格式和游戏读的一样：size、palette（Name + Properties）、稀疏的 blocks（pos + state）、空的 entities。
// 搭建顺序写在自有的扩展字段 build_order 里（和 blocks 一一对应的整数数组，步号从 1 起，0 是不知道），游戏读这个文件时会忽略它。
import { blockEntityId, type BlockEntityData } from './block-entity';
import { BIOME_KEY, type BiomeGrid } from './biomes';
import { AIR, BUILD_ORDER_KEY, MAX_STRUCTURE_INFLATED_BYTES, StructureError, litematicBits, parseBlockState, type StructureData } from './structure';
import { NBT_MAX_NODES, NBT_LONG, NBT_SHORT, NBT_LONG_ARRAY, NBT_BYTE_ARRAY } from './nbt';

class Out {
  private buf = new Uint8Array(1 << 16);
  private n = 0;
  private reserve(k: number): void {
    if (this.n + k > MAX_STRUCTURE_INFLATED_BYTES) throw new StructureError('too-large', '结构写出后太大');
    if (this.n + k <= this.buf.length) return;
    let cap = this.buf.length * 2;
    while (cap < this.n + k) cap *= 2;
    const next = new Uint8Array(cap);
    next.set(this.buf.subarray(0, this.n));
    this.buf = next;
  }
  u8(v: number): void {
    this.reserve(1);
    this.buf[this.n++] = v & 0xff;
  }
  i16(v: number): void {
    this.u8(v >> 8);
    this.u8(v);
  }
  i32(v: number): void {
    this.reserve(4);
    this.buf[this.n++] = (v >>> 24) & 0xff;
    this.buf[this.n++] = (v >>> 16) & 0xff;
    this.buf[this.n++] = (v >>> 8) & 0xff;
    this.buf[this.n++] = v & 0xff;
  }
  /** 修订版 UTF-8 的字符串（长度前缀 2 字节） */
  str(s: string): void {
    const bytes: number[] = [];
    for (let i = 0; i < s.length; i++) {
      const c = s.charCodeAt(i);
      if (c !== 0 && c < 0x80) bytes.push(c);
      else if (c < 0x800) bytes.push(0xc0 | (c >> 6), 0x80 | (c & 0x3f));
      else bytes.push(0xe0 | (c >> 12), 0x80 | ((c >> 6) & 0x3f), 0x80 | (c & 0x3f));
    }
    if (bytes.length > 65535) throw new StructureError('too-large', 'NBT 字符串太长');
    this.i16(bytes.length);
    this.reserve(bytes.length);
    for (const b of bytes) this.buf[this.n++] = b;
  }
  tag(type: number, name: string): void {
    this.u8(type);
    this.str(name);
  }
  int(name: string, value: number): void {
    this.tag(INT, name);
    this.i32(value);
  }
  text(name: string, value: string): void {
    this.tag(STRING, name);
    this.str(value);
  }
  xyz(name: string, [x, y, z]: [number, number, number]): void {
    this.tag(COMPOUND, name);
    this.int('x', x);
    this.int('y', y);
    this.int('z', z);
    this.u8(0);
  }
  emptyList(name: string): void {
    this.tag(LIST, name);
    this.u8(COMPOUND);
    this.i32(0);
  }
  done(): Uint8Array {
    return this.buf.slice(0, this.n);
  }
}

const INT = 3;
const STRING = 8;
const LIST = 9;
const COMPOUND = 10;
const INT_ARRAY = 11;

function writeBiomes(o: Out, biomes: BiomeGrid | undefined): void {
  if (!biomes) return;
  o.tag(COMPOUND, BIOME_KEY);
  o.tag(INT_ARRAY, 'offset');
  o.i32(3);
  for (const value of biomes.offset) o.i32(value);
  o.tag(LIST, 'palette');
  o.u8(STRING);
  o.i32(biomes.palette.length);
  for (const name of biomes.palette) o.str(name);
  o.tag(NBT_BYTE_ARRAY, 'cells');
  o.i32(biomes.cells.length);
  for (const cell of biomes.cells) o.u8(cell);
  o.u8(0);
}

function writePaletteEntry(o: Out, state: string): void {
  const s = parseBlockState(state);
  o.tag(STRING, 'Name');
  o.str(s?.name ?? AIR);
  const props = Object.entries(s?.props ?? {});
  if (props.length > 0) {
    o.tag(COMPOUND, 'Properties');
    for (const [k, v] of props) {
      o.tag(STRING, k);
      o.str(v);
    }
    o.u8(0);
  }
  o.u8(0);
}

// 仓库已核对的 26.1.2 数据版本。写新版方块实体时不沿用旧版本号。
export const DEFAULT_STRUCTURE_DATA_VERSION = 4790;
function outputVersion(data: Pick<StructureData, 'blockEntities'>, version: number | null) {
  return data.blockEntities?.length ? Math.max(version ?? 0, DEFAULT_STRUCTURE_DATA_VERSION) : version;
}

function writeList(o: Out, key: string, type: number, length: number): void {
  o.tag(LIST, key);
  o.u8(type);
  o.i32(length);
}

function writeItem(o: Out, item: { id: string; count: number }): void {
  o.text('id', item.id);
  o.int('count', item.count);
}

function writeEntityFields(o: Out, data: BlockEntityData): void {
  if ('ominous' in data && data.ominous !== undefined) {
    o.tag(1, 'ominous');
    o.u8(Number(data.ominous));
  }
  if ('customName' in data && data.customName !== undefined) {
    o.tag(COMPOUND, 'CustomName');
    o.text('text', data.customName);
    o.u8(0);
  }
  switch (data.kind) {
    case 'banner':
      writeList(o, 'patterns', COMPOUND, data.patterns.length);
      for (const layer of data.patterns) {
        o.text('pattern', layer.pattern);
        o.text('color', layer.color);
        o.u8(0);
      }
      break;
    case 'sign':
      for (const face of ['front', 'back'] as const) {
        const side = data[face];
        o.tag(COMPOUND, `${face}_text`);
        writeList(o, 'messages', COMPOUND, 4);
        for (const text of side.messages) { o.text('text', text); o.u8(0); }
        o.text('color', side.color);
        o.tag(1, 'has_glowing_text');
        o.u8(Number(side.glowing));
        o.u8(0);
      }
      o.tag(1, 'is_waxed');
      o.u8(Number(data.waxed));
      break;
    case 'decorated_pot':
      writeList(o, 'sherds', STRING, 4);
      for (const id of data.sherds) o.str(id);
      break;
    case 'skull':
      if (data.profileName !== undefined) {
        o.tag(COMPOUND, 'profile');
        o.text('name', data.profileName);
        o.u8(0);
      }
      if (data.noteBlockSound) o.text('note_block_sound', data.noteBlockSound);
      break;
    case 'spawner':
    case 'trial_spawner':
      if (data.kind === 'trial_spawner' && data.config) o.text('normal_config', data.config);
      if (data.entity) {
        o.tag(COMPOUND, data.kind === 'spawner' ? 'SpawnData' : 'spawn_data');
        o.tag(COMPOUND, 'entity');
        o.text('id', data.entity);
        o.u8(0);
        o.u8(0);
      }
      break;
    case 'vault':
      if (data.displayItem) {
        o.tag(COMPOUND, 'shared_data');
        o.tag(COMPOUND, 'display_item');
        writeItem(o, data.displayItem);
        o.u8(0);
        o.u8(0);
      }
      break;
    case 'campfire':
      writeList(o, 'Items', COMPOUND, data.items.filter(item => item !== null).length);
      for (const [slot, item] of data.items.entries()) {
        if (!item) continue;
        o.tag(1, 'Slot');
        o.u8(slot);
        writeItem(o, item);
        o.u8(0);
      }
      break;
  }
}

function writeEntityList(o: Out, data: StructureData, format: 'schem' | 'litematic'): void {
  const entries = data.blockEntities ?? [];
  writeList(o, format === 'schem' ? 'BlockEntities' : 'TileEntities', COMPOUND, entries.length);
  const [X, , Z] = data.size;
  for (const { index, data: entity } of entries) {
    const x = index % X, z = Math.floor(index / X) % Z, y = Math.floor(index / (X * Z));
    const id = blockEntityId(entity, data.palette[data.blocks[index]!]!);
    if (format === 'schem') {
      o.text('Id', id);
      o.tag(INT_ARRAY, 'Pos');
      o.i32(3);
      for (const v of [x, y, z]) o.i32(v);
      o.tag(COMPOUND, 'Data');
    } else {
      o.text('id', id);
      o.int('x', x); o.int('y', y); o.int('z', z);
    }
    writeEntityFields(o, entity);
    if (format === 'schem') o.u8(0);
    o.u8(0);
  }
}

/**
 * 结构 → 未压缩的 .nbt。order（可选，长度等于体积，0 表示不知道）按 blocks 的顺序写进 build_order；
 * 空气不写（游戏的结构方块存的也是稀疏的方块列表）
 */
export function encodeStructureNbt(data: Pick<StructureData, 'size' | 'palette' | 'blocks' | 'dataVersion' | 'blockEntities' | 'biomes'>, order?: Uint32Array | null): Uint8Array {
  const [X, Y, Z] = data.size;
  const o = new Out();
  o.tag(COMPOUND, '');
  const version = outputVersion(data, data.dataVersion);
  writeBiomes(o, data.biomes);
  if (version !== null) {
    o.tag(INT, 'DataVersion');
    o.i32(version);
  }
  o.tag(LIST, 'size');
  o.u8(INT);
  o.i32(3);
  for (const v of data.size) o.i32(v);
  // 调色板：只写用到的（空气不写），下标重新编
  const used = new Map<number, number>();
  for (let i = 0; i < data.blocks.length; i++) {
    const p = data.blocks[i]!;
    if (p !== 0 && !used.has(p)) used.set(p, used.size);
  }
  o.tag(LIST, 'palette');
  o.u8(COMPOUND);
  o.i32(used.size);
  for (const p of used.keys()) {
    writePaletteEntry(o, data.palette[p]!);
  }
  let count = 0;
  for (let i = 0; i < data.blocks.length; i++) if (data.blocks[i] !== 0) count++;
  // 一个稀疏方块至少六个 NBT 节点；超出读取器预算的文件不用生成。
  if (count * 6 > NBT_MAX_NODES) throw new StructureError('too-large', '结构的方块节点过多');
  o.tag(LIST, 'blocks');
  o.u8(COMPOUND);
  o.i32(count);
  let nextEntity = 0;
  for (let y = 0; y < Y; y++)
    for (let z = 0; z < Z; z++)
      for (let x = 0; x < X; x++) {
        const i = (y * Z + z) * X + x;
        const p = data.blocks[i]!;
        if (p === 0) continue;
        o.tag(LIST, 'pos');
        o.u8(INT);
        o.i32(3);
        o.i32(x);
        o.i32(y);
        o.i32(z);
        o.tag(INT, 'state');
        o.i32(used.get(p)!);
        const entry = data.blockEntities?.[nextEntity];
        if (entry?.index === i) {
          o.tag(COMPOUND, 'nbt');
          o.text('id', blockEntityId(entry.data, data.palette[p]!));
          writeEntityFields(o, entry.data);
          o.u8(0);
          nextEntity++;
        }
        o.u8(0);
      }
  o.tag(LIST, 'entities');
  o.u8(COMPOUND);
  o.i32(0);
  if (order) {
    o.tag(INT_ARRAY, BUILD_ORDER_KEY);
    o.i32(count);
    for (let i = 0; i < data.blocks.length; i++) if (data.blocks[i] !== 0) o.i32(order[i]!);
  }
  o.u8(0);
  return o.done();
}

/** Sponge v3：无名根下的 Schematic，Blocks.Data 是按 X、Z、Y 顺序排列的无符号变长整数。 */
export function encodeSpongeV3(data: StructureData, dataVersion: number): Uint8Array {
  const o = new Out();
  o.tag(COMPOUND, '');
  writeBiomes(o, data.biomes);
  o.tag(COMPOUND, 'Schematic');
  o.int('Version', 3);
  o.int('DataVersion', outputVersion(data, dataVersion)!);
  for (const [axis, name] of ['Width', 'Height', 'Length'].entries()) {
    o.tag(NBT_SHORT, name);
    o.i16(data.size[axis]!);
  }
  o.tag(INT_ARRAY, 'Offset');
  o.i32(3);
  for (let i = 0; i < 3; i++) o.i32(0);
  o.tag(COMPOUND, 'Blocks');
  o.tag(COMPOUND, 'Palette');
  data.palette.forEach((state, i) => o.int(state, i));
  o.u8(0);
  let length = 0;
  for (const index of data.blocks) length += index < 128 ? 1 : index < 16384 ? 2 : 3;
  o.tag(NBT_BYTE_ARRAY, 'Data');
  o.i32(length);
  for (let index of data.blocks) {
    while (index >= 128) {
      o.u8((index & 127) | 128);
      index >>>= 7;
    }
    o.u8(index);
  }
  writeEntityList(o, data, 'schem');
  o.u8(0);
  o.u8(0);
  o.u8(0);
  return o.done();
}

/** Litematic v6：一个区域，按 X、Z、Y 顺序连续写入调色板下标。 */
export function encodeLitematicV6(data: StructureData, dataVersion: number, time = Date.now()): Uint8Array {
  const o = new Out();
  o.tag(COMPOUND, '');
  writeBiomes(o, data.biomes);
  o.int('Version', 6);
  o.int('SubVersion', 1);
  o.int('MinecraftDataVersion', outputVersion(data, dataVersion)!);
  o.tag(COMPOUND, 'Metadata');
  o.text('Name', data.name);
  o.text('Author', '');
  o.text('Description', '');
  o.int('RegionCount', 1);
  o.int('TotalVolume', data.blocks.length);
  o.int('TotalBlocks', data.stats.solid);
  o.xyz('EnclosingSize', data.size);
  for (const field of ['TimeCreated', 'TimeModified']) {
    o.tag(NBT_LONG, field);
    o.i32(Math.floor(time / 2 ** 32));
    o.i32(time);
  }
  o.u8(0);
  o.tag(COMPOUND, 'Regions');
  o.tag(COMPOUND, 'main');
  o.xyz('Position', [0, 0, 0]);
  o.xyz('Size', data.size);
  o.tag(LIST, 'BlockStatePalette');
  o.u8(COMPOUND);
  o.i32(data.palette.length);
  for (const state of data.palette) writePaletteEntry(o, state);
  const bits = litematicBits(data.palette.length);
  o.tag(NBT_LONG_ARRAY, 'BlockStates');
  o.i32(Math.ceil((data.blocks.length * bits) / 64));
  let hi = 0;
  let lo = 0;
  let shift = 0;
  for (const value of data.blocks) {
    if (shift < 32) {
      lo |= value << shift;
      if (shift + bits > 32) hi |= value >>> (32 - shift);
    } else {
      hi |= value << (shift - 32);
    }
    shift += bits;
    if (shift >= 64) {
      o.i32(hi);
      o.i32(lo);
      shift -= 64;
      // 跨界时，当前下标剩余的高位落在下一个 long 的最低位。
      lo = value >>> (bits - shift);
      hi = 0;
    }
  }
  if (shift > 0) {
    o.i32(hi);
    o.i32(lo);
  }
  writeEntityList(o, data, 'litematic');
  for (const field of ['Entities', 'PendingBlockTicks', 'PendingFluidTicks']) o.emptyList(field);
  o.u8(0);
  o.u8(0);
  o.u8(0);
  return o.done();
}
