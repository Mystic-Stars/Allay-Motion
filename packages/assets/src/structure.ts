// 结构（docs/structures.md 3）：原版结构 .nbt、Litematica .litematic、Sponge .schem 三种格式统一转成 StructureData。
// 纯逻辑，输入是已经解压、读成 NBT 的根（nbt.ts）。gzip 由主进程用 zlib 解。
// 一律展开成稠密数组，下标 (y·Z + z)·X + x；palette[0] 固定是空气。看不见的方块（结构空位、jigsaw、数据标记等）在这里就换成空气。
import { BlockEntitiesSchema, BlockEntityReader, sortedBlockEntities, validBlockEntityIndices, type BlockEntityData } from './block-entity';
import { StructureError } from './structure-error';
import { z } from 'zod';
import { StackComponentsSchema } from './creative';
import { parseResourceId } from './ids';
import { NbtLimitError, nbtCompound, nbtList, nbtLongArray, nbtNumber, nbtString, readNbt, type NbtCompound, type NbtRoot, type NbtValue } from './nbt';
import { BiomeGridSchema, readBiomes, validBiomeGrid, type BiomeGrid } from './biomes';

export { StructureError } from './structure-error';

export const STRUCTURE_FORMATS = ['nbt', 'litematic', 'schem'] as const;

/** 用户结构 .nbt 里自有的扩展字段：搭建顺序（structure-write.ts） */
export const BUILD_ORDER_KEY = 'build_order';
/** 读取旧版导出文件时用来识别不跨 long 的布局。 */
export const LITEMATIC_PACKING_KEY = 'BlockStatePacking';
export type StructureFormat = (typeof STRUCTURE_FORMATS)[number];

/** 上限（3.7） */
export const MAX_STRUCTURE_AXIS = 1024;
export const MAX_STRUCTURE_VOLUME = 256 * 256 * 256;
export const MAX_STRUCTURE_PALETTE = 65_535;
export const MAX_LITEMATIC_REGIONS = 256;
/** 导入文件（压缩后）和解压后的大小上限 */
export const MAX_STRUCTURE_FILE_BYTES = 64 * 1024 * 1024;
export const MAX_STRUCTURE_INFLATED_BYTES = 256 * 1024 * 1024;

export const AIR = 'minecraft:air';

/** 结构 ID：原版 minecraft:<路径>，用户导入 user:<sha256 前 32 位> */
export const VANILLA_STRUCTURE_ID_RE = /^minecraft:[a-z0-9_-]+(?:\/[a-z0-9_.-]+)*$/;
export const USER_STRUCTURE_ID_RE = /^user:([0-9a-f]{32})$/;
export const StructureIdSchema = z
  .string()
  .max(256)
  .refine((s) => (VANILLA_STRUCTURE_ID_RE.test(s) && !s.split('/').some((seg) => seg === '.' || seg === '..' || seg.startsWith('.'))) || USER_STRUCTURE_ID_RE.test(s), { message: 'invalid structure id' });

/** jar 里原版结构所在的前缀 */
export const VANILLA_STRUCTURE_PREFIX = 'data/minecraft/structure/';

/** 原版结构 ID → jar 里的条目名；不是合法的原版 ID 时为 null */
export function vanillaStructurePath(id: string): string | null {
  if (!StructureIdSchema.safeParse(id).success || !id.startsWith('minecraft:')) return null;
  return `${VANILLA_STRUCTURE_PREFIX}${id.slice('minecraft:'.length)}.nbt`;
}

/** jar 里的条目名 → 原版结构 ID；不在结构目录下、不是 .nbt、拼不成合法 ID 时为 null */
export function vanillaStructureId(path: string): string | null {
  if (!path.startsWith(VANILLA_STRUCTURE_PREFIX) || !path.endsWith('.nbt')) return null;
  const id = `minecraft:${path.slice(VANILLA_STRUCTURE_PREFIX.length, -'.nbt'.length)}`;
  return StructureIdSchema.safeParse(id).success ? id : null;
}

const inventorySlot = z.strictObject({
  id: z.string().max(256).regex(/^[a-z0-9_.-]+:[a-z0-9_./-]+$/).refine((id) => parseResourceId(id) !== null),
  count: z.int().min(1).max(64),
  /** 药水、附魔书这些带的组件（创造物品栏，主控 2026-12-09）；旧快照没有 */
  components: StackComponentsSchema.optional(),
}).nullable();

