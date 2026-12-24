import { expect, it } from 'vitest';
import { LinearMean } from '../../packages/engine/src/path-trace/mean';

const mean = (...frames: number[][]) => {
  const m = new LinearMean(frames[0]!.length);
  for (const f of frames) m.add(Uint8Array.from(f));
  return Array.from(m.result(frames.length));
};

it('T-ENG-PT-8 子帧的平均：相同的原样不变，黑白平均是线性的一半，透明的不带颜色', () => {
  const same = [12, 200, 255, 255, 90, 90, 90, 128, 1, 2, 3, 0];
  expect(mean(same, same, same)).toEqual([12, 200, 255, 255, 90, 90, 90, 128, 0, 0, 0, 0]);
  // 线性 0.5 → sRGB 188
  expect(mean([0, 0, 0, 255], [255, 255, 255, 255])).toEqual([188, 188, 188, 255]);
  // 另一半透明：颜色不变，只有一半不透明
  expect(mean([200, 40, 10, 255], [0, 0, 0, 0])).toEqual([200, 40, 10, 128]);
});
