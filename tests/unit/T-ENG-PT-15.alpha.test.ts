// 高质量渲染降噪以后的不透明度（docs/path-tracing.md）：盖满和全空照用追踪的结果，中间的取降噪的。
import { describe, expect, it } from 'vitest';
import { settleAlpha } from '../../packages/engine/src/path-trace/alpha';

const W = 5;
/** 一行行写的不透明度 → 每像素 4 个数；raw 放第 4 个，降噪的结果放第 1 个 */
const rgba = (values: number[], channel: number): Float32Array => {
  const out = new Float32Array(values.length * 4);
  values.forEach((v, i) => { out[i * 4 + channel] = v; });
  return out;
};
const run = (raw: number[], denoised: number[], soft: boolean) => [...settleAlpha(rgba(raw, 3), rgba(denoised, 0), W, raw.length / W, soft)].map((v) => Math.round(v * 1000) / 1000);

describe('T-ENG-PT-15 高质量渲染的不透明度', () => {
  it('降噪把 1 说成 0.997、把 0 说成 0.004 时不听它的；半透明的取降噪的并钳到 0–1', () => {
    expect(run([1, 0.99999, 0.5, 0.0001, 0], [0.997, 0.81, 0.52, 0.004, 0.2], false)).toEqual([1, 1, 0.52, 0, 0]);
    expect(run([0.9, 0.9, 0.1, 0.1, 0.5], [1.2, 0.95, -0.1, 0.12, 0.5], false)).toEqual([1, 0.95, 0, 0.12, 0.5]);
  });

  it('虚化时：四周都盖满才算盖满，渐变里碰巧采满的一点仍取降噪的', () => {
    const full = Array.from({ length: 15 }, () => 1);
    expect(run(full, full.map(() => 0.996), true)).toEqual(full);
    const raw = [...full];
    raw[4] = 0.9;
    // 挨着 0.9 的三个（右上角一圈）取降噪的
    expect(run(raw, full.map(() => 0.95), true)).toEqual([1, 1, 1, 0.95, 0.95, 1, 1, 1, 0.95, 0.95, 1, 1, 1, 1, 1]);
  });
});