// 与 template-sdk 的 SkinValueSchema 保持一致，assets 只依赖 zod。
const skinModel = z.enum(['wide', 'slim']);
const inventorySkin = z.discriminatedUnion('source', [
  z.strictObject({ source: z.literal('default'), model: skinModel }),
  z.strictObject({ source: z.literal('user'), id: z.string().length(64).regex(/^[0-9a-f]{64}$/), model: skinModel }),
  z.strictObject({ source: z.literal('preset'), texture: z.string().regex(/^(?:[a-z][a-z0-9_-]{0,31}:skin\/[a-z][a-z0-9_-]{0,31}|minecraft:entity\/player\/(?:wide|slim)\/[a-z]{1,31})$/), model: skinModel }),
]);

export const StructureInventorySchema = z.strictObject({
  hotbar: z.array(inventorySlot).length(9),
  main: z.array(inventorySlot).length(27),
  armor: z.array(inventorySlot).length(4),
  offhand: inventorySlot,
  selected: z.int().min(0).max(8),
  mode: z.enum(['creative', 'survival']),
  skin: inventorySkin.optional(),
});
export type StructureInventory = z.infer<typeof StructureInventorySchema>;

export interface StructureData {
  formatVersion: 1;
  id: string;
  format: StructureFormat;
  name: string;
  /** X、Y、Z */
  size: [number, number, number];
  /** 规范化的方块状态（属性按键名排序）；palette[0] 是 minecraft:air */
  palette: string[];
  /** 长度 X·Y·Z，下标 (y·Z + z)·X + x */
  blocks: Uint16Array | Uint32Array;
  /** 仅保留支持的方块实体，按 blocks 下标严格递增。 */
  blockEntities?: { index: number; data: BlockEntityData }[];
  dataVersion: number | null;
  /** unknown：调色板里认不出是什么、当成空气的格数（没有时不写） */
  stats: { solid: number; distinctStates: number; unknown?: number };
  warnings: string[];
  /**
   * 搭建顺序（可选，S6）：长度等于体积，每个非空气格子的步号（从 1 起），0 表示不知道。编辑器里搭的结构有，
   * 存成用户结构的 .nbt 时写在扩展字段 build_order 里；导入的结构一般没有
   */
  order?: Uint32Array;
  /** 从存档保留的群系，和方块分开存。 */
  biomes?: BiomeGrid;
}

const typedArray = <T extends ArrayBufferView>(ctor: abstract new (...args: never[]) => T) => z.custom<T>((v) => v instanceof ctor, { message: `expected ${ctor.name}` });
const axis = z.int().min(1).max(MAX_STRUCTURE_AXIS);

/** 跨进程、跨线程的边界校验：尺寸、数组长度等于体积、下标都在调色板内 */
export const StructureDataSchema = z
  .strictObject({
    formatVersion: z.literal(1),
    id: StructureIdSchema,
    format: z.enum(STRUCTURE_FORMATS),
    name: z.string().max(200),
    size: z.tuple([axis, axis, axis]),
    palette: z.array(z.string().min(1).max(4096)).min(1).max(MAX_STRUCTURE_PALETTE),
    blocks: z.union([typedArray<Uint16Array>(Uint16Array), typedArray<Uint32Array>(Uint32Array)]),
    dataVersion: z.int().nullable(),
    stats: z.strictObject({ solid: z.int().min(0), distinctStates: z.int().min(0), unknown: z.int().min(1).optional() }),
    warnings: z.array(z.string().max(500)).max(100),
    order: typedArray<Uint32Array>(Uint32Array).optional(),
    biomes: BiomeGridSchema.optional(),
    blockEntities: BlockEntitiesSchema.optional(),
    inventory: StructureInventorySchema.nullable().optional(),
  })
  .refine(validBlockEntityIndices, { message: 'invalid block entity indices' })
  .refine(validBiomeGrid, { message: 'invalid biome grid' })
  .refine((s) => s.palette[0] === AIR, { message: 'palette[0] must be air' })
  .refine((s) => s.size[0] * s.size[1] * s.size[2] <= MAX_STRUCTURE_VOLUME && s.blocks.length === s.size[0] * s.size[1] * s.size[2], { message: 'blocks length must equal volume' })
  .refine((s) => s.order === undefined || s.order.length === s.blocks.length, { message: 'order length must equal volume' })
  .refine(
    (s) => {
      const n = s.palette.length;
      const b = s.blocks;
      for (let i = 0; i < b.length; i++) if (b[i]! >= n) return false;
      return true;
    },
    { message: 'block index out of palette' },
  );

// ---- 方块状态字符串 ----

export interface BlockState {
  name: string;
  props: Record<string, string>;
}

const NAME_RE = /^[a-z0-9_.-]+:[a-z0-9_./-]+$/;
const PROP_RE = /^[a-z0-9_]+$/;

