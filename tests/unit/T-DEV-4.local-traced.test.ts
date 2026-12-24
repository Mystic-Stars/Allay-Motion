import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { HIGH_IDLE_MS, HIGH_LIMIT_MS, HIGH_WAIT_MS, renderHigh, stopHigh, type HighProgress } from '../../apps/desktop/src/renderer/app/localTraced';
import { TracedRenderError } from '../../apps/desktop/src/renderer/engine-host/path-trace';
import type { AnimationResult } from '../../apps/desktop/src/shared/local-animation';

const owner = {};
const free = () => false;
const image: AnimationResult = { revision: 1, width: 64, height: 36, frames: [{ t: 0, mimeType: 'image/png', data: 'AAAA' }] };
/** 由测试决定什么时候画完 */
function fake() {
  const calls: { signal: AbortSignal; progress: HighProgress; finish(r: AnimationResult): void; fail(e: Error): void }[] = [];
  const render = (signal: AbortSignal, progress: HighProgress) => new Promise<AnimationResult>((finish, fail) => { calls.push({ signal, progress, finish, fail }); });
  return { calls, render };
}

describe('T-DEV-4 本地连接的高质量取帧', () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { stopHigh(owner); vi.useRealTimers(); });

  it('到时间先答复进度，同样的参数再调用接着等同一次，画完拿到画面', async () => {
    const { calls, render } = fake();
    const first = renderHigh(owner, 'a', free, render);
    calls[0]!.progress('trace', 0.4);
    calls[0]!.progress('trace', 0.3);
    await vi.advanceTimersByTimeAsync(HIGH_WAIT_MS);
    expect(await first).toEqual({ rendering: { stage: 'trace', progress: 0.4 } });
    const second = renderHigh(owner, 'a', free, render);
    calls[0]!.finish(image);
    expect(await second).toEqual(image);
    expect(calls).toHaveLength(1);
    // 拿走以后再要就是重新画
    void renderHigh(owner, 'a', free, render);
    expect(calls).toHaveLength(2);
  });

  it('两次调用之间画完的留着等人来取；太久没人来问就停掉', async () => {
    const { calls, render } = fake();
    let asked = renderHigh(owner, 'a', free, render);
    await vi.advanceTimersByTimeAsync(HIGH_WAIT_MS);
    await asked;
    calls[0]!.finish(image);
    await vi.advanceTimersByTimeAsync(HIGH_IDLE_MS - 1000);
    expect(await renderHigh(owner, 'a', free, render)).toEqual(image);
    asked = renderHigh(owner, 'a', free, render);
    await vi.advanceTimersByTimeAsync(HIGH_WAIT_MS);
    await asked;
    expect(calls[1]!.signal.aborted).toBe(false);
    await vi.advanceTimersByTimeAsync(HIGH_IDLE_MS);
    expect(calls[1]!.signal.aborted).toBe(true);
    expect(stopHigh(owner)).toBe(false);
  });

  it('参数变了、客户端取消时停掉正在画的；别的连接停不了它', async () => {
    const { calls, render } = fake();
    const first = renderHigh(owner, 'a', free, render);
    const second = renderHigh(owner, 'b', free, render);
    expect(calls.map((c) => c.signal.aborted)).toEqual([true, false]);
    expect(await first).toEqual({ error: 'unavailable' });
    expect(stopHigh({})).toBe(false);
    expect(stopHigh(owner)).toBe(true);
    expect(await second).toEqual({ error: 'unavailable' });
    expect(calls[1]!.signal.aborted).toBe(true);
  });

  it('超过总时限和用户开始导出时停下，说明原因', async () => {
    const { calls, render } = fake();
    let last: AnimationResult = { ok: true };
    for (let spent = 0; spent <= HIGH_LIMIT_MS && !('error' in last); spent += HIGH_WAIT_MS) {
      const asked = renderHigh(owner, 'a', free, render);
      await vi.advanceTimersByTimeAsync(HIGH_WAIT_MS);
      last = await asked;
    }
    expect(last).toMatchObject({ error: 'timeout', issues: [{ path: 'quality', message: expect.stringContaining('300 seconds') }] });
    expect(calls.map((c) => c.signal.aborted)).toEqual([true]);
    let exporting = false;
    const asked = renderHigh(owner, 'a', () => exporting, render);
    exporting = true;
    await vi.advanceTimersByTimeAsync(1000);
    expect(await asked).toEqual({ error: 'busy' });
    expect(calls[1]!.signal.aborted).toBe(true);
  });

  it('画不了时按原因报错，不带内部的错误文字', async () => {
    for (const [reason, text] of [['no-gpu', 'graphics card'], ['no-scene', 'light layer'], ['camera', 'perspective'], ['out-of-memory', 'memory'], ['device-lost', 'stopped responding']] as const) {
      const { calls, render } = fake();
      const asked = renderHigh(owner, reason, free, render);
      calls[0]!.fail(new TracedRenderError(reason, 'private'));
      const result = await asked;
      expect(result).toMatchObject({ error: 'unsupported', issues: [{ path: 'quality', message: expect.stringContaining(text) }] });
      expect(JSON.stringify(result)).not.toContain('private');
    }
  });
});
