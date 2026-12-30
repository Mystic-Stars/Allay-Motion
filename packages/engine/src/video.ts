// 用户视频是一张由引擎更新的直通 alpha 贴图。只在 setup 解析元信息，
// update(t) 只写时刻；离屏合成和主场景在同一个子帧等同一批像素。
import { MAX_TEXTURE_SIZE, RgbaImageSchema, VideoPayloadSchema, VideoValueSchema, videoFrameAt, type ParamValue, type RgbaImage, type VideoHandle, type VideoPayload, type VideoValue } from '@allay/template-sdk';
import { DataTexture, LinearFilter, LinearMipmapLinearFilter, SRGBColorSpace } from 'three';
import type { HostCallbacks } from './engine';
import { AssetError, type Warn } from './resources';

interface Slot {
  texture: DataTexture;
  source: VideoPayload & NonNullable<VideoValue>;
  time: number | null;
  current: number;
}

function blank() {
  return { width: 1, height: 1, data: new Uint8Array(4) };
}

export class VideoTextures {
  private readonly slots: Slot[] = [];
  private readonly sources = new Map<string, Promise<VideoPayload | null>>();
  private readonly edge: number;
  /** 与主进程的双会话上限一致。每个会话最多多保留即将使用的一帧。 */
  private readonly ahead = new Map<string, Promise<RgbaImage>>();

  constructor(private readonly host: Pick<HostCallbacks, 'resolveResource' | 'videoFrame'>, outputEdge: number, private readonly preview: boolean) {
    this.edge = Math.min(MAX_TEXTURE_SIZE, outputEdge);
  }

  get active(): boolean { return this.slots.length > 0; }

  private async metadata(id: string): Promise<VideoPayload | null> {
    try {
      return VideoPayloadSchema.nullable().parse(await this.host.resolveResource('video', id));
    } catch {
      throw new AssetError('could not read video metadata');
    }
  }

  async open(value: ParamValue | undefined, referenceOnly: boolean, warn: Warn): Promise<VideoHandle | null> {
    if (value == null || (referenceOnly && !this.preview)) return null;
    const media = VideoValueSchema.parse(value);
    if (!media) return null;
    let source = this.sources.get(media.id);
    if (!source) {
      source = this.metadata(media.id);
      this.sources.set(media.id, source);
    }
    const info = await source;
    if (!info) {
      warn(`missing video ${media.id.slice(0, 12)}`);
      return null;
    }
    const texture = new DataTexture(new Uint8Array(4), 1, 1);
    texture.colorSpace = SRGBColorSpace;
    texture.magFilter = LinearFilter;
    texture.minFilter = LinearMipmapLinearFilter;
    texture.generateMipmaps = true;
    texture.needsUpdate = true;
    const slot: Slot = { texture, source: { ...media, ...info }, time: null, current: -1 };
    this.slots.push(slot);
    return {
      texture,
      aspect: info.width / info.height,
      sample(t) {
        if (!Number.isFinite(t)) throw new TypeError('video sample time must be finite');
        slot.time = t;
      },
    };
  }

  begin(): void {
    for (const slot of this.slots) slot.time = null;
  }

  /** 每个源的当前帧保留在贴图里。相同帧不重传，复制器的不同时间仍各自取帧。 */
  async prepare(t?: number, next?: number): Promise<void> {
    const batches = new Map<string, { index: number; slots: Slot[] }>();
    for (const slot of this.slots) {
      if (slot.time === null) {
        // 不可见或已出场的图层不占着整帧内存。再次出现时即使是同一帧也重传。
        if (slot.current !== -1) {
          slot.texture.dispose();
          slot.texture.image = blank();
          slot.texture.needsUpdate = true;
          slot.current = -1;
        }
        continue;
      }
      const index = videoFrameAt(slot.time, slot.source);
      const key = slot.source.id + '/' + index;
      const batch = batches.get(key);
      if (batch) batch.slots.push(slot);
      else batches.set(key, { index, slots: [slot] });
    }
    // 主进程按顺序解码，不能把复制器的全部请求一次排进 IPC。
    for (const [key, { index, slots }] of batches) {
      const found = slots.find((s) => s.current === index);
      const prefetched = this.ahead.get(key);
      this.ahead.delete(key);
      const image = found?.texture.image ?? await (prefetched ?? this.read(slots[0]!.source, index));
      for (const slot of slots) {
        if (slot.current === index) continue;
        if (slot.current === -1) slot.texture.dispose();
        slot.texture.image = image;
        slot.texture.needsUpdate = true;
        slot.current = index;
      }
    }
    // 只预取紧邻的下一次采样。跳帧、切镜和组内时间重映射时以实际局部时间重新核对，
    // 猜错的缓冲不会进入贴图，预取失败也不影响正在画的这一帧。
    const upcoming = new Map<string, { slot: Slot; index: number }>();
    if (t !== undefined && next !== undefined && next !== t) {
      for (const { slots } of batches.values()) {
        const slot = slots[0]!;
        if (!slot.source.speed || slot.time === null) continue;
        const local = slot.time === t ? next : slot.time + (next - t);
        if (!Number.isFinite(local)) continue;
        const index = videoFrameAt(local, slot.source);
        const key = slot.source.id + '/' + index;
        if (!batches.has(key)) upcoming.set(key, { slot, index });
        if (upcoming.size >= 2) break;
      }
    }
    for (const key of this.ahead.keys()) if (!upcoming.has(key)) this.ahead.delete(key);
    for (const [key, { slot, index }] of upcoming) {
      if (this.ahead.has(key)) continue;
      const frame = this.read(slot.source, index);
      this.ahead.set(key, frame);
      void frame.catch(() => { if (this.ahead.get(key) === frame) this.ahead.delete(key); });
    }
  }

  private async read(source: Slot['source'], index: number) {
    const { width, height, data } = RgbaImageSchema.parse(await this.host.videoFrame?.(source.id, index, this.edge));
    const scale = Math.min(1, this.edge / Math.max(source.width, source.height));
    if (width !== Math.max(1, Math.round(source.width * scale)) || height !== Math.max(1, Math.round(source.height * scale))) {
      throw new AssetError('unexpected video frame dimensions');
    }
    // 宿主转移的 RGBA 归本 Worker 独有。原地换行，与静图保持同一 UV 方向，无需再复制整帧。
    const stride = 4 * width;
    const row = new Uint8Array(stride);
    for (let a = 0, b = data.length - stride; a < b; a += stride, b -= stride) {
      row.set(data.subarray(a, a + stride));
      data.copyWithin(a, b, b + stride);
      data.set(row, b);
    }
    return { width, height, data };
  }

  dispose(): void {
    for (const slot of this.slots) slot.texture.dispose();
    this.slots.length = 0;
    this.ahead.clear();
    this.sources.clear();
  }
}
