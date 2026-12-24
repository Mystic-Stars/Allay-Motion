import { describe, expect, it, vi } from 'vitest';
import { LightState } from '../../packages/engine/src/lighting';
import { SKY_SIZE } from '../../packages/engine/src/path-trace/scene';
import { FrameSky } from '../../packages/engine/src/path-trace/session';

const light = (sun: number): LightState => {
  const l = new LightState();
  l.ambient.set(0.2, 0.2, 0.2);
  l.dirCount = 1;
  l.dirColor[0]!.set(sun, sun, sun);
  return l;
};

describe('T-ENG-PT-10 一帧的子帧共用环境光', () => {
  it('天空只读一次；灯没变时用同一张，灯变了重算；不同的合成各有各的', () => {
    const skies = new FrameSky();
    const read = vi.fn(() => new Float32Array(SKY_SIZE.width * SKY_SIZE.height * 4).fill(0.5));
    const [a, b] = [{}, {}];
    const first = skies.get(a, light(1), read);
    expect(skies.get(a, light(1), read)).toBe(first);
    const gone = vi.fn();
    first.addEventListener('dispose', gone);
    expect(skies.get(a, light(2), read)).not.toBe(first);
    expect(gone).toHaveBeenCalledTimes(1);
    expect(read).toHaveBeenCalledTimes(1);
    skies.get(b, light(1), read);
    expect(read).toHaveBeenCalledTimes(2);
    skies.dispose();
  });
});