/** 名字补命名空间、转小写；不合法时为 null */
function normalizeName(raw: string): string | null {
  const s = raw.trim().toLowerCase();
  const name = s.includes(':') ? s : `minecraft:${s}`;
  if (!NAME_RE.test(name) || name.length > 256) return null;
  const path = name.slice(name.indexOf(':') + 1);
  return path.split('/').every((seg) => seg !== '' && seg !== '.' && seg !== '..') ? name : null;
}

/** 方块状态的属性（facing: 'north'）：键和值的写法和结构调色板里的一样 */
export const BlockStatePropsSchema = z.record(z.string().regex(PROP_RE), z.string().regex(PROP_RE)).refine((p) => Object.keys(p).length <= 16, 'at most 16 block state properties');

/** 规范化的方块状态字符串：属性按键名排序；没有属性时只有名字 */
export function canonicalBlockState(state: BlockState): string {
  const keys = Object.keys(state.props).sort();
  if (keys.length === 0) return state.name;
  return `${state.name}[${keys.map((k) => `${k}=${state.props[k]}`).join(',')}]`;
}

/** 解析 minecraft:oak_stairs[facing=north,half=bottom] 这样的字符串（容忍空格、缺命名空间、属性乱序）；不合法时为 null */
export function parseBlockState(text: string): BlockState | null {
  const s = text.trim();
  const open = s.indexOf('[');
  const name = normalizeName(open < 0 ? s : s.slice(0, open));
  if (!name) return null;
  const props: Record<string, string> = {};
  if (open >= 0) {
    if (!s.endsWith(']')) return null;
    const body = s.slice(open + 1, -1).trim();
    if (body) {
      for (const part of body.split(',')) {
        const eq = part.indexOf('=');
        if (eq < 0) return null;
        const k = part.slice(0, eq).trim().toLowerCase();
        const v = part.slice(eq + 1).trim().toLowerCase();
        if (!PROP_RE.test(k) || !PROP_RE.test(v)) return null;
        props[k] = v;
      }
    }
  }
  return { name, props };
}

/**
 * 原版和 Litematica 的调色板项。26.4 起写成 { id, properties? }，之前是 { Name, Properties? }；
 * 改键的确切版本不清楚，存档工具也可能混用，所以看内容，不看数据版本。认不出时为 null
 */
export function paletteEntryState(entry: NbtValue | undefined): BlockState | null {
  const c = nbtCompound(entry);
  const rawName = nbtString(c?.get('id')) ?? nbtString(c?.get('Name'));
  if (!c || rawName === undefined) return null;
  const name = normalizeName(rawName);
  if (!name) return null;
  const props: Record<string, string> = {};
  const p = nbtCompound(c.get('properties')) ?? nbtCompound(c.get('Properties'));
  if (p) {
    for (const [k, v] of p) {
      const sv = nbtString(v);
      if (sv === undefined) continue;
      const kk = k.toLowerCase();
      const vv = sv.toLowerCase();
      if (PROP_RE.test(kk) && PROP_RE.test(vv)) props[kk] = vv;
    }
  }
  return { name, props };
}

// ---- 看不见的方块（3.2） ----

/** 直接换成空气的方块 */
export const INVISIBLE_BLOCKS: ReadonlySet<string> = new Set(['minecraft:air', 'minecraft:cave_air', 'minecraft:void_air', 'minecraft:structure_void', 'minecraft:structure_block', 'minecraft:barrier', 'minecraft:light', 'minecraft:jigsaw']);
const JIGSAW = 'minecraft:jigsaw';

/** 统计“换成空气”的次数，写进 warnings */
class HiddenCounter {
  readonly counts = new Map<string, number>();
  add(name: string, n = 1): void {
    this.counts.set(name, (this.counts.get(name) ?? 0) + n);
  }
}

// ---- 调色板与稠密网格 ----

export class StructureBuilder {
  readonly palette: string[] = [AIR];
  private readonly index = new Map<string, number>([[AIR, 0]]);
  readonly hidden = new HiddenCounter();
  readonly warnings: string[] = [];
  readonly volume: number;
  readonly blocks: Uint32Array;
  readonly entities = new Map<number, BlockEntityData>();
  readonly entityReader: BlockEntityReader;
  /** 调色板项认不出的格数 */
  unknown = 0;
  /** 搭建顺序（读到 build_order 时才有） */
  order: Uint32Array | null = null;

  constructor(readonly size: [number, number, number]) {
    checkSize(size);
    this.volume = size[0] * size[1] * size[2];
    this.blocks = new Uint32Array(this.volume);
    this.entityReader = new BlockEntityReader(this.volume);
  }

