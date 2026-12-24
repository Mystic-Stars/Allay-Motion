// 存档的只读来源（docs/structures.md 第 15 节）：文件夹或 zip。存档是不可信输入：
// - 只打开名字符合 r.<x>.<z>.mca、c.<x>.<z>.mcc、level.dat 的文件，全部只读；文件夹里不跟符号链接，zip 走 zip.ts 的校验（路径穿越、条目数）。
// - 大小、数量、层数都有上限；解压用 maxOutputLength 截断。
// - 出错只抛带原因的 WorldError / ChunkError，消息里不带路径（路径不进日志）。
import type { FileHandle } from 'node:fs/promises';
import { lstat, open, readdir } from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';
import { promisify } from 'node:util';
import { gunzip, inflate } from 'node:zlib';
import { ChunkError, decodeLz4Blocks, Lz4Error, regionLocations } from '@allay/assets';
import type { OpenWorldError } from '../../shared/worlds';
import { openZip, ZipRejectedError, type ZipArchive } from './zip';

/** 一个区块解压后、.mcc 文件压缩时的上限；正常的区块不到 2 MB */
export const MAX_CHUNK_BYTES = 64 * 1024 * 1024;
/** zip 里的区域文件要整个解到内存 */
export const MAX_REGION_BYTES = 512 * 1024 * 1024;
const MAX_LEVEL_BYTES = 16 * 1024 * 1024;
const MAX_FOLDERS = 5000;
const MAX_DEPTH = 8;
const MAX_REGIONS = 100_000;
/** 同时留着的区域：文件夹是打开的文件，zip 是解压后的内容（按总字节数算） */
const OPEN_REGIONS = 8;
const OPEN_REGION_BYTES = 256 * 1024 * 1024;
const SECTOR = 4096;
const REGION_RE = /^r\.(-?\d{1,7})\.(-?\d{1,7})\.mca$/;
/** 存档里不会有区域文件、东西又多的目录 */
const SKIP = new Set(['entities', 'poi', 'data', 'playerdata', 'stats', 'advancements', 'datapacks', 'mods', 'libraries', 'assets', 'node_modules', '.git']);

export class WorldError extends Error {
  override name = 'WorldError';
  constructor(readonly reason: OpenWorldError) {
    super(reason);
  }
}

export interface FoundDimension {
  id: string;
  /** region 目录在来源里的相对路径（正斜杠） */
  dir: string;
  regions: [number, number][];
}
export interface FoundSave {
  root: string;
  dimensions: FoundDimension[];
}

interface Files {
  /** 相对路径 → 文件长度之内的随机读取；没有时为 null */
  open(path: string, limit: number): Promise<{ size: number; memory: number; read(offset: number, length: number): Promise<Uint8Array>; close(): Promise<void> } | null>;
  close(): void;
}

/** region 目录属于哪个存档的哪个维度 */
export function dimensionOf(dir: string): { root: string; id: string } | null {
  const m = /^(?:(.*)\/)?region$/.exec(dir);
  if (!m) return null;
  const parent = m[1] ?? '';
  const named = /^(?:(.*?)\/)?dimensions\/([a-z0-9_.-]+)\/([a-z0-9_./-]+)$/.exec(parent);
  if (named) return { root: named[1] ?? '', id: `${named[2]}:${named[3]}` };
  const old = /^(?:(.*)\/)?DIM(-1|1)$/.exec(parent);
  if (old) return { root: old[1] ?? '', id: old[2] === '1' ? 'minecraft:the_end' : 'minecraft:the_nether' };
  return { root: parent, id: 'minecraft:overworld' };
}

function groupSaves(dirs: ReadonlyMap<string, [number, number][]>): FoundSave[] {
  const saves = new Map<string, FoundSave>();
  for (const [dir, regions] of dirs) {
    const at = dimensionOf(dir);
    if (!at || regions.length === 0) continue;
    let save = saves.get(at.root);
    if (!save) saves.set(at.root, (save = { root: at.root, dimensions: [] }));
    // 升级过的存档可能新旧两处都有：留区域多的
    const same = save.dimensions.findIndex((d) => d.id === at.id);
    if (same < 0) save.dimensions.push({ id: at.id, dir, regions });
    else if (save.dimensions[same]!.regions.length < regions.length) save.dimensions[same] = { id: at.id, dir, regions };
  }
  const order = ['minecraft:overworld', 'minecraft:the_nether', 'minecraft:the_end'];
  const rank = (id: string) => (order.includes(id) ? order.indexOf(id) : order.length);
  for (const s of saves.values()) s.dimensions = s.dimensions.sort((a, b) => rank(a.id) - rank(b.id) || (a.id < b.id ? -1 : 1)).slice(0, 1000);
  return [...saves.values()].sort((a, b) => a.root.split('/').length - b.root.split('/').length || (a.root < b.root ? -1 : 1)).slice(0, 1000);
}

