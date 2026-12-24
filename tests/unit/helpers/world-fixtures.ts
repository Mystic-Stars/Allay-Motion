// 现拼的小存档（docs/structures.md 第 15 节）：区块 NBT、区域文件、LZ4 分块。不含任何真实存档的内容。
import { deflateSync, gzipSync } from 'node:zlib';
import { xxHash32 } from '../../../packages/assets/src';
import { byte, compound, int, list, longs, str, writeNbt, type W } from './nbt-writer';

export type Blocks = Record<string, string>;
export interface ChunkOptions {
  /** 1.17 及更早：包在 Level 里，Palette、BlockStates */
  old?: boolean;
  /** 1.16 之前：下标跨 long */
  spans?: boolean;
  dataVersion?: number;
  entities?: W[];
  /** 调色板里多塞几种没用到的方块，把位宽撑大 */
  padding?: number;
  /** 写进区块里的坐标（默认和位置一致） */
  at?: [number, number];
}

const mod = (v: number, n: number) => ((v % n) + n) % n;

export function pack(cells: readonly number[], bits: number, spans: boolean): bigint[] {
  const out: bigint[] = [];
  if (spans) {
    let acc = 0n;
    cells.forEach((v, i) => (acc |= BigInt(v) << BigInt(i * bits)));
    for (let i = 0; i < (cells.length * bits) / 64; i++) out.push(BigInt.asIntN(64, acc >> BigInt(i * 64)));
    return out;
  }
  const per = Math.floor(64 / bits);
  for (let i = 0; i < cells.length; i += per) {
    let v = 0n;
    cells.slice(i, i + per).forEach((c, k) => (v |= BigInt(c) << BigInt(k * bits)));
    out.push(BigInt.asIntN(64, v));
  }
  return out;
}

/** blocks 的键是世界坐标 'x,y,z'，值是方块状态 */
export function chunkNbt(cx: number, cz: number, blocks: Blocks, o: ChunkOptions = {}): Uint8Array {
  const sections = new Map<number, { palette: string[]; cells: number[] }>();
  for (const [key, state] of Object.entries(blocks)) {
    const [x, y, z] = key.split(',').map(Number) as [number, number, number];
    if (x >> 4 !== cx || z >> 4 !== cz) continue;
    let s = sections.get(y >> 4);
    if (!s) sections.set(y >> 4, (s = { palette: ['minecraft:air', ...Array.from({ length: o.padding ?? 0 }, (_, i) => `test:pad_${i}`)], cells: new Array<number>(4096).fill(0) }));
    let i = s.palette.indexOf(state);
    if (i < 0) i = s.palette.push(state) - 1;
    s.cells[(mod(y, 16) * 16 + mod(z, 16)) * 16 + mod(x, 16)] = i;
  }
  const entry = (state: string): W => {
    const [name, props] = state.replace(']', '').split('[') as [string, string | undefined];
    return compound([['Name', str(name)], ...(props ? [['Properties', compound(props.split(',').map((p) => [p.split('=')[0]!, str(p.split('=')[1]!)] as [string, W]))] as [string, W]] : [])]);
  };
  const list10 = [...sections].map(([y, s]) => {
    const palette = list(s.palette.map(entry), 10);
    const data = longs(pack(s.cells, Math.max(4, Math.ceil(Math.log2(s.palette.length))), !!o.spans));
    return compound({ Y: byte(y), ...(o.old ? { Palette: palette, BlockStates: data } : { block_states: compound({ palette, data }) }) });
  });
  const [x, z] = o.at ?? [cx, cz];
  const body = { xPos: int(x), zPos: int(z), [o.old ? 'Sections' : 'sections']: list(list10, 10), [o.old ? 'TileEntities' : 'block_entities']: list(o.entities ?? [], 10) };
  const version = { DataVersion: int(o.dataVersion ?? (o.old ? (o.spans ? 2230 : 2730) : 3955)) };
  return writeNbt(compound(o.old ? { ...version, Level: compound(body) } : { ...version, ...body }));
}

/** 只有字面量的 LZ4 分块（lz4-java 的 LZ4BlockOutputStream 写法） */
export function lz4(data: Uint8Array, size = data.length): Uint8Array {
  const more: number[] = [];
  for (let n = data.length - 15; n >= 0; n -= 255) more.push(Math.min(255, n));
  if (data.length >= 15 && more.at(-1) === 255) more.push(0);
  const packed = Buffer.concat([Buffer.from([Math.min(15, data.length) << 4, ...more]), data]);
  const header = (method: number, a: number, b: number, check: number) => {
    const h = Buffer.alloc(21);
    h.write('LZ4Block', 'latin1');
    h[8] = method;
    h.writeInt32LE(a, 9);
    h.writeInt32LE(b, 13);
    h.writeUInt32LE(check, 17);
    return h;
  };
  return new Uint8Array(Buffer.concat([header(0x26, packed.length, size, xxHash32(data, 0x9747b28c) & 0x0fffffff), packed, header(0x16, 0, 0, 0)]));
}

export const COMPRESS: Record<number, (b: Uint8Array) => Uint8Array> = { 1: gzipSync, 2: deflateSync, 3: (b) => b, 4: lz4 };

/** 一个区域文件：每个区块给出压缩方式和压缩后的内容。external 时写成 .mcc 的记号 */
export function regionFile(chunks: { x: number; z: number; type: number; data: Uint8Array; external?: boolean }[]): Buffer {
  const header = Buffer.alloc(8192);
  const parts: Buffer[] = [header];
  let sector = 2;
  for (const c of chunks) {
    const data = c.external ? new Uint8Array() : c.data;
    const sectors = Math.ceil((data.length + 5) / 4096);
    const b = Buffer.alloc(sectors * 4096);
    b.writeUInt32BE(data.length + 1, 0);
    b[4] = c.type | (c.external ? 0x80 : 0);
    b.set(data, 5);
    header.writeUInt32BE(((sector << 8) | sectors) >>> 0, (mod(c.z, 32) * 32 + mod(c.x, 32)) * 4);
    sector += sectors;
    parts.push(b);
  }
  return Buffer.concat(parts);
}

/** 整个维度的区域文件：文件名 → 内容 */
export function regionsOf(chunks: Parameters<typeof regionFile>[0]): Record<string, Buffer> {
  const by = new Map<string, typeof chunks>();
  for (const c of chunks) {
    const name = `r.${c.x >> 5}.${c.z >> 5}.mca`;
    by.set(name, [...(by.get(name) ?? []), c]);
  }
  return Object.fromEntries([...by].map(([name, list]) => [name, regionFile(list)]));
}

export function levelDat(name: string, spawn: [number, number]): Buffer {
  return gzipSync(writeNbt(compound({ Data: compound({ LevelName: str(name), Version: compound({ Name: str('1.21.1') }), SpawnX: int(spawn[0]), SpawnZ: int(spawn[1]) }) })));
}
