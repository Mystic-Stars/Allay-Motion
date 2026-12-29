// Java 版存档的区块（docs/structures.md 第 15 节）：解压后的 NBT → 方块，再按选的范围拼成 StructureData。纯逻辑，文件读取在主进程。
// 支持 1.13（方块改成名字加属性）到现在的写法；更早的是数字 ID，报“版本太旧”。
import { int3List, INVISIBLE_BLOCKS, paletteEntryState, StructureBuilder, type BlockState, type StructureData } from './structure';
import { BiomeNameSchema, biomeSize, type BiomeGrid } from './biomes';
import { NbtError, nbtCompound, nbtList, nbtLongArray, nbtNumber, nbtString, readNbt, type NbtCompound, type NbtLongArray, type NbtValue } from './nbt';

/** 17w47a：方块状态从数字 ID 换成名字 */
export const WORLD_MIN_DATA_VERSION = 1451;
/** 和游戏读 NBT 的深度上限一样（潜影盒里套收纳袋会很深） */
const CHUNK_NBT_DEPTH = 512;
export const WORLD_MIN_Y = -2048;
export const WORLD_MAX_Y = 2047;

export const CHUNK_PROBLEMS = ['damaged', 'too-large', 'old-version', 'compression'] as const;
export type ChunkProblem = (typeof CHUNK_PROBLEMS)[number];

export class ChunkError extends Error {
  override name = 'ChunkError';
  constructor(
    readonly reason: ChunkProblem,
    message: string,
  ) {
    super(message);
  }
}

export interface ChunkSection {
  /** 段的下沿是 y × 16 */
  y: number;
  /** 认不出的项是 null */
  palette: (BlockState | null)[];
  /** 4096 格，下标 (y·16 + z)·16 + x；整段一种方块时为 null */
  cells: Uint16Array | null;
  /** 1.18 起命名的群系，每 4×4×4 格一个；旧版的数字 ID 不猜名字。 */
  biomes?: (string | null)[];
}

export interface WorldChunk {
  x: number;
  z: number;
  dataVersion: number;
  sections: ChunkSection[];
  blockEntities: NbtCompound[];
}

/** 区域文件的头（前 4096 字节）：1024 个区块各在第几个 4 KB 扇区、占几个；没有生成的是 null */
export function regionLocations(header: Uint8Array): ({ sector: number; sectors: number } | null)[] {
  return Array.from({ length: 1024 }, (_, i) => {
    const o = i * 4;
    if (o + 4 > header.length) return null;
    const sector = (header[o]! << 16) | (header[o + 1]! << 8) | header[o + 2]!;
    const sectors = header[o + 3]!;
    return sector === 0 && sectors === 0 ? null : { sector, sectors };
  });
}

/** 位打包的 4096 个下标。1.16 起一个下标不跨 long，之前连续排；两种长度不同，看长度就分得出 */
function unpack(data: NbtLongArray, paletteSize: number): Uint16Array {
  const least = Math.max(4, 32 - Math.clz32(paletteSize - 1));
  let bits = 0;
  let spans = false;
  for (let b = least; b <= 16 && !bits; b++) {
    if (data.length === Math.ceil(4096 / Math.floor(64 / b))) bits = b;
    else if (data.length === 64 * b) {
      bits = b;
      spans = true;
    }
  }
  if (!bits) throw new ChunkError('damaged', '方块数据的长度不对');
  const out = new Uint16Array(4096);
  const mask = (1 << bits) - 1;
  const per = Math.floor(64 / bits);
  const { hi, lo } = data;
  for (let i = 0; i < 4096; i++) {
    const at = spans ? Math.floor((i * bits) / 64) : Math.floor(i / per);
    const off = spans ? (i * bits) % 64 : (i % per) * bits;
    let v = off >= 32 ? hi[at]! >>> (off - 32) : off === 0 ? lo[at]! : (lo[at]! >>> off) | (hi[at]! << (32 - off));
    if (off + bits > 64) v |= lo[at + 1]! << (64 - off);
    v &= mask;
    if (v >= paletteSize) throw new ChunkError('damaged', '方块下标超出调色板');
    out[i] = v;
  }
  return out;
}

