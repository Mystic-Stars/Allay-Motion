// Minecraft 1.20.5 起可选的 LZ4 区块压缩（docs/structures.md 第 15 节）：lz4-java 的 LZ4BlockOutputStream 分块格式。
// 每块一个 21 字节的头：8 字节 "LZ4Block"、1 字节压缩方式、压缩后长度、解压后长度、校验和（后三个都是小端 int），长度为 0 的块表示结束。
// 按公开的 LZ4 块格式和 xxHash32 规范自己写的，不加依赖。纯逻辑；长度全部先和上限、剩余字节比过再分配。

export class Lz4Error extends Error {
  override name = 'Lz4Error';
  constructor(
    readonly reason: 'damaged' | 'too-large',
    message: string,
  ) {
    super(message);
  }
}

const MAGIC = [0x4c, 0x5a, 0x34, 0x42, 0x6c, 0x6f, 0x63, 0x6b];
const HEADER = 21;
const RAW = 0x10;
const PACKED = 0x20;
const SEED = 0x9747b28c;
const bad = (why: string): never => {
  throw new Lz4Error('damaged', why);
};

const P1 = 0x9e3779b1;
const P2 = 0x85ebca77;
const P3 = 0xc2b2ae3d;
const P4 = 0x27d4eb2f;
const P5 = 0x165667b1;
const rotl = (v: number, n: number): number => (v << n) | (v >>> (32 - n));

export function xxHash32(data: Uint8Array, seed: number): number {
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  const n = data.length;
  let i = 0;
  let h: number;
  if (n >= 16) {
    const v = [seed + P1 + P2, seed + P2, seed, seed - P1].map((x) => x | 0) as [number, number, number, number];
    for (; i + 16 <= n; i += 16) for (let k = 0; k < 4; k++) v[k] = Math.imul(rotl((v[k]! + Math.imul(view.getUint32(i + k * 4, true), P2)) | 0, 13), P1);
    h = (rotl(v[0], 1) + rotl(v[1], 7) + rotl(v[2], 12) + rotl(v[3], 18)) | 0;
  } else h = (seed + P5) | 0;
  h = (h + n) | 0;
  for (; i + 4 <= n; i += 4) h = Math.imul(rotl((h + Math.imul(view.getUint32(i, true), P3)) | 0, 17), P4);
  for (; i < n; i++) h = Math.imul(rotl((h + Math.imul(data[i]!, P5)) | 0, 11), P1);
  h = Math.imul(h ^ (h >>> 15), P2);
  h = Math.imul(h ^ (h >>> 13), P3);
  return (h ^ (h >>> 16)) >>> 0;
}

/** 解一个 LZ4 块，结果必须正好填满 out */
function block(src: Uint8Array, out: Uint8Array): void {
  let i = 0;
  let o = 0;
  const length = (n: number): number => {
    if (n < 15) return n;
    for (;;) {
      if (i >= src.length) bad('LZ4 长度不完整');
      const b = src[i++]!;
      n += b;
      if (n > out.length) bad('LZ4 长度超出');
      if (b !== 255) return n;
    }
  };
  while (i < src.length) {
    const token = src[i++]!;
    const lit = length(token >> 4);
    if (i + lit > src.length || o + lit > out.length) bad('LZ4 字面量超出');
    out.set(src.subarray(i, i + lit), o);
    i += lit;
    o += lit;
    if (i === src.length) break;
    if (i + 2 > src.length) bad('LZ4 偏移不完整');
    const back = src[i]! | (src[i + 1]! << 8);
    i += 2;
    const match = length(token & 15) + 4;
    if (back === 0 || back > o || o + match > out.length) bad('LZ4 引用超出');
    // 引用可以和自己重叠，只能逐字节抄
    for (let k = 0; k < match; k++, o++) out[o] = out[o - back]!;
  }
  if (o !== out.length) bad('LZ4 解出的长度不对');
}

export function decodeLz4Blocks(src: Uint8Array, limit: number): Uint8Array {
  const view = new DataView(src.buffer, src.byteOffset, src.byteLength);
  const parts: Uint8Array[] = [];
  let total = 0;
  let i = 0;
  while (i < src.length) {
    if (i + HEADER > src.length || MAGIC.some((b, k) => src[i + k] !== b)) bad('不是 LZ4 分块');
    const method = src[i + 8]! & 0xf0;
    const packed = view.getInt32(i + 9, true);
    const size = view.getInt32(i + 13, true);
    const check = view.getUint32(i + 17, true);
    i += HEADER;
    if (size === 0) break;
    if (packed < 0 || size < 0 || i + packed > src.length || (method === RAW && packed !== size)) bad('LZ4 分块长度不对');
    total += size;
    if (total > limit) throw new Lz4Error('too-large', 'LZ4 解压后太大');
    // LZ4 最多压到约 1/255：声明得更大的不分配
    if (method === PACKED && size > packed * 255 + 64) bad('LZ4 分块长度不对');
    const data = src.subarray(i, i + packed);
    let out: Uint8Array = data;
    if (method === PACKED) block(data, (out = new Uint8Array(size)));
    else if (method !== RAW) bad('不认识的 LZ4 压缩方式');
    if ((xxHash32(out, SEED) & 0x0fffffff) !== check) bad('LZ4 校验和不对');
    parts.push(out);
    i += packed;
  }
  if (parts.length === 1) return parts[0]!;
  const all = new Uint8Array(total);
  let o = 0;
  for (const p of parts) {
    all.set(p, o);
    o += p.length;
  }
  return all;
}
