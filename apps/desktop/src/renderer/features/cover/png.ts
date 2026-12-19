// 封面的 PNG 编码（docs/cover-maker.md 6）：直通 alpha 的 RGBA8 原样写入，不经过 2D canvas（canvas 内部预乘，半透明像素会丢精度）。
// 用 CompressionStream('deflate')（zlib 格式，正是 IDAT 要的）；写 sRGB 块，不写时间戳，同样的输入得到同样的字节。
// 只依赖 Web 标准接口，Node（单元测试）和渲染进程都能跑。

const SIGNATURE = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

let crcTable: Uint32Array | null = null;
function crc32(parts: readonly Uint8Array[]): number {
  if (!crcTable) {
    crcTable = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      crcTable[n] = c >>> 0;
    }
  }
  let crc = 0xffffffff;
  for (const p of parts) for (let i = 0; i < p.length; i++) crc = crcTable[(crc ^ p[i]!) & 0xff]! ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

function chunk(type: string, data: Uint8Array): Uint8Array {
  const out = new Uint8Array(12 + data.length);
  const view = new DataView(out.buffer);
  view.setUint32(0, data.length);
  const name = new Uint8Array([...type].map((c) => c.charCodeAt(0)));
  out.set(name, 4);
  out.set(data, 8);
  view.setUint32(8 + data.length, crc32([name, data]));
  return out;
}

function paeth(a: number, b: number, c: number): number {
  const p = a + b - c;
  const pa = Math.abs(p - a);
  const pb = Math.abs(p - b);
  const pc = Math.abs(p - c);
  return pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
}

/** 每行在五种滤波里选“有符号残差绝对值之和”最小的（PNG 规范推荐的启发式），结果确定 */
function filterRows(px: Uint8Array | Uint8ClampedArray, width: number, height: number, channels: 3 | 4): Uint8Array {
  const stride = width * channels;
  const out = new Uint8Array((stride + 1) * height);
  const candidates = Array.from({ length: 5 }, () => new Uint8Array(stride));
  const rowOf = (y: number, src: Uint8Array | Uint8ClampedArray) => {
    // 输入总是 RGBA；RGB 时丢掉 alpha
    const row = new Uint8Array(stride);
    const base = y * width * 4;
    if (channels === 4) row.set(src.subarray(base, base + stride));
    else for (let x = 0; x < width; x++) row.set(src.subarray(base + x * 4, base + x * 4 + 3), x * 3);
    return row;
  };
  let prev = new Uint8Array(stride);
  for (let y = 0; y < height; y++) {
    const cur = rowOf(y, px);
    let best = 0;
    let bestScore = Infinity;
    for (let f = 0; f < 5; f++) {
      const dst = candidates[f]!;
      let score = 0;
      for (let i = 0; i < stride; i++) {
        const a = i >= channels ? cur[i - channels]! : 0;
        const b = prev[i]!;
        const c = i >= channels ? prev[i - channels]! : 0;
        const pred = f === 0 ? 0 : f === 1 ? a : f === 2 ? b : f === 3 ? (a + b) >> 1 : paeth(a, b, c);
        const v = (cur[i]! - pred) & 0xff;
        dst[i] = v;
        score += v < 128 ? v : 256 - v;
        if (score >= bestScore) break;
      }
      if (score < bestScore) {
        bestScore = score;
        best = f;
      }
    }
    const o = y * (stride + 1);
    out[o] = best;
    // 选中的那种可能因为提前退出没算完，重新算一遍整行
    const dst = candidates[best]!;
    for (let i = 0; i < stride; i++) {
      const a = i >= channels ? cur[i - channels]! : 0;
      const b = prev[i]!;
      const c = i >= channels ? prev[i - channels]! : 0;
      const pred = best === 0 ? 0 : best === 1 ? a : best === 2 ? b : best === 3 ? (a + b) >> 1 : paeth(a, b, c);
      dst[i] = (cur[i]! - pred) & 0xff;
    }
    out.set(dst, o + 1);
    prev = cur;
  }
  return out;
}

async function deflate(data: Uint8Array): Promise<Uint8Array> {
  const stream = new Blob([data as Uint8Array<ArrayBuffer>]).stream().pipeThrough(new CompressionStream('deflate'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

/**
 * 把 sRGB 编码、直通 alpha 的 RGBA8（第一行是顶部）编码成 PNG。
 * opaque 为真时写 RGB（颜色类型 2），丢掉 alpha（调用方保证 alpha 全是 255）。
 */
export async function encodePng(rgba: Uint8Array | Uint8ClampedArray, width: number, height: number, opts: { opaque?: boolean } = {}): Promise<Uint8Array<ArrayBuffer>> {
  if (!Number.isInteger(width) || !Number.isInteger(height) || width < 1 || height < 1) throw new RangeError('invalid PNG size');
  if (rgba.length !== width * height * 4) throw new RangeError('pixel buffer does not match the size');
  const channels = opts.opaque ? 3 : 4;
  const ihdr = new Uint8Array(13);
  const view = new DataView(ihdr.buffer);
  view.setUint32(0, width);
  view.setUint32(4, height);
  ihdr[8] = 8; // 位深
  ihdr[9] = channels === 4 ? 6 : 2; // 颜色类型：RGBA / RGB
  // 压缩、滤波方法都是 0，不隔行
  const idat = await deflate(filterRows(rgba, width, height, channels));
  const parts = [SIGNATURE, chunk('IHDR', ihdr), chunk('sRGB', new Uint8Array([0])), chunk('IDAT', idat), chunk('IEND', new Uint8Array(0))];
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return out;
}