  /** 方块状态 → 调色板下标；看不见的给 0（原版结构里的 jigsaw 由调用方先换成 final_state，其余格式里的 jigsaw 当空气） */
  stateIndex(state: BlockState): number {
    if (INVISIBLE_BLOCKS.has(state.name)) {
      if (state.name !== AIR) this.hidden.add(state.name);
      return 0;
    }
    const key = canonicalBlockState(state);
    let i = this.index.get(key);
    if (i === undefined) {
      i = this.palette.length;
      if (i >= MAX_STRUCTURE_PALETTE) throw new StructureError('too-large', `方块状态超过 ${MAX_STRUCTURE_PALETTE} 种`);
      this.palette.push(key);
      this.index.set(key, i);
    }
    return i;
  }

  warn(message: string): void {
    if (this.warnings.length < 50) this.warnings.push(message);
  }

  addEntity(index: number, nbt: NbtCompound | undefined, id?: string): void {
    const data = this.entityReader.read(nbt, this.palette[this.blocks[index]!], id);
    if (data) this.entities.set(index, data);
  }

  finish(meta: { id: string; format: StructureFormat; name: string; dataVersion: number | null }): StructureData {
    if (this.entityReader.skippedEntities) this.warnings.push(`忽略了 ${this.entityReader.skippedEntities} 个方块实体的内容`);
    if (this.entityReader.skippedFields) this.warnings.push(`忽略了 ${this.entityReader.skippedFields} 个方块实体字段`);
    if (this.unknown) this.warnings.unshift(`有 ${this.unknown} 个方块认不出是什么，当成了空气`);
    for (const [name, n] of this.hidden.counts) this.warn(`隐藏了 ${n} 个 ${name}`);
    const narrow = this.palette.length <= 0xffff;
    const blocks = narrow ? Uint16Array.from(this.blocks) : this.blocks;
    let solid = 0;
    for (let i = 0; i < blocks.length; i++) if (blocks[i] !== 0) solid++;
    return {
      formatVersion: 1,
      id: meta.id,
      format: meta.format,
      name: meta.name.slice(0, 200),
      size: [...this.size],
      palette: this.palette,
      blocks,
      dataVersion: meta.dataVersion,
      stats: { solid, distinctStates: this.palette.length - 1, ...(this.unknown ? { unknown: this.unknown } : {}) },
      warnings: this.warnings.map((w) => w.slice(0, 500)),
      ...sortedBlockEntities(this.entities),
      ...(this.order ? { order: this.order } : {}),
    };
  }
}

/** 和写出后重新导入 NBT 一样，按格子首次使用的顺序编号。带权模型用这个编号选择变体。 */
export function structureFromGrid(input: {
  size: [number, number, number]; palette: string[]; blocks: ArrayLike<number>; blockEntities?: unknown;
}, id: string): StructureData {
  const { size, palette, blocks } = input;
  checkSize(size);
  if (blocks.length !== size[0] * size[1] * size[2]) throw new RangeError('invalid blocks length');
  if (palette.length > MAX_STRUCTURE_PALETTE || parseBlockState(palette[0] ?? '')?.name !== AIR) throw new RangeError('invalid palette size or palette[0] is not air');
  const b = new StructureBuilder(size);
  const remap = new Map<number, number>([[0, 0]]);
  const hidden = new Map<number, string>();
  const missing = { name: 'allay:missing', props: {} };
  let bad = 0;
  for (let i = 0; i < b.volume; i++) {
    const p = blocks[i];
    if (p === undefined || !Number.isSafeInteger(p) || p < 0) throw new RangeError(`invalid blocks[${i}]`);
    if (p >= palette.length) {
      if (++bad <= 5) b.warn(`blocks[${i}] = ${p} 超出调色板范围，显示占位方块`);
      b.blocks[i] = b.stateIndex(missing);
      continue;
    }
    let index = remap.get(p);
    if (index === undefined) {
      const state = parseBlockState(palette[p]!);
      if (!state || canonicalBlockState(state).length > 4096) {
        b.warn(`palette[${p}] 的状态无效或过长，显示占位方块`);
        index = b.stateIndex(missing);
      } else {
        index = b.stateIndex(state);
        if (!index && state.name !== AIR) hidden.set(p, state.name);
      }
      remap.set(p, index);
    } else if (!index && p !== 0) {
      const name = hidden.get(p);
      if (name) b.hidden.add(name);
    }
    b.blocks[i] = index;
  }
  if (bad > 5) b.warn(`共 ${bad} 格超出调色板范围`);
  for (const { index, data } of BlockEntitiesSchema.parse(input.blockEntities ?? [])) {
    if (index >= b.volume || !b.blocks[index] || b.entities.has(index)) throw new RangeError(`invalid or duplicate block entity index: ${index}`);
    b.entities.set(index, data);
  }
  return b.finish({ id, name: id, format: 'nbt', dataVersion: null });
}

