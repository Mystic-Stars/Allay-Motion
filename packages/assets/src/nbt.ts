// NBT 读取器（docs/structures.md 3.1）：大端序，标签 0–12。输入是已经解压的字节（gzip 由调用方解，主进程用 zlib）。
// 纯逻辑，不依赖 Node。防御：嵌套深度、节点总数、列表和数组长度先和剩余字节比，放不下就报错（防止“声明 20 亿个元素”）。
// 复合标签读成 Map，保留文件里的键顺序（Litematica 的区域按先后覆盖要用）。

export const NBT_END = 0;
export const NBT_BYTE = 1;
export const NBT_SHORT = 2;
export const NBT_INT = 3;
export const NBT_LONG = 4;
export const NBT_FLOAT = 5;
export const NBT_DOUBLE = 6;
export const NBT_BYTE_ARRAY = 7;
export const NBT_STRING = 8;
export const NBT_LIST = 9;
export const NBT_COMPOUND = 10;
export const NBT_INT_ARRAY = 11;
export const NBT_LONG_ARRAY = 12;

/** TAG_Long_Array：按 32 位高低两半存（解位打包时不用 BigInt）。第 k 个 long = hi[k]·2³² + lo[k]（hi 有符号） */
export interface NbtLongArray {
  readonly kind: 'long[]';
  readonly length: number;
  readonly hi: Int32Array;
  readonly lo: Uint32Array;
}

export interface NbtList {
  readonly kind: 'list';
  /** 元素的标签号；空列表常写成 0 */
  readonly type: number;
  readonly items: NbtValue[];
}

export type NbtCompound = Map<string, NbtValue>;

/** byte / short / int / float / double 都是 number；long 是 bigint */
export type NbtValue = number | bigint | string | Int8Array | Int32Array | NbtLongArray | NbtList | NbtCompound;

export class NbtError extends Error {
  override name = 'NbtError';
  constructor(
    message: string,
    readonly offset: number,
  ) {
    super(`${message}（位置 ${offset}）`);
  }
}

/** 和截断、非法标签等格式错误区分，便于主进程返回容量错误码。 */
export class NbtLimitError extends NbtError {}

export interface NbtLimits {
  /** 嵌套深度 */
  maxDepth?: number;
  /** 节点总数（每个标签算一个，数组整体算一个） */
  maxNodes?: number;
}

export const NBT_MAX_DEPTH = 64;
export const NBT_MAX_NODES = 8_000_000;

export interface NbtRoot {
  name: string;
  value: NbtCompound;
  /** 读完根标签后剩下没读的字节数（> 0 时调用方记一条警告） */
  trailing: number;
}

/** 字节是否以 gzip 的魔数开头（结构方块存的 .nbt、.litematic、.schem 都是 gzip；少数工具存未压缩的） */
export function isGzip(bytes: Uint8Array): boolean {
  return bytes.length >= 2 && bytes[0] === 0x1f && bytes[1] === 0x8b;
}

/** 修订版 UTF-8（Java 的 modified UTF-8：U+0000 写成 C0 80，补充平面字符写成两个 3 字节的代理项） */
export function decodeModifiedUtf8(bytes: Uint8Array, start: number, end: number): string {
  let ascii = true;
  for (let i = start; i < end; i++) {
    if (bytes[i]! >= 0x80) {
      ascii = false;
      break;
    }
  }
  if (ascii) {
    let s = '';
    for (let i = start; i < end; i += 4096) s += String.fromCharCode(...bytes.subarray(i, Math.min(end, i + 4096)));
    return s;
  }
  const units: number[] = [];
  let i = start;
  while (i < end) {
    const b = bytes[i]!;
    if (b < 0x80) {
      units.push(b);
      i += 1;
    } else if ((b & 0xe0) === 0xc0 && i + 1 < end && (bytes[i + 1]! & 0xc0) === 0x80) {
      units.push(((b & 0x1f) << 6) | (bytes[i + 1]! & 0x3f));
      i += 2;
    } else if ((b & 0xf0) === 0xe0 && i + 2 < end && (bytes[i + 1]! & 0xc0) === 0x80 && (bytes[i + 2]! & 0xc0) === 0x80) {
      units.push(((b & 0x0f) << 12) | ((bytes[i + 1]! & 0x3f) << 6) | (bytes[i + 2]! & 0x3f));
      i += 3;
    } else {
      throw new NbtError('字符串不是有效的修订版 UTF-8', i);
    }
  }
  let s = '';
  for (let k = 0; k < units.length; k += 4096) s += String.fromCharCode(...units.slice(k, k + 4096));
  return s;
}

/**
 * 读一个 NBT 文件（根是复合标签）。根的名字原样返回（Sponge v2 的根叫 Schematic，原版结构和 Litematica 的根名为空）。
 * 出错时抛 NbtError，不会分配超过剩余字节数量级的内存。
 */
