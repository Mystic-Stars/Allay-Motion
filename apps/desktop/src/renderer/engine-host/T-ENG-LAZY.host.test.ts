// 用到才装的宿主一侧（docs/02-engine.md 2.14）：取素材时看门狗怎么计时，失败原因怎么分、不带路径。
import * as Comlink from 'comlink';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { HostCallbacks } from '@allay/engine';
import { EngineCrashedError, EngineHost, EngineUnresponsiveError, PROGRESS_LIMIT, WATCHDOG_MS } from './EngineHost';
import { reading, ReadFailure } from './read-failure';
import { missingAssetsOf, renderFailureOf } from './render-failure';
import { withoutPaths } from '../../shared/without-paths';

const engine = vi.hoisted(() => ({ callbacks: undefined as unknown }));
vi.mock('./create-worker', () => ({
  createEngineWorker: () => ({
    addEventListener() {},
    terminate() {},
    postMessage(port: MessagePort) {
      Comlink.expose({ init: (_o: unknown, callbacks: unknown) => { engine.callbacks = callbacks; }, render: () => new Promise(() => undefined) }, port);
    },
  }),
}));
const settle = async () => { for (let i = 0; i < 20; i++) await new Promise<void>((resolve) => { const c = new MessageChannel(); c.port1.onmessage = () => { c.port1.close(); resolve(); }; c.port2.postMessage(0); }); };
beforeEach(() => { vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] }); });
afterEach(() => { vi.useRealTimers(); });

/** 一次不返回的 render；pass 走过一个时限，ask 是 Worker 要一个素材 */
async function hanging() {
  const give: (() => void)[] = [];
  const host = await EngineHost.create({ mode: 'utility', resolveResource: () => new Promise((resolve) => { give.push(() => resolve(null)); }) });
  const done = host.render(0).catch((error: unknown) => error);
  await settle();
  const ask = async () => { void (engine.callbacks as Comlink.Remote<HostCallbacks>).resolveResource('model', 'x'); await settle(); };
  const pass = async () => { vi.advanceTimersByTime(WATCHDOG_MS.previewFrame); await settle(); };
  return { host, done, give, ask, pass };
}

it('T-ENG-LAZY-5 宿主还在取素材就再等；取完以后模板自己不返回，照样停掉', async () => {
  const { host, done, give, ask, pass } = await hanging();
  await ask();
  await pass();
  await pass();
  expect(host.dead).toBe(false);
  give[0]!();
  await settle();
  await pass();
  expect(host.dead).toBe(false);
  await pass();
  expect(host.dead).toBe(true);
  expect(await done).toBeInstanceOf(EngineUnresponsiveError);
});

it('T-ENG-LAZY-5 没有取素材的死循环一到时限就停；一直要新素材的也有总时限', async () => {
  const idle = await hanging();
  await idle.pass();
  expect(idle.host.dead).toBe(true);
  const greedy = await hanging();
  await greedy.ask();
  for (let i = 0; i < PROGRESS_LIMIT - 1; i++) await greedy.pass();
  expect(greedy.host.dead).toBe(false);
  await greedy.pass();
  expect(greedy.host.dead).toBe(true);
});

it('T-ENG-LAZY-6 失败原因按诊断分类，文字里没有本机路径', () => {
  const coded = (code: string) => Object.assign(new Error('x'), { diagnostic: { kind: 'render', severity: 'error', code, message: 'x' } });
  expect(['asset-failed', 'out-of-memory', 'device-lost'].map((c) => renderFailureOf(coded(c)).reason)).toEqual(['asset', 'out-of-memory', 'device-lost']);
  expect(renderFailureOf(new EngineUnresponsiveError('render')).reason).toBe('timeout');
  expect(renderFailureOf(new EngineCrashedError('gone')).reason).toBe('crashed');
  expect(renderFailureOf(new Error('boom'))).toEqual({ reason: 'template', detail: 'boom' });
  for (const path of ['C:\\Users\\某人\\我的 动画.allay', 'C:/Users/me/a.png', '\\\\server\\share\\a.png', 'file:///C:/Users/me/a.png', '/home/me/a.png']) {
    for (const text of [`cannot open ${path}`, `ENOENT: no such file, open '${path}'`]) {
      const clean = withoutPaths(text);
      expect(clean).not.toMatch(/Users|某人|动画|server|home|a\.png/);
      expect(clean).toContain('…');
    }
  }
  expect(withoutPaths('texture minecraft:block/stone: https://x 1/2')).toBe('texture minecraft:block/stone: https://x 1/2');
  const id = 'a'.repeat(64);
  expect(missingAssetsOf([`model ${id} is not available`, `model ${id} is not available`, 'other'])).toEqual([{ kind: 'model', id }]);
});

it('T-ENG-LAZY-7 读的时候出错会再试；一直不行才算失败，错误里不带原来的文字', async () => {
  vi.useRealTimers();
  let n = 0;
  expect(await reading(async () => { if (++n < 3) throw new Error('EBUSY C:/x'); return 7; })).toBe(7);
  await expect(reading(async () => { throw new Error('EBUSY C:/x'); })).rejects.toThrow(new ReadFailure());
});
