// T-ENG-PT-6：高质量渲染的宿主一侧（docs/path-tracing.md）：看门狗按上次报进度的时刻算，画不了时原因原样带回，结果过 schema。
import * as Comlink from 'comlink';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { TraceProgress } from '@allay/engine';
import { EngineHost, EngineUnresponsiveError, TRACE_STALL_MS } from './EngineHost';

const engine = vi.hoisted(() => ({ run: async (_progress: unknown): Promise<unknown> => null }));
vi.mock('./create-worker', () => ({
  createEngineWorker: () => ({
    addEventListener() {},
    terminate() {},
    postMessage(port: MessagePort) {
      Comlink.expose({ init: () => undefined, renderTraced: (_i: number, _r: unknown, _o: unknown, progress: unknown) => engine.run(progress) }, port);
    },
  }),
}));

const create = () => EngineHost.create({ mode: 'utility', resolveResource: async () => null });
/** 让消息通道里的消息都送到 */
const settle = async () => { for (let i = 0; i < 20; i++) await new Promise<void>((resolve) => { const c = new MessageChannel(); c.port1.onmessage = () => { c.port1.close(); resolve(); }; c.port2.postMessage(0); }); };
beforeEach(() => { vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] }); });
afterEach(() => { vi.useRealTimers(); });

it('T-ENG-PT-6 有进展就不算卡死，停下来超过时限才终止', async () => {
  const host = await create();
  let report!: TraceProgress;
  engine.run = (progress) => { report = progress as TraceProgress; return new Promise(() => undefined); };
  const seen: number[] = [];
  const done = host.renderTraced(0, 64, new ArrayBuffer(4), undefined, (_stage, d) => { seen.push(d); });
  const failed = expect(done).rejects.toBeInstanceOf(EngineUnresponsiveError);
  await settle();
  for (const d of [0.2, 0.4, 0.6]) {
    vi.advanceTimersByTime(TRACE_STALL_MS - 1000);
    report('trace', d);
    await settle();
  }
  expect(host.dead).toBe(false);
  expect(seen).toEqual([0.2, 0.4, 0.6]);
  vi.advanceTimersByTime(TRACE_STALL_MS);
  await failed;
  expect(host.dead).toBe(true);
});

it('T-ENG-PT-6 画不了时带回原因，引擎还活着；Worker 交来的东西不对时报错', async () => {
  const host = await create();
  engine.run = async () => ({ ok: false, reason: 'no-gpu', message: 'no adapter' });
  expect(await host.renderTraced(0, 64, new ArrayBuffer(4))).toEqual({ ok: false, reason: 'no-gpu', message: 'no adapter' });
  expect(host.dead).toBe(false);
  engine.run = async () => ({ ok: true, pixels: 'nope' });
  await expect(host.renderTraced(0, 64, new ArrayBuffer(4))).rejects.toThrow();
  host.dispose();
});