function regionAt(name: string): [number, number] | null {
  const m = REGION_RE.exec(name);
  return m ? [Number(m[1]), Number(m[2])] : null;
}

async function scanFolder(root: string): Promise<Map<string, [number, number][]>> {
  const dirs = new Map<string, [number, number][]>();
  let queue = [''];
  let seen = 0;
  let total = 0;
  // 一层一层找：浅的存档先找到
  for (let depth = 0; depth <= MAX_DEPTH && queue.length > 0; depth++) {
    const next: string[] = [];
    for (const rel of queue) {
      if (++seen > MAX_FOLDERS) return dirs;
      const entries = await readdir(join(root, rel), { withFileTypes: true }).catch(() => []);
      if (basename(rel) === 'region') {
        const regions = entries.flatMap((e) => (e.isFile() ? [regionAt(e.name)] : [])).filter((r) => r !== null);
        total += regions.length;
        if (total > MAX_REGIONS) throw new WorldError('too-large');
        dirs.set(rel, regions);
        continue;
      }
      for (const e of entries) if (e.isDirectory() && !e.isSymbolicLink() && !SKIP.has(e.name)) next.push(rel ? `${rel}/${e.name}` : e.name);
    }
    queue = next;
  }
  return dirs;
}

function folderFiles(root: string): Files {
  return {
    async open(path, limit) {
      const file = join(root, path);
      const st = await lstat(file).catch(() => null);
      if (!st?.isFile() || st.size > limit) return null;
      const handle: FileHandle | null = await open(file, 'r').catch(() => null);
      if (!handle) return null;
      return {
        size: st.size,
        memory: 0,
        async read(offset, length) {
          const out = new Uint8Array(length);
          const { bytesRead } = await handle.read(out, 0, length, offset);
          return out.subarray(0, bytesRead);
        },
        close: () => handle.close(),
      };
    },
    close: () => undefined,
  };
}

function zipFiles(zip: ZipArchive): Files {
  return {
    async open(path, limit) {
      const bytes = await zip.read(path, limit);
      return bytes && { size: bytes.length, memory: bytes.length, read: async (offset, length) => bytes.subarray(offset, offset + length), close: async () => undefined };
    },
    close: () => zip.close(),
  };
}

type Region = NonNullable<Awaited<ReturnType<Files['open']>>> & { locations: ReturnType<typeof regionLocations> };

export class WorldSource {
  private readonly regions = new Map<string, Region | null>();
  private constructor(
    readonly saves: readonly FoundSave[],
    private readonly files: Files,
  ) {}

  static async open(path: string): Promise<WorldSource> {
    const st = await lstat(path).catch(() => null);
    if (!st) throw new WorldError('not-found');
    if (st.isDirectory()) {
      // 直接选了 region 目录：从上一层算起
      const root = basename(path) === 'region' ? dirname(path) : path;
      const saves = groupSaves(await scanFolder(root));
      if (saves.length === 0) throw new WorldError('not-found');
      return new WorldSource(saves, folderFiles(root));
    }
    let zip: ZipArchive;
    try {
      zip = await openZip(path, { maxEntryBytes: MAX_REGION_BYTES });
    } catch (err) {
      const reason = err instanceof ZipRejectedError ? err.reason : 'damaged';
      throw new WorldError(reason === 'unsafe-path' ? 'unsafe' : reason === 'damaged' ? 'damaged' : 'too-large');
    }
    const dirs = new Map<string, [number, number][]>();
    for (const p of zip.paths) {
      const slash = p.lastIndexOf('/');
      const at = regionAt(p.slice(slash + 1));
      if (!at || slash < 0) continue;
      const dir = p.slice(0, slash);
      const list = dirs.get(dir);
      if (list) list.push(at);
      else dirs.set(dir, [at]);
    }
    const saves = groupSaves(dirs);
    if (saves.length === 0) {
      zip.close();
      throw new WorldError('not-found');
    }
    return new WorldSource(saves, zipFiles(zip));
  }