export function readNbt(bytes: Uint8Array, limits: NbtLimits = {}): NbtRoot {
  const maxDepth = limits.maxDepth ?? NBT_MAX_DEPTH;
  const maxNodes = limits.maxNodes ?? NBT_MAX_NODES;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const len = bytes.byteLength;
  let o = 0;
  let nodes = 0;

  const need = (n: number): void => {
    if (n < 0 || o + n > len) throw new NbtError('文件提前结束', o);
  };
  const u8 = (): number => {
    need(1);
    return bytes[o++]!;
  };
  const i32 = (): number => {
    need(4);
    const v = view.getInt32(o);
    o += 4;
    return v;
  };
  const str = (): string => {
    need(2);
    const n = view.getUint16(o);
    o += 2;
    need(n);
    const s = decodeModifiedUtf8(bytes, o, o + n);
    o += n;
    return s;
  };
  /** 数组、列表的长度：非负，且按每个元素至少 elemBytes 字节算，剩下的字节放得下 */
  const count = (elemBytes: number): number => {
    const at = o;
    const n = i32();
    if (n < 0) throw new NbtError('长度是负数', at);
    if (elemBytes > 0 && n * elemBytes > len - o) throw new NbtError(`声明的长度 ${n} 超过了剩余的字节`, at);
    return n;
  };
  const countNode = (): void => {
    if (++nodes > maxNodes) throw new NbtLimitError(`节点数超过 ${maxNodes}`, o);
  };

  /** 列表元素至少占几个字节（复合标签至少一个 TAG_End，列表至少类型 + 长度） */
  const minBytes = (type: number): number => {
    switch (type) {
      case NBT_END:
        return 0;
      case NBT_BYTE:
        return 1;
      case NBT_SHORT:
        return 2;
      case NBT_INT:
      case NBT_FLOAT:
        return 4;
      case NBT_LONG:
      case NBT_DOUBLE:
        return 8;
      case NBT_STRING:
        return 2;
      case NBT_LIST:
        return 5;
      case NBT_COMPOUND:
        return 1;
      default:
        return 4; // 三种数组：至少一个长度
    }
  };

  const payload = (type: number, depth: number): NbtValue => {
    countNode();
    switch (type) {
      case NBT_BYTE:
        need(1);
        return view.getInt8(o++);
      case NBT_SHORT: {
        need(2);
        const v = view.getInt16(o);
        o += 2;
        return v;
      }
      case NBT_INT:
        return i32();
      case NBT_LONG: {
        need(8);
        const v = view.getBigInt64(o);
        o += 8;
        return v;
      }
      case NBT_FLOAT: {
        need(4);
        const v = view.getFloat32(o);
        o += 4;
        return v;
      }
      case NBT_DOUBLE: {
        need(8);
        const v = view.getFloat64(o);
        o += 8;
        return v;
      }
      case NBT_BYTE_ARRAY: {
        const n = count(1);
        const out = new Int8Array(n);
        out.set(new Int8Array(bytes.buffer, bytes.byteOffset + o, n));
        o += n;
        return out;
      }
      case NBT_STRING:
        return str();
      case NBT_LIST: {
        if (depth >= maxDepth) throw new NbtError(`嵌套超过 ${maxDepth} 层`, o);
        const at = o;
        const et = u8();
        if (et > NBT_LONG_ARRAY) throw new NbtError(`未知的标签号 ${et}`, at);
        const n = count(minBytes(et));
        if (et === NBT_END && n > 0) throw new NbtError('TAG_End 的列表不能有元素', at);
        if (n > maxNodes - nodes) throw new NbtLimitError(`节点数超过 ${maxNodes}`, o);
        const items: NbtValue[] = new Array<NbtValue>(n);
        for (let k = 0; k < n; k++) items[k] = payload(et, depth + 1);
        return { kind: 'list', type: et, items };
      }
      case NBT_COMPOUND: {
        if (depth >= maxDepth) throw new NbtError(`嵌套超过 ${maxDepth} 层`, o);
        const map: NbtCompound = new Map();
        for (;;) {
          const at = o;
          const t = u8();
          if (t === NBT_END) break;
          if (t > NBT_LONG_ARRAY) throw new NbtError(`未知的标签号 ${t}`, at);
          const name = str();
          map.set(name, payload(t, depth + 1));
        }
        return map;
      }
      case NBT_INT_ARRAY: {
        const n = count(4);
        const out = new Int32Array(n);
        for (let k = 0; k < n; k++, o += 4) out[k] = view.getInt32(o);
        return out;
      }
      case NBT_LONG_ARRAY: {
        const n = count(8);
        const hi = new Int32Array(n);
        const lo = new Uint32Array(n);
        for (let k = 0; k < n; k++, o += 8) {
          hi[k] = view.getInt32(o);
          lo[k] = view.getUint32(o + 4);
        }
        return { kind: 'long[]', length: n, hi, lo };
      }
      default:
        throw new NbtError(`未知的标签号 ${type}`, o);
    }
  };

  const rootType = u8();
  if (rootType !== NBT_COMPOUND) throw new NbtError('根不是复合标签', 0);
  const name = str();
  const value = payload(NBT_COMPOUND, 0) as NbtCompound;
  return { name, value, trailing: len - o };
}

// ---- 取值的小工具：类型不对时返回 undefined，由调用方决定报错还是用默认值 ----

export function nbtCompound(v: NbtValue | undefined): NbtCompound | undefined {
  return v instanceof Map ? v : undefined;
}
export function nbtList(v: NbtValue | undefined): NbtList | undefined {
  return typeof v === 'object' && !(v instanceof Map) && !ArrayBuffer.isView(v) && v.kind === 'list' ? v : undefined;
}
export function nbtLongArray(v: NbtValue | undefined): NbtLongArray | undefined {
  return typeof v === 'object' && !(v instanceof Map) && !ArrayBuffer.isView(v) && v.kind === 'long[]' ? v : undefined;
}
export function nbtNumber(v: NbtValue | undefined): number | undefined {
  return typeof v === 'number' ? v : undefined;
}
export function nbtString(v: NbtValue | undefined): string | undefined {
  return typeof v === 'string' ? v : undefined;
}
