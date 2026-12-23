// 拖动的指针跟踪：监听挂在 window 上，只认按下时的那个指针。
// 不挂在按下的元素上：关键帧按时刻作 React 的 key，拖动中它的时刻一变元素就被换掉，挂在它身上的监听跟着没了，
// 拖到一半就断（第三轮 e2e 发现的问题）。挂在 window 上与元素的生死无关。
//
// 指针移动合并着处理：只留最新的一次，处理完至少空出一帧再处理下一次。大工程里改一次文档要占界面线程十几到几十毫秒，
// 每帧都改的话引擎发回来的消息排不上队，预览反而更不动（docs/decisions.md“拖动时合并指针移动”）。
// 松手、取消时先把最后的位置处理掉，结果不会比指针少一截。
export interface PointerHandlers {
  move(ev: PointerEvent): void;
  up(ev: PointerEvent): void;
}

export interface TrackOptions {
  /** 每次移动都处理，不合并：只动界面、不改文档的拖动（框选、平移视图、定位、连线）用它，跟手更要紧 */
  live?: boolean;
}

export function trackPointer(down: { pointerId: number }, handlers: PointerHandlers, { live = false }: TrackOptions = {}): () => void {
  const id = down.pointerId;
  let latest: PointerEvent | null = null;
  /** 正在空出来的那一帧（requestAnimationFrame 的编号）；null = 可以处理 */
  let resting: number | null = null;
  let done = false;
  const flush = () => {
    const ev = latest;
    latest = null;
    if (ev) handlers.move(ev);
  };
  const process = () => {
    resting = requestAnimationFrame(() => {
      resting = requestAnimationFrame(() => {
        resting = null;
        if (latest) process();
      });
    });
    flush();
  };
  const move = (ev: PointerEvent) => {
    if (ev.pointerId !== id) return;
    if (live) return handlers.move(ev);
    latest = ev;
    if (resting === null) process();
  };
  const cancel = () => {
    window.removeEventListener('pointermove', move);
    window.removeEventListener('pointerup', up);
    window.removeEventListener('pointercancel', up);
    if (resting !== null) cancelAnimationFrame(resting);
    latest = null;
    done = true;
  };
  const up = (ev: PointerEvent) => {
    if (ev.pointerId !== id) return;
    flush();
    // 处理最后一次移动时调用方可能自己取消了
    if (done) return;
    cancel();
    handlers.up(ev);
  };
  window.addEventListener('pointermove', move);
  window.addEventListener('pointerup', up);
  window.addEventListener('pointercancel', up);
  return cancel;
}
