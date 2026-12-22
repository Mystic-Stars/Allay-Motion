import { expect, it, vi } from 'vitest';
import { ShaderWorld } from '../../packages/engine/src/shaders/world';
import { shaderFixture } from '../fixtures/shader-pack';

const events = vi.hoisted(() => ({ link: vi.fn(), reset: vi.fn(), suspend: vi.fn(), dispose: vi.fn() }));
vi.mock('../../packages/engine/src/shaders/render', () => ({
  ShaderRenderer: class {
    constructor() { events.link(); }
    resetScene = events.reset;
    suspend = events.suspend;
    dispose = events.dispose;
  },
}));
vi.mock('../../packages/engine/src/shaders/rehearse', () => ({ rehearse: () => undefined }));

it('T-ENG-SHADER-REUSE 仅包、版本、选项变化重编，切场景清网格，停用释放渲染目标', async () => {
  const world = new ShaderWorld();
  const shader = shaderFixture();
  // 渲染器被整体替换，这里只需要占位对象和尺寸
  const renderer = {} as Parameters<ShaderWorld['load']>[1];
  const target = { width: 64, height: 64, dispose() {} } as unknown as Parameters<ShaderWorld['load']>[2];
  const load = () => world.load(shader, renderer, target, 60, false);
  await load();
  expect(world.issue).toBeUndefined();
  expect(events.link).toHaveBeenCalledTimes(1);
  for (let i = 0; i < 100; i++) {
    world.update({ ...shader.settings, worldTime: { start: i, speed: 20 }, light: { position: [i, 0, -3], level: 10 }, interval: { from: 0, to: i / 10 } });
  }
  world.update({ ...shader.settings, enabled: false });
  world.update(shader.settings);
  expect(events.suspend).toHaveBeenCalledTimes(1);
  world.resetScene();
  await load();
  expect(events.reset).toHaveBeenCalledTimes(1);
  expect(events.link).toHaveBeenCalledTimes(1);
  expect(events.dispose).not.toHaveBeenCalled();
  shader.settings = { ...shader.settings, options: { GAIN: '1.5' } };
  await load();
  shader.settings = { ...shader.settings, packId: 'b'.repeat(64) };
  await load();
  shader.data.mcVersion++;
  await load();
  expect(events.link).toHaveBeenCalledTimes(4);
  world.dispose();
  expect(events.dispose).toHaveBeenCalledTimes(4);
  target.dispose();
});
