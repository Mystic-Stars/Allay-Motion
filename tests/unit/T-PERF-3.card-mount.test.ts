// T-PERF-3：模板库卡片按需挂载的纯逻辑（性能第三轮；界面在 GalleryPanel.tsx，端到端量数在 tests/e2e/gallery-perf.spec.ts）。
import { describe, expect, it } from 'vitest';
import { BACKFILL_BATCH, CardMountStore, INITIAL_CARDS, nextBackfill } from '../../apps/desktop/src/renderer/features/gallery/card-mount';

const keys = (n: number) => Array.from({ length: n }, (_, i) => `k${i}`);

describe('T-PERF-3 卡片按需挂载', () => {
  it('第一屏和每批补齐的张数都远小于三百张', () => {
    expect(INITIAL_CARDS).toBeGreaterThanOrEqual(12);
    expect(INITIAL_CARDS).toBeLessThanOrEqual(40);
    expect(BACKFILL_BATCH).toBeLessThanOrEqual(40);
  });

  it('补齐按界面顺序、跳过已经挂上的；全部挂上以后不再有下一批', () => {
    const order = keys(300);
    const store = new CardMountStore(order.slice(0, INITIAL_CARDS));
    store.mount(['k100', 'k101']); // 滚到中间、进了观察范围的
    const seen: string[] = [];
    let batches = 0;
    for (;;) {
      const batch = nextBackfill(order, store.keys, BACKFILL_BATCH);
      if (batch.length === 0) break;
      expect(batch.length).toBeLessThanOrEqual(BACKFILL_BATCH);
      for (const k of batch) expect(store.has(k)).toBe(false);
      store.mount(batch);
      seen.push(...batch);
      batches++;
    }
    expect(store.size).toBe(300);
    expect(seen).not.toContain('k100');
    expect(seen).toEqual(order.filter((k, i) => i >= INITIAL_CARDS && k !== 'k100' && k !== 'k101'));
    expect(batches).toBe(Math.ceil((300 - INITIAL_CARDS - 2) / BACKFILL_BATCH));
  });

  it('只通知新挂上的那几张卡片；挂过的不再通知；退订后不再收到', () => {
    const store = new CardMountStore();
    const calls: string[] = [];
    const off: Record<string, () => void> = {};
    for (const k of keys(5)) off[k] = store.subscribe(k, () => calls.push(k));
    expect(store.mount(['k1', 'k3'])).toBe(2);
    expect(calls).toEqual(['k1', 'k3']);
    expect(store.mount(['k1', 'k2'])).toBe(1);
    expect(calls).toEqual(['k1', 'k3', 'k2']);
    off.k4!();
    store.mount(['k4']);
    expect(calls).toEqual(['k1', 'k3', 'k2']);
    expect(store.has('k4')).toBe(true);
  });
});
