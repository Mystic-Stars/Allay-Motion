// 测试专用的 NBT 写出器和结构夹具（docs/structures.md 11.1）。产品代码不写 NBT（S5 再加）。
// 夹具都是测试里现拼的：方块名只是标识符字符串，不含任何游戏文件的内容。
import { gzipSync } from 'node:zlib';

export type W =
  | { t: 'byte'; v: number }
  | { t: 'short'; v: number }
  | { t: 'int'; v: number }
  | { t: 'long'; v: bigint }
  | { t: 'float'; v: number }
  | { t: 'double'; v: number }
  | { t: 'bytes'; v: Int8Array | Uint8Array }
  | { t: 'string'; v: string }
  | { t: 'list'; type: number; v: W[] }
  | { t: 'compound'; v: [string, W][] }
  | { t: 'ints'; v: number[] }
  | { t: 'longs'; v: bigint[] };

export const byte = (v: number): W => ({ t: 'byte', v });
export const short = (v: number): W => ({ t: 'short', v });
export const int = (v: number): W => ({ t: 'int', v });
export const long = (v: bigint): W => ({ t: 'long', v });
export const float = (v: number): W => ({ t: 'float', v });
export const double = (v: number): W => ({ t: 'double', v });
export const bytes = (v: Int8Array | Uint8Array): W => ({ t: 'bytes', v });
export const str = (v: string): W => ({ t: 'string', v });
export const ints = (v: number[]): W => ({ t: 'ints', v });
export const longs = (v: bigint[]): W => ({ t: 'longs', v });
export const compound = (v: Record<string, W> | [string, W][]): W => ({ t: 'compound', v: Array.isArray(v) ? v : Object.entries(v) });
const TYPE: Record<W['t'], number> = { byte: 1, short: 2, int: 3, long: 4, float: 5, double: 6, bytes: 7, string: 8, list: 9, compound: 10, ints: 11, longs: 12 };
export const list = (v: W[], type?: number): W => ({ t: 'list', type: type ?? (v[0] ? TYPE[v[0].t] : 0), v });

/** 修订版 UTF-8 */
export function modifiedUtf8(s: string): number[] {
  const out: number[] = [];
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (c !== 0 && c < 0x80) out.push(c);
    else if (c < 0x800) out.push(0xc0 | (c >> 6), 0x80 | (c & 0x3f));
    else out.push(0xe0 | (c >> 12), 0x80 | ((c >> 6) & 0x3f), 0x80 | (c & 0x3f));
  }
  return out;
}

class Out {
  buf: number[] = [];
  u8(n: number) {
    this.buf.push(n & 0xff);
  }
  i16(n: number) {
    this.u8(n >> 8);
    this.u8(n);
  }
  i32(n: number) {
    this.u8(n >>> 24);
    this.u8(n >>> 16);
    this.u8(n >>> 8);
    this.u8(n);
  }
  i64(n: bigint) {
    const u = BigInt.asUintN(64, n);
    this.i32(Number(u >> 32n));
    this.i32(Number(u & 0xffffffffn));
  }
  str(s: string) {
    const b = modifiedUtf8(s);
    this.i16(b.length);
    for (const x of b) this.u8(x);
  }
}

function payload(o: Out, w: W): void {
  const dv = new DataView(new ArrayBuffer(8));
  switch (w.t) {
    case 'byte':
      return o.u8(w.v);
    case 'short':
      return o.i16(w.v);
    case 'int':
      return o.i32(w.v);
    case 'long':
      return o.i64(w.v);
    case 'float':
      dv.setFloat32(0, w.v);
      for (let i = 0; i < 4; i++) o.u8(dv.getUint8(i));
      return;
    case 'double':
      dv.setFloat64(0, w.v);
      for (let i = 0; i < 8; i++) o.u8(dv.getUint8(i));
      return;
    case 'bytes':
      o.i32(w.v.length);
      for (const b of w.v) o.u8(b);
      return;
    case 'string':
      return o.str(w.v);
    case 'list':
      o.u8(w.type);
      o.i32(w.v.length);
      for (const x of w.v) payload(o, x);
      return;
    case 'compound':
      for (const [k, x] of w.v) {
        o.u8(TYPE[x.t]);
        o.str(k);
        payload(o, x);
      }
      o.u8(0);
      return;
    case 'ints':
      o.i32(w.v.length);
      for (const x of w.v) o.i32(x);
      return;
    case 'longs':
      o.i32(w.v.length);
      for (const x of w.v) o.i64(x);
      return;
  }
}

/** 写成未压缩的 NBT 文件（根是复合标签） */
export function writeNbt(root: W, name = ''): Uint8Array {
  const o = new Out();
  o.u8(10);
  o.str(name);
  payload(o, root);
  return Uint8Array.from(o.buf);
}

export function gz(b: Uint8Array): Uint8Array {
  return new Uint8Array(gzipSync(b));
}

// ---- 结构夹具 ----

export interface StateDef {
  Name: string;
  Properties?: Record<string, string>;
}
/** 调色板项：旧键 Name、Properties；newKeys 是 26.4 起的 id、properties */
const stateW = (s: StateDef, newKeys = false): W =>
  compound([[newKeys ? 'id' : 'Name', str(s.Name)], ...(s.Properties ? ([[newKeys ? 'properties' : 'Properties', compound(Object.fromEntries(Object.entries(s.Properties).map(([k, v]) => [k, str(v)])))]] as [string, W][]) : [])]);

