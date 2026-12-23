// 用户的小图片入库前的检查（皮肤、画过的纹理）：限制读取量，块和像素都验证过才收。
import { open } from 'node:fs/promises';
import { crc32, inflateSync } from 'node:zlib';
import { decodePng, readPngHeader } from '@allay/assets';

/** 限制实际读取量，包括打开后源文件变大的情况。 */
export async function readBounded(path: string, limit: number): Promise<Buffer | null> {
  const file = await open(path, 'r');
  try {
    const stat = await file.stat();
    if (!stat.isFile()) throw new Error('不是普通文件');
    if (stat.size > limit) return null;
    const data = Buffer.alloc(stat.size + 1);
    let offset = 0;
    while (offset < data.length) {
      const { bytesRead } = await file.read(data, offset, data.length - offset, offset);
      if (!bytesRead) break;
      offset += bytesRead;
    }
    if (offset > stat.size) {
      if (offset > limit) return null;
      throw new Error('读取期间文件变大');
    }
    return data.subarray(0, offset);
  } finally {
    await file.close();
  }
}

/** 通用像素解码器忽略 CRC 和 IEND；入库前也检查块的完整性和 IHDR 声明。 */
export async function inspectPng(bytes: Buffer, sizeOk: (width: number, height: number) => boolean): Promise<{ width: number; height: number } | 'not-png' | 'invalid-png' | 'bad-dimensions'> {
  if (!bytes.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex'))) return 'not-png';
  const h = readPngHeader(bytes);
  if (!h) return 'invalid-png';
  if (!sizeOk(h.width, h.height)) return 'bad-dimensions';
  const depths: Record<number, readonly number[]> = { 0: [1, 2, 4, 8, 16], 2: [8, 16], 3: [1, 2, 4, 8], 4: [8, 16], 6: [8, 16] };
  if (!depths[h.colorType]?.includes(h.bitDepth) || bytes[26] !== 0 || bytes[27] !== 0 || bytes[28]! > 1) return 'invalid-png';
  let ended = false;
  for (let pos = 8; pos < bytes.length;) {
    if (bytes.length - pos < 12) return 'invalid-png';
    const size = bytes.readUInt32BE(pos);
    const end = pos + 8 + size;
    if (end + 4 > bytes.length || crc32(bytes.subarray(pos + 4, end)) !== bytes.readUInt32BE(end)) return 'invalid-png';
    const type = bytes.toString('latin1', pos + 4, pos + 8);
    if (type === 'IHDR' && pos !== 8) return 'invalid-png';
    if (type === 'IEND') {
      ended = size === 0 && end + 4 === bytes.length;
      break;
    }
    pos = end + 4;
  }
  if (!ended) return 'invalid-png';
  try {
    // 最多 RGBA16，加上 Adam7 各扫描行的过滤字节（七遍，每遍不超过图高）。
    await decodePng(bytes, async (data) => inflateSync(data, { maxOutputLength: h.width * h.height * 8 + h.height * 7 }));
    return { width: h.width, height: h.height };
  } catch {
    return 'invalid-png';
  }
}
