// 方块、物品缩略图（docs/03-assets.md 3.10）：杂务引擎 Worker 批量生成，按 resourceStamp 缓存到 userData/cache/thumbs/。
// 资源栈一变，内存里的全部作废，已经取到过的缩略图在后台按新的资源栈重建。先取哪一张见 thumb-scheduler.ts。杂务 Worker 空闲 30 秒后销毁（02-engine.md 2.2）。
import type { ThumbRequest } from '@allay/template-sdk';
import { EngineHost } from '../../engine-host/EngineHost';
import { resolveResource } from '../../engine-host/resource-client';
import { currentStamp, useResourceStore } from '../../stores/resourceStore';
import { ThumbScheduler, type ThumbWork, type WaitOptions } from './thumb-scheduler';

export type ThumbKind = ThumbRequest['kind'];
export type ThumbSize = ThumbRequest['size'];

export interface Thumb {
  /** blob: URL，可以直接给 <img> */
  url: string;
  /** 从哪里来的（测试和诊断用） */
  source: 'memory' | 'disk' | 'rendered';
}

const IDLE_MS = 30_000;
const STAMP_RE = /^[0-9a-f]{16}$/;

/**
 * 画法变了的种类带版本号，同一个资源栈下磁盘上按旧画法存的缩略图不再命中。
 * 物品 v2：改按物品栏视角画（立体物品以前按手持的模型视角画，盾牌、头颅不在格子中间）；
 * 方块 v2：不在方块目录里的方块改按资源栈里的方块模型画（以前是占位立方体），方块实体借物品图标。
 * 物品、方块 v3：挂在墙上的方块借立着的那个的图标，面上省了 # 的贴图变量能认出来（以前都是缺失贴图）
 */
const KIND_TAG: Record<ThumbKind, string> = { block: 'block3', item: 'item3' };

export function thumbKey(kind: ThumbKind, id: string, size: ThumbSize): string {
  return `${KIND_TAG[kind]}_${size}_${id.toLowerCase().replace(/[:/]/g, '~').replace(/[^a-z0-9_.~-]/g, '_')}`.slice(0, 200);
}

interface Wanted {
  kind: ThumbKind;
  id: string;
  size: ThumbSize;
}

/** 取到的一张 */
interface Fetched {
  request: Wanted;
  url: string;
  source: 'disk' | 'rendered';
  /** 写进磁盘缓存了（写不进去只记警告，图照样能用） */
  saved: Promise<void>;
  /**
   * 已经加载好、当场就能画的图片对象。要留着：浏览器的图片缓存只弱引用，回收后同一个 blob 地址得重新加载，
   * 用到它的那几帧是空的（T-PICK-E2E-6）
   */
  image: HTMLImageElement | null;
}

const warnFailed = (key: string, error: unknown) => console.warn(`[thumbnails] ${key} failed: ${error instanceof Error ? error.message : String(error)}`);

class ThumbnailService {
  private host: Promise<EngineHost> | null = null;
  private drawing = 0;
  private idle: ReturnType<typeof setTimeout> | null = null;
  private stamp = '';
  /** 当前资源栈下取到的 */
  private readonly done = new Map<string, Fetched>();
  private readonly scheduler = new ThumbScheduler<Fetched>(warnFailed);

  constructor() {
    useResourceStore.subscribe((s, prev) => {
      if (s.state?.stamp !== prev.state?.stamp) this.syncStamp();
    });
  }

  /** 资源栈变了：取到的作废，在等的从头来，取到过的在后台重建（3.10） */
  private syncStamp(): void {
    if (this.stamp === currentStamp()) return;
    this.stamp = currentStamp();
    const old = [...this.done];
    this.done.clear();
    for (const [, t] of old) URL.revokeObjectURL(t.url);
    this.scheduler.restart();
    for (const [key, t] of old) void this.scheduler.request(key, this.work(key, t.request), { background: true });
  }

  /** 当前资源栈下已经取到的图；没有就是 undefined，不会去取 */
  peek(kind: ThumbKind, id: string, size: ThumbSize): string | undefined {
    if (this.stamp !== currentStamp()) return undefined;
    const t = this.done.get(thumbKey(kind, id, size));
    return t?.image ? t.url : undefined;
  }

  /** 给界面用的地址：先看内存，再看磁盘缓存，都没有就交给杂务 Worker 画。不要了（options.demand）或取不到时是 null */
  async url(kind: ThumbKind, id: string, size: ThumbSize, options?: WaitOptions): Promise<string | null> {
    return (await this.fetch({ kind, id, size }, options))?.url ?? null;
  }

  /** 同上，等写进磁盘缓存才返回，并说明是从哪里来的 */
  async get(kind: ThumbKind, id: string, size: ThumbSize): Promise<Thumb | null> {
    this.syncStamp();
    const cached = this.done.has(thumbKey(kind, id, size));
    const t = await this.fetch({ kind, id, size });
    await t?.saved;
    return t && { url: t.url, source: cached ? 'memory' : t.source };
  }

  private fetch(request: Wanted, options?: WaitOptions): Promise<Fetched | null> {
    this.syncStamp();
    const key = thumbKey(request.kind, request.id, request.size);
    const cached = this.done.get(key);
    return cached ? Promise.resolve(cached) : this.scheduler.request(key, this.work(key, request), options);
  }

  private work(key: string, request: Wanted): ThumbWork<Fetched> {
    return {
      read: async () => {
        const stamp = this.stamp;
        const png = STAMP_RE.test(stamp) ? await window.allay.cache.getThumb(stamp, key) : null;
        return png && this.keep(key, request, stamp, png, 'disk');
      },
      draw: async () => {
        const stamp = this.stamp;
        return this.keep(key, request, stamp, await this.render({ ...request, resourceStamp: stamp }), 'rendered');
      },
    };
  }

  private keep(key: string, request: Wanted, stamp: string, png: Uint8Array, source: Fetched['source']): Fetched {
    // 取的时候资源栈变过：这张已经作废，调度那边也不会再用它
    if (stamp !== this.stamp) throw new Error('resources changed while the thumbnail was being made');
    const saved = source === 'rendered' && STAMP_RE.test(stamp) ? window.allay.cache.putThumb(stamp, key, png).catch((error: unknown) => warnFailed(key, error)) : Promise.resolve();
    const fetched: Fetched = { request, url: URL.createObjectURL(new Blob([png as Uint8Array<ArrayBuffer>], { type: 'image/png' })), source, saved, image: null };
    this.done.set(key, fetched);
    const image = new Image();
    image.onload = () => {
      fetched.image = image;
    };
    image.src = fetched.url;
    return fetched;
  }

  private async render(req: ThumbRequest): Promise<Uint8Array> {
    this.drawing++;
    if (this.idle) clearTimeout(this.idle);
    const starting = (this.host ??= EngineHost.create({ mode: 'utility', resolveResource, strictDeterminism: import.meta.env.DEV }));
    // 坏了的只丢自己用的那一个：同时在画的别的图可能已经换上了新的
    const drop = () => {
      if (this.host === starting) this.host = null;
    };
    try {
      const host = await starting.catch((error: unknown) => {
        drop();
        throw error;
      });
      try {
        return await host.renderThumbnailPng(req);
      } catch (error) {
        if (host.dead) drop();
        throw error;
      }
    } finally {
      if (--this.drawing === 0) this.idle = setTimeout(() => this.disposeWorker(), IDLE_MS);
    }
  }

  private disposeWorker(): void {
    const h = this.host;
    this.host = null;
    void h?.then((x) => x.dispose(), () => undefined);
  }
}

export const thumbnails = new ThumbnailService();
