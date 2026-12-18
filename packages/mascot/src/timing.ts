// 加载编排的时序（docs/07-allay-mascot.md 7.4 AllayLoader、7.6 A、T-ALY-2）。纯逻辑，时钟可注入，单元测试用假时钟。
//
//   idle ──加载开始──▶ waiting ──满 delay 仍在加载──▶ shown ──加载结束──▶ holding ──显示满 minVisible──▶ exiting ──exitMs──▶ idle
//                         └──不到 delay 就结束──▶ idle（悦灵和骨架都不出现）
//
// - shown 之后加载结束，但显示还不满 minVisible：holding，继续显示骨架和悦灵；满了立即开始退场。
// - 显示已满 minVisible 时加载结束：直接 exiting。退场 exitMs（260 ms）后回到 idle。
// - holding 或 exiting 时又开始加载：回到 shown（不重新等 delay）。
//
// 到点靠两条路，谁先到算谁：时钟的 setTimeout，和调用方每个动画帧调一次的 tick()。Windows 上（尤其窗口不在前台时）几百毫秒的
// setTimeout 实测常晚 20–50 ms 才触发（主线程空闲也一样，见 docs/decisions.md“长任务与计时的性能优化”），退场就跟着晚；
// 加载编排出现期间本来就有悦灵的帧循环在跑，每帧看一次到没到点，误差不超过一帧（减少动效时没有帧循环，只靠 setTimeout）。

export type LoaderPhase = 'idle' | 'waiting' | 'shown' | 'holding' | 'exiting';

export const LOADER_DELAY = 180;
export const LOADER_MIN_VISIBLE = 500;
/** 退场：悦灵 260 ms 从较近的一侧加速飞出 */
export const LOADER_EXIT_MS = 260;
/** 减少动效时只有 120 ms 的透明度渐变 */
export const LOADER_EXIT_REDUCED_MS = 120;

export interface Clock {
  now(): number;
  setTimeout(fn: () => void, ms: number): unknown;
  clearTimeout(handle: unknown): void;
}

export const realClock: Clock = {
  now: () => performance.now(),
  setTimeout: (fn, ms) => setTimeout(fn, ms),
  clearTimeout: (h) => clearTimeout(h as ReturnType<typeof setTimeout>),
};

export interface LoaderTimingOptions {
  delay?: number;
  minVisible?: number;
  exitMs?: number;
}

export class LoaderTimeline {
  phase: LoaderPhase = 'idle';
  /** 进入 shown 的时刻 */
  shownAt = 0;
  private timer: unknown = null;
  /** 正在等的那件事：到点时刻（时钟的毫秒）和要做的事；tick() 和 setTimeout 谁先到谁做 */
  private pending: { at: number; fn: () => void } | null = null;
  private readonly delay: number;
  private readonly minVisible: number;
  private exitMs: number;

  constructor(
    private readonly onPhase: (phase: LoaderPhase) => void,
    options: LoaderTimingOptions = {},
    private readonly clock: Clock = realClock,
  ) {
    this.delay = options.delay ?? LOADER_DELAY;
    this.minVisible = options.minVisible ?? LOADER_MIN_VISIBLE;
    this.exitMs = options.exitMs ?? LOADER_EXIT_MS;
  }

  setExitMs(ms: number): void {
    this.exitMs = ms;
  }

  /** 外部的加载状态变了 */
  setLoading(loading: boolean): void {
    if (loading) {
      if (this.phase === 'idle') {
        this.go('waiting');
        this.later(this.delay, () => {
          this.shownAt = this.clock.now();
          this.go('shown');
        });
      } else if (this.phase === 'holding' || this.phase === 'exiting') {
        this.clear();
        this.go('shown');
      }
      return;
    }
    if (this.phase === 'waiting') {
      this.clear();
      this.go('idle');
    } else if (this.phase === 'shown') {
      const left = this.shownAt + this.minVisible - this.clock.now();
      if (left > 0) {
        this.go('holding');
        this.later(left, () => this.exit());
      } else this.exit();
    }
  }

  /** 每个动画帧调一次：等的事已经到点了就马上做（不等可能晚到的 setTimeout） */
  tick(): void {
    const p = this.pending;
    if (p && this.clock.now() >= p.at) {
      this.clear();
      p.fn();
    }
  }

  dispose(): void {
    this.clear();
  }

  private exit(): void {
    this.go('exiting');
    this.later(this.exitMs, () => this.go('idle'));
  }

  private later(ms: number, fn: () => void): void {
    this.clear();
    this.pending = { at: this.clock.now() + ms, fn };
    this.timer = this.clock.setTimeout(() => {
      this.timer = null;
      this.pending = null;
      fn();
    }, ms);
  }

  private clear(): void {
    if (this.timer !== null) this.clock.clearTimeout(this.timer);
    this.timer = null;
    this.pending = null;
  }

  private go(phase: LoaderPhase): void {
    if (this.phase === phase) return;
    this.phase = phase;
    this.onPhase(phase);
  }
}