function checkSize(size: readonly number[]): void {
  for (const n of size) {
    if (!Number.isInteger(n) || n < 1) throw new StructureError('corrupt', `尺寸不对：${size.join(' × ')}`);
    if (n > MAX_STRUCTURE_AXIS) throw new StructureError('too-large', `每边最多 ${MAX_STRUCTURE_AXIS} 格`);
  }
  if (size[0]! * size[1]! * size[2]! > MAX_STRUCTURE_VOLUME) throw new StructureError('too-large', '结构太大（最多 256 × 256 × 256 格）');
}

export function int3List(v: NbtValue | undefined): [number, number, number] | null {
  const l = nbtList(v);
  if (!l || l.items.length !== 3) return null;
  const out = l.items.map(nbtNumber);
  return out.every((n) => n !== undefined && Number.isInteger(n)) ? (out as [number, number, number]) : null;
}

function xyz(v: NbtValue | undefined): [number, number, number] | null {
  const c = nbtCompound(v);
  if (!c) return null;
  const out = [c.get('x'), c.get('y'), c.get('z')].map(nbtNumber);
  return out.every((n) => n !== undefined && Number.isInteger(n)) ? (out as [number, number, number]) : null;
}

// ---- 原版结构 .nbt（3.3，26.1.2 的文件核对过） ----

function fromVanillaNbt(root: NbtCompound, meta: { id: string; name: string }): StructureData {
  const size = int3List(root.get('size'));
  if (!size) throw new StructureError('corrupt', '缺少 size');
  const b = new StructureBuilder(size);
  let paletteList = nbtList(root.get('palette'));
  if (!paletteList) {
    const sets = nbtList(root.get('palettes'));
    paletteList = nbtList(sets?.items[0]);
    if (sets && sets.items.length > 1) b.warn(`有 ${sets.items.length} 套调色板，用了第 1 套`);
  }
  if (!paletteList) throw new StructureError('corrupt', '缺少 palette');
  const states = paletteList.items.map(paletteEntryState);
  const list = nbtList(root.get('blocks'));
  if (!list) throw new StructureError('corrupt', '缺少 blocks');
  const [X, Y, Z] = size;
  let bad = 0;
  const cache = new Map<number, number>();
  // 自有的扩展字段：搭建顺序，和 blocks 一一对应；长度对不上就不用
  const steps = root.get(BUILD_ORDER_KEY);
  const order = steps instanceof Int32Array && steps.length === list.items.length ? steps : null;
  if (order) b.order = new Uint32Array(b.volume);
  for (const [n, item] of list.items.entries()) {
    const c = nbtCompound(item);
    const nbt = nbtCompound(c?.get('nbt'));
    const pos = int3List(c?.get('pos'));
    const si = nbtNumber(c?.get('state'));
    if (!c || !pos || si === undefined || !Number.isInteger(si) || si < 0 || si >= states.length) {
      if (nbt) b.addEntity(-1, nbt);
      bad++;
      continue;
    }
    const [x, y, z] = pos;
    if (x < 0 || y < 0 || z < 0 || x >= X || y >= Y || z >= Z) {
      if (nbt) b.addEntity(-1, nbt);
      bad++;
      continue;
    }
    const state = states[si];
    if (!state) {
      if (nbt) b.addEntity(-1, nbt);
      b.unknown++;
      continue;
    }
    let idx: number;
    if (state.name === JIGSAW) {
      // jigsaw 放置后变成它方块实体里的 final_state（游戏放置结构时的做法）
      b.hidden.add(JIGSAW);
      const finalState = parseBlockState(nbtString(nbt?.get('final_state')) ?? AIR);
      idx = finalState ? b.stateIndex(finalState) : 0;
    } else {
      let cached = cache.get(si);
      if (cached === undefined) {
        cached = b.stateIndex(state);
        cache.set(si, cached);
      }
      idx = cached;
    }
    const index = (y * Z + z) * X + x;
    b.blocks[index] = idx;
    b.entities.delete(index);
    if (state.name !== JIGSAW && nbt) b.addEntity(index, nbt);
    if (order && b.order && idx !== 0) b.order[index] = Math.max(0, order[n]!);
  }
  if (bad > 0) b.warn(`跳过了 ${bad} 个坐标或调色板下标不对的方块`);
  const entities = nbtList(root.get('entities'))?.items.length ?? 0;
  if (entities > 0) b.warn(`忽略了 ${entities} 个实体`);
  return b.finish({ id: meta.id, format: 'nbt', name: meta.name, dataVersion: nbtNumber(root.get('DataVersion')) ?? null });
}