/** 原版结构 .nbt：blocks 是稀疏的 { pos, state, nbt? } */
export function vanillaNbt(opts: { size: [number, number, number]; palette?: StateDef[]; palettes?: StateDef[][]; blocks: { pos: [number, number, number]; state: number; nbt?: Record<string, W> }[]; entities?: number; dataVersion?: number; newKeys?: boolean }): Uint8Array {
  const fields: [string, W][] = [['DataVersion', int(opts.dataVersion ?? 4790)], ['size', list(opts.size.map(int))]];
  if (opts.palette) fields.push(['palette', list(opts.palette.map((p) => stateW(p, opts.newKeys)), 10)]);
  if (opts.palettes) fields.push(['palettes', list(opts.palettes.map((p) => list(p.map((x) => stateW(x, opts.newKeys)), 10)), 9)]);
  fields.push(['blocks', list(opts.blocks.map((b) => compound([['pos', list(b.pos.map(int))], ['state', int(b.state)], ...(b.nbt ? ([['nbt', compound(b.nbt)]] as [string, W][]) : [])])), 10)]);
  fields.push(['entities', list(Array.from({ length: opts.entities ?? 0 }, () => compound({ pos: list([double(0), double(0), double(0)]) })), 10)]);
  return writeNbt(compound(fields));
}

/** 把值按位打包成 long 数组：tight 紧密打包（跨 long），padded 每个 long 只装整数个 */
export function packBits(values: number[], bits: number, packing: 'tight' | 'padded'): bigint[] {
  const perLong = Math.floor(64 / bits);
  const n = packing === 'tight' ? Math.ceil((values.length * bits) / 64) : Math.ceil(values.length / perLong);
  const out = new Array<bigint>(n).fill(0n);
  values.forEach((v, i) => {
    const bitPos = packing === 'tight' ? i * bits : Math.floor(i / perLong) * 64 + (i % perLong) * bits;
    for (let b = 0; b < bits; b++) {
      if ((v >> b) & 1) {
        const p = bitPos + b;
        out[p >> 6] = out[p >> 6]! | (1n << BigInt(p & 63));
      }
    }
  });
  return out.map((x) => BigInt.asIntN(64, x));
}

export function bitsFor(paletteLength: number): number {
  let b = 2;
  while (1 << b < paletteLength) b++;
  return b;
}

export interface RegionDef {
  name: string;
  pos: [number, number, number];
  size: [number, number, number];
  palette: StateDef[];
  /** 按区域内 (y·|Z| + z)·|X| + x 的顺序 */
  values: number[];
  tileEntities?: W[];
  packing?: 'tight' | 'padded';
  /** 覆盖位数（默认按调色板算） */
  bits?: number;
}

export function litematic(opts: { regions: RegionDef[]; version?: number; name?: string; legacyPaddedMarker?: boolean; newKeys?: boolean }): Uint8Array {
  const xyzW = (v: [number, number, number]) => compound({ x: int(v[0]), y: int(v[1]), z: int(v[2]) });
  const regions = opts.regions.map((r): [string, W] => {
    const bits = r.bits ?? bitsFor(r.palette.length);
    return [
      r.name,
      compound([
        ['Position', xyzW(r.pos)],
        ['Size', xyzW(r.size)],
        ['BlockStatePalette', list(r.palette.map((p) => stateW(p, opts.newKeys)), 10)],
        ['BlockStates', longs(packBits(r.values, bits, r.packing ?? 'tight'))],
        ['TileEntities', list(r.tileEntities ?? [], 10)],
        ['Entities', list([], 10)],
      ]),
    ];
  });
  return writeNbt(
    compound([
      ['MinecraftDataVersion', int(3955)],
      ['Version', int(opts.version ?? 6)],
      ['Metadata', compound({ Name: str(opts.name ?? 'Test'), Author: str('test'), ...(opts.legacyPaddedMarker ? { BlockStatePacking: str('padded') } : {}) })],
      ['Regions', compound(regions)],
    ]),
  );
}

export function varints(values: number[]): Uint8Array {
  const out: number[] = [];
  for (let v of values) {
    while (v >= 0x80) {
      out.push((v & 0x7f) | 0x80);
      v >>>= 7;
    }
    out.push(v);
  }
  return Uint8Array.from(out);
}

/** Sponge：v2 的字段直接在根上（根名 Schematic）；v3 根下套 Schematic，方块在 Blocks 里 */
export function sponge(opts: { version: 2 | 3; size: [number, number, number]; palette: Record<string, number>; values: number[]; blockEntities?: W[] }): Uint8Array {
  const [w, h, l] = opts.size;
  const pal = compound(Object.entries(opts.palette).map(([k, v]) => [k, int(v)] as [string, W]));
  const data = bytes(varints(opts.values));
  const dims: [string, W][] = [
    ['Width', short(w)],
    ['Height', short(h)],
    ['Length', short(l)],
    ['Offset', ints([0, 0, 0])],
    ['DataVersion', int(3955)],
  ];
  if (opts.version === 2) {
    return writeNbt(compound([['Version', int(2)], ...dims, ['PaletteMax', int(Object.keys(opts.palette).length)], ['Palette', pal], ['BlockData', data], ['BlockEntities', list(opts.blockEntities ?? [], 10)]]), 'Schematic');
  }
  return writeNbt(compound([['Schematic', compound([['Version', int(3)], ...dims, ['Blocks', compound([['Palette', pal], ['Data', data], ['BlockEntities', list(opts.blockEntities ?? [], 10)]])]])]]));
}