/** 群系的位宽最小是 1，一个下标不跨 long。坏数据只影响群系，保留同一区段的方块。 */
function sectionBiomes(section: NbtCompound): (string | null)[] | undefined {
  const field = nbtCompound(section.get('biomes'));
  const entries = nbtList(field?.get('palette'))?.items;
  if (!entries?.length || entries.length > 64) return undefined;
  const names = entries.map((value) => BiomeNameSchema.safeParse(value).data ?? null);
  if (names.length === 1) return Array.from({ length: 64 }, () => names[0]!);
  const packed = nbtLongArray(field?.get('data'));
  const bits = 32 - Math.clz32(names.length - 1);
  const per = Math.floor(64 / bits);
  if (!packed || packed.length !== Math.ceil(64 / per)) return undefined;
  return Array.from({ length: 64 }, (_, i) => {
    const at = Math.floor(i / per);
    const off = (i % per) * bits;
    const value = off >= 32 ? packed.hi[at]! >>> (off - 32) : off === 0 ? packed.lo[at]! : (packed.lo[at]! >>> off) | (packed.hi[at]! << (32 - off));
    return names[value & ((1 << bits) - 1)] ?? null;
  });
}

function section(value: NbtValue, minY: number, maxY: number): ChunkSection | null {
  const c = nbtCompound(value);
  const y = nbtNumber(c?.get('Y'));
  if (!c || y === undefined) throw new ChunkError('damaged', '区段缺少高度');
  if (y * 16 > maxY || y * 16 + 15 < minY) return null;
  const states = nbtCompound(c.get('block_states'));
  const palette = nbtList(states ? states.get('palette') : c.get('Palette'));
  // 只有光照的段没有方块
  if (!palette || palette.items.length === 0) return null;
  if (palette.items.length > 4096) throw new ChunkError('damaged', '区段的调色板太大');
  const data = nbtLongArray(states ? states.get('data') : c.get('BlockStates'));
  if (!data?.length && palette.items.length > 1) throw new ChunkError('damaged', '区段缺少方块数据');
  const biomes = sectionBiomes(c);
  return { y, palette: palette.items.map(paletteEntryState), cells: data?.length && palette.items.length > 1 ? unpack(data, palette.items.length) : null, ...(biomes ? { biomes } : {}) };
}

/** 读一个解压后的区块；只解 minY 到 maxY 碰到的段。坐标和它在区域文件里的位置对不上也算坏 */
export function readWorldChunk(bytes: Uint8Array, x: number, z: number, minY = WORLD_MIN_Y, maxY = WORLD_MAX_Y): WorldChunk {
  let root: NbtCompound;
  try {
    root = readNbt(bytes, { maxDepth: CHUNK_NBT_DEPTH }).value;
  } catch (cause) {
    if (cause instanceof NbtError) throw new ChunkError('damaged', cause.message);
    throw cause;
  }
  const dataVersion = nbtNumber(root.get('DataVersion')) ?? 0;
  if (!Number.isInteger(dataVersion) || dataVersion < WORLD_MIN_DATA_VERSION) throw new ChunkError('old-version', '存档版本太旧');
  // 1.17 及更早包在 Level 里
  const level = nbtCompound(root.get('Level')) ?? root;
  if (nbtNumber(level.get('xPos')) !== x || nbtNumber(level.get('zPos')) !== z) throw new ChunkError('damaged', '区块坐标对不上');
  const list = nbtList(level.get('sections') ?? level.get('Sections'));
  const sections = new Map<number, ChunkSection>();
  for (const item of list?.items ?? []) {
    const s = section(item, minY, maxY);
    if (s) sections.set(s.y, s);
  }
  const entities = nbtList(level.get('block_entities') ?? level.get('TileEntities'));
  return { x, z, dataVersion, sections: [...sections.values()].sort((a, b) => a.y - b.y), blockEntities: (entities?.items ?? []).flatMap((e) => nbtCompound(e) ?? []) };
}

export interface WorldBox {
  /** 方块坐标，两端都含 */
  min: [number, number, number];
  max: [number, number, number];
}