  /** 存档的 level.dat（解压后）；没有或坏了为 null */
  async level(save: FoundSave): Promise<Uint8Array | null> {
    try {
      const file = await this.files.open(save.root ? `${save.root}/level.dat` : 'level.dat', MAX_LEVEL_BYTES);
      if (!file) return null;
      try {
        return await promisify(gunzip)(await file.read(0, file.size), { maxOutputLength: MAX_LEVEL_BYTES });
      } finally {
        await file.close();
      }
    } catch {
      return null;
    }
  }

  private async region(dir: string, rx: number, rz: number): Promise<Region | null> {
    const path = `${dir}/r.${rx}.${rz}.mca`;
    const hit = this.regions.get(path);
    if (hit !== undefined) {
      this.regions.delete(path);
      this.regions.set(path, hit);
      return hit;
    }
    let region: Region | null = null;
    // 没有写过东西的区域是 0 字节
    const file = await this.files.open(path, Number.MAX_SAFE_INTEGER);
    if (file) region = { ...file, locations: regionLocations(await file.read(0, SECTOR)) };
    this.regions.set(path, region);
    let bytes = [...this.regions.values()].reduce((sum, r) => sum + (r?.memory ?? 0), 0);
    for (const [key, old] of this.regions) {
      if (key === path || (this.regions.size <= OPEN_REGIONS && bytes <= OPEN_REGION_BYTES)) break;
      this.regions.delete(key);
      bytes -= old?.memory ?? 0;
      await old?.close();
    }
    return region;
  }

  /** 一个区块解压后的 NBT；没有生成为 null。坏了抛 ChunkError。调用要排队，不能同时进来（区域的缓存会换） */
  async chunk(dimension: FoundDimension, x: number, z: number): Promise<Uint8Array | null> {
    const rx = x >> 5;
    const rz = z >> 5;
    if (!dimension.regions.some((r) => r[0] === rx && r[1] === rz)) return null;
    try {
      const region = await this.region(dimension.dir, rx, rz);
      // 列得出来却打不开（zip 里太大、没有权限）
      if (!region) throw new ChunkError('damaged', '区域文件打不开');
      if (region.size === 0) return null;
      if (region.size < SECTOR) throw new ChunkError('damaged', '区域文件不完整');
      const at = region.locations[(z & 31) * 32 + (x & 31)];
      if (!at) return null;
      const head = await region.read(at.sector * SECTOR, 5);
      if (at.sector < 2 || head.length < 5) throw new ChunkError('damaged', '区块的位置不对');
      const length = new DataView(head.buffer, head.byteOffset, 5).getUint32(0);
      const type = head[4]!;
      if (length < 1 || length + 4 > at.sectors * SECTOR) throw new ChunkError('damaged', '区块的长度不对');
      if (!(type & 0x80)) {
        const data = await region.read(at.sector * SECTOR + 5, length - 1);
        if (data.length !== length - 1) throw new ChunkError('damaged', '区块不完整');
        return await decompress(data, type);
      }
      // 超过 1 MB 的区块单独放在旁边的 .mcc 里
      const file = await this.files.open(`${dimension.dir}/c.${x}.${z}.mcc`, MAX_CHUNK_BYTES);
      if (!file) throw new ChunkError('damaged', '缺少单独存放的区块文件');
      try {
        return await decompress(await file.read(0, file.size), type & 0x7f);
      } finally {
        await file.close();
      }
    } catch (err) {
      if (err instanceof ChunkError) throw err;
      throw new ChunkError('damaged', '区块读取失败');
    }
  }

  async close(): Promise<void> {
    const open = [...this.regions.values()];
    this.regions.clear();
    for (const r of open) await r?.close().catch(() => undefined);
    this.files.close();
  }
}

const unzip = { 1: promisify(gunzip), 2: promisify(inflate) } as const;

export async function decompress(data: Uint8Array, type: number, limit = MAX_CHUNK_BYTES): Promise<Uint8Array> {
  if (type === 1 || type === 2) {
    try {
      return await unzip[type](data, { maxOutputLength: limit });
    } catch (err) {
      throw new ChunkError((err as { code?: string }).code === 'ERR_BUFFER_TOO_LARGE' ? 'too-large' : 'damaged', '区块解压失败');
    }
  }
  if (type === 3) return data;
  if (type === 4) {
    try {
      return decodeLz4Blocks(data, limit);
    } catch (err) {
      throw new ChunkError(err instanceof Lz4Error ? err.reason : 'damaged', '区块解压失败');
    }
  }
  throw new ChunkError('compression', '不认识的区块压缩方式');
}