// ---- Litematica（3.4；位打包按数组长度认是紧密打包还是不跨 long） ----

/** 位数：max(2, ceil(log2(调色板长度))) */
export function litematicBits(paletteLength: number): number {
  let bits = 2;
  while (1 << bits < paletteLength) bits++;
  return bits;
}

export type BitPacking = 'tight' | 'padded';

/** 按数组长度认打包方式；两种都对不上时为 null */
export function detectPacking(volume: number, bits: number, longs: number): BitPacking | null {
  const tight = Math.ceil((volume * bits) / 64);
  const padded = Math.ceil(volume / Math.floor(64 / bits));
  if (longs === tight) return 'tight';
  if (longs === padded) return 'padded';
  return null;
}

/** 把 long 数组按位读出 count 个值（每个 bits 位）。long k 的第 0–31 位是 lo[k]、32–63 位是 hi[k] */
export function unpackBits(hi: Int32Array, lo: Uint32Array, bits: number, count: number, packing: BitPacking): Uint32Array {
  const words = new Uint32Array(hi.length * 2 + 1);
  for (let k = 0; k < hi.length; k++) {
    words[2 * k] = lo[k]!;
    words[2 * k + 1] = hi[k]! >>> 0;
  }
  const mask = bits >= 32 ? 0xffffffff : (1 << bits) - 1;
  const perLong = Math.floor(64 / bits);
  const out = new Uint32Array(count);
  for (let i = 0; i < count; i++) {
    const bitPos = packing === 'tight' ? i * bits : Math.floor(i / perLong) * 64 + (i % perLong) * bits;
    const w = Math.floor(bitPos / 32);
    const off = bitPos % 32;
    let v = words[w]! >>> off;
    if (off + bits > 32) v |= words[w + 1]! << (32 - off);
    out[i] = (v & mask) >>> 0;
  }
  return out;
}