export function boxSize(box: WorldBox): [number, number, number] {
  return [0, 1, 2].map((i) => box.max[i]! - box.min[i]! + 1) as [number, number, number];
}

export interface WorldBlocks {
  data: StructureData;
  /** 按实际导入的非空气方块数排序。 */
  biomes: { name: string; count: number }[];
  /** 每种方块状态的格数，和 data.palette 一一对应（第 0 项空气） */
  counts: number[];
  /** 看不见、换成空气的方块（屏障、光源方块、结构空位等） */
  hidden: [name: string, count: number][];
}

/** 把一个个区块拼成选中的那一块。范围太大时构造就抛 StructureError（too-large） */
export class WorldBoxReader {
  private readonly builder: StructureBuilder;
  private dataVersion: number | null = null;
  private readonly entities: [index: number, nbt: NbtCompound][] = [];
  private readonly biomeIndex = new Map<string, number>();
  private readonly biomeCounts = new Uint32Array(256);
  private biomes?: BiomeGrid;

  constructor(private readonly box: WorldBox) {
    this.builder = new StructureBuilder(boxSize(box));
  }

  add(chunk: WorldChunk): void {
    const { min, max } = this.box;
    const [X, , Z] = this.builder.size;
    const b = this.builder;
    this.dataVersion = Math.max(this.dataVersion ?? 0, chunk.dataVersion);
    const x0 = Math.max(min[0], chunk.x * 16);
    const x1 = Math.min(max[0], chunk.x * 16 + 15);
    const z0 = Math.max(min[2], chunk.z * 16);
    const z1 = Math.min(max[2], chunk.z * 16 + 15);
    for (const s of chunk.sections) {
      const indices = new Map<number, number>();
      const hidden = new Map<number, number>();
      if (s.biomes && !this.biomes) {
        const offset: [number, number, number] = [min[0] & 3, min[1] & 3, min[2] & 3];
        const [sx, sy, sz] = biomeSize(b.size, offset);
        this.biomes = { offset, palette: [], cells: new Uint8Array(sx * sy * sz) };
      }
      const grid = s.biomes && this.biomes;
      const [sx, , sz] = grid ? biomeSize(b.size, grid.offset) : [0, 0, 0];
      for (let y = Math.max(min[1], s.y * 16); y <= Math.min(max[1], s.y * 16 + 15); y++)
        for (let z = z0; z <= z1; z++)
          for (let x = x0; x <= x1; x++) {
            const p = s.cells ? s.cells[((y - s.y * 16) * 16 + (z - chunk.z * 16)) * 16 + (x - chunk.x * 16)]! : 0;
            const state = s.palette[p];
            if (!state) {
              b.unknown++;
              continue;
            }
            if (INVISIBLE_BLOCKS.has(state.name)) {
              if (!state.name.endsWith('air')) hidden.set(p, (hidden.get(p) ?? 0) + 1);
              continue;
            }
            let i = indices.get(p);
            if (i === undefined) indices.set(p, (i = b.stateIndex(state)));
            b.blocks[((y - min[1]) * Z + (z - min[2])) * X + (x - min[0])] = i;
            if (grid && i) {
              const sample = (((y >> 2) - (min[1] >> 2)) * sz + (z >> 2) - (min[2] >> 2)) * sx + (x >> 2) - (min[0] >> 2);
              let code = grid.cells[sample]!;
              if (!code) {
                const name = s.biomes![((y & 12) << 2) | (z & 12) | ((x & 15) >> 2)];
                if (!name) continue;
                code = this.biomeIndex.get(name) ?? 0;
                if (!code) {
                  if (grid.palette.length === 255) continue;
                  code = grid.palette.push(name);
                  this.biomeIndex.set(name, code);
                }
                grid.cells[sample] = code;
              }
              this.biomeCounts[code]!++;
            }
          }
      for (const [p, n] of hidden) b.hidden.add(s.palette[p]!.name, n);
    }
    for (const nbt of chunk.blockEntities) {
      const at = ['x', 'y', 'z'].map((k) => nbtNumber(nbt.get(k))) as [number, number, number];
      if (!at.every((v, i) => Number.isInteger(v) && v >= min[i]! && v <= max[i]!) || at[0] >> 4 !== chunk.x || at[2] >> 4 !== chunk.z) continue;
      const index = ((at[1] - min[1]) * Z + (at[2] - min[2])) * X + (at[0] - min[0]);
      if (b.blocks[index]) this.entities.push([index, nbt]);
    }
  }

