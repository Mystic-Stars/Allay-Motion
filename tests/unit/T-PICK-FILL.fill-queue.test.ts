// T-PICK-FILL：选择器的行分批填充（打开、快速滚动时不把上百个格子挂在一个任务里；端到端量数是 T-PICK-E2E-3）
import { describe, expect, it } from 'vitest';
import { createFillQueue, postTask } from '../../packages/ui/src/editor/fill-queue';

/** 手动推进的任务队列 */
function manual() {
  const tasks: (() => void)[] = [];
  return { post: (run: () => void) => void tasks.push(run), step: () => tasks.shift()?.(), pending: () => tasks.length };
}

describe('T-PICK-FILL 分批填充', () => {
  it('排队时不当场填；每个任务最多填 perTask 行，按先后顺序，填完就停', () => {
    const m = manual();
    const q = createFillQueue(2, m.post);
    const done: number[] = [];
    for (let i = 0; i < 5; i++) q.add(() => done.push(i));
    expect(done).toEqual([]);
    expect(m.pending()).toBe(1);
    m.step();
    expect(done).toEqual([0, 1]);
    m.step();
    expect(done).toEqual([0, 1, 2, 3]);
    m.step();
    expect(done).toEqual([0, 1, 2, 3, 4]);
    expect(m.pending()).toBe(0);
    q.add(() => done.push(5));
    m.step();
    expect(done.at(-1)).toBe(5);
  });

  it('离开的行（取消了）不再填，也不占这一批的名额', () => {
    const m = manual();
    const q = createFillQueue(2, m.post);
    const done: number[] = [];
    const cancel = [0, 1, 2, 3].map((i) => q.add(() => done.push(i)));
    cancel[0]!();
    cancel[2]!();
    m.step();
    expect(done).toEqual([1, 3]);
    expect(m.pending()).toBe(0);
  });

  it('一行抛错不会卡住后面的批次', () => {
    const m = manual();
    const q = createFillQueue(1, m.post);
    const done: number[] = [];
    q.add(() => {
      throw new Error('boom');
    });
    q.add(() => done.push(1));
    expect(() => m.step()).toThrow('boom');
    m.step();
    expect(done).toEqual([1]);
  });

  it('postTask 在之后的任务里执行，不在当前任务里', async () => {
    let ran = false;
    const p = new Promise<void>((r) => postTask(() => ((ran = true), r())));
    await Promise.resolve();
    expect(ran).toBe(false);
    await p;
    expect(ran).toBe(true);
  });
});