function fromLitematic(root: NbtCompound, meta: { id: string; name: string }): StructureData {
  const version = nbtNumber(root.get('Version'));
  if (version === undefined || version < 1) throw new StructureError('unsupported', '不认识的 Litematica 版本');
  const regions = nbtCompound(root.get('Regions'));
  if (!regions || regions.size === 0) throw new StructureError('corrupt', '没有区域');
  if (regions.size > MAX_LITEMATIC_REGIONS) throw new StructureError('too-large', `区域超过 ${MAX_LITEMATIC_REGIONS} 个`);

  interface Region {
    name: string;
    min: [number, number, number];
    dims: [number, number, number];
    states: (BlockState | null)[];
    data: { hi: Int32Array; lo: Uint32Array; length: number };
    extra: number;
    tiles: NbtValue[];
  }
  const parsed: Region[] = [];
  for (const [name, value] of regions) {
    const r = nbtCompound(value);
    const pos = xyz(r?.get('Position'));
    const size = xyz(r?.get('Size'));
    const pal = nbtList(r?.get('BlockStatePalette'));
    const data = nbtLongArray(r?.get('BlockStates'));
    if (!r || !pos || !size || !pal || !data) throw new StructureError('corrupt', `区域 ${name} 缺少字段`);
    if (size.some((n) => n === 0)) continue;
    const dims = size.map(Math.abs) as [number, number, number];
    checkSize(dims);
    const min = pos.map((p, i) => p + (size[i]! < 0 ? size[i]! + 1 : 0)) as [number, number, number];
    const tiles = nbtList(r.get('TileEntities'))?.items ?? [];
    const extra = nbtList(r.get('Entities'))?.items.length ?? 0;
    parsed.push({ name, min, dims, states: pal.items.map(paletteEntryState), data, extra, tiles });
  }
  if (parsed.length === 0) throw new StructureError('corrupt', '区域都是空的');

  const lo = [0, 1, 2].map((a) => Math.min(...parsed.map((r) => r.min[a]!)));
  const hi = [0, 1, 2].map((a) => Math.max(...parsed.map((r) => r.min[a]! + r.dims[a]!)));
  const size = [0, 1, 2].map((a) => hi[a]! - lo[a]!) as [number, number, number];
  const b = new StructureBuilder(size);
  if (version > 7) b.warn(`Litematica 版本 ${version} 比已知的新，按版本 7 读`);
  const [X, , Z] = size;
  const written = new Uint8Array(b.volume);
  let overlap = false;
  let extra = 0;
  const metadata = nbtCompound(root.get('Metadata'));
  const padded = nbtString(metadata?.get(LITEMATIC_PACKING_KEY)) === 'padded';
  for (const r of parsed) {
    extra += r.extra;
    const [rx, ry, rz] = r.dims;
    const volume = rx * ry * rz;
    const bits = litematicBits(r.states.length);
    const paddedLength = Math.ceil(volume / Math.floor(64 / bits));
    const packing = padded && r.data.length === paddedLength ? 'padded' : detectPacking(volume, bits, r.data.length);
    if (!packing) throw new StructureError('corrupt', `区域 ${r.name} 的方块数据长度不对`);
    // 体积小时两种打包的长度可能恰好相等，这时按 Litematica 自己的紧密打包读（docs/structures.md 3.4）
    if (!padded && 64 % bits !== 0 && Math.ceil((volume * bits) / 64) === Math.ceil(volume / Math.floor(64 / bits))) b.warn(`区域 ${r.name} 认不出位打包方式，按紧密打包读`);
    const values = unpackBits(r.data.hi, r.data.lo, bits, volume, packing);
    const map = r.states.map((s) => (s ? b.stateIndex(s) : -1));
    let badState = 0;
    const [ox, oy, oz] = [r.min[0] - lo[0]!, r.min[1] - lo[1]!, r.min[2] - lo[2]!];
    for (let y = 0; y < ry; y++) {
      for (let z = 0; z < rz; z++) {
        for (let x = 0; x < rx; x++) {
          const v = values[(y * rz + z) * rx + x]!;
          const idx = v < map.length ? map[v]! : -1;
          if (idx < 0) {
            if (v < map.length) b.unknown++;
            else badState++;
            continue;
          }
          if (idx === 0) continue;
          const d = ((y + oy) * Z + (z + oz)) * X + (x + ox);
          if (written[d]) { overlap = true; b.entities.delete(d); }
          written[d] = 1;
          b.blocks[d] = idx;
        }
      }
    }
    for (const tile of r.tiles) {
      const pos = xyz(tile);
      let index = -1;
      if (pos && pos.every((v, a) => v >= 0 && v < r.dims[a]!)) {
        const [x, y, z] = pos;
        if ((map[values[(y * rz + z) * rx + x]!] ?? 0) > 0) index = ((y + oy) * Z + z + oz) * X + x + ox;
      }
      b.addEntity(index, nbtCompound(tile));
    }
    if (badState > 0) b.warn(`区域 ${r.name} 里有 ${badState} 格的调色板下标不对，当空气`);
  }
  if (overlap) b.warn('有区域重叠，后面的区域覆盖前面的');
  if (extra > 0) b.warn(`忽略了 ${extra} 个实体`);
  const name = nbtString(metadata?.get('Name'))?.trim() || meta.name;
  return b.finish({ id: meta.id, format: 'litematic', name, dataVersion: nbtNumber(root.get('MinecraftDataVersion')) ?? null });
}

// ---- Sponge .schem v1–v3（3.5） ----

/** 读无符号 LEB128 变长整数，正好读 count 个；多了少了、单个超过 5 字节都抛错 */
export function readVarints(data: Int8Array | Uint8Array, count: number): Uint32Array {
  const bytes = data instanceof Uint8Array ? data : new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
  const out = new Uint32Array(count);
  let o = 0;
  for (let i = 0; i < count; i++) {
    let v = 0;
    let shift = 0;
    for (;;) {
      if (o >= bytes.length) throw new StructureError('corrupt', '方块数据比体积短');
      const byte = bytes[o++]!;
      v += (byte & 0x7f) * 2 ** shift;
      if ((byte & 0x80) === 0) break;
      shift += 7;
      if (shift >= 35) throw new StructureError('corrupt', '变长整数太长');
    }
    if (v > 0xffffffff) throw new StructureError('corrupt', '变长整数越界');
    out[i] = v;
  }
  if (o !== bytes.length) throw new StructureError('corrupt', '方块数据比体积长');
  return out;
}