  finish(name: string): WorldBlocks {
    for (const [index, nbt] of this.entities) this.builder.addEntity(index, nbt);
    const data = this.builder.finish({ id: '', format: 'litematic', name, dataVersion: this.dataVersion });
    const counts = new Array<number>(data.palette.length).fill(0);
    for (let i = 0; i < data.blocks.length; i++) counts[data.blocks[i]!]!++;
    if (this.biomes?.palette.length) data.biomes = this.biomes;
    const biomes = (data.biomes?.palette ?? []).map((name, i) => ({ name, count: this.biomeCounts[i + 1]! })).sort((a, b) => b.count - a.count);
    return { data, counts, biomes, hidden: [...this.builder.hidden.counts].sort((a, b) => b[1] - a[1]) };
  }
}

/** 俯视图：这个区块每列在 minY 到 maxY 之间最高的看得见的方块。put(x, z, 高度, 方块名)，x、z 是区块里的 0–15；整列都空的不调用 */
export function chunkSurface(chunk: WorldChunk, minY: number, maxY: number, put: (x: number, z: number, y: number, name: string, biome?: string) => void): void {
  const done = new Uint8Array(256);
  let left = 256;
  for (let k = chunk.sections.length - 1; k >= 0 && left > 0; k--) {
    const s = chunk.sections[k]!;
    const names = s.palette.map((p) => (p ? (INVISIBLE_BLOCKS.has(p.name) ? null : p.name) : 'allay:missing'));
    if (names.every((n) => n === null)) continue;
    for (let y = Math.min(maxY, s.y * 16 + 15); y >= Math.max(minY, s.y * 16) && left > 0; y--)
      for (let c = 0; c < 256; c++) {
        if (done[c]) continue;
        const name = names[s.cells ? s.cells[(y - s.y * 16) * 256 + c]! : 0];
        if (!name) continue;
        done[c] = 1;
        left--;
        put(c & 15, c >> 4, y, name, s.biomes?.[((y & 12) << 2) | ((c >> 4) & 12) | ((c & 15) >> 2)] ?? undefined);
      }
  }
}

/** level.dat 里界面要用的几样；读不到的是 null */
export function readLevelInfo(bytes: Uint8Array): { name: string | null; version: string | null; spawn: [number, number] | null; dayTime?: number; weather?: 'clear' | 'rain' | 'thunder' } {
  const data = nbtCompound(readNbt(bytes, { maxDepth: CHUNK_NBT_DEPTH }).value.get('Data'));
  const x = nbtNumber(data?.get('SpawnX'));
  const z = nbtNumber(data?.get('SpawnZ'));
  // 1.21.9 起写在 spawn.pos 里
  const pos = nbtCompound(data?.get('spawn'))?.get('pos');
  const at = pos instanceof Int32Array && pos.length === 3 ? [pos[0]!, pos[2]!] : int3List(pos)?.filter((_, i) => i !== 1);
  const time = data?.get('DayTime');
  const tick = typeof time === 'bigint' ? Number(time % 24000n) : typeof time === 'number' && Number.isSafeInteger(time) ? time % 24000 : undefined;
  const raining = nbtNumber(data?.get('raining'));
  const storm = nbtNumber(data?.get('thundering'));
  return {
    name: nbtString(data?.get('LevelName'))?.trim().slice(0, 200) || null,
    version: nbtString(nbtCompound(data?.get('Version'))?.get('Name'))?.slice(0, 100) || null,
    spawn: x !== undefined && z !== undefined ? [x, z] : at ? [at[0]!, at[1]!] : null,
    ...(tick === undefined ? {} : { dayTime: (tick + 24000) % 24000 }),
    ...(raining === 0 || raining === 1 ? { weather: !raining ? 'clear' : storm === 1 ? 'thunder' : 'rain' } : {}),
  };
}
