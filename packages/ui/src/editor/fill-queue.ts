// 分批填充（T-PICK-E2E-3）：打开选择器、快速滚动时一次进来十几行、上百个格子，全挂在一个任务里就是长任务。
// 行先画占位，再排队换成真的格子；每个任务只填几行，已经离开的行不再填。

/** 每个任务最多填几行（选择器每行 7 格） */
export const ROWS_PER_TASK = 2;

/** 把回调放到之后的一个任务里；用 MessageChannel 是因为嵌套的 setTimeout 有至少 4 ms 的间隔 */
export function postTask(run: () => void): void {
  const ch = new MessageChannel();
  ch.port1.onmessage = () => {
    ch.port1.close();
    run();
  };
  ch.port2.postMessage(null);
}

export interface FillQueue {
  /** 排队；返回取消函数（填过以后再取消没有作用） */
  add(fill: () => void): () => void;
}

export function createFillQueue(perTask = ROWS_PER_TASK, post: (run: () => void) => void = postTask): FillQueue {
  const waiting = new Set<() => void>();
  let posted = false;
  const schedule = () => {
    if (posted || waiting.size === 0) return;
    posted = true;
    post(step);
  };
  const step = () => {
    posted = false;
    const batch = [...waiting].slice(0, perTask);
    for (const fill of batch) waiting.delete(fill);
    // 先约好下一批：这一批里有一个抛错也不会卡住后面的
    schedule();
    for (const fill of batch) fill();
  };
  return {
    add(fill) {
      // 包一层：同一个函数排两次也各算各的
      const entry = () => fill();
      waiting.add(entry);
      schedule();
      return () => void waiting.delete(entry);
    },
  };
}
