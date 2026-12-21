import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { crc32, deflateSync, inflateSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { decodePng, PngDecodeError } from '../../packages/assets/src/index';
import { handlePngDecode, PngDecodeResponseSchema } from '../../apps/desktop/src/renderer/engine-host/png-decode-protocol';
import { PngDecoder, type PngDecodeWorkerLike } from '../../apps/desktop/src/renderer/engine-host/png-decoder';

// T-PERF-1：贴图 PNG 改在专用 Worker 里解码（性能第三轮）。Worker 跑的是同一份 decodePng，
// 这里核对：各种颜色类型、位深、过滤、隔行和仓库里的内置贴图，经 Worker 协议解出来的像素和主线程直接解码逐字节一致；
// 像素缓冲是转移回来的；坏图还原成 PngDecodeError；Worker 坏了在等的请求失败、下一次重建。

const zinflate = async (b: Uint8Array) => new Uint8Array(inflateSync(b));

function chunk(type: string, body: Buffer): Buffer {
  const head = Buffer.alloc(8);
  head.writeUInt32BE(body.length, 0);
  head.write(type, 4, 'latin1');
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([head.subarray(4), body])), 0);
  return Buffer.concat([head, body, crc]);
}

/** 确定性的伪随机字节（不用 Math.random，失败可复现） */
function bytes(seed: number, n: number): number[] {
  let s = seed >>> 0 || 1;
  const out: number[] = [];
  for (let i = 0; i < n; i++) {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    out.push((s >>> 0) & 0xff);
  }
  return out;
}

const CHANNELS: Record<number, number> = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 };
const ADAM7 = [
  [0, 0, 8, 8],
  [4, 0, 8, 8],
  [0, 4, 4, 8],
  [2, 0, 4, 4],
  [0, 2, 2, 4],
  [1, 0, 2, 2],
  [0, 1, 1, 2],
] as const;

/** 随机内容的 PNG：每行的过滤类型轮流取 0–4（原始字节随机，反过滤后的像素也是随机的） */
function randomPng(seed: number, width: number, height: number, colorType: number, bitDepth: number, interlace = false): Uint8Array {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = bitDepth;
  ihdr[9] = colorType;
  ihdr[12] = interlace ? 1 : 0;
  const stride = (w: number) => Math.ceil((w * CHANNELS[colorType]! * bitDepth) / 8);
  const passes = interlace
    ? ADAM7.map(([x0, y0, dx, dy]) => [Math.ceil((width - x0) / dx), Math.ceil((height - y0) / dy)] as const).filter(([w, h]) => w > 0 && h > 0)
    : [[width, height] as const];
  const raw: number[] = [];
  let k = 0;
  for (const [w, h] of passes)
    for (let y = 0; y < h; y++) {
      raw.push(k++ % 5);
      raw.push(...bytes(seed * 7919 + k, stride(w)));
    }
  const extra: Buffer[] = [];
  if (colorType === 3) {
    extra.push(chunk('PLTE', Buffer.from(bytes(seed + 1, 256 * 3))));
    extra.push(chunk('tRNS', Buffer.from(bytes(seed + 2, 200))));
  }
  if (colorType === 2 && bitDepth === 8) extra.push(chunk('tRNS', Buffer.from([0, 10, 0, 20, 0, 30])));
  return new Uint8Array(
    Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), ...extra, chunk('IDAT', deflateSync(Buffer.from(raw))), chunk('IEND', Buffer.alloc(0))]),
  );
}

function cases(): { name: string; png: Uint8Array }[] {
  const out: { name: string; png: Uint8Array }[] = [];
  const combos: [number, number[]][] = [
    [0, [1, 2, 4, 8, 16]],
    [2, [8, 16]],
    [3, [1, 2, 4, 8]],
    [4, [8, 16]],
    [6, [8, 16]],
  ];
  let seed = 1;
  for (const [ct, depths] of combos)
    for (const d of depths)
      for (const interlace of [false, true]) out.push({ name: `ct${ct}-d${d}${interlace ? '-adam7' : ''}`, png: randomPng(seed++, 13 + seed, 9 + (seed % 7), ct, d, interlace) });
  out.push({ name: 'rgba-64x64', png: randomPng(99, 64, 64, 6, 8) });
  // 仓库里的内置贴图（生成脚本的产物，不是 Mojang 素材）
  const root = join(__dirname, '../../resources/builtin-pack');
  const walk = (dir: string): string[] => readdirSync(dir).flatMap((n) => (statSync(join(dir, n)).isDirectory() ? walk(join(dir, n)) : n.endsWith('.png') ? [join(dir, n)] : []));
  for (const f of walk(root)) out.push({ name: f.slice(root.length + 1), png: new Uint8Array(readFileSync(f)) });
  return out;
}

