// 缩略图的取图顺序（docs/03-assets.md 3.10）：每空出一个位置，挑此刻最该取的一张，而不是按请求的先后。
// 正看着的在前，预先挂上的行其次，资源栈变了以后的后台重建最后。滚走的（所有在等的都放弃了）还没开始就撤掉；
// 已经开始的让它做完，结果留着，滚回来就有。先读磁盘缓存，没有才画，两步各有同时进行的上限。

/** 同时读磁盘缓存的上限：一起涌出去几百个会互相拖慢，正看着的也快不了 */
export const MAX_READS = 8;
/** 同时画的上限：都在同一个 Worker 里，重叠的是等素材的时间（一张图一半以上在等素材往返），渲染本身仍一张一张来 */
export const MAX_DRAWS = 4;

export interface ThumbWork<T> {
  /** 读磁盘缓存；没有是 null */
  read(): Promise<T | null>;
  draw(): Promise<T>;
}

export interface WaitOptions {
  /** 不要了 */
  signal?: AbortSignal;
  /** 此刻看不看得见；不写算看得见。每次挑下一张时现问，滚动之后顺序跟着变 */
  inView?: () => boolean;
  /** 后台重建：排在所有人后面 */
  background?: boolean;
}

interface Waiter<T> {
  resolve(value: T | null): void;
  options: WaitOptions;
}

interface Entry<T> {
  work: ThumbWork<T>;
  waiters: Set<Waiter<T>>;
  stage: 'read' | 'draw';
  active: boolean;
}

const rankOf = (o: WaitOptions): number => (o.background ? 2 : (o.inView?.() ?? true) ? 0 : 1);

export class ThumbScheduler<T> {
  /** 在排队和正在做的，按请求的先后 */
  private readonly entries = new Map<string, Entry<T>>();
  private readonly running = { read: 0, draw: 0 };
  /** 重来之前就开始画的还剩几张：等它们画完再画新的，两份素材不会在同一个 Worker 里混着用 */
  private staleDraws = 0;
  private generation = 0;
  private posted = false;

  constructor(
    private readonly onError: (key: string, error: unknown) => void,
    private readonly limits: { read: number; draw: number } = { read: MAX_READS, draw: MAX_DRAWS },
  ) {}

  /** 要一张；放弃了或取不到时是 null。同一个键合并成一次 */
  request(key: string, work: ThumbWork<T>, options: WaitOptions = {}): Promise<T | null> {
    if (options.signal?.aborted) return Promise.resolve(null);
    return new Promise((resolve) => {
      let entry = this.entries.get(key);
      if (!entry) this.entries.set(key, (entry = { work, waiters: new Set(), stage: 'read', active: false }));
      const waiter: Waiter<T> = { resolve, options };
      entry.waiters.add(waiter);
      options.signal?.addEventListener('abort', () => this.leave(key, waiter), { once: true });
      this.post();
    });
  }

  has(key: string): boolean {
    return this.entries.has(key);
  }

  /** 资源栈变了：还在等的全部从头来；正在做的结果作废 */
  restart(): void {
    this.generation++;
    this.staleDraws += this.running.draw;
    this.running.read = 0;
    this.running.draw = 0;
    for (const [key, e] of this.entries) {
      if (e.waiters.size === 0) this.entries.delete(key);
      e.stage = 'read';
      e.active = false;
    }
    this.post();
  }

  private leave(key: string, waiter: Waiter<T>): void {
    waiter.resolve(null);
    const entry = this.entries.get(key);
    if (!entry?.waiters.delete(waiter)) return;
    if (entry.waiters.size === 0 && !entry.active) this.entries.delete(key);
  }

  /** 同一批挂上的格子都登记完再挑 */
  private post(): void {
    if (this.posted) return;
    this.posted = true;
    queueMicrotask(() => {
      this.posted = false;
      this.fill('read');
      if (this.staleDraws === 0) this.fill('draw');
    });
  }

  private fill(stage: 'read' | 'draw'): void {
    while (this.running[stage] < this.limits[stage]) {
      const next = this.pick(stage);
      if (!next) return;
      void this.run(next[0], next[1], stage);
    }
  }

  private pick(stage: 'read' | 'draw'): [string, Entry<T>] | null {
    let best: [string, Entry<T>] | null = null;
    let bestRank = Infinity;
    for (const item of this.entries) {
      const e = item[1];
      if (e.active || e.stage !== stage) continue;
      let rank = Infinity;
      for (const w of e.waiters) rank = Math.min(rank, rankOf(w.options));
      if (rank < bestRank) [best, bestRank] = [item, rank];
      if (bestRank === 0) break;
    }
    return best;
  }

  private async run(key: string, entry: Entry<T>, stage: 'read' | 'draw'): Promise<void> {
    const generation = this.generation;
    entry.active = true;
    this.running[stage]++;
    let value: T | null = null;
    let failed = false;
    try {
      value = await (stage === 'read' ? entry.work.read() : entry.work.draw());
    } catch (error) {
      failed = true;
      if (generation === this.generation) this.onError(key, error);
    }
    if (generation !== this.generation) {
      if (stage === 'draw') this.staleDraws--;
      this.post();
      return;
    }
    this.running[stage]--;
    entry.active = false;
    if (stage === 'read' && value === null && !failed && entry.waiters.size > 0) {
      entry.stage = 'draw';
    } else {
      this.entries.delete(key);
      for (const w of entry.waiters) w.resolve(value);
    }
    this.post();
  }
}
