// 模板库卡片的按需挂载（性能第三轮 T-PERF-3）。
// 一次挂上三百张完整卡片（每张有封面订阅、悬停计时、提示文字……）要在点“模板”标签的那个任务里花一百多毫秒。
// 现在每张卡片先是一个同样大小的轻量占位，完整卡片只在这几种时候挂上：
// - 打开时排在最前面的 INITIAL_CARDS 张（第一屏）；
// - 进了“上下各一屏”的范围（和封面按需加载共用同一个 IntersectionObserver，见 GalleryPanel 的 useCoverRequests）；
// - 键盘要移到它；
// - 空闲时按界面顺序每批 BACKFILL_BATCH 张补齐（不会拖成长任务）。
// 挂上以后就不再卸下（滚回来不重画、焦点不丢），所以补完以后和以前一样每张都是完整的卡片，查找、读屏、端到端测试照旧。

/** 打开时同步挂上的完整卡片数：两列，面板最高时一屏大约十行 */
export const INITIAL_CARDS = 24;
/** 空闲补齐时每批挂上的卡片数 */
export const BACKFILL_BATCH = 24;

/** 按界面顺序取下一批还没挂上的卡片 */
export function nextBackfill(order: readonly string[], mounted: ReadonlySet<string>, n: number): string[] {
  const out: string[] = [];
  for (const k of order) {
    if (out.length >= n) break;
    if (!mounted.has(k)) out.push(k);
  }
  return out;
}

/** 哪些卡片已经挂上完整内容；每张卡片只订阅自己那一位，挂上一批只重画这一批 */
export class CardMountStore {
  private readonly mounted = new Set<string>();
  private readonly listeners = new Map<string, Set<() => void>>();

  constructor(initial: Iterable<string> = []) {
    for (const k of initial) this.mounted.add(k);
  }

  has(key: string): boolean {
    return this.mounted.has(key);
  }

  get size(): number {
    return this.mounted.size;
  }

  get keys(): ReadonlySet<string> {
    return this.mounted;
  }

  /** 挂上这些卡片；返回新挂上的个数 */
  mount(keys: Iterable<string>): number {
    const added: string[] = [];
    for (const k of keys) {
      if (this.mounted.has(k)) continue;
      this.mounted.add(k);
      added.push(k);
    }
    for (const k of added) for (const l of this.listeners.get(k) ?? []) l();
    return added.length;
  }

  subscribe(key: string, listener: () => void): () => void {
    let set = this.listeners.get(key);
    if (!set) {
      set = new Set();
      this.listeners.set(key, set);
    }
    set.add(listener);
    return () => {
      set.delete(listener);
      if (set.size === 0) this.listeners.delete(key);
    };
  }
}