/** 模拟 Worker：消息经 structuredClone（带 transfer）过一遍，和真的 postMessage 一样会让被转移的缓冲在发送方失效 */
class FakeWorker implements PngDecodeWorkerLike {
  onmessage: ((e: MessageEvent<unknown>) => void) | null = null;
  onerror: ((e: ErrorEvent) => void) | null = null;
  onmessageerror: ((e: MessageEvent<unknown>) => void) | null = null;
  terminated = false;
  sentBuffers: ArrayBuffer[] = [];
  constructor(private readonly behave: 'ok' | 'crash' | 'garbage' = 'ok') {}
  postMessage(message: unknown): void {
    const copy = structuredClone(message);
    queueMicrotask(async () => {
      if (this.behave === 'crash') {
        this.onerror?.({ message: 'boom', preventDefault() {} } as ErrorEvent);
        return;
      }
      if (this.behave === 'garbage') {
        this.onmessage?.({ data: { id: 1, ok: true, width: -1 } } as MessageEvent<unknown>);
        return;
      }
      const { response, transfer } = await handlePngDecode(copy);
      this.sentBuffers.push(...transfer);
      const delivered = structuredClone(response, { transfer });
      if (!this.terminated) this.onmessage?.({ data: delivered } as MessageEvent<unknown>);
    });
  }
  terminate(): void {
    this.terminated = true;
  }
}

describe('T-PERF-1 贴图 PNG 在 Worker 里解码', () => {
  it('经 Worker 协议解出的像素和主线程 decodePng 逐字节一致', async () => {
    const all = cases();
    expect(all.length).toBeGreaterThan(30);
    for (const { name, png } of all) {
      const want = await decodePng(png, zinflate);
      const { response, transfer } = await handlePngDecode({ id: 7, png });
      expect(PngDecodeResponseSchema.parse(response), name).toMatchObject({ id: 7, ok: true, width: want.width, height: want.height });
      if (!response.ok) throw new Error(name);
      expect(transfer, name).toEqual([response.data.buffer]);
      expect(Buffer.from(response.data).equals(Buffer.from(want.data)), name).toBe(true);
    }
  });

  it('PngDecoder：结果逐字节一致，像素缓冲是转移回来的，可以并发', async () => {
    const fake = new FakeWorker();
    const decoder = new PngDecoder(() => fake);
    const all = cases().slice(0, 12);
    const got = await Promise.all(all.map((c) => decoder.decode(c.png)));
    for (let i = 0; i < all.length; i++) {
      const want = await decodePng(all[i]!.png, zinflate);
      expect(got[i]!.width).toBe(want.width);
      expect(Buffer.from(got[i]!.data).equals(Buffer.from(want.data)), all[i]!.name).toBe(true);
    }
    // Worker 那边的缓冲已经交出去（detached），说明走的是 transfer 而不是复制
    expect(fake.sentBuffers.length).toBe(all.length);
    for (const b of fake.sentBuffers) expect(b.byteLength).toBe(0);
    expect(decoder.inFlight).toBe(0);
    // 输入的 PNG 字节没被转移走，调用方还能用
    for (const c of all) expect(c.png.byteLength).toBeGreaterThan(0);
  });

  it('坏图还原成 PngDecodeError；不认识的请求不会让 Worker 抛异常', async () => {
    const decoder = new PngDecoder(() => new FakeWorker());
    await expect(decoder.decode(new Uint8Array([1, 2, 3, 4]))).rejects.toBeInstanceOf(PngDecodeError);
    const bad = await handlePngDecode({ id: 3, png: 'nope' });
    expect(bad.response).toMatchObject({ id: 3, ok: false });
  });

  it('Worker 出错或发来不合格式的消息：在等的请求失败，下一次重建 Worker', async () => {
    let made = 0;
    const kinds: ('crash' | 'garbage' | 'ok')[] = ['crash', 'garbage', 'ok'];
    const decoder = new PngDecoder(() => new FakeWorker(kinds[made++]!));
    const png = randomPng(5, 8, 8, 6, 8);
    await expect(decoder.decode(png)).rejects.toThrow(/worker error/);
    await expect(decoder.decode(png)).rejects.toThrow(/invalid message/);
    const ok = await decoder.decode(png);
    expect(Buffer.from(ok.data).equals(Buffer.from((await decodePng(png, zinflate)).data))).toBe(true);
    expect(made).toBe(3);
  });

  it('没有 Worker 的环境在当前线程解码，结果相同', async () => {
    const decoder = new PngDecoder(() => null);
    const png = randomPng(11, 20, 10, 3, 4, true);
    const got = await decoder.decode(png);
    expect(Buffer.from(got.data).equals(Buffer.from((await decodePng(png, zinflate)).data))).toBe(true);
  });
});
