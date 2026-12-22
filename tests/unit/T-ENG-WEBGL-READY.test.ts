import { describe, expect, it } from 'vitest';
import { WATCHDOG_MS } from '../../apps/desktop/src/renderer/engine-host/EngineHost';
import { waitForWebGL2, WEBGL_RETRY_DELAYS_MS } from '../../packages/engine/src/webgl-ready';

/** 第 failures 次之后才取得到；记下每次等了多久 */
function fake(failures: number) {
  const waited: number[] = [];
  let calls = 0;
  return {
    waited,
    calls: () => calls,
    run: () =>
      waitForWebGL2(
        () => ++calls > failures,
        WEBGL_RETRY_DELAYS_MS,
        (ms) => {
          waited.push(ms);
          return Promise.resolve();
        },
      ),
  };
}

describe('T-ENG-WEBGL-READY 等 WebGL2 可用', () => {
  it('第一次就有：不等', async () => {
    const f = fake(0);
    expect(await f.run()).toBe(true);
    expect(f.waited).toEqual([]);
  });

  it('GPU 进程重启期间取不到：隔一会儿再试，取到就停', async () => {
    const f = fake(3);
    expect(await f.run()).toBe(true);
    expect(f.calls()).toBe(4);
    expect(f.waited).toEqual([50, 100, 200]);
  });

  it('一直没有：试完为 false，总时长在看门狗的时限之内', async () => {
    const f = fake(Infinity);
    expect(await f.run()).toBe(false);
    expect(f.calls()).toBe(WEBGL_RETRY_DELAYS_MS.length + 1);
    const total = f.waited.reduce((a, b) => a + b, 0);
    expect(total).toBeGreaterThanOrEqual(3000);
    expect(total).toBeLessThan(WATCHDOG_MS.load / 2);
  });
});
