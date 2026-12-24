// 本地连接取帧：显卡进程刚重启、Worker 崩溃时自动重画一次（docs/code-editing-and-mcp-plan.md）
import { beforeEach, describe, expect, it, vi } from 'vitest';

const engine = vi.hoisted(() => ({ create: vi.fn(), at: vi.fn(), disposed: 0 }));
vi.mock('../../apps/desktop/src/renderer/engine-host/EngineHost', () => {
  class EngineUnresponsiveError extends Error {}
  class EngineCrashedError extends Error {}
  return { EngineUnresponsiveError, EngineCrashedError, EngineHost: { create: engine.create } };
});
vi.mock('../../apps/desktop/src/renderer/engine-host/still', () => ({ STILL_FAST: {}, openStill: async () => ({ width: 2, height: 2, warnings: [], at: engine.at }) }));
vi.mock('../../apps/desktop/src/renderer/engine-host/resource-client', () => ({ createResolver: () => () => null }));
vi.mock('../../apps/desktop/src/renderer/engine-host/shaders', () => ({ loadShader: async () => undefined }));
vi.mock('../../apps/desktop/src/renderer/features/export/exportRunner', () => ({ QUALITY_SUBFRAMES: {}, renderMode: () => 'realtime' }));

const { EngineCrashedError } = await import('../../apps/desktop/src/renderer/engine-host/EngineHost');
const { renderFrames } = await import('../../apps/desktop/src/renderer/app/localFrames');
const { renderFailureOf } = await import('../../apps/desktop/src/renderer/engine-host/render-failure');

const lost = () => Object.assign(new Error('gone'), { diagnostic: { kind: 'render', severity: 'error', code: 'device-lost', message: 'gone' } });
const project = { template: { assets: null }, params: {}, output: { width: 2, height: 2, fps: 30 }, exportSettings: {}, shader: null } as unknown as Parameters<typeof renderFrames>[0];
const render = (alive = () => true) => renderFrames(project, 'en', { times: [0, 1] }, alive);

beforeEach(() => {
  engine.disposed = 0;
  engine.create.mockReset().mockImplementation(async () => ({ dispose: () => { engine.disposed++; }, warnings: async () => [] }));
  engine.at.mockReset().mockResolvedValue({ width: 2, height: 2 });
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  vi.stubGlobal('OffscreenCanvas', class {
    getContext() { return { putImageData: () => undefined }; }
    convertToBlob({ type }: { type: string }) { return Promise.resolve(new Blob(['x'], { type })); }
  });
});

describe('T-DEV-4 取帧中断后自动重画', () => {
  it('画到一半显卡中断或 Worker 崩溃：换新的 Worker 从头画，旧的释放掉', async () => {
    for (const error of [lost(), new EngineCrashedError('gone')]) {
      engine.create.mockClear();
      engine.disposed = 0;
      engine.at.mockResolvedValueOnce({ width: 2, height: 2 }).mockRejectedValueOnce(error);
      expect(await render()).toMatchObject({ frames: [{ t: 0 }, { t: 1 }] });
      expect(engine.create).toHaveBeenCalledTimes(2);
      expect(engine.disposed).toBe(2);
    }
  });

  it('只重画一次；动画自己出错、授权没了时不重画', async () => {
    engine.at.mockRejectedValue(lost());
    expect(renderFailureOf(await render().catch((e: unknown) => e)).reason).toBe('device-lost');
    expect(engine.create).toHaveBeenCalledTimes(2);

    engine.create.mockClear();
    engine.at.mockRejectedValue(new Error('boom'));
    await expect(render()).rejects.toThrow('boom');
    expect(engine.create).toHaveBeenCalledTimes(1);

    engine.create.mockClear();
    let alive = true;
    engine.at.mockImplementation(async () => { alive = false; throw lost(); });
    expect(await render(() => alive)).toBeNull();
    expect(engine.create).toHaveBeenCalledTimes(1);
  });

  it('等过之后仍然建不起 WebGL：原因是显卡，不说成动画出错', async () => {
    engine.create.mockRejectedValue(new Error('Error creating WebGL context.'));
    expect(renderFailureOf(await render().catch((e: unknown) => e))).toEqual({ reason: 'device-lost', detail: 'Error creating WebGL context.' });
  });
});