function fromSponge(rootIn: NbtCompound, meta: { id: string; name: string }): StructureData {
  const root = nbtCompound(rootIn.get('Schematic')) ?? rootIn;
  const version = nbtNumber(root.get('Version'));
  if (version === undefined || version < 1) throw new StructureError('unsupported', '不认识的 Sponge 版本');
  const dim = (k: string): number => {
    const n = nbtNumber(root.get(k));
    if (n === undefined) throw new StructureError('corrupt', `缺少 ${k}`);
    return n & 0xffff;
  };
  const size: [number, number, number] = [dim('Width'), dim('Height'), dim('Length')];
  const b = new StructureBuilder(size);
  if (version > 3) b.warn(`Sponge 版本 ${version} 比已知的新，按版本 3 读`);
  const container = version >= 3 ? nbtCompound(root.get('Blocks')) : root;
  if (!container) throw new StructureError('corrupt', '缺少 Blocks');
  const palette = nbtCompound(container.get('Palette'));
  const raw = container.get(version >= 3 ? 'Data' : 'BlockData');
  if (!palette || !(raw instanceof Int8Array)) throw new StructureError('corrupt', '缺少调色板或方块数据');
  const map = new Map<number, number>();
  for (const [key, value] of palette) {
    const n = nbtNumber(value);
    if (n === undefined || !Number.isInteger(n) || n < 0) continue;
    const state = parseBlockState(key);
    if (!state) {
      b.warn(`不认识的方块状态：${key.slice(0, 100)}`);
      continue;
    }
    map.set(n, b.stateIndex(state));
  }
  const values = readVarints(raw, b.volume);
  let bad = 0;
  for (let i = 0; i < values.length; i++) {
    const idx = map.get(values[i]!);
    if (idx === undefined) {
      bad++;
      continue;
    }
    b.blocks[i] = idx;
  }
  if (bad > 0) b.warn(`${bad} 格的调色板下标不对，当空气`);
  for (const value of nbtList(container.get(version >= 2 ? 'BlockEntities' : 'TileEntities'))?.items ?? []) {
    const tile = nbtCompound(value);
    const rawPos = tile?.get('Pos');
    const pos = rawPos instanceof Int32Array && rawPos.length === 3 ? rawPos : int3List(rawPos);
    const index = pos && pos.every((v, a) => v >= 0 && v < size[a]!) ? (pos[1]! * size[2] + pos[2]!) * size[0] + pos[0]! : -1;
    const payload = nbtCompound(tile?.get('Data'));
    if (payload && tile) for (const key of tile.keys()) if (!['Id', 'id', 'Pos', 'Data'].includes(key)) b.entityReader.skippedFields++;
    b.addEntity(index, payload ?? tile, nbtString(tile?.get('Id') ?? tile?.get('id')));
  }
  const ents = nbtList(root.get('Entities'))?.items.length ?? 0;
  if (ents > 0) b.warn(`忽略了 ${ents} 个实体`);
  return b.finish({ id: meta.id, format: 'schem', name: meta.name, dataVersion: nbtNumber(root.get('DataVersion')) ?? null });
}

// ---- 入口 ----

/** 按 NBT 的内容认格式（扩展名只作提示） */
export function sniffStructureFormat(root: NbtCompound): StructureFormat | null {
  if (nbtCompound(root.get('Regions'))) return 'litematic';
  const sponge = nbtCompound(root.get('Schematic')) ?? root;
  if (sponge.has('Width') && sponge.has('Height') && sponge.has('Length') && (sponge.has('Palette') || nbtCompound(sponge.get('Blocks')))) return 'schem';
  if (root.has('size') && root.has('blocks') && (root.has('palette') || root.has('palettes'))) return 'nbt';
  return null;
}

/** NBT 根 → StructureData。格式认不出时抛 StructureError('unsupported') */
export function structureFromNbt(root: NbtRoot, meta: { id: string; name: string }): StructureData {
  const format = sniffStructureFormat(root.value);
  if (!format) throw new StructureError('unsupported', '不是认识的结构格式');
  const data = format === 'litematic' ? fromLitematic(root.value, meta) : format === 'schem' ? fromSponge(root.value, meta) : fromVanillaNbt(root.value, meta);
  const biomes = readBiomes(root.value, data.size);
  if (biomes) data.biomes = biomes;
  return data;
}

/** 已解压的字节 → StructureData。NBT 本身坏了时抛 StructureError('corrupt') */
export function parseStructure(bytes: Uint8Array, meta: { id: string; name: string }): StructureData {
  let root: NbtRoot;
  try {
    root = readNbt(bytes);
  } catch (err) {
    throw new StructureError(err instanceof NbtLimitError ? 'too-large' : 'corrupt', err instanceof Error ? err.message : String(err));
  }
  const data = structureFromNbt(root, meta);
  if (root.trailing > 0) data.warnings.push(`文件末尾有 ${root.trailing} 字节多余数据`);
  return data;
}
