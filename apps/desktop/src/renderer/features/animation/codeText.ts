// 代码编辑交回工程（docs/animation-editor.md 6.11）：主窗口的面板和代码窗口走同一条路。
import { parseAnimation } from '../../../shared/animation/schema';
import { dispatch } from '../../app/registry';
import { mergeLastStep, useProjectStore } from '../../stores/projectStore';
import type { TemplateSource } from '../../templates/catalog';
import { APPLY_MS, INVALID_MS, MERGE_MS } from './code-timing';

let burst: { template: TemplateSource; at: number } | null = null;

/** 换整份文本。连着打字会分好几次生效，合成一步撤销 */
export function commitCode(text: string, source: 'ui' | 'module:code-window' = 'ui'): void {
  const before = useProjectStore.getState().template;
  if (!before?.animation) return;
  // 写命令同步执行，返回的 Promise 只带结果
  void dispatch('animSetText', { text }, { source }).catch((error: unknown) => console.warn('[anim-code] edit failed', error));
  const after = useProjectStore.getState().template;
  if (!after || after === before) return;
  const now = performance.now();
  if (burst?.template === before && now - burst.at < MERGE_MS) mergeLastStep(before);
  burst = { template: after, at: now };
}

/** 一段输入到此为止：之后的改动另起一步撤销 */
export function endCodeBurst(): void {
  burst = null;
}

/**
 * 一个编辑器里的文本和工程之间的同步。还没交出去的输入不会被工程那边的文本盖掉；
 * 上一次生效越慢（大工程），下一次等得越久，免得打字卡顿
 */
export class CodeSync {
  private pending: string | null = null;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private cost = 0;
  private readonly id = useProjectStore.getState().template?.ref.id;
  constructor(
    private shown: string,
    private readonly show: (text: string) => void,
  ) {}

  get current(): string {
    return this.shown;
  }

  /** 用户改了文本 */
  typed(text: string): void {
    this.shown = text;
    this.pending = text;
    clearTimeout(this.timer);
    const quick = Math.min(INVALID_MS, Math.max(APPLY_MS, this.cost * 2));
    this.timer = setTimeout(() => {
      if (parseAnimation(text).ok) this.flush();
      else this.timer = setTimeout(() => this.flush(), INVALID_MS - quick);
    }, quick);
  }

  /** 现在就生效 */
  flush(): void {
    clearTimeout(this.timer);
    const text = this.pending;
    this.pending = null;
    // 期间换成了别的动画：这份文本不属于它
    if (text === null || useProjectStore.getState().template?.ref.id !== this.id) return;
    const start = performance.now();
    commitCode(text);
    requestAnimationFrame(() => (this.cost = performance.now() - start));
  }

  /** 工程那边的文本变了（撤销、拖画面、别的窗口） */
  pull(text: string): void {
    if (this.pending !== null || text === this.shown) return;
    this.shown = text;
    this.show(text);
  }
}
