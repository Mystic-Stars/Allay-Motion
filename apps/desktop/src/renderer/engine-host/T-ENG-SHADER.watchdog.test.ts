import * as Comlink from 'comlink';
import { afterEach, expect, it, vi } from 'vitest';
import type { HostCallbacks } from '@allay/engine';
import { shaderFixture } from '../../../../../tests/fixtures/shader-pack';
import { EngineHost, SHADER_WATCHDOG_MS, WATCHDOG_MS } from './EngineHost';

const engine = vi.hoisted(() => ({
  callbacks: undefined as unknown,
  /** 压住 render()，模拟“开光影之前发出、之后才返回” */
  gate: undefined as Promise<void> | undefined,
}));
vi.mock('./create-worker', () => ({
  createEngineWorker: () => ({
    addEventListener() {},
    terminate() {},
    postMessage(port: MessagePort) {
      Comlink.expose({
        init: (_opts: unknown, callbacks: unknown) => { engine.callbacks = callbacks; },
        load: () => ({ duration: 1, cutTime: null, audioCues: [], warnings: [] }),
        setShader: () => undefined,
        render: async (t: number) => { await engine.gate; return { t, ms: 1 }; },
      }, port);
    },
  }),
}));

const { settings, data } = shaderFixture();
const spy = vi.spyOn(globalThis, 'setTimeout');
afterEach(() => { engine.gate = undefined; });
/** 这次 render 的看门狗给了多长时间 */
async function limitOf(host: EngineHost) {
  spy.mockClear();
  await host.render(0);
  const all: number[] = [WATCHDOG_MS.previewFrame, SHADER_WATCHDOG_MS.warm, SHADER_WATCHDOG_MS.cold];
  return spy.mock.calls.map((c) => c[1]).find((ms) => ms !== undefined && all.includes(ms));
}
const drawn = (revision: number) => (engine.callbacks as Comlink.Remote<Required<HostCallbacks>>).onShaderDrawn(revision);
const create = () => EngineHost.create({ mode: 'utility', resolveResource: async () => null });

it('T-ENG-SHADER-WATCHDOG 画成功不等于光影画过：引擎报告之前一直给足编译时间', async () => {
  const host = await create();
  expect(await limitOf(host)).toBe(WATCHDOG_MS.previewFrame);
  await host.setShader(settings, data);
  expect(await limitOf(host)).toBe(SHADER_WATCHDOG_MS.cold);
  expect(await limitOf(host)).toBe(SHADER_WATCHDOG_MS.cold);
  await drawn(1);
  expect(await limitOf(host)).toBe(SHADER_WATCHDOG_MS.warm);
  host.dispose();
});

it('T-ENG-SHADER-WATCHDOG 换光影之前发出的调用和报告不算数，关掉后恢复原来的时限', async () => {
  const host = await create();
  await host.setShader(settings, data);
  let open!: () => void;
  engine.gate = new Promise((resolve) => { open = resolve; });
  const old = host.render(0);
  await host.setShader(settings, data);
  open();
  await old;
  await drawn(1);
  expect(await limitOf(host)).toBe(SHADER_WATCHDOG_MS.cold);
  await drawn(2);
  expect(await limitOf(host)).toBe(SHADER_WATCHDOG_MS.warm);
  await host.setShader({ ...settings, enabled: false });
  await drawn(3);
  expect(await limitOf(host)).toBe(WATCHDOG_MS.previewFrame);
  host.dispose();
});

it('T-ENG-SHADER-PORT 没开光影时 Worker 要不到通往 OpenGL 进程的端口', async () => {
  const connect = vi.fn(() => Promise.resolve({ ok: false, reason: 'test host' }));
  vi.stubGlobal('window', Object.assign(new EventTarget(), { allay: { gl: { connect } } }));
  try {
    const host = await create();
    const ask = (program: unknown = settings) => (engine.callbacks as Comlink.Remote<Required<HostCallbacks>>).openShaderPort(program as typeof settings);
    await expect(ask()).rejects.toThrow(/no shader pack is enabled/);
    expect(connect).not.toHaveBeenCalled();
    await host.setShader(settings, data);
    await expect(ask()).rejects.toThrow(/test host/);
    expect(connect).toHaveBeenLastCalledWith(expect.any(Number), settings.packId, settings.options);
    // Worker 报的包只供核对：和用户现在选的不一样就不给，不会照它说的去开
    for (const other of [{ ...settings, packId: 'e'.repeat(64) }, { ...settings, options: { ...settings.options, OTHER: '1' } }]) await expect(ask(other)).rejects.toThrow(/has changed/);
    await expect(ask({ ...settings, options: { A: '1\n#error' } })).rejects.toThrow();
    await expect(ask({ ...settings, dimension: 'the_end' })).rejects.toThrow(/has changed/);
    await expect(ask({ ...settings, dimension: '../bad' })).rejects.toThrow();
    await expect(ask(null)).rejects.toThrow();
    expect(connect).toHaveBeenCalledTimes(1);
    // 换了选项，之后给的是新的
    const changed = { ...settings, options: { ...settings.options, OTHER: '1' } };
    await host.setShader(changed, data);
    await expect(ask()).rejects.toThrow(/has changed/);
    await expect(ask(changed)).rejects.toThrow(/test host/);
    expect(connect).toHaveBeenLastCalledWith(expect.any(Number), settings.packId, changed.options);
    const nether = { ...changed, dimension: 'the_nether' as const };
    await host.setShader(nether, data);
    await expect(ask(changed)).rejects.toThrow(/has changed/);
    await expect(ask(nether)).rejects.toThrow(/test host/);
    expect(connect).toHaveBeenLastCalledWith(expect.any(Number), settings.packId, changed.options, 'the_nether');
    await host.setShader({ ...changed, enabled: false });
    await expect(ask()).rejects.toThrow(/no shader pack is enabled/);
    host.dispose();
  } finally { vi.unstubAllGlobals(); }
});
